// Đọc ghi file trong thư mục .data/ (không commit lên Git)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA = process.env.DATA_DIR || path.join(__dirname, '../../../.data');
const file = (name) => path.join(DATA, name);

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
}

function writeJson(name, value) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = file(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); // ghi file tạm rồi đổi tên để không hỏng dữ liệu
  fs.renameSync(tmp, file(name));
}

/** Khóa ký token và link, tự sinh ở lần chạy đầu. */
function secret() {
  let s = readJson('secret.json', null);
  if (!s) writeJson('secret.json', (s = { key: crypto.randomBytes(32).toString('hex') }));
  return s.key;
}
const sign = (text) => crypto.createHmac('sha256', secret()).update(text).digest('base64url');
function verify(text, sig) {
  const a = Buffer.from(sign(text));
  const b = Buffer.from(String(sig));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { DATA, file, readJson, writeJson, sign, verify };
