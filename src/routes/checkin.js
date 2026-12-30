const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { db } = require('../adapters');
const { fail } = require('../errors');
const v = require('./validate');
const { nowVN, toMin, fromMin } = require('../core/time');
const { placeOne, spanOf } = require('../core/scheduler');
const { REASONS, makeLog } = require('../core/logs');
const { restWindowsOf } = require('../core/nudges');

const r = Router();

r.get('/', async (req, res) => {
  const [blocks, tasks, logs] = await Promise.all(['block', 'task', 'log'].map((k) => db.list(req.user.id, k)));
  const loggedIds = new Set(logs.map((l) => l.id));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const nowMin = toMin(nowVN());

  const pending = blocks
    .filter((b) => {
      const task = taskById.get(b.taskId);
      return spanOf(b).end <= nowMin && !loggedIds.has(b.id) && task && task.status !== 'DONE';
    })
    .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`))
    .map((b) => {
      const task = taskById.get(b.taskId);
      return {
        ...b,
        subject: task.subject || '',
        deadline: task.deadline,
        plannedMin: spanOf(b).end - spanOf(b).start,
      };
    });

  res.json(pending);
});

r.post('/', async (req, res) => {
  const userId = req.user.id;
  const blockId = v.text(req.body.blockId, 'mã buổi làm việc');
  const result = v.oneOf(req.body.result, ['DONE', 'PARTIAL', 'MISSED'], 'kết quả');

  const block = await db.get(userId, 'block', blockId);
  if (!block) throw fail(404, 'Buổi làm việc này không còn tồn tại.');

  const existingLog = await db.get(userId, 'log', blockId);
  if (existingLog) throw fail(409, 'Buổi này đã được đánh dấu trước đó.');

  const now = nowVN();
  const blockSpan = spanOf(block);
  if (blockSpan.end > toMin(now)) throw fail(400, 'Buổi này chưa kết thúc nên chưa thể đánh dấu.');

  const task = await db.get(userId, 'task', block.taskId);
  if (!task) throw fail(404, 'Công việc này không còn tồn tại.');

  const plannedMin = blockSpan.end - blockSpan.start;

  // Nhánh 1: Xong
  if (result === 'DONE') {
    let actualMin = plannedMin;
    if (req.body.actualMin !== undefined && req.body.actualMin !== null) {
      if (!Number.isInteger(req.body.actualMin) || req.body.actualMin < 5 || req.body.actualMin > 600) {
        throw fail(400, 'Thời gian thực tế phải từ 5 đến 600 phút.');
      }
      actualMin = req.body.actualMin;
    }
    const finishedAt = fromMin(blockSpan.end + (actualMin - plannedMin));
    const log = makeLog({ userId, block, task, result: 'DONE', extra: { actualMin, finishedAt } });
    const updatedTask = { ...task, status: 'DONE' };

    await db.put('log', log);
    await db.put('task', updatedTask);
    return res.status(201).json({ log, task: updatedTask, block: null });
  }

  // Nhánh 2 & 3: Làm dở (PARTIAL) hoặc Chưa làm (MISSED) -> xóa block cũ và xếp lại đúng việc này
  const extra = {};
  const nextTask = { ...task };

  if (result === 'PARTIAL') {
    const remainingMin = v.duration(req.body.remainingMin);
    extra.remainingMin = remainingMin;
    if (req.body.reason) extra.reason = v.oneOf(req.body.reason, REASONS, 'lý do');
    nextTask.durationMin = remainingMin;
  } else {
    extra.reason = v.oneOf(req.body.reason, REASONS, 'lý do');
  }

  const log = makeLog({ userId, block, task, result, extra });
  await db.put('log', log);
  await db.remove(userId, 'block', block.id);

  const [slots, allBlocks, settings] = await Promise.all([
    db.list(userId, 'slot'),
    db.list(userId, 'block'),
    db.get(userId, 'settings', 'default'),
  ]);
  const placed = placeOne({ task: nextTask, slots, blocks: allBlocks, restWindows: restWindowsOf(settings), now });

  let newBlock = null;
  if (placed) {
    newBlock = { id: randomUUID(), userId, ...placed };
    await db.put('block', newBlock);
    nextTask.status = 'SCHEDULED';
  } else {
    nextTask.status = 'TODO';
  }
  await db.put('task', nextTask);

  res.status(201).json({ log, task: nextTask, block: newBlock });
});

module.exports = r;