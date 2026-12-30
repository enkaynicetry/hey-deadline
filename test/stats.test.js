const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computeStats } = require('../src/core/stats');
const { sampleLogs } = require('../src/seed');
const { addDays, mondayOf } = require('../src/core/time');

const now = '2026-12-30T10:00';
const mkLog = (o = {}) => ({
  id: Math.random().toString(),
  taskId: 't1',
  title: 'Bài tập',
  subject: 'Information Security',
  priority: 'MEDIUM',
  date: '2026-12-29',
  startTime: '08:00',
  endTime: '09:00',
  deadline: '2026-12-29T23:59',
  plannedMin: 60,
  result: 'DONE',
  actualMin: 60,
  finishedAt: '2026-12-29T09:00',
  ...o,
});

test('dưới 5 lần ghi nhận: bỏ UNKNOWN, không đưa lời khuyên và avgLateMin = null khi chưa trễ', () => {
  const logs = [mkLog(), mkLog(), mkLog({ result: 'UNKNOWN' })];
  const s = computeStats({ logs, now, weeks: 4 });
  assert.equal(s.total, 2);
  assert.equal(s.doneRate, 1);
  assert.equal(s.onTimeRate, 1);
  assert.equal(s.avgLateMin, null);
  assert.deepEqual(s.advice, []);
});

test('tính đúng 4 công thức (tỉ lệ 0..1) và sinh tối đa 3 lời khuyên khi đủ 5 lần', () => {
  const logs = [
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, deadline: '2026-12-29T09:00', finishedAt: '2026-12-29T09:30' }),
    ...Array.from({ length: 5 }, () => mkLog({ startTime: '20:00', endTime: '21:00', result: 'MISSED', actualMin: null, finishedAt: null, reason: 'URGENT' })),
  ];
  const s = computeStats({ logs, now, weeks: 4 });
  assert.equal(s.total, 10);
  assert.equal(s.doneRate, 0.5);
  assert.equal(s.onTimeRate, 0.8);
  assert.equal(s.avgLateMin, 30);
  assert.equal(s.bySubject[0].ratio, 1.5);
  assert.equal(s.byDaypart.find((p) => p.part === 'MORNING').rate, 1);
  assert.equal(s.byDaypart.find((p) => p.part === 'EVENING').rate, 0);
  assert.equal(s.reasons[0].reason, 'URGENT');
  assert.equal(s.reasons[0].count, 5);
  assert.equal(s.advice.length, 3);
  assert.equal(s.advice[0].type, 'SUBJECT_RATIO');
  assert.equal(s.advice[0].subject, 'Information Security');
  assert.equal(s.advice[1].type, 'DAYPART');
  assert.equal(s.advice[2].type, 'REASON');
});

test('computeStats khớp 100% với sampleStats của màn hình Thống kê', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../public/js/stats-sample.js'), 'utf8');
  const { sampleStats } = await import('data:text/javascript,' + encodeURIComponent(code));
  const today = '2026-12-30';
  const expected = sampleStats([-21, -14, -7, 0].map((n) => addDays(mondayOf(today), n)));
  const actual = computeStats({ logs: sampleLogs('u', today), now: `${today}T10:00`, weeks: 4 });
  assert.deepEqual(actual, expected);
});
