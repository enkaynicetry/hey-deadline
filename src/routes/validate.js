const { fail } = require('../errors');

const text = (v, label, max = 120) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw fail(400, `Bạn chưa nhập ${label}.`);
  if (s.length > max) throw fail(400, `Phần ${label} dài quá ${max} ký tự.`);
  return s;
};
const oneOf = (v, list, label) => {
  if (!list.includes(v)) throw fail(400, `Giá trị ${label} không hợp lệ.`);
  return v;
};
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const date = (v, label = 'ngày') => {
  if (!isDate(v)) throw fail(400, `Phần ${label} chưa đúng.`);
  return v;
};
const range = (start, end) => {
  if (!isTime(start) || !isTime(end)) throw fail(400, 'Giờ bắt đầu hoặc kết thúc chưa đúng.');
  if (start >= end) throw fail(400, 'Giờ kết thúc phải sau giờ bắt đầu.');
  return { startTime: start, endTime: end };
};
const deadline = (v) => {
  if (typeof v !== 'string' || !isDate(v.slice(0, 10)) || v[10] !== 'T' || !isTime(v.slice(11))) throw fail(400, 'Hạn chót chưa đúng.');
  return v;
};
const duration = (v) => {
  if (!Number.isInteger(v) || v < 30 || v > 240 || v % 15) throw fail(400, 'Thời lượng phải từ 30 phút đến 4 giờ.');
  return v;
};

module.exports = { text, oneOf, date, range, deadline, duration };
