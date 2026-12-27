// Đăng nhập local. Trên AWS sẽ thay bằng Cognito.
const crypto = require('node:crypto');
const { readJson, writeJson, sign, verify } = require('./files');
const { fail } = require('../../errors');

const HOURS = 12;
const hash = (password, salt) => crypto.scryptSync(password, salt, 32).toString('hex');
const users = () => readJson('users.json', []);
const pub = ({ id, email, name }) => ({ id, email, name });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

module.exports = {
  async register({ email, password, name }) {
    const all = users();
    if (all.some((u) => u.email === email)) throw fail(409, 'Email này đã có tài khoản. Hãy đăng nhập.');
    const salt = crypto.randomBytes(16).toString('hex');
    const user = { id: crypto.randomUUID(), email, name, salt, hash: hash(password, salt) };
    writeJson('users.json', [...all, user]);
    return { user: pub(user), needsConfirm: false }; // Cognito sẽ trả needsConfirm: true
  },
  async confirm() {
    return { ok: true };
  },
  async login({ email, password }) {
    const u = users().find((x) => x.email === email);
    if (!u || !crypto.timingSafeEqual(Buffer.from(hash(password, u.salt)), Buffer.from(u.hash))) throw fail(401, 'Email hoặc mật khẩu chưa đúng.');
    const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, exp: Math.floor(Date.now() / 1000) + HOURS * 3600 })}`;
    return { token: `${body}.${sign(body)}`, user: pub(u) };
  },
  /** Token hợp lệ thì trả user, không thì trả null. */
  async verifyToken(token) {
    const [h, p, s] = String(token).split('.');
    if (!s || !verify(`${h}.${p}`, s)) return null;
    const { sub, exp } = JSON.parse(Buffer.from(p, 'base64url'));
    const u = exp * 1000 > Date.now() && users().find((x) => x.id === sub);
    return u ? pub(u) : null;
  },
};
