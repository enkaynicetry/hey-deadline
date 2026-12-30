const test = require('node:test');
const assert = require('node:assert/strict');
const { computeStats } = require('../src/core/stats');

const now = '2026-12-30T10:00';
const mkLog = (o = {}) => ({
  id: Math.random().toString(),
  taskId: 't1',
  title: 'Bài tập',
  subject: 'Cơ sở dữ liệu',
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

test('dưới 5 lần ghi nhận: không đưa lời khuyên và báo cần thêm bao nhiêu lần', () => {
  const logs = [mkLog(), mkLog(), mkLog({ result: 'UNKNOWN' })]; // UNKNOWN không tính -> chỉ có 2 lần hợp lệ
  const s = computeStats({ logs, now, weeks: 4 });
  assert.equal(s.total, 2);
  assert.equal(s.needMore, 3);
  assert.deepEqual(s.advice, []);
});

test('tính đúng 4 công thức và sinh đủ lời khuyên khi đủ 5 lần', () => {
  const logs = [
    // 5 lần DONE buổi sáng môn CSDL: dự kiến 60p, thực tế 90p (ratio = 1.5), trong đó 1 lần trễ hạn 30p
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, finishedAt: '2026-12-29T09:30' }),
    mkLog({ actualMin: 90, deadline: '2026-12-29T09:00', finishedAt: '2026-12-29T09:30' }),
    // 5 lần buổi tối MISSED do URGENT
    ...Array.from({ length: 5 }, () => mkLog({ startTime: '20:00', endTime: '21:00', result: 'MISSED', actualMin: null, finishedAt: null, reason: 'URGENT' })),
  ];
  const s = computeStats({ logs, now, weeks: 4 });
  assert.equal(s.total, 10);
  assert.equal(s.doneRate, 50);
  assert.equal(s.onTimeRate, 80); // 4/5 đúng hạn
  assert.equal(s.avgLateMin, 30); // 1 lần trễ 30p
  assert.equal(s.bySubject[0].ratio, 1.5);
  assert.equal(s.byDaypart.find((p) => p.key === 'morning').doneRate, 100);
  assert.equal(s.byDaypart.find((p) => p.key === 'evening').doneRate, 0);
  assert.equal(s.reasons[0].reason, 'URGENT');
  assert.equal(s.reasons[0].share, 100);
  assert.equal(s.advice.length, 3); // cắt tối đa 3 lời khuyên
  assert.equal(s.advice[0].type, 'SUBJECT_RATIO');
  assert.equal(s.advice[1].type, 'DAYPART');
  assert.equal(s.advice[2].type, 'REASON');
});