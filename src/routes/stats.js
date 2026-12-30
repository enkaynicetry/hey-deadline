const { Router } = require('express');
const { db } = require('../adapters');
const { fail } = require('../errors');
const v = require('./validate');
const { nowVN } = require('../core/time');
const { computeStats } = require('../core/stats');

const r = Router();

r.get('/', async (req, res) => {
  const weeks = req.query.weeks ? Number(req.query.weeks) : 4;
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) {
    throw fail(400, 'Số tuần thống kê phải từ 1 đến 12.');
  }
  const logs = await db.list(req.user.id, 'log');
  res.json(computeStats({ logs, now: nowVN(), weeks }));
});

/** Nút "Áp dụng" trong lời khuyên: tăng thời lượng các việc chưa xong của môn hay đoán thiếu giờ. */
r.post('/apply-subject-scale', async (req, res) => {
  const subject = v.text(req.body.subject, 'tên môn', 60);
  const ratio = Number(req.body.ratio);
  if (!Number.isFinite(ratio) || ratio < 1.1 || ratio > 3) {
    throw fail(400, 'Hệ số điều chỉnh phải từ 1.1 đến 3.');
  }

  const [tasks, blocks] = await Promise.all([db.list(req.user.id, 'task'), db.list(req.user.id, 'block')]);
  const targets = tasks.filter((t) => t.status !== 'DONE' && (t.subject || 'Khác') === subject);
  if (!targets.length) {
    return res.json({ updatedCount: 0, tasks: [] });
  }

  const updated = [];
  const removeBlockIds = [];
  for (const t of targets) {
    const nextMin = Math.min(240, Math.max(30, Math.ceil((t.durationMin * ratio) / 15) * 15));
    if (nextMin === t.durationMin) continue;
    updated.push({ ...t, durationMin: nextMin, status: 'TODO' });
    for (const b of blocks) {
      if (b.taskId === t.id) removeBlockIds.push(b.id);
    }
  }

  if (removeBlockIds.length) await db.remove(req.user.id, 'block', ...removeBlockIds);
  if (updated.length) await db.put('task', ...updated);

  res.json({ updatedCount: updated.length, tasks: updated });
});

module.exports = r;