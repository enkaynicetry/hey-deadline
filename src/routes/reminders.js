const { Router } = require('express');
const { db, notify } = require('../adapters');
const { fail } = require('../errors');
const { nowVN } = require('../core/time');
const { upcoming, composeEmail } = require('../core/reminders');

const r = Router();

async function build(user) {
  const [tasks, blocks] = await Promise.all([db.list(user.id, 'task'), db.list(user.id, 'block')]);
  const items = upcoming({ tasks, blocks, now: nowVN() });
  return { items, email: items.length ? { to: user.email, ...composeEmail({ user, items }) } : null };
}

r.get('/upcoming', async (req, res) => res.json(await build(req.user)));
r.post('/send-now', async (req, res) => {
  const { items, email } = await build(req.user);
  if (!email) throw fail(400, 'Hiện không có việc nào cần nhắc.');
  res.json({ count: items.length, ...(await notify.send(email)) });
});

module.exports = r;
