const test = require('node:test');
const assert = require('node:assert/strict');
const { autoSchedule, insertSlot, placeOne, DEFAULT_REST, spanOf, overlaps, slotsOnDate, RULES } = require('../src/core/scheduler');
const { nowVN, dayOfWeek, mondayOf } = require('../src/core/time');
const { parseDayLabel, normalizeTimetable } = require('../src/core/gemini');

const now = '2026-12-28T08:00'; // Thứ 2
const task = (id, o = {}) => ({ id, title: id, durationMin: 60, priority: 'MEDIUM', deadline: '2027-01-03T22:00', status: 'TODO', ...o });
const slot = (o) => ({ id: 's', title: 'Học', category: 'STUDY', isRecurring: true, dayOfWeek: 1, startTime: '07:30', endTime: '10:45', ...o });
const at = (b) => `${b.date} ${b.startTime}-${b.endTime}`;

function assertNoOverlap(blocks, slots) {
  blocks.forEach((b, i) => {
    assert.ok(b.startTime >= RULES.dayStart && b.endTime <= RULES.dayEnd, `ngoài khung giờ: ${at(b)}`);
    for (const c of blocks.slice(i + 1)) assert.ok(!overlaps(spanOf(b), spanOf(c)), `trùng: ${at(b)} và ${at(c)}`);
    for (const s of slotsOnDate(slots, b.date)) assert.ok(!overlaps(spanOf(b), s), `trùng lịch cố định: ${at(b)}`);
  });
}

test('thứ trong tuần', () => {
  assert.equal(dayOfWeek('2026-12-28'), 1);
  assert.equal(dayOfWeek('2027-01-03'), 7);
  assert.equal(mondayOf('2027-01-03'), '2026-12-28');
  assert.match(nowVN(), /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
});

test('né lịch cố định và nghỉ 15 phút sau đó', () => {
  const { placed } = autoSchedule({ tasks: [task('a')], slots: [slot()], now });
  assert.equal(at(placed[0]), '2026-12-28 11:00-12:00');
});

test('việc sắp hết hạn đi trước việc ưu tiên cao', () => {
  const { placed } = autoSchedule({ tasks: [task('cao', { priority: 'HIGH' }), task('gap', { priority: 'LOW', deadline: '2026-12-28T20:00' })], slots: [], now });
  assert.deepEqual(placed.map((b) => b.taskId), ['gap', 'cao']);
});

test('mỗi ngày tự xếp tối đa 4 giờ khi còn thời gian', () => {
  const { placed } = autoSchedule({ tasks: ['a', 'b', 'c'].map((x) => task(x, { durationMin: 120 })), slots: [], now });
  assert.deepEqual(placed.map((b) => b.date), ['2026-12-28', '2026-12-28', '2026-12-29']);
});

test('gấp thì bỏ giới hạn 4 giờ để kịp hạn', () => {
  const o = { durationMin: 180, deadline: '2026-12-28T22:00' };
  const { placed } = autoSchedule({ tasks: [task('a', o), task('b', o)], slots: [], now });
  assert.ok(placed.every((b) => b.date === '2026-12-28' && !b.isOverdue));
});

test('không kịp hạn thì vẫn xếp nhưng đánh dấu trễ', () => {
  const { placed } = autoSchedule({ tasks: [task('a', { durationMin: 120, deadline: '2026-12-28T09:00' })], slots: [], now });
  assert.equal(placed[0].isOverdue, true);
});

test('không còn chỗ trong 14 ngày thì báo không xếp được', () => {
  const full = [1, 2, 3, 4, 5, 6, 7].map((d) => slot({ dayOfWeek: d, startTime: '07:00', endTime: '22:30' }));
  const { placed, unplaced } = autoSchedule({ tasks: [task('a')], slots: full, now });
  assert.equal(placed.length, 0);
  assert.equal(unplaced.length, 1);
});

test('lịch đột xuất chỉ dời việc bị trùng', () => {
  const tasks = [task('a', { status: 'SCHEDULED' }), task('b', { status: 'SCHEDULED' })];
  const blocks = [
    { id: '1', taskId: 'a', title: 'a', date: '2026-12-29', startTime: '14:00', endTime: '15:00' },
    { id: '2', taskId: 'b', title: 'b', date: '2026-12-30', startTime: '14:00', endTime: '15:00' },
  ];
  const urgent = slot({ isRecurring: false, date: '2026-12-29', startTime: '13:30', endTime: '17:00' });
  const r = insertSlot({ slot: urgent, tasks, slots: [], blocks, now });
  assert.deepEqual(r.changes.map((c) => c.taskId), ['a']);
  assertNoOverlap([...r.placed, blocks[1]], [urgent]);
});

test('lịch đột xuất trùng giờ học thì báo xung đột', () => {
  const urgent = slot({ isRecurring: false, date: '2026-12-28', startTime: '09:00', endTime: '11:00' });
  const r = insertSlot({ slot: urgent, tasks: [], slots: [slot()], blocks: [], now });
  assert.equal(r.conflicts.length, 1);
});

test('300 bộ dữ liệu ngẫu nhiên: không bao giờ trùng giờ, không mất việc', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const hh = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  for (let i = 0; i < 300; i++) {
    const slots = Array.from({ length: rnd(15) }, () => {
      const s = 420 + rnd(50) * 15;
      return slot({ dayOfWeek: 1 + rnd(7), startTime: hh(s), endTime: hh(s + 15 + rnd(12) * 15) });
    });
    const tasks = Array.from({ length: 1 + rnd(15) }, (_, k) => task('t' + k, { durationMin: 30 + rnd(15) * 15, priority: ['HIGH', 'MEDIUM', 'LOW'][rnd(3)], deadline: `2026-12-${28 + rnd(4)}T${hh(600 + rnd(50) * 15)}` }));
    const r = autoSchedule({ tasks, slots, now });
    assertNoOverlap(r.placed, slots);
    assert.equal(r.placed.length + r.unplaced.length, tasks.length);
    for (const b of r.placed) assert.equal(spanOf(b).end - spanOf(b).start, tasks.find((t) => t.id === b.taskId).durationMin);
  }
});

test('placeOne chỉ xếp lại đúng 1 việc và né các việc khác', () => {
  const tA = task('a', { durationMin: 60 });
  const fixedBlock = { id: 'b1', taskId: 'other', title: 'other', date: '2026-12-28', startTime: '08:00', endTime: '10:00' };
  const placed = placeOne({ task: tA, slots: [], blocks: [fixedBlock], now });
  assert.ok(placed);
  assert.equal(placed.taskId, 'a');
  assertNoOverlap([fixedBlock, placed], []);
});

test('quy đổi nhãn thứ tiếng Việt và 12 tiết UTE không bị lệch thứ', () => {
  assert.equal(parseDayLabel('Thứ 2'), 1);
  assert.equal(parseDayLabel('Thứ 4'), 3);
  assert.equal(parseDayLabel('Thứ 6'), 5);
  assert.equal(parseDayLabel('Chủ nhật'), 7);
  const slots = normalizeTimetable({
    slots: [
      { title: 'Information Security', dayLabel: 'Thứ 2', startPeriod: 7, endPeriod: 10 },
      { title: 'Cloud computing', dayLabel: 'Thứ 4', startPeriod: 7, endPeriod: 10 },
      { title: 'Internet of Things', dayLabel: 'Thứ 5', startPeriod: 1, endPeriod: 3 },
    ],
  });
  assert.deepEqual(
    slots.map((s) => [s.title, s.dayOfWeek, s.startTime, s.endTime]),
    [
      ['Information Security', 1, '12:45', '16:00'],
      ['Cloud computing', 3, '12:45', '16:00'],
      ['Internet of Things', 4, '07:30', '09:45'],
    ],
  );
});

test('việc chia nhiều buổi (splitGroup) tự rải mỗi ngày 1 buổi khi còn dư ngày', () => {
  const tasks = [1, 2, 3].map((i) =>
    task(`on-${i}`, { durationMin: 90, splitGroup: 'g-cloud', deadline: '2027-01-03T22:00' }),
  );
  const { placed } = autoSchedule({ tasks, slots: [], now });
  assert.equal(placed.length, 3);
  assert.deepEqual(placed.map((b) => b.date), ['2026-12-28', '2026-12-29', '2026-12-30']);
});

test('tự chừa giờ nghỉ trưa (11:45–12:45) và nấu ăn tối (17:45–19:15) khi xếp lịch thoải mái', () => {
  // Lịch sáng 07:30–10:45 -> 11:00–12:00 sẽ chạm nghỉ trưa 11:45–12:45 -> phải nhảy sang sau 12:45 (13:00–14:00)
  const { placed } = autoSchedule({ tasks: [task('a', { durationMin: 60 })], slots: [slot()], restWindows: DEFAULT_REST, now });
  assert.equal(at(placed[0]), '2026-12-28 13:00-14:00');
});