// Lưu file trên ổ đĩa, giả lập S3 presigned URL bằng link có chữ ký và thời hạn.
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const { file, sign, verify } = require('./files');

const MINUTES = 5;
const where = (key) => file(path.join('uploads', key.replace(/[^\w.-]/g, '_')));

function signedUrl(op, key, extra = {}) {
  const q = { key, exp: String(Date.now() + MINUTES * 60000), ...extra };
  return `/local-storage?${new URLSearchParams({ ...q, sig: sign([op, q.key, q.exp, q.type || '', q.name || ''].join('\n')) })}`;
}
function check(op, q) {
  return Number(q.exp) > Date.now() && verify([op, q.key, q.exp, q.type || '', q.name || ''].join('\n'), q.sig || '');
}

const router = express.Router();
router.put('/local-storage', express.raw({ type: () => true, limit: '16mb' }), async (req, res) => {
  if (!check('put', req.query)) return res.status(403).json({ error: 'Link tải lên đã hết hạn. Hãy thử lại.' });
  await fs.mkdir(path.dirname(where('x')), { recursive: true });
  await fs.writeFile(where(req.query.key), Buffer.isBuffer(req.body) ? req.body : '');
  res.status(200).end();
});
router.get('/local-storage', async (req, res) => {
  if (!check('get', req.query)) return res.status(403).send('Link đã hết hạn.');
  res.set({
    'Content-Type': req.query.type,
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(req.query.name)}`,
  });
  res.send(await fs.readFile(where(req.query.key)));
});

module.exports = {
  router, // chỉ bản local cần: S3 tự nhận PUT/GET
  uploadUrl: async (key) => signedUrl('put', key),
  downloadUrl: async (key, { name, type }) => signedUrl('get', key, { name, type: type.startsWith('text/') ? 'text/plain; charset=utf-8' : type }),
  exists: (key) => fs.access(where(key)).then(() => true, () => false),
  read: (key) => fs.readFile(where(key)),
  write: async (key, data) => {
    await fs.mkdir(path.dirname(where('x')), { recursive: true });
    await fs.writeFile(where(key), data);
  },
  remove: (key) => fs.rm(where(key), { force: true }),
};
