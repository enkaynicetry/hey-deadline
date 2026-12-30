// Express app. server.js chạy nó ở local; khi lên AWS, Lambda sẽ bọc lại chính app này.
const path = require('node:path');
const express = require('express');
const { provider, storage } = require('./adapters');
const gemini = require('./core/gemini');
const { demoLogin } = require('./seed');
const { router: authRoutes, requireUser } = require('./routes/auth');

const app = express();
app.disable('x-powered-by');
if (storage.router) app.use(storage.router);
app.use('/api/slots/parse-timetable', express.json({ limit: '6mb' }));
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  req.body ??= {};
  next();
});

app.get('/api/config', (req, res) => res.json({ provider, ai: gemini.mode(), demo: provider === 'local' ? demoLogin : null }));
app.use('/api/auth', authRoutes);
app.use('/api/documents', requireUser, require('./routes/documents'));
app.use('/api/reminders', requireUser, require('./routes/reminders'));
app.use('/api/checkin', requireUser, require('./routes/checkin'));
app.use('/api/stats', requireUser, require('./routes/stats'));
app.use('/api', requireUser, require('./routes/settings'));
app.use('/api', requireUser, require('./routes/planner'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Không có API này.' }));
app.use(express.static(path.join(__dirname, '../public')));

app.use((err, req, res, next) => {
  if (!err.expose) console.error(err);
  const known = err.expose && err.status;
  const message = err.type ? 'Dữ liệu gửi lên không hợp lệ.' : err.message;
  res.status(known || 500).json({ error: known ? message : 'Máy chủ gặp lỗi. Hãy thử lại.' });
});

module.exports = app;
