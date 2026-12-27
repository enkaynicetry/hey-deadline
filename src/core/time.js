// Mọi ngày giờ trong hệ thống là giờ Việt Nam, dạng chuỗi "YYYY-MM-DDTHH:MM".
// Việt Nam không đổi giờ theo mùa nên có thể tính toán như UTC mà không sai lệch.
const MIN = 60000;

/** Giờ hiện tại ở Việt Nam. Đúng cả khi server chạy giờ UTC (Lambda). */
const nowVN = () => new Date(Date.now() + 7 * 60 * MIN).toISOString().slice(0, 16);

/** "2027-01-05T14:00" -> số phút tính từ 1970 */
const toMin = (s) => Date.parse(s + ':00Z') / MIN;
const fromMin = (m) => new Date(m * MIN).toISOString().slice(0, 16);

const addDays = (date, n) => fromMin(toMin(date + 'T00:00') + n * 1440).slice(0, 10);

/** 1 = Thứ 2 ... 7 = Chủ nhật */
const dayOfWeek = (date) => new Date(date + 'T00:00:00Z').getUTCDay() || 7;

const mondayOf = (date) => addDays(date, 1 - dayOfWeek(date));

module.exports = { nowVN, toMin, fromMin, addDays, dayOfWeek, mondayOf };
