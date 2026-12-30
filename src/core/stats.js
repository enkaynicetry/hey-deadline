// Thống kê thói quen và lời khuyên theo quy tắc (không để AI tự tính số liệu).
const { toMin, addDays, mondayOf } = require('./time');

const MIN_SAMPLES = 5;
const VALID_RESULTS = new Set(['DONE', 'PARTIAL', 'MISSED']);

const REASON_LABELS = {
  URGENT: 'Việc đột xuất',
  UNDERESTIMATED: 'Không đủ giờ',
  TIRED: 'Mệt',
  FORGOT: 'Quên',
  OTHER: 'Khác',
};

const REASON_TIPS = {
  URGENT: 'Phần lớn việc trễ do việc đột xuất. Nên chừa trống một buổi mỗi tuần để dự phòng.',
  UNDERESTIMATED: 'Bạn hay ước lượng thiếu giờ. Thử cộng thêm 30% thời lượng khi thêm việc mới.',
  TIRED: 'Bạn thường bỏ dở vì mệt. Nên giảm giờ tự học buổi tối và chừa thời gian nghỉ.',
  FORGOT: 'Bạn hay quên lịch đã xếp. Hãy bật nhắc lịch mỗi tối để không sót việc.',
  OTHER: 'Nhiều việc chưa làm vì lý do khác. Hãy chia nhỏ việc thành các buổi 60–90 phút để dễ bắt đầu.',
};

const pct = (part, total) => (total > 0 ? Math.round((part / total) * 100) : null);
const round2 = (n) => Math.round(n * 100) / 100;

function daypartOf(startTime) {
  if (startTime < '12:00') return 'morning';
  if (startTime < '18:00') return 'afternoon';
  return 'evening';
}

function computeStats({ logs = [], now, weeks = 4 }) {
  const safeWeeks = Math.max(1, Math.min(12, Number(weeks) || 4));
  const currentMonday = mondayOf(now.slice(0, 10));
  const startFrom = addDays(currentMonday, -(safeWeeks - 1) * 7);

  // Bỏ UNKNOWN, chỉ lấy log trong phạm vi `weeks` tuần gần nhất
  const valid = logs.filter((l) => l.date >= startFrom && VALID_RESULTS.has(l.result));
  const total = valid.length;
  const doneLogs = valid.filter((l) => l.result === 'DONE');
  const doneRate = pct(doneLogs.length, total);

  // 1. Theo từng tuần (từ cũ nhất đến tuần hiện tại)
  const byWeek = [];
  for (let i = safeWeeks - 1; i >= 0; i--) {
    const from = addDays(currentMonday, -i * 7);
    const to = addDays(from, 6);
    const items = valid.filter((l) => l.date >= from && l.date <= to);
    const done = items.filter((l) => l.result === 'DONE').length;
    const partial = items.filter((l) => l.result === 'PARTIAL').length;
    const missed = items.filter((l) => l.result === 'MISSED').length;
    byWeek.push({ from, to, total: items.length, done, partial, missed, doneRate: pct(done, items.length) });
  }

  // 2. Kịp hạn & trung bình số phút trễ (chỉ tính trên DONE có finishedAt & deadline)
  const doneWithDue = doneLogs.filter((l) => l.finishedAt && l.deadline);
  let onTimeCount = 0;
  let totalLateMin = 0;
  let lateCount = 0;
  for (const l of doneWithDue) {
    const diff = toMin(l.finishedAt) - toMin(l.deadline);
    if (diff <= 0) onTimeCount++;
    else {
      lateCount++;
      totalLateMin += diff;
    }
  }
  const onTimeRate = pct(onTimeCount, doneWithDue.length);
  const avgLateMin = lateCount > 0 ? Math.round(totalLateMin / lateCount) : 0;

  // 3. Môn hay đoán thiếu giờ (chỉ lấy DONE có actualMin > 0)
  const subjectMap = new Map();
  for (const l of doneLogs) {
    if (typeof l.actualMin !== 'number' || l.actualMin <= 0 || !(l.plannedMin > 0)) continue;
    const key = l.subject || 'Khác';
    const cur = subjectMap.get(key) || { subject: key, count: 0, plannedMin: 0, actualMin: 0 };
    cur.count++;
    cur.plannedMin += l.plannedMin;
    cur.actualMin += l.actualMin;
    subjectMap.set(key, cur);
  }
  const bySubject = [...subjectMap.values()]
    .map((s) => ({ ...s, ratio: round2(s.actualMin / s.plannedMin) }))
    .sort((a, b) => b.ratio - a.ratio);

  // 4. Buổi làm việc tốt nhất
  const parts = {
    morning: { key: 'morning', label: 'sáng', total: 0, done: 0 },
    afternoon: { key: 'afternoon', label: 'chiều', total: 0, done: 0 },
    evening: { key: 'evening', label: 'tối', total: 0, done: 0 },
  };
  for (const l of valid) {
    const p = parts[daypartOf(l.startTime || '08:00')];
    p.total++;
    if (l.result === 'DONE') p.done++;
  }
  const byDaypart = Object.values(parts).map((p) => ({ ...p, doneRate: pct(p.done, p.total) }));

  // 5. Lý do làm dở / chưa làm
  const incomplete = valid.filter((l) => (l.result === 'PARTIAL' || l.result === 'MISSED') && l.reason);
  const reasonCounts = new Map();
  for (const l of incomplete) {
    reasonCounts.set(l.reason, (reasonCounts.get(l.reason) || 0) + 1);
  }
  const reasons = [...reasonCounts.entries()]
    .map(([reason, count]) => ({
      reason,
      label: REASON_LABELS[reason] || reason,
      count,
      share: pct(count, incomplete.length),
    }))
    .sort((a, b) => b.count - a.count);

  // 6. Quy tắc lời khuyên (mỗi nhóm phải >= 5 lần ghi nhận, tối đa 3 lời khuyên)
  const advice = [];

  const worstSubj = bySubject.find((s) => s.count >= MIN_SAMPLES && s.ratio >= 1.25);
  if (worstSubj) {
    const ratioStr = worstSubj.ratio.toFixed(1).replace('.', ',');
    advice.push({
      type: 'SUBJECT_RATIO',
      text: `Bài ${worstSubj.subject} thường lâu gấp ${ratioStr} lần dự kiến.`,
      action: { type: 'SCALE_SUBJECT', subject: worstSubj.subject, ratio: worstSubj.ratio },
    });
  }

  const eligibleParts = byDaypart.filter((p) => p.total >= MIN_SAMPLES).sort((a, b) => b.doneRate - a.doneRate);
  if (eligibleParts.length >= 2) {
    const best = eligibleParts[0];
    const worst = eligibleParts.at(-1);
    if (best.doneRate - worst.doneRate >= 20) {
      advice.push({
        type: 'DAYPART',
        text: `Buổi ${best.label} bạn hoàn thành ${best.doneRate}%, buổi ${worst.label} ${worst.doneRate}%. Nên để việc khó vào buổi ${best.label}.`,
      });
    }
  }

  if (incomplete.length >= MIN_SAMPLES && reasons.length > 0 && reasons[0].share >= 40) {
    advice.push({
      type: 'REASON',
      text: REASON_TIPS[reasons[0].reason] || REASON_TIPS.OTHER,
    });
  }

  if (total >= MIN_SAMPLES && doneRate < 60) {
    advice.push({
      type: 'LOW_DONE',
      text: 'Bạn đang nhận nhiều hơn sức mình. Thử bớt 1–2 việc trong tuần tới.',
    });
  }

  const needMore = total < MIN_SAMPLES ? MIN_SAMPLES - total : 0;

  return {
    weeks: safeWeeks,
    total,
    doneCount: doneLogs.length,
    doneRate,
    onTimeRate,
    avgLateMin,
    needMore,
    byWeek,
    bySubject,
    byDaypart,
    reasons,
    advice: advice.slice(0, 3),
  };
}

module.exports = { computeStats, MIN_SAMPLES };