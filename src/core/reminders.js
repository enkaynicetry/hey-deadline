const { toMin } = require('./time');

/** Việc cần nhắc: chưa xong và (quan trọng trong 7 ngày tới, hoặc hết hạn trong 24 giờ, hoặc đã quá hạn). */
function upcoming({ tasks, blocks, now }) {
  const n = toMin(now);
  return tasks
    .filter((t) => t.status !== 'DONE')
    .map((t) => ({ ...t, minutesLeft: toMin(t.deadline) - n, block: blocks.find((b) => b.taskId === t.id) || null }))
    .filter((t) => t.minutesLeft <= 1440 || (t.important && t.minutesLeft <= 7 * 1440))
    .sort((a, b) => a.minutesLeft - b.minutesLeft);
}

const vnDate = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function composeEmail({ user, items }) {
  const lines = items.map((t, i) => {
    const plan = t.block ? `   Giờ làm: ${t.block.startTime}–${t.block.endTime} ngày ${vnDate(t.block.date)}` : '   Chưa xếp giờ làm';
    return `${i + 1}. ${t.title} (${t.subject || 'Khác'})\n   Hạn chót: ${t.deadline.slice(11)} ngày ${vnDate(t.deadline)}${t.minutesLeft < 0 ? ' - ĐÃ QUÁ HẠN' : ''}\n${plan}`;
  });
  return {
    subject: `Hey! Deadline: ${items.length} việc cần chú ý`,
    text: `Chào ${user.name},\n\nBạn có ${items.length} việc quan trọng hoặc sắp hết hạn:\n\n${lines.join('\n\n')}\n\nHey! Deadline`,
  };
}

module.exports = { upcoming, composeEmail };
