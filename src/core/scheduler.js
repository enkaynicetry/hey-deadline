// Thuật toán xếp lịch. Hàm thuần: chỉ nhận dữ liệu và trả kết quả,
// không đọc database, không gọi mạng, nên test được và chạy giống nhau ở mọi nơi.
const { toMin, fromMin, addDays, dayOfWeek } = require('./time');

const RULES = {
  dayStart: '07:00',
  dayEnd: '22:30',
  horizonDays: 14, // nhìn trước bao nhiêu ngày
  stepMin: 15, // giờ bắt đầu luôn chẵn 15 phút
  breakMin: 15, // nghỉ giữa hai lịch
  dailyCapMin: 240, // tối đa số phút tự xếp mỗi ngày
  soonMin: 48 * 60, // còn dưới 48 giờ thì được xếp trước
};
const DEFAULT_REST = [
  { label: 'Ăn trưa, nghỉ trưa', startTime: '11:45', endTime: '12:45' },
  { label: 'Nấu ăn, ăn tối', startTime: '17:45', endTime: '19:15' },
];
const RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };

const spanOf = (b) => ({ start: toMin(`${b.date}T${b.startTime}`), end: toMin(`${b.date}T${b.endTime}`) });
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const restOnDate = (restWindows = [], date) => restWindows.map((w) => spanOf({ ...w, date }));

/** Các khoảng bận của lịch cố định và lịch đột xuất trong một ngày. */
function slotsOnDate(slots, date) {
  const dow = dayOfWeek(date);
  return slots
    .filter((s) => (s.isRecurring ? s.dayOfWeek === dow : s.date === date))
    .map((s) => ({ ...spanOf({ ...s, date }), slot: s }));
}

/** Thứ tự xếp: sắp hết hạn -> ưu tiên -> hạn sớm -> việc dài trước. */
function sortTasks(tasks, now) {
  const n = toMin(now);
  const soon = (t) => (toMin(t.deadline) - n <= RULES.soonMin ? 0 : 1);
  return [...tasks].sort(
    (a, b) =>
      soon(a) - soon(b) ||
      RANK[a.priority] - RANK[b.priority] ||
      toMin(a.deadline) - toMin(b.deadline) ||
      b.durationMin - a.durationMin,
  );
}

/** Tìm chỗ trống sớm nhất cho một việc. Trả về {start, end} hoặc null. */
function findGap(task, { slots, blocks, restWindows = [], now, until, breakMin, capMin, noSameGroup = false, useRest = true }) {
  const today = now.slice(0, 10);
  const from = Math.ceil(toMin(now) / RULES.stepMin) * RULES.stepMin;
  for (let i = 0; i < RULES.horizonDays; i++) {
    const date = addDays(today, i);
    const open = toMin(`${date}T${RULES.dayStart}`);
    const close = Math.min(toMin(`${date}T${RULES.dayEnd}`), until);
    if (open >= until) return null;

    if (noSameGroup && task.splitGroup && blocks.some((b) => b.date === date && b.splitGroup === task.splitGroup)) continue;

    const sameDay = blocks.filter((b) => b.date === date).map(spanOf);
    const used = sameDay.reduce((sum, b) => sum + b.end - b.start, 0);
    if (used + task.durationMin > capMin) continue;

    const rest = useRest ? restOnDate(restWindows, date) : [];
    const busy = [...slotsOnDate(slots, date), ...rest, ...sameDay].sort((a, b) => a.start - b.start);
    let start = Math.max(open, from);
    for (const b of busy) {
      if (start + task.durationMin + breakMin <= b.start) break;
      start = Math.max(start, b.end + breakMin);
    }
    start = Math.ceil(start / RULES.stepMin) * RULES.stepMin;
    const end = start + task.durationMin;
    if (end <= close && !busy.some((b) => overlaps({ start, end }, b))) return { start, end };
  }
  return null;
}

/** Xếp một việc qua 3 mức: thoải mái -> sát giờ -> chấp nhận trễ hạn. */
function placeTask(task, ctx) {
  const deadline = toMin(task.deadline);
  const relaxed = { breakMin: RULES.breakMin, capMin: RULES.dailyCapMin, noSameGroup: true, useRest: true };
  const tight = { breakMin: 0, capMin: Infinity, noSameGroup: false, useRest: false };
  const gap =
    findGap(task, { ...ctx, ...relaxed, until: deadline }) ||
    findGap(task, { ...ctx, ...tight, until: deadline }) ||
    findGap(task, { ...ctx, ...tight, until: Infinity });
  if (!gap) return null;
  const s = fromMin(gap.start);
  return {
    taskId: task.id,
    title: task.title,
    priority: task.priority,
    date: s.slice(0, 10),
    startTime: s.slice(11),
    endTime: fromMin(gap.end).slice(11),
    isOverdue: gap.end > deadline,
    ...(task.splitGroup ? { splitGroup: task.splitGroup } : {}),
  };
}

function placeOne({ task, slots, blocks = [], restWindows = [], now }) {
  const otherBlocks = blocks.filter((b) => b.taskId !== task.id);
  return placeTask(task, { slots, blocks: otherBlocks, restWindows, now });
}

function placeAll(tasks, { slots, blocks, restWindows = [], now }) {
  const placed = [];
  const unplaced = [];
  for (const task of sortTasks(tasks, now)) {
    const block = placeTask(task, { slots, blocks: [...blocks, ...placed], restWindows, now });
    if (block) placed.push(block);
    else unplaced.push(task);
  }
  return { placed, unplaced };
}

/**
 * Xếp lại toàn bộ việc chưa xong.
 * Giữ nguyên: block của việc đã xong và block đang diễn ra.
 */
function autoSchedule({ tasks, slots, blocks = [], restWindows = [], now }) {
  const n = toMin(now);
  const done = new Set(tasks.filter((t) => t.status === 'DONE').map((t) => t.id));
  const kept = blocks.filter((b) => {
    const { start, end } = spanOf(b);
    return done.has(b.taskId) || (start <= n && n < end);
  });
  const busyTasks = new Set(kept.map((b) => b.taskId));
  const todo = tasks.filter((t) => t.status !== 'DONE' && !busyTasks.has(t.id));
  const { placed, unplaced } = placeAll(todo, { slots, blocks: kept, restWindows, now });
  return { kept, placed, unplaced };
}

/**
 * Thêm một khung giờ bận (đột xuất hoặc cố định) và dời các việc bị trùng.
 * Chỉ những việc bị trùng mới đổi giờ, phần còn lại giữ nguyên.
 */
function insertSlot({ slot, tasks, slots, blocks, restWindows = [], now }) {
  const n = toMin(now);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const hit = blocks.filter((b) => {
    const span = spanOf(b);
    const task = byId.get(b.taskId);
    return task && task.status !== 'DONE' && span.end > n && slotsOnDate([slot], b.date).some((s) => overlaps(span, s));
  });
  const rest = blocks.filter((b) => !hit.includes(b));
  const { placed } = placeAll(hit.map((b) => byId.get(b.taskId)), { slots: [...slots, slot], blocks: rest, restWindows, now });

  const when = (b) => ({ date: b.date, startTime: b.startTime, endTime: b.endTime });
  const changes = hit.map((from) => {
    const to = placed.find((p) => p.taskId === from.taskId);
    return { taskId: from.taskId, title: from.title, from: when(from), to: to ? when(to) : null, isOverdue: !to || to.isOverdue };
  });
  return { removed: hit, placed, changes, conflicts: slot.isRecurring ? [] : conflictsOf(slot, slots) };
}

/** Lịch cố định trùng giờ với lịch đột xuất: không tự dời được, chỉ báo. */
function conflictsOf(slot, slots) {
  const [span] = slotsOnDate([slot], slot.date);
  return slotsOnDate(slots, slot.date)
    .filter((s) => overlaps(span, s))
    .map(({ slot: s }) => ({ title: s.title, startTime: s.startTime, endTime: s.endTime }));
}

/** Số phút còn trống trong khoảng [from, from + days) tính từ hiện tại. */
function freeMinutes({ slots, blocks, restWindows = [], now, from, days = 7 }) {
  let free = 0;
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const start = Math.max(toMin(`${date}T${RULES.dayStart}`), toMin(now));
    const end = toMin(`${date}T${RULES.dayEnd}`);
    if (start >= end) continue;
    const busy = [...slotsOnDate(slots, date), ...restOnDate(restWindows, date), ...blocks.filter((b) => b.date === date).map(spanOf)].sort((a, b) => a.start - b.start);
    let cursor = start;
    for (const b of busy) {
      if (b.start > cursor) free += Math.min(b.start, end) - cursor;
      cursor = Math.min(end, Math.max(cursor, b.end));
    }
    free += end - cursor;
  }
  return free;
}

module.exports = { RULES, DEFAULT_REST, autoSchedule, insertSlot, placeOne, freeMinutes, slotsOnDate, spanOf, overlaps };
