// Phần AI. Hiện trả về KẾT QUẢ MẪU để làm giao diện và chạy demo không cần mạng.
// Việc của Thành viên A ngày 29/12: gọi Gemini thật trong 2 hàm bên dưới.
//   - Trả đúng cấu trúc của sampleAnalysis (ép JSON bằng responseSchema).
//   - Timeout 25 giây: API Gateway cắt mọi request quá 30 giây.
//   - Đổi `source` thành 'gemini' để giao diện bỏ nhãn "kết quả mẫu".
const { addDays } = require('./time');
const { freeMinutes } = require('./scheduler');
const sample = require('../../seed/sample-analysis.json');

const mode = () => 'sample';

/** @returns {{source, summary: string[], quiz: object[], tasks: object[]}} */
async function analyzeDocument({ doc, now }) {
  const today = now.slice(0, 10);
  return {
    source: mode(),
    summary: sample.summary,
    quiz: sample.quiz,
    tasks: sample.tasks.map(({ deadlineInDays, time, ...t }) => ({
      ...t,
      subject: doc.subject,
      deadline: `${addDays(today, deadlineInDays)}T${time}`,
    })),
  };
}

const DAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

/** Góp ý lịch. Bản mẫu tính trực tiếp từ lịch thật của tuần, chưa dùng AI. */
async function adviseSchedule({ week, slots, blocks, tasks, now }) {
  const tips = [];
  const load = week.days.map((d) => ({ ...d, min: d.taskMin }));
  const top = load.reduce((a, b) => (b.min > a.min ? b : a));
  if (top.min >= 180) tips.push(`${DAYS[top.dayOfWeek]} có ${Math.round(top.min / 6) / 10} giờ tự học, nhiều nhất tuần. Nếu mệt, hãy chuyển bớt một việc ưu tiên thấp sang ngày khác.`);
  const late = blocks.filter((b) => b.isOverdue);
  if (late.length) tips.push(`"${late[0].title}" đang xếp sau hạn chót. Hãy xin gia hạn hoặc rút ngắn thời lượng.`);
  const evening = blocks.filter((b) => b.startTime >= '20:00' && b.priority === 'HIGH');
  if (evening.length) tips.push(`"${evening[0].title}" là việc quan trọng nhưng bắt đầu lúc ${evening[0].startTime}. Nếu dời được một lịch sinh hoạt buổi chiều, bạn sẽ có giờ tốt hơn.`);
  const waiting = tasks.filter((t) => t.status === 'TODO').length;
  if (waiting) tips.push(`Còn ${waiting} việc chưa có giờ làm. Bấm "Xếp lịch cho tôi" để đưa vào lịch.`);
  const free = freeMinutes({ slots, blocks, now, from: week.from });
  tips.push(`Từ giờ đến hết tuần bạn còn khoảng ${Math.round(free / 60)} giờ trống. Nên chừa lại một buổi để nghỉ hoặc bù khi có việc đột xuất.`);
  return { source: mode(), tips: tips.slice(0, 3) };
}

module.exports = { analyzeDocument, adviseSchedule, mode };
