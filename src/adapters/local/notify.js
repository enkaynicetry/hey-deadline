// Email giả: ghi vào .data/mail.json. Trên AWS sẽ thay bằng SNS.
const { readJson, writeJson } = require('./files');

module.exports = {
  async send({ to, subject, text }) {
    writeJson('mail.json', [...readJson('mail.json', []), { at: new Date().toISOString(), to, subject, text }].slice(-50));
    console.log(`[mail] "${subject}" (đã ghi vào .data/mail.json, chưa gửi thật)`);
    return { delivered: false, channel: 'log' };
  },
};
