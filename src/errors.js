/** Lỗi có mã HTTP và câu tiếng Việt cho người dùng đọc. */
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
module.exports = { fail };
