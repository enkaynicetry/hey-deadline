const { Router } = require('express');
const { auth } = require('../adapters');
const { fail } = require('../errors');
const { text } = require('./validate');

const r = Router();
const email = (v) => {
  const s = text(v, 'email').toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(s)) throw fail(400, 'Email chưa đúng định dạng.');
  return s;
};
const password = (v) => {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw fail(400, 'Mật khẩu cần ít nhất 8 ký tự.');
  return v;
};

r.post('/register', async (req, res) => {
  res.status(201).json(await auth.register({ email: email(req.body.email), password: password(req.body.password), name: text(req.body.name, 'tên', 60) }));
});
r.post('/confirm', async (req, res) => res.json(await auth.confirm({ email: email(req.body.email), code: text(req.body.code, 'mã xác nhận', 10) })));
r.post('/login', async (req, res) => res.json(await auth.login({ email: email(req.body.email), password: String(req.body.password ?? '') })));

/** Chặn mọi request không có token hợp lệ. */
async function requireUser(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  req.user = token ? await auth.verifyToken(token).catch(() => null) : null;
  if (!req.user) throw fail(401, 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.');
  next();
}
r.get('/me', requireUser, (req, res) => res.json(req.user));

module.exports = { router: r, requireUser };
