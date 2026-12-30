// Kiểm tra nhật ký mẫu (B4) và số liệu giả của màn hình Thống kê (B5).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hey-deadline-seed-'));
const { sampleLogs, seed, demoLogin } = require('../src/seed');
const { auth, db } = require('../src/adapters');
const { addDays, dayOfWeek, mondayOf, toMin } = require('../src/core/time');
const { slots } = require('../seed/sample-data.json');

test.after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

const count = (list, f) => list.filter(f).length;
const sum = (list, k) => list.reduce((n, x) => n + x[k], 0);
const group = (list, key) => [...Map.groupBy(list, key)];
const TODAY = '2026-12-30';

/** Tính lại theo công thức ở mục 5.2 của kế hoạch. */
function compute(logs) {
  const isDone = (l) => l.result === 'DONE';
  const done = logs.filter(isDone);
  const late = done.map((l) => toMin(l.finishedAt) - toMin(l.deadline)).filter((m) => m > 0);
  const part = (l) => (l.startTime < '12:00' ? 'MORNING' : l.startTime < '18:00' ? 'AFTERNOON' : 'EVENING');
  return {
    total: logs.length,
    sampleCount: count(logs, (l) => l.isSample),
    doneRate: done.length / logs.length,
    onTimeRate: 1 - late.length / done.length,
    avgLateMin: late.reduce((a, b) => a + b, 0) / late.length,
    byWeek: [21, 14, 7, 0].map((n) => {
      const from = addDays(mondayOf(TODAY), -n);
      const w = logs.filter((l) => mondayOf(l.date) === from);
      return { from, done: count(w, isDone), partial: count(w, (l) => l.result === 'PARTIAL'), missed: count(w, (l) => l.result === 'MISSED') };
    }),
    bySubject: group(done, (l) => l.subject)
      .map(([subject, x]) => ({ subject, count: x.length, plannedMin: sum(x, 'plannedMin'), actualMin: sum(x, 'actualMin'), ratio: sum(x, 'actualMin') / sum(x, 'plannedMin') }))
      .sort((a, b) => b.ratio - a.ratio),
    byDaypart: ['MORNING', 'AFTERNOON', 'EVENING'].map((p) => {
      const x = logs.filter((l) => part(l) === p);
      return { part: p, total: x.length, done: count(x, isDone), rate: count(x, isDone) / x.length };
    }),
    reasons: group(logs.filter((l) => l.reason), (l) => l.reason).map(([reason, x]) => ({ reason, count: x.length })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
  };
}

test('nhật ký mẫu nằm trong 3 tuần trước, không trùng giờ nhau hay trùng lịch cố định', () => {
  for (let i = 0; i < 7; i++) {
    const today = addDays(TODAY, i);
    const logs = sampleLogs('u', today);
    const busy = [
      // 2 buổi "hôm qua" mà seed() tạo sẵn cho phần đánh dấu kết quả
      { date: addDays(today, -1), startTime: '13:30', endTime: '15:00' }, { date: addDays(today, -1), startTime: '19:30', endTime: '21:00' }];
    logs.forEach((l, n) => {
      assert.ok(l.date < mondayOf(today) && l.date >= addDays(mondayOf(today), -21), l.title);
      const clash = [...slots.filter((s) => s.dayOfWeek === dayOfWeek(l.date)), ...[...logs.slice(n + 1), ...busy].filter((x) => x.date === l.date)]
        .find((x) => x.startTime < l.endTime && l.startTime < x.endTime);
      assert.equal(clash, undefined, `${l.date} ${l.startTime} ${l.title}`);
    });
  }
});

test('nhật ký mẫu đủ điều kiện cho cả 4 loại lời khuyên', () => {
  const s = compute(sampleLogs('u', TODAY));
  assert.ok(s.bySubject.some((x) => x.count >= 5 && x.ratio >= 1.25));
  assert.ok(s.byDaypart.every((x) => x.total >= 5));
  assert.ok(s.byDaypart[0].rate - s.byDaypart[2].rate >= 0.2);
  assert.ok(s.reasons[0].count / sum(s.reasons, 'count') >= 0.4);
  assert.ok(s.doneRate < 0.6);
});

test('số liệu giả của màn hình Thống kê khớp với nhật ký mẫu', async () => {
  // package.json đặt mặc định là CommonJS nên file của trình duyệt phải nạp qua data URL
  const code = fs.readFileSync(path.join(__dirname, '../public/js/stats-sample.js'), 'utf8');
  const { sampleStats } = await import('data:text/javascript,' + encodeURIComponent(code));
  const { advice, ...numbers } = sampleStats([-21, -14, -7, 0].map((n) => addDays(mondayOf(TODAY), n)));
  assert.deepEqual(numbers, compute(sampleLogs('u', TODAY)));
  assert.equal(advice.length, 3);
});

test('nạp lại dữ liệu mẫu không nhân đôi nhật ký', async () => {
  await seed();
  await seed();
  const { user } = await auth.login(demoLogin);
  const logs = await db.list(user.id, 'log');
  assert.equal(logs.length, 28);
  assert.ok(logs.every((l) => l.isSample));
});
