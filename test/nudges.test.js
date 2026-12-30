const test = require('node:test');
const assert = require('node:assert/strict');
const { computeNudges } = require('../src/core/nudges');

test('đúng giờ mới nhắc, trước giờ không nhắc', () => {
  // 2027-01-03 là Chủ nhật (dayOfWeek = 7)
  assert.deepEqual(computeNudges({ now: '2027-01-03T19:59' }), []);

  const at20 = computeNudges({ now: '2027-01-03T20:00', tasks: [{ id: 't1', status: 'TODO' }] });
  assert.deepEqual(at20.map((n) => n.type), ['WEEKLY']);
  assert.equal(at20[0].count, 1);

  const at21 = computeNudges({
    now: '2027-01-03T21:00',
    blocks: [
      { id: 'b1', taskId: 't1', date: '2027-01-03', startTime: '14:00', endTime: '15:00' },
      { id: 'b2', taskId: 't2', date: '2027-01-04', startTime: '08:00', endTime: '09:00' },
    ],
  });
  assert.deepEqual(at21.map((n) => n.type), ['WEEKLY', 'DAILY']);
  assert.equal(at21[1].count, 1);
  assert.equal(at21[1].tomorrowCount, 1);
});

test('không nhắc hai lần trong cùng kỳ và tôn trọng cài đặt tắt/đổi thứ', () => {
  const seen = computeNudges({
    now: '2027-01-03T21:30',
    settings: { weeklySeen: '2027-01-03', dailySeen: '2027-01-03' },
  });
  assert.deepEqual(seen, []);

  // Sang ngày hôm sau (Thứ 2 21:00): DAILY nhắc lại, WEEKLY không nhắc vì không phải Chủ nhật
  const nextDay = computeNudges({
    now: '2027-01-04T21:00',
    settings: { weeklySeen: '2027-01-03', dailySeen: '2027-01-03' },
  });
  assert.deepEqual(nextDay.map((n) => n.type), ['DAILY']);

  // Tắt cả hai -> không nhắc
  const off = computeNudges({
    now: '2027-01-03T21:30',
    settings: { weeklyOn: false, dailyOn: false },
  });
  assert.deepEqual(off, []);
});