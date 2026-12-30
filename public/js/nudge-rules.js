// Khi nào thì hiện lời nhắc lập lịch. Không gọi mạng, không đụng giao diện, nên test/nudges.test.js chạy được bằng Node.
// Giao diện tự tính bằng file này khi backend chưa có API. Cấu trúc API cần trả về:
//   GET /api/settings               { weeklyOn, weeklyDay 1–7, weeklyTime, dailyOn, dailyTime, weeklySeen?, dailySeen? }
//   PUT /api/settings               nhận 5 trường đầu, trả về như GET
//   GET /api/nudges                 mảng các lời nhắc đang tới giờ, WEEKLY đứng trước DAILY:
//                                   { type: 'WEEKLY', waiting }           số việc chưa có giờ làm
//                                   { type: 'DAILY', unmarked, tomorrow } số buổi chưa đánh dấu; việc ngày mai [{ title, startTime }]
//   POST /api/nudges/:type/seen     ghi weeklySeen hoặc dailySeen = giờ hiện tại, trả 204

export const DEFAULTS = { weeklyOn: true, weeklyDay: 7, weeklyTime: '20:00', dailyOn: true, dailyTime: '21:00' };

const toMin = (s) => Date.parse(s + ':00Z') / 60000;
const fromMin = (m) => new Date(m * 60000).toISOString().slice(0, 16);
const DAY = 1440;

/** Lần gần nhất đã tới giờ nhắc hằng tuần, tính tới `now`. */
function lastWeekly(s, now) {
  const today = now.slice(0, 10);
  const back = ((new Date(today).getUTCDay() || 7) - s.weeklyDay + 7) % 7;
  const at = toMin(`${today}T${s.weeklyTime}`) - back * DAY;
  return at > toMin(now) ? at - 7 * DAY : at;
}

/**
 * Các lời nhắc cần hiện lúc `now`.
 * Hằng tuần: hiện trong 24 giờ kể từ giờ hẹn. Mỗi tối: hiện tới hết ngày.
 * Đã xem sau giờ hẹn thì ẩn tới kỳ sau; đổi sang giờ muộn hơn thì được nhắc lại.
 */
export function dueTypes(s, now) {
  const due = [];
  const weekly = lastWeekly(s, now);
  if (s.weeklyOn && toMin(now) - weekly < DAY && !(s.weeklySeen && toMin(s.weeklySeen) >= weekly)) due.push('WEEKLY');
  const daily = `${now.slice(0, 10)}T${s.dailyTime}`;
  if (s.dailyOn && now >= daily && !(s.dailySeen && s.dailySeen >= daily)) due.push('DAILY');
  return due;
}

/** Lần nhắc tiếp theo sau `now`, để hiện trong phần cài đặt. */
export function nextTimes(s, now) {
  const daily = `${now.slice(0, 10)}T${s.dailyTime}`;
  return {
    WEEKLY: s.weeklyOn ? fromMin(lastWeekly(s, now) + 7 * DAY) : null,
    DAILY: s.dailyOn ? (daily > now ? daily : fromMin(toMin(daily) + DAY)) : null,
  };
}
