// Lịch cố định, công việc và lịch tuần
const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { db } = require('../adapters');
const { fail } = require('../errors');
const v = require('./validate');
const { nowVN, addDays, dayOfWeek, mondayOf, toMin } = require('../core/time');
const { autoSchedule, insertSlot, freeMinutes, spanOf } = require('../core/scheduler');
const { makeLog } = require('../core/logs');
const { computeStats } = require('../core/stats');
const { restWindowsOf } = require('../core/nudges');
const gemini = require('../core/gemini');

const r = Router();
const PRIORITY = ['HIGH', 'MEDIUM', 'LOW'];


async function loadAll(userId) {
  const [tasks, slots, blocks, settings] = await Promise.all([
    db.list(userId, 'task'),
    db.list(userId, 'slot'),
    db.list(userId, 'block'),
    db.get(userId, 'settings', 'default'),
  ]);
  return { tasks, slots, blocks, restWindows: restWindowsOf(settings), now: nowVN() };
}
const newBlock = (userId, b) => ({ id: randomUUID(), userId, ...b });
const setStatus = (tasks, ids, status) => tasks.filter((t) => ids.has(t.id) && t.status !== status).map((t) => ({ ...t, status }));

/** Lưu kết quả thêm lịch bận: ghi slot, dời các block bị trùng, cập nhật trạng thái việc. */
async function applyInsert(userId, slot, data, result) {
  await db.put('slot', slot);
  await db.remove(userId, 'block', ...result.removed.map((b) => b.id));
  await db.put('block', ...result.placed.map((b) => newBlock(userId, b)));
  const homeless = new Set(result.changes.filter((c) => !c.to).map((c) => c.taskId));
  await db.put('task', ...setStatus(data.tasks, homeless, 'TODO'));
}

// ---------- Lịch cố định ----------
r.get('/slots', async (req, res) => res.json(await db.list(req.user.id, 'slot')));
const IMG_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

r.post('/slots', async (req, res) => {
  const b = req.body;
  if (!Number.isInteger(b.dayOfWeek) || b.dayOfWeek < 1 || b.dayOfWeek > 7) throw fail(400, 'Bạn chưa chọn thứ trong tuần.');
  const slot = {
    id: randomUUID(), userId: req.user.id, title: v.text(b.title, 'tên lịch'), category: v.oneOf(b.category, ['STUDY', 'LIFE'], 'loại lịch'),
    dayOfWeek: b.dayOfWeek, ...v.range(b.startTime, b.endTime), isRecurring: true,
  };
  const data = await loadAll(req.user.id);
  const clash = data.slots.find((s) => s.isRecurring && s.dayOfWeek === slot.dayOfWeek && s.startTime < slot.endTime && slot.startTime < s.endTime);
  if (clash) throw fail(409, `Trùng giờ với "${clash.title}" (${clash.startTime}–${clash.endTime}).`);
  const result = insertSlot({ slot, ...data });
  await applyInsert(req.user.id, slot, data, result);
  res.status(201).json({ slot, changes: result.changes });
});

r.post('/slots/parse-timetable', async (req, res) => {
  const mimeType = v.oneOf(req.body.mimeType, [...IMG_TYPES], 'định dạng ảnh');
  const raw = typeof req.body.imageBase64 === 'string' ? req.body.imageBase64.replace(/^data:[^;]+;base64,/, '').trim() : '';
  if (!raw) throw fail(400, 'Bạn chưa gửi ảnh thời khóa biểu.');
  const buffer = Buffer.from(raw, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) throw fail(400, 'Ảnh thời khóa biểu phải dưới 5 MB.');
  res.json(await gemini.parseTimetableImage({ buffer, mimeType }));
});

r.post('/slots/bulk', async (req, res) => {
  const list = Array.isArray(req.body.slots) ? req.body.slots : null;
  if (!list || list.length === 0 || list.length > 30) throw fail(400, 'Danh sách lịch học phải từ 1 đến 30 buổi.');

  const added = [];
  const skipped = [];
  const allChanges = [];

  for (const b of list) {
    if (!Number.isInteger(b.dayOfWeek) || b.dayOfWeek < 1 || b.dayOfWeek > 7) throw fail(400, 'Thứ trong tuần không hợp lệ.');
    const slot = {
      id: randomUUID(),
      userId: req.user.id,
      title: v.text(b.title, 'tên lịch'),
      category: v.oneOf(b.category || 'STUDY', ['STUDY', 'LIFE'], 'loại lịch'),
      dayOfWeek: b.dayOfWeek,
      ...v.range(b.startTime, b.endTime),
      isRecurring: true,
    };
    const data = await loadAll(req.user.id);
    const clash = data.slots.find((s) => s.isRecurring && s.dayOfWeek === slot.dayOfWeek && s.startTime < slot.endTime && slot.startTime < s.endTime);
    if (clash) {
      skipped.push({ slot, reason: `Trùng giờ với "${clash.title}" (${clash.startTime}–${clash.endTime}).` });
      continue;
    }
    const result = insertSlot({ slot, ...data });
    await applyInsert(req.user.id, slot, data, result);
    added.push(slot);
    allChanges.push(...result.changes);
  }
  res.status(201).json({ added, skipped, changes: allChanges });
});

r.delete('/slots/:id', async (req, res) => {
  await db.remove(req.user.id, 'slot', req.params.id);
  res.status(204).end();
});

// ---------- Công việc ----------
const FIELDS = {
  title: (x) => v.text(x, 'tên việc'),
  subject: (x) => (x ? v.text(x, 'môn', 60) : ''),
  durationMin: v.duration,
  priority: (x) => v.oneOf(x, PRIORITY, 'ưu tiên'),
  deadline: v.deadline,
  important: (x) => x === true,
};

r.get('/tasks', async (req, res) => res.json(await db.list(req.user.id, 'task')));

function splitDurations(totalMin, sessionMin) {
  const parts = [];
  let left = totalMin;
  while (left > 0) {
    if (left <= sessionMin) {
      parts.push(left);
      break;
    }
    if (left - sessionMin < 30) {
      const half = Math.ceil(left / 2 / 15) * 15;
      parts.push(half, left - half);
      break;
    }
    parts.push(sessionMin);
    left -= sessionMin;
  }
  return parts;
}

r.post('/tasks', async (req, res) => {
  const task = { id: randomUUID(), userId: req.user.id, status: 'TODO' };
  for (const [k, check] of Object.entries(FIELDS)) task[k] = check(req.body[k]);
  await db.put('task', task);
  res.status(201).json(task);
});

r.post('/tasks/split', async (req, res) => {
  const baseTitle = v.text(req.body.title, 'tên việc', 100);
  const subject = req.body.subject ? v.text(req.body.subject, 'môn', 60) : '';
  const totalMin = req.body.totalMin;
  if (!Number.isInteger(totalMin) || totalMin < 60 || totalMin > 720 || totalMin % 15) {
    throw fail(400, 'Tổng thời gian phải từ 1 đến 12 giờ (bội số 15 phút).');
  }
  const sessionMin = v.duration(req.body.sessionMin);
  if (sessionMin >= totalMin) {
    throw fail(400, 'Thời lượng mỗi buổi phải nhỏ hơn tổng thời gian.');
  }
  const priority = v.oneOf(req.body.priority, PRIORITY, 'ưu tiên');
  const deadline = v.deadline(req.body.deadline);
  const important = req.body.important === true;

  const parts = splitDurations(totalMin, sessionMin);
  const splitGroup = randomUUID();
  const created = parts.map((durationMin, i) => ({
    id: randomUUID(),
    userId: req.user.id,
    title: `${baseTitle} (Buổi ${i + 1}/${parts.length})`,
    subject,
    durationMin,
    priority,
    deadline,
    important,
    splitGroup,
    status: 'TODO',
  }));
  await db.put('task', ...created);
  res.status(201).json({ splitGroup, tasks: created });
});

r.patch('/tasks/:id', async (req, res) => {
  const old = await db.get(req.user.id, 'task', req.params.id);
  if (!old) throw fail(404, 'Việc này không còn tồn tại.');
  const task = { ...old };
  for (const [k, check] of Object.entries(FIELDS)) if (k in req.body) task[k] = check(req.body[k]);

  const mine = (await db.list(req.user.id, 'block')).filter((b) => b.taskId === old.id);
  let hasBlock = mine.length > 0;
  if (task.durationMin !== old.durationMin || task.deadline !== old.deadline) {
    await db.remove(req.user.id, 'block', ...mine.map((b) => b.id)); // giờ cũ không còn đúng, chờ xếp lại
    hasBlock = false;
  } else if (hasBlock && (task.title !== old.title || task.priority !== old.priority)) {
    await db.put('block', ...mine.map((b) => ({ ...b, title: task.title, priority: task.priority })));
  }
  const done = 'status' in req.body ? req.body.status === 'DONE' : old.status === 'DONE';
  task.status = done ? 'DONE' : hasBlock ? 'SCHEDULED' : 'TODO';
  await db.put('task', task);

  if (old.status !== 'DONE' && task.status === 'DONE') {
  const now = nowVN();
  const existingLogs = new Set((await db.list(req.user.id, 'log')).map((l) => l.id));
  const unloggedBlock = hasBlock ? mine.find((b) => !existingLogs.has(b.id)) : null;
  const log = unloggedBlock
    ? makeLog({ userId: req.user.id, block: unloggedBlock, task, result: 'DONE', extra: { actualMin: null, finishedAt: now } })
    : {
        id: randomUUID(),
        userId: req.user.id,
        taskId: task.id,
        title: task.title,
        subject: task.subject || '',
        priority: task.priority,
        date: now.slice(0, 10),
        startTime: now.slice(11),
        endTime: now.slice(11),
        deadline: task.deadline,
        plannedMin: task.durationMin,
        result: 'DONE',
        actualMin: null,
        finishedAt: now,
      };
  await db.put('log', log);
}
  res.json(task);
});

r.delete('/tasks/:id', async (req, res) => {
  const mine = (await db.list(req.user.id, 'block')).filter((b) => b.taskId === req.params.id);
  await db.remove(req.user.id, 'block', ...mine.map((b) => b.id));
  await db.remove(req.user.id, 'task', req.params.id);
  res.status(204).end();
});

// ---------- Lịch tuần ----------
function weekView({ tasks, slots, blocks, restWindows = [], now }, from) {
  const to = addDays(from, 6);
  const inWeek = (d) => d >= from && d <= to;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const weekBlocks = blocks.filter((b) => inWeek(b.date)).map((b) => ({ ...b, status: byId.get(b.taskId)?.status }));
  return {
    from, to, now, restWindows,
    days: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(from, i);
      return {
        date, dayOfWeek: dayOfWeek(date),
        taskMin: weekBlocks.filter((b) => b.date === date).reduce((s, b) => s + spanOf(b).end - spanOf(b).start, 0),
        deadlines: tasks.filter((t) => t.deadline.startsWith(date) && t.status !== 'DONE').map((t) => ({ taskId: t.id, title: t.title, time: t.deadline.slice(11) })),
      };
    }),
    slots: slots.filter((s) => s.isRecurring || inWeek(s.date)),
    blocks: weekBlocks,
    freeMin: freeMinutes({ slots, blocks, restWindows, now, from }),
  };
}

r.get('/schedule', async (req, res) => {
  const from = mondayOf(req.query.from ? v.date(req.query.from) : nowVN().slice(0, 10));
  res.json(weekView(await loadAll(req.user.id), from));
});

r.post('/schedule/auto', async (req, res) => {
  const data = await loadAll(req.user.id);
  const { kept, placed, unplaced } = autoSchedule(data);
  const keep = new Set(kept.map((b) => b.id));
  const toRemove = data.blocks.filter((b) => !keep.has(b.id));

  const logs = await db.list(req.user.id, 'log');
  const loggedIds = new Set(logs.map((l) => l.id));
  const taskById = new Map(data.tasks.map((t) => [t.id, t]));
  const nowMin = toMin(data.now);

  const unknownLogs = [];
  for (const block of toRemove) {
    const task = taskById.get(block.taskId);
    const isPast = spanOf(block).end <= nowMin;
    const isNotDone = task && task.status !== 'DONE';
    if (isPast && isNotDone && !loggedIds.has(block.id)) {
      unknownLogs.push(makeLog({ userId: req.user.id, block, task, result: 'UNKNOWN' }));
    }
  }
  if (unknownLogs.length > 0) {
    await db.put('log', ...unknownLogs);
  }

  await db.remove(req.user.id, 'block', ...toRemove.map((b) => b.id));
  const blocks = placed.map((b) => newBlock(req.user.id, b));
  await db.put('block', ...blocks);
  await db.put('task', ...setStatus(data.tasks, new Set(placed.map((b) => b.taskId)), 'SCHEDULED'), ...setStatus(data.tasks, new Set(unplaced.map((t) => t.id)), 'TODO'));
  res.json({ blocks, late: blocks.filter((b) => b.isOverdue), unplaced });
});

r.post('/schedule/urgent', async (req, res) => {
  const b = req.body;
  const date = v.date(b.date);
  const slot = { id: randomUUID(), userId: req.user.id, title: v.text(b.title, 'tên việc đột xuất'), category: 'URGENT', dayOfWeek: dayOfWeek(date), date, ...v.range(b.startTime, b.endTime), isRecurring: false };
  const data = await loadAll(req.user.id);
  if (toMin(`${date}T${slot.endTime}`) <= toMin(data.now)) throw fail(400, 'Khung giờ này đã qua. Hãy chọn giờ khác.');
  const result = insertSlot({ slot, ...data });
  if (b.preview !== true) await applyInsert(req.user.id, slot, data, result);
  res.status(b.preview === true ? 200 : 201).json({ slot, changes: result.changes, conflicts: result.conflicts, preview: b.preview === true });
});

r.post('/schedule/ai-advice', async (req, res) => {
  const data = await loadAll(req.user.id);
  const logs = await db.list(req.user.id, 'log');
  const stats = computeStats({ logs, now: data.now, weeks: 4 });
  const from = mondayOf(req.body.from ? v.date(req.body.from) : data.now.slice(0, 10));
  const week = weekView(data, from);
  res.json(await gemini.adviseSchedule({ ...data, blocks: week.blocks.filter((b) => b.status !== 'DONE'), week, stats }));
});


module.exports = r;
