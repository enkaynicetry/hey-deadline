// Thống kê thói quen và lời khuyên theo quy tắc (khớp cấu trúc public/js/stats-sample.js & stats.js).
const { toMin, addDays, mondayOf } = require('./time');

const MIN_SAMPLES = 5;
const VALID_RESULTS = new Set(['DONE', 'PARTIAL', 'MISSED']);

const PART_NAMES = { MORNING: 'sáng', AFTERNOON: 'chiều', EVENING: 'tối' };
const REASON_TIPS = {
  URGENT: 'Việc đột xuất là lý do hay gặp nhất. Nên chừa trống một buổi mỗi tuần.',
  UNDERESTIMATED: 'Bạn hay ước lượng thiếu giờ. Thử cộng thêm 30% thời lượng khi thêm việc mới.',
  TIRED: 'Bạn thường bỏ dở vì mệt. Nên giảm giờ tự học buổi tối và chừa thời gian nghỉ.',
  FORGOT: 'Bạn hay quên lịch đã xếp. Hãy bật nhắc lịch mỗi tối để không sót việc.',
  OTHER: 'Nhiều việc chưa xong vì lý do khác. Hãy chia nhỏ việc thành các buổi 60–90 phút để dễ bắt đầu.',
};

function daypartOf(startTime) {
  if (startTime < '12:00') return 'MORNING';
  if (startTime < '18:00') return 'AFTERNOON';
  return 'EVENING';
}

function computeStats({ logs = [], now, weeks = 4 }) {
  const safeWeeks = Math.max(1, Math.min(12, Number(weeks) || 4));
  const currentMonday = mondayOf(now.slice(0, 10));
  const startFrom = addDays(currentMonday, -(safeWeeks - 1) * 7);
  const endTo = addDays(currentMonday, 6);

  // Bỏ UNKNOWN, chỉ lấy log trong phạm vi `weeks` tuần gần nhất
  const valid = logs.filter((l) => l.date >= startFrom && l.date <= endTo && VALID_RESULTS.has(l.result));
  const total = valid.length;
  const sampleCount = valid.filter((l) => l.isSample).length;
  const doneLogs = valid.filter((l) => l.result === 'DONE');
  const doneRate = total > 0 ? doneLogs.length / total : null;

  // 1. Theo từng tuần từ cũ tới mới (tuần cuối là tuần hiện tại)
  const byWeek = [];
  for (let i = safeWeeks - 1; i >= 0; i--) {
    const from = addDays(currentMonday, -i * 7);
    const to = addDays(from, 6);
    const items = valid.filter((l) => l.date >= from && l.date <= to);
    byWeek.push({
      from,
      done: items.filter((l) => l.result === 'DONE').length,
      partial: items.filter((l) => l.result === 'PARTIAL').length,
      missed: items.filter((l) => l.result === 'MISSED').length,
    });
  }

  // 2. Kịp hạn & trung bình số phút trễ (tỉ lệ 0..1; null khi chưa có hoặc chưa trễ lần nào)
  const doneWithDue = doneLogs.filter((l) => l.finishedAt && l.deadline);
  const lateMinutes = [];
  let onTimeCount = 0;
  for (const l of doneWithDue) {
    const diff = toMin(l.finishedAt) - toMin(l.deadline);
    if (diff <= 0) onTimeCount++;
    else lateMinutes.push(diff);
  }
  const onTimeRate = doneWithDue.length > 0 ? onTimeCount / doneWithDue.length : null;
  const avgLateMin = lateMinutes.length > 0 ? lateMinutes.reduce((a, b) => a + b, 0) / lateMinutes.length : null;

  // 3. Môn hay đoán thiếu giờ (chỉ lấy DONE có actualMin > 0)
  const subjectMap = new Map();
  for (const l of doneLogs) {
    if (typeof l.actualMin !== 'number' || l.actualMin <= 0 || !(l.plannedMin > 0)) continue;
    const key = l.subject || '';
    const cur = subjectMap.get(key) || { subject: key, count: 0, plannedMin: 0, actualMin: 0 };
    cur.count++;
    cur.plannedMin += l.plannedMin;
    cur.actualMin += l.actualMin;
    subjectMap.set(key, cur);
  }
  const bySubject = [...subjectMap.values()]
    .map((s) => ({ ...s, ratio: s.actualMin / s.plannedMin }))
    .sort((a, b) => b.ratio - a.ratio);

  // 4. Buổi làm việc tốt nhất (MORNING / AFTERNOON / EVENING, rate 0..1 hoặc null)
  const byDaypart = ['MORNING', 'AFTERNOON', 'EVENING'].map((part) => {
    const items = valid.filter((l) => daypartOf(l.startTime || '08:00') === part);
    const done = items.filter((l) => l.result === 'DONE').length;
    return { part, total: items.length, done, rate: items.length > 0 ? done / items.length : null };
  });

  // 5. Lý do chưa xong (PARTIAL và MISSED), xếp count giảm dần, bằng nhau thì theo tên
  const incomplete = valid.filter((l) => (l.result === 'PARTIAL' || l.result === 'MISSED') && l.reason);
  const reasonCounts = new Map();
  for (const l of incomplete) reasonCounts.set(l.reason, (reasonCounts.get(l.reason) || 0) + 1);
  const reasons = [...reasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  // 6. Lời khuyên (mỗi nhóm >= 5 lần ghi nhận, tối đa 3 lời khuyên)
  const advice = [];

  const worstSubj = bySubject.find((s) => s.count >= MIN_SAMPLES && s.ratio >= 1.25);
  if (worstSubj) {
    const ratioStr = worstSubj.ratio.toFixed(1).replace('.', ',');
    advice.push({
      type: 'SUBJECT_RATIO',
      subject: worstSubj.subject,
      ratio: worstSubj.ratio,
      text: `Bài ${worstSubj.subject} thường lâu gấp ${ratioStr} lần dự kiến.`,
    });
  }

  const eligibleParts = byDaypart.filter((p) => p.total >= MIN_SAMPLES).sort((a, b) => b.rate - a.rate);
  if (eligibleParts.length >= 2) {
    const best = eligibleParts[0];
    const worst = eligibleParts.at(-1);
    if (best.rate - worst.rate >= 0.2) {
      advice.push({
        type: 'DAYPART',
        text: `Buổi ${PART_NAMES[best.part]} bạn hoàn thành ${Math.round(best.rate * 100)}%, buổi ${PART_NAMES[worst.part]} ${Math.round(worst.rate * 100)}%. Nên để việc khó vào buổi ${PART_NAMES[best.part]}.`,
      });
    }
  }

  if (incomplete.length >= MIN_SAMPLES && reasons.length > 0 && reasons[0].count / incomplete.length >= 0.4) {
    const topReason = reasons[0].reason;
    advice.push({
      type: 'REASON',
      reason: topReason,
      text: REASON_TIPS[topReason] || REASON_TIPS.OTHER,
    });
  }

  if (total >= MIN_SAMPLES && doneRate < 0.6) {
    advice.push({
      type: 'OVERLOAD',
      text: 'Bạn đang nhận nhiều hơn sức mình. Thử bớt 1–2 việc trong tuần tới.',
    });
  }

  return {
    total,
    sampleCount,
    doneRate,
    onTimeRate,
    avgLateMin,
    byWeek,
    bySubject,
    byDaypart,
    reasons,
    advice: advice.slice(0, 3),
  };
}

module.exports = { computeStats, MIN_SAMPLES };
