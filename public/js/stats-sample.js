// Dữ liệu giả cho màn hình Thống kê, chỉ dùng khi backend chưa có GET /api/stats?weeks=4.
// Các con số được tính từ nhật ký mẫu trong seed/sample-data.json (test/seed.test.js kiểm tra khớp nhau).
// Đây cũng là cấu trúc API cần trả về:
//   total       số lần đã đánh dấu (DONE + PARTIAL + MISSED, không tính UNKNOWN)
//   sampleCount số lần trong đó là dữ liệu mẫu (log.isSample), để giao diện ghi chú
//   doneRate, onTimeRate, rate   từ 0 đến 1, hoặc null khi chưa có lần nào
//   avgLateMin  số phút trễ trung bình của các lần trễ hạn, null nếu không trễ lần nào
//   byWeek      đúng `weeks` tuần từ cũ tới mới, tuần cuối là tuần này; from là ngày Thứ 2
//   bySubject   chỉ lấy lần DONE có actualMin; ratio = actualMin / plannedMin; xếp ratio giảm dần
//   byDaypart   theo startTime: MORNING trước 12:00, AFTERNOON 12:00–17:59, EVENING từ 18:00
//   reasons     lý do của PARTIAL và MISSED, xếp count giảm dần, bằng nhau thì theo tên
//   advice      tối đa 3; type SUBJECT_RATIO kèm subject và ratio để giao diện hiện nút Áp dụng

/** weeks: ngày Thứ 2 của 4 tuần, từ cũ tới mới. */
export const sampleStats = (weeks) => ({
  total: 28,
  sampleCount: 28,
  doneRate: 16 / 28,
  onTimeRate: 13 / 16,
  avgLateMin: 35,
  byWeek: [
    { from: weeks[0], done: 4, partial: 2, missed: 2 },
    { from: weeks[1], done: 5, partial: 1, missed: 4 },
    { from: weeks[2], done: 7, partial: 2, missed: 1 },
    { from: weeks[3], done: 0, partial: 0, missed: 0 },
  ],
  bySubject: [
    { subject: 'Cơ sở dữ liệu', count: 5, plannedMin: 450, actualMin: 630, ratio: 630 / 450 },
    { subject: 'Lập trình Windows', count: 3, plannedMin: 300, actualMin: 330, ratio: 330 / 300 },
    { subject: 'Cloud Computing', count: 4, plannedMin: 360, actualMin: 365, ratio: 365 / 360 },
    { subject: 'Mạng máy tính', count: 2, plannedMin: 150, actualMin: 140, ratio: 140 / 150 },
    { subject: 'Tiếng Anh 3', count: 2, plannedMin: 90, actualMin: 80, ratio: 80 / 90 },
  ],
  byDaypart: [
    { part: 'MORNING', total: 7, done: 6, rate: 6 / 7 },
    { part: 'AFTERNOON', total: 10, done: 6, rate: 6 / 10 },
    { part: 'EVENING', total: 11, done: 4, rate: 4 / 11 },
  ],
  reasons: [
    { reason: 'URGENT', count: 5 },
    { reason: 'TIRED', count: 3 },
    { reason: 'UNDERESTIMATED', count: 3 },
    { reason: 'FORGOT', count: 1 },
  ],
  advice: [
    { type: 'SUBJECT_RATIO', subject: 'Cơ sở dữ liệu', ratio: 630 / 450, text: 'Bài Cơ sở dữ liệu thường lâu gấp 1,4 lần dự kiến.' },
    { type: 'DAYPART', text: 'Buổi sáng bạn hoàn thành 86%, buổi tối 36%. Nên để việc khó vào buổi sáng.' },
    { type: 'REASON', reason: 'URGENT', text: 'Việc đột xuất là lý do hay gặp nhất. Nên chừa trống một buổi mỗi tuần.' },
  ],
});
