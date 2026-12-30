// Cài đặt giờ nhắc, khung giờ nghỉ ăn trưa/tối và tính lời nhắc lập lịch (khớp public/js/nudge-rules.js).
const { toMin, addDays, dayOfWeek } = require('./time');
const { spanOf } = require('./scheduler');

const DAY = 1440;

const DEFAULT_SETTINGS = {
  weeklyOn: true,
  weeklyDay: 7, // 1 = Thứ 2 .. 7 = Chủ nhật
  weeklyTime: '20:00',
  dailyOn: true,
  dailyTime: '21:00',
  restOn: true,
  lunchStart: '11:45',
  lunchEnd: '12:45',
  dinnerStart: '17:45',
  dinnerEnd: '19:15',
  weeklySeen: null,
  dailySeen: null,
  weeklyMailed: null,
  dailyMailed: null,
};

function normalizeSettings(raw) {
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
}

/** Khung giờ ăn trưa (1h) và nấu ăn tối (1h30) để bộ xếp lịch tự chừa ra. */
function restWindowsOf(rawSettings) {
  const s = normalizeSettings(rawSettings);
  if (!s.restOn) return [];
  const out = [];
  if (s.lunchStart && s.lunchEnd && s.lunchStart < s.lunchEnd) {
    out.push({ key: 'lunch', label: 'Nghỉ trưa', startTime: s.lunchStart, endTime: s.lunchEnd });
  }
  if (s.dinnerStart && s.dinnerEnd && s.dinnerStart < s.dinnerEnd) {
    out.push({ key: 'dinner', label: 'Nấu ăn & ăn tối', startTime: s.dinnerStart, endTime: s.dinnerEnd });
  }
  return out;
}

/** Lần gần nhất đã tới giờ nhắc hằng tuần, tính tới `now` (phút từ 1970). */
function lastWeekly(s, now) {
  const today = now.slice(0, 10);
  const back = (dayOfWeek(today) - s.weeklyDay + 7) % 7;
  const at = toMin(`${today}T${s.weeklyTime}`) - back * DAY;
  return at > toMin(now) ? at - 7 * DAY : at;
}

/**
 * Các loại lời nhắc đang tới giờ lúc `now` (WEEKLY đứng trước DAILY).
 * Hằng tuần: hiện trong 24 giờ kể từ giờ hẹn. Mỗi tối: hiện tới hết ngày.
 * channel = 'app' kiểm tra *Seen; channel = 'mail' (cho A8 AWS) kiểm tra *Mailed.
 */
function dueTypes(rawSettings, now, channel = 'app') {
  const s = normalizeSettings(rawSettings);
  const weeklyField = channel === 'mail' ? 'weeklyMailed' : 'weeklySeen';
  const dailyField = channel === 'mail' ? 'dailyMailed' : 'dailySeen';

  const due = [];
  const weekly = lastWeekly(s, now);
  if (s.weeklyOn && toMin(now) - weekly < DAY && !(s[weeklyField] && toMin(s[weeklyField]) >= weekly)) {
    due.push('WEEKLY');
  }
  const daily = `${now.slice(0, 10)}T${s.dailyTime}`;
  if (s.dailyOn && now >= daily && !(s[dailyField] && s[dailyField] >= daily)) {
    due.push('DAILY');
  }
  return due;
}

/** Trả về danh sách lời nhắc đúng cấu trúc Frontend (public/js/nudges.js) đang đọc. */
function computeNudges({ settings, tasks = [], blocks = [], logs = [], now, channel = 'app' }) {
  const types = dueTypes(settings, now, channel);
  if (!types.length) return [];

  const today = now.slice(0, 10);
  const tomorrow = addDays(today, 1);
  const nowMin = toMin(now);
  const loggedIds = new Set(logs.map((l) => l.id));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  return types.map((type) => {
    if (type === 'WEEKLY') {
      const waiting = tasks.filter((t) => t.status === 'TODO').length;
      return { type, waiting };
    }
    const unmarked = blocks.filter((b) => {
      const task = taskById.get(b.taskId);
      return spanOf(b).end <= nowMin && !loggedIds.has(b.id) && task && task.status !== 'DONE';
    }).length;
    const tomorrowList = blocks
      .filter((b) => b.date === tomorrow && taskById.get(b.taskId)?.status !== 'DONE')
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((b) => ({ title: b.title, startTime: b.startTime }));
    return { type, unmarked, tomorrow: tomorrowList };
  });
}

module.exports = { DEFAULT_SETTINGS, normalizeSettings, restWindowsOf, dueTypes, computeNudges };
