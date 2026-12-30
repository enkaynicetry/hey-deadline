const { Router } = require('express');
const { db } = require('../adapters');
const { fail } = require('../errors');
const v = require('./validate');
const { nowVN } = require('../core/time');
const { normalizeSettings, computeNudges } = require('../core/nudges');

const r = Router();
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function checkTime(val, label) {
  if (typeof val !== 'string' || !TIME_RE.test(val)) throw fail(400, `Giờ ${label} chưa đúng định dạng HH:MM.`);
  return val;
}

async function getSettings(userId) {
  return normalizeSettings(await db.get(userId, 'settings', 'default'));
}

r.get('/settings', async (req, res) => {
  res.json(await getSettings(req.user.id));
});

r.put('/settings', async (req, res) => {
  const b = req.body;
  const old = await getSettings(req.user.id);
  const next = { ...old, id: 'default', userId: req.user.id };

  if ('weeklyOn' in b) {
    if (typeof b.weeklyOn !== 'boolean') throw fail(400, 'Cài đặt bật/tắt nhắc tuần chưa đúng.');
    next.weeklyOn = b.weeklyOn;
  }
  if ('weeklyDay' in b) {
    if (!Number.isInteger(b.weeklyDay) || b.weeklyDay < 1 || b.weeklyDay > 7) throw fail(400, 'Thứ nhắc hằng tuần phải từ Thứ 2 (1) đến Chủ nhật (7).');
    next.weeklyDay = b.weeklyDay;
  }
  if ('weeklyTime' in b) next.weeklyTime = checkTime(b.weeklyTime, 'nhắc hằng tuần');

  if ('dailyOn' in b) {
    if (typeof b.dailyOn !== 'boolean') throw fail(400, 'Cài đặt bật/tắt nhắc mỗi tối chưa đúng.');
    next.dailyOn = b.dailyOn;
  }
  if ('dailyTime' in b) next.dailyTime = checkTime(b.dailyTime, 'nhắc mỗi tối');

  await db.put('settings', next);
  res.json(next);
});

r.get('/nudges', async (req, res) => {
  const userId = req.user.id;
  const [settings, tasks, blocks, logs] = await Promise.all([
    getSettings(userId),
    db.list(userId, 'task'),
    db.list(userId, 'block'),
    db.list(userId, 'log'),
  ]);
  res.json(computeNudges({ settings, tasks, blocks, logs, now: nowVN() }));
});

r.post('/nudges/:type/seen', async (req, res) => {
  const type = v.oneOf(String(req.params.type || '').toUpperCase(), ['WEEKLY', 'DAILY'], 'loại lời nhắc');
  const today = nowVN().slice(0, 10);
  const old = await getSettings(req.user.id);
  const next = {
    ...old,
    id: 'default',
    userId: req.user.id,
    ...(type === 'WEEKLY' ? { weeklySeen: today } : { dailySeen: today }),
  };
  await db.put('settings', next);
  res.json({ ok: true, type, seenKey: today });
});

module.exports = r;