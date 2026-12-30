// Cài đặt giờ nhắc và tính lời nhắc lập lịch (dùng chung cho cả trong app và Lambda cron A8).
const { dayOfWeek, addDays } = require('./time');

const DEFAULT_SETTINGS = {
  weeklyOn: true,
  weeklyDay: 7, // 1 = Thứ 2 .. 7 = Chủ nhật
  weeklyTime: '20:00',
  dailyOn: true,
  dailyTime: '21:00',
  weeklySeen: null,
  dailySeen: null,
  weeklyMailed: null,
  dailyMailed: null,
};

function normalizeSettings(raw) {
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
}

/**
 * Trả về danh sách lời nhắc đang tới giờ (WEEKLY, DAILY) mà chưa xem/chưa gửi trong kỳ này.
 * channel = 'app' kiểm tra *Seen; channel = 'mail' (cho A8 AWS) kiểm tra *Mailed.
 */
function computeNudges({ settings, tasks = [], blocks = [], logs = [], now, channel = 'app' }) {
  const s = normalizeSettings(settings);
  const today = now.slice(0, 10);
  const nowTime = now.slice(11);
  const tomorrow = addDays(today, 1);
  const dow = dayOfWeek(today);

  const weeklyField = channel === 'mail' ? 'weeklyMailed' : 'weeklySeen';
  const dailyField = channel === 'mail' ? 'dailyMailed' : 'dailySeen';
  const list = [];

  // 1. Lời nhắc hằng tuần (VD: Chủ nhật 20:00)
  if (s.weeklyOn && dow === s.weeklyDay && nowTime >= s.weeklyTime && s[weeklyField] !== today) {
    const unscheduled = tasks.filter((t) => t.status === 'TODO').length;
    list.push({
      type: 'WEEKLY',
      periodKey: today,
      title: 'Dành 5 phút lập lịch tuần tới',
      text: unscheduled > 0
        ? `Bạn còn ${unscheduled} việc chưa có giờ làm. Bấm để mở lịch tuần sau và xếp lịch.`
        : 'Kiểm tra lại lịch học và công việc tuần tới để chủ động hơn.',
      action: 'next-week',
      count: unscheduled,
    });
  }

  // 2. Lời nhắc mỗi tối (VD: 21:00)
  if (s.dailyOn && nowTime >= s.dailyTime && s[dailyField] !== today) {
    const loggedIds = new Set(logs.map((l) => l.id));
    const doneTaskIds = new Set(tasks.filter((t) => t.status === 'DONE').map((t) => t.id));
    const uncheckedToday = blocks.filter(
      (b) => b.date === today && b.endTime <= nowTime && !loggedIds.has(b.id) && !doneTaskIds.has(b.taskId),
    ).length;
    const tomorrowBlocks = blocks
      .filter((b) => b.date === tomorrow && !doneTaskIds.has(b.taskId))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    list.push({
      type: 'DAILY',
      periodKey: today,
      title: uncheckedToday > 0 ? `Hôm nay còn ${uncheckedToday} việc chưa đánh dấu` : 'Tổng kết cuối ngày',
      text: tomorrowBlocks.length > 0
        ? `Ngày mai bạn có ${tomorrowBlocks.length} việc đã xếp lịch (đầu tiên lúc ${tomorrowBlocks[0].startTime}).`
        : 'Ngày mai chưa có việc nào được xếp lịch.',
      action: uncheckedToday > 0 ? 'checkin' : 'tomorrow',
      count: uncheckedToday,
      tomorrowCount: tomorrowBlocks.length,
    });
  }

  return list;
}

module.exports = { DEFAULT_SETTINGS, normalizeSettings, computeNudges };