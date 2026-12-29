// Nạp dữ liệu mẫu. `npm run seed` xóa dữ liệu của tài khoản demo và nạp lại từ đầu.
// Hạn chót trong file mẫu tính theo "còn mấy ngày" nên demo ngày nào cũng hợp lý.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { nowVN, addDays } = require('./core/time');
const data = require('../seed/sample-data.json');

const demoLogin = { email: data.user.email, password: data.user.password };

async function seed() {
  const { auth, db, storage } = require('./adapters');
  const user = await auth.login(demoLogin).then((x) => x.user, async () => (await auth.register(data.user)).user);
  for (const kind of ['slot', 'task', 'block', 'doc', 'log']) {
    const old = await db.list(user.id, kind);
    if (kind === 'doc') await Promise.all(old.map((d) => storage.remove(d.fileKey)));
    await db.remove(user.id, kind, ...old.map((x) => x.id));
  }
  const today = nowVN().slice(0, 10);
  const yesterday = addDays(today, -1);
  const own = (x) => ({ id: randomUUID(), userId: user.id, ...x });
  await db.put('slot', ...data.slots.map((s) => own({ ...s, isRecurring: true })));
  const tasks = data.tasks.map(({ deadlineInDays, time, ...t }) => own({ ...t, deadline: `${addDays(today, deadlineInDays)}T${time}`, status: 'TODO' }));
  await db.put('task', ...tasks);

  // Tạo sẵn 2 buổi học đã qua giờ từ hôm qua để tài khoản demo thấy ngay dải nhắc Đánh dấu kết quả (B3)
  if (tasks.length >= 6) {
    const t1 = tasks[1];
    const t2 = tasks[5];
    await db.put(
      'block',
      own({ taskId: t1.id, title: t1.title, priority: t1.priority, date: yesterday, startTime: '15:30', endTime: '17:00', isOverdue: false }),
      own({ taskId: t2.id, title: t2.title, priority: t2.priority, date: yesterday, startTime: '19:30', endTime: '21:00', isOverdue: false }),
    );
  }
  for (const { file, subject } of data.documents) {
    const body = fs.readFileSync(path.join(__dirname, '../seed', file));
    const id = randomUUID();
    const fileKey = `${user.id}-${id}${path.extname(file)}`;
    await storage.write(fileKey, body);
    await db.put('doc', { id, userId: user.id, subject, fileName: file, mimeType: 'text/markdown', size: body.length, fileKey, status: 'UPLOADED', createdAt: nowVN() });
  }
  return user;
}

async function seedIfEmpty() {
  const { auth, provider } = require('./adapters');
  if (provider !== 'local') return;
  await auth.login(demoLogin).catch(() => seed());
}

module.exports = { demoLogin, seed, seedIfEmpty };

if (require.main === module) seed().then((u) => console.log(`Đã nạp dữ liệu mẫu cho ${u.email}`));
