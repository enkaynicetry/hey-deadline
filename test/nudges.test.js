// Kiểm tra giờ hiện lời nhắc lập lịch (B6). 2026-12-27 và 2027-01-03 là Chủ nhật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// package.json đặt mặc định là CommonJS nên file của trình duyệt phải nạp qua data URL
const code = fs.readFileSync(path.join(__dirname, '../public/js/nudge-rules.js'), 'utf8');
const load = import('data:text/javascript,' + encodeURIComponent(code));

test('nhắc hằng tuần: đúng giờ mới hiện, hiện trong 24 giờ', async () => {
  const { dueTypes, DEFAULTS } = await load;
  const s = { ...DEFAULTS, dailyOn: false };
  assert.deepEqual(dueTypes(s, '2027-01-03T19:59'), []);
  assert.deepEqual(dueTypes(s, '2027-01-03T20:00'), ['WEEKLY']);
  assert.deepEqual(dueTypes(s, '2027-01-04T19:59'), ['WEEKLY']);
  assert.deepEqual(dueTypes(s, '2027-01-04T20:00'), []);
  assert.deepEqual(dueTypes({ ...s, weeklyOn: false }, '2027-01-03T20:00'), []);
});

test('nhắc mỗi tối: chỉ hiện tới hết ngày', async () => {
  const { dueTypes, DEFAULTS } = await load;
  const s = { ...DEFAULTS, weeklyOn: false };
  assert.deepEqual(dueTypes(s, '2026-12-30T20:59'), []);
  assert.deepEqual(dueTypes(s, '2026-12-30T21:00'), ['DAILY']);
  assert.deepEqual(dueTypes(s, '2026-12-31T00:00'), []);
  assert.deepEqual(dueTypes(DEFAULTS, '2027-01-03T21:00'), ['WEEKLY', 'DAILY']);
});

test('đã xem thì ẩn tới kỳ sau, đổi giờ thì nhắc theo giờ mới', async () => {
  const { dueTypes, DEFAULTS } = await load;
  const s = { ...DEFAULTS, weeklySeen: '2027-01-03T20:00', dailySeen: '2027-01-03T21:05' };
  assert.deepEqual(dueTypes(s, '2027-01-03T22:00'), []);
  assert.deepEqual(dueTypes({ ...s, dailyTime: '21:30' }, '2027-01-03T22:00'), ['DAILY']);
  assert.deepEqual(dueTypes(s, '2027-01-04T21:00'), ['DAILY']);
  assert.deepEqual(dueTypes(s, '2027-01-10T20:00'), ['WEEKLY']);
});

test('lần nhắc tới luôn nằm ở tương lai, đúng thứ và đúng giờ', async () => {
  const { nextTimes, DEFAULTS } = await load;
  for (let day = 1; day <= 7; day++) {
    for (const now of ['2026-12-27T19:59', '2026-12-27T20:00', '2026-12-30T21:00', '2027-01-01T00:00']) {
      const { WEEKLY, DAILY } = nextTimes({ ...DEFAULTS, weeklyDay: day }, now);
      assert.ok(WEEKLY > now && DAILY > now, `${now} -> ${WEEKLY}, ${DAILY}`);
      assert.equal(new Date(WEEKLY.slice(0, 10)).getUTCDay() || 7, day);
      assert.equal(WEEKLY.slice(11), '20:00');
    }
  }
  assert.deepEqual(nextTimes({ ...DEFAULTS, weeklyOn: false, dailyOn: false }, '2026-12-30T10:00'), { WEEKLY: null, DAILY: null });
});
