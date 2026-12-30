// Kiểm tra chuẩn hóa hạn nộp AI (parseDeadline & normalizeAnalysis) cho mọi định dạng
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDeadline, normalizeAnalysis } = require('../src/core/gemini');

const today = '2026-12-30';

test('parseDeadline nhận đủ các dạng ngày giờ hợp lệ', () => {
  assert.equal(parseDeadline('2027-01-12T23:59', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('2027-01-12T23:59:00', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('2027-01-12 23:59', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('2027-01-12 08:30:00', today), '2027-01-12T08:30');
  assert.equal(parseDeadline('2027-01-12T23:59:00+07:00', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('2027-01-12T16:59:00Z', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('2027-01-12', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('12/01/2027', today), '2027-01-12T23:59');
  assert.equal(parseDeadline('12/01/2027 17:30', today), '2027-01-12T17:30');
});

test('parseDeadline và normalizeAnalysis KHÔNG tự bịa hạn +3 ngày khi không đọc được', () => {
  assert.equal(parseDeadline('', today), null);
  assert.equal(parseDeadline(null, today), null);
  assert.equal(parseDeadline('tuần sau', today), null);
  assert.equal(parseDeadline('2027-02-31T23:59', today), null);

  const out = normalizeAnalysis(
    {
      summary: ['Ý 1'],
      quiz: [],
      tasks: [
        { title: 'Nộp báo cáo', durationMin: 90, priority: 'HIGH', deadline: '2027-01-12T23:59:00+07:00' },
        { title: 'Đọc thêm tài liệu', durationMin: 60, priority: 'LOW', deadline: 'không rõ ngày' },
      ],
    },
    { subject: 'Cloud Computing' },
    today,
  );
  assert.equal(out.tasks[0].deadline, '2027-01-12T23:59');
  assert.equal(out.tasks[0].deadlineMissing, undefined);
  assert.equal(out.tasks[1].deadline, null);
  assert.equal(out.tasks[1].deadlineMissing, true);
});
