const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hey-deadline-')); // không đụng dữ liệu thật
const app = require('../src/app');
const { seed, demoLogin } = require('../src/seed');
const { db } = require('../src/adapters');
const { nowVN, addDays } = require('../src/core/time');
let base, server, token;

const call = async (method, url, body, auth = token) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: `Bearer ${auth}` }) }, body: body && JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};

test.before(async () => {
  await seed();
  await new Promise((ok) => (server = app.listen(0, '127.0.0.1', ok)));
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await call('POST', '/api/auth/login', demoLogin, null)).body.token;
});
test.after(() => {
  server.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
});

test('không có token hoặc token bị sửa thì 401', async () => {
  assert.equal((await call('GET', '/api/tasks', null, null)).status, 401);
  assert.equal((await call('GET', '/api/tasks', null, token.slice(0, -3) + 'abc')).status, 401);
  assert.equal((await call('GET', '/api/tasks', null, 'x.y.z')).status, 401);
});

test('xếp lịch rồi thêm lịch đột xuất: xem trước không lưu, đồng ý mới lưu', async () => {
  const auto = await call('POST', '/api/schedule/auto');
  assert.equal(auto.body.blocks.length, 8);
  const b = auto.body.blocks.at(-1);
  const urgent = { title: 'Họp nhóm', date: b.date, startTime: b.startTime, endTime: b.endTime };
  const count = async () => (await call('GET', '/api/slots')).body.length;
  const before = await count();
  const pre = await call('POST', '/api/schedule/urgent', { ...urgent, preview: true });
  assert.equal(pre.body.changes.length, 1);
  assert.equal(await count(), before);
  const real = await call('POST', '/api/schedule/urgent', urgent);
  assert.equal(real.status, 201);
  assert.deepEqual(real.body.changes, pre.body.changes);
  assert.equal(await count(), before + 1);
});

test('dữ liệu sai thì trả 400 kèm câu giải thích', async () => {
  const bad = await call('POST', '/api/tasks', { title: '' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /tên việc/);
  assert.equal((await call('POST', '/api/slots', { title: 'x', category: 'STUDY', dayOfWeek: 1, startTime: '11:00', endTime: '10:00' })).status, 400);
  assert.equal((await call('POST', '/api/slots', { title: 'x', category: 'STUDY', dayOfWeek: 1, startTime: '13:00', endTime: '14:00' })).status, 409);
});

test('đổi thời lượng thì gỡ giờ cũ, đánh dấu xong thì giữ trạng thái', async () => {
  const t = (await call('GET', '/api/tasks')).body.find((x) => x.status === 'SCHEDULED');
  assert.equal((await call('PATCH', `/api/tasks/${t.id}`, { durationMin: t.durationMin === 60 ? 90 : 60 })).body.status, 'TODO');
  assert.equal((await call('PATCH', `/api/tasks/${t.id}`, { status: 'DONE' })).body.status, 'DONE');
});

test('upload qua link có chữ ký, phân tích, tải về', async () => {
  const content = 'Ghi chú tiếng Việt';
  const up = (await call('POST', '/api/documents/upload-url', { fileName: 'ghi chú.txt', subject: 'Cloud', size: 20 })).body;
  assert.equal((await call('POST', `/api/documents/${up.id}/confirm`)).status, 409);
  assert.equal((await fetch(base + up.uploadUrl.replace(/sig=.*/, 'sig=sai'), { method: 'PUT', body: content })).status, 403);
  assert.equal((await fetch(base + up.uploadUrl, { method: 'PUT', body: content, headers: up.headers })).status, 200);
  assert.equal((await call('POST', `/api/documents/${up.id}/confirm`)).body.status, 'UPLOADED');
  const an = (await call('POST', `/api/documents/${up.id}/analyze`)).body;
  assert.equal(an.aiQuiz.length, 5);
  assert.equal(an.aiSource, 'sample');
  const { url } = (await call('GET', `/api/documents/${up.id}/download-url`)).body;
  assert.equal(await (await fetch(base + url)).text(), content);
  assert.equal((await call('POST', '/api/documents/upload-url', { fileName: 'a.exe', subject: 'x', size: 5 })).status, 400);
});

test('người khác không thấy dữ liệu của mình', async () => {
  const u = { email: 'khac@hey-deadline.test', password: 'mat-khau-thu', name: 'Khác' };
  await call('POST', '/api/auth/register', u, null);
  const other = (await call('POST', '/api/auth/login', u, null)).body.token;
  assert.deepEqual((await call('GET', '/api/tasks', null, other)).body, []);
  const mine = (await call('GET', '/api/documents')).body[0];
  assert.equal((await call('GET', `/api/documents/${mine.id}/download-url`, null, other)).status, 404);
});

test('email nhắc lịch', async () => {
  const up = (await call('GET', '/api/reminders/upcoming')).body;
  assert.ok(up.items.length > 0);
  assert.equal((await call('POST', '/api/reminders/send-now')).body.channel, 'log');
});

test('xếp lại lịch không làm mất lịch sử: block đã qua giờ ghi UNKNOWN', async () => {
  const me = (await call('GET', '/api/auth/me')).body;
  const t = (await call('GET', '/api/tasks')).body.find((x) => x.status !== 'DONE');
  const yesterday = addDays(nowVN().slice(0, 10), -1);
  const pastBlock = {
    id: 'block-qua-khu-1',
    userId: me.id,
    taskId: t.id,
    title: t.title,
    priority: t.priority,
    date: yesterday,
    startTime: '09:00',
    endTime: '10:00',
    isOverdue: false,
  };
  await db.put('block', pastBlock);

  const res = await call('POST', '/api/schedule/auto');
  assert.equal(res.status, 200);

  const logs = await db.list(me.id, 'log');
  const saved = logs.find((l) => l.id === pastBlock.id);
  assert.ok(saved, 'phải tạo log cho block đã qua giờ');
  assert.equal(saved.result, 'UNKNOWN');
  assert.equal(saved.plannedMin, 60);
});

test('đánh dấu kết quả (checkin): DONE, PARTIAL, MISSED và chặn đánh dấu lại', async () => {
  const me = (await call('GET', '/api/auth/me')).body;
  const yesterday = addDays(nowVN().slice(0, 10), -1);
  const deadline = `${addDays(nowVN().slice(0, 10), 4)}T22:00`;

  const mkTask = async (title, durationMin = 60) =>
    (await call('POST', '/api/tasks', { title, subject: 'Cloud Computing', durationMin, priority: 'MEDIUM', deadline, important: false })).body;
  const mkPastBlock = async (id, t, startTime, endTime) => {
    const b = { id, userId: me.id, taskId: t.id, title: t.title, priority: t.priority, date: yesterday, startTime, endTime, isOverdue: false };
    await db.put('block', b);
    return b;
  };

  const tDone = await mkTask('Việc xong', 60);
  const tPartial = await mkTask('Việc làm dở', 90);
  const tMissed = await mkTask('Việc chưa làm', 60);
  await mkPastBlock('ck-done', tDone, '08:00', '09:00');
  await mkPastBlock('ck-partial', tPartial, '10:00', '11:30');
  await mkPastBlock('ck-missed', tMissed, '14:00', '15:00');

  // GET /api/checkin phải thấy cả 3 block
  const list = (await call('GET', '/api/checkin')).body;
  assert.ok(['ck-done', 'ck-partial', 'ck-missed'].every((id) => list.some((b) => b.id === id)));

  // 1. DONE với actualMin = 75 -> finishedAt = 09:00 + (75 - 60) = 09:15
  const r1 = await call('POST', '/api/checkin', { blockId: 'ck-done', result: 'DONE', actualMin: 75 });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.task.status, 'DONE');
  assert.equal(r1.body.log.finishedAt, `${yesterday}T09:15`);
  assert.equal(r1.body.block, null);

  // Đánh dấu lại cùng block -> 409
  assert.equal((await call('POST', '/api/checkin', { blockId: 'ck-done', result: 'DONE' })).status, 409);

  // 2. PARTIAL còn 45 phút -> đổi durationMin = 45 và xếp block mới
  const r2 = await call('POST', '/api/checkin', { blockId: 'ck-partial', result: 'PARTIAL', remainingMin: 45 });
  assert.equal(r2.status, 201);
  assert.equal(r2.body.task.durationMin, 45);
  assert.equal(r2.body.log.remainingMin, 45);
  assert.ok(r2.body.block && r2.body.block.id !== 'ck-partial');

  // 3. MISSED lý do URGENT -> giữ nguyên 60 phút và xếp block mới
  const r3 = await call('POST', '/api/checkin', { blockId: 'ck-missed', result: 'MISSED', reason: 'URGENT' });
  assert.equal(r3.status, 201);
  assert.equal(r3.body.task.durationMin, 60);
  assert.equal(r3.body.log.reason, 'URGENT');
  assert.ok(r3.body.block && r3.body.block.id !== 'ck-missed');
});

test('tài liệu mở rộng: tạo bộ trắc nghiệm mới, chat hỏi đáp và xóa lịch sử chat', async () => {
  const doc = (await call('GET', '/api/documents')).body[0];
  assert.ok(doc);

  const quizRes = await call('POST', `/api/documents/${doc.id}/quiz`);
  assert.equal(quizRes.status, 200);
  assert.equal(quizRes.body.aiQuiz.length, 5);

  assert.equal((await call('POST', `/api/documents/${doc.id}/chat`, { question: '' })).status, 400);
  const chatRes = await call('POST', `/api/documents/${doc.id}/chat`, { question: 'Hypervisor loại 1 khác loại 2 ở điểm nào?' });
  assert.equal(chatRes.status, 200);
  assert.ok(chatRes.body.answer.length > 0);
  assert.equal(chatRes.body.chat.length, 2);
  assert.equal(chatRes.body.chat[0].role, 'user');
  assert.equal(chatRes.body.chat[1].role, 'assistant');

  assert.equal((await call('DELETE', `/api/documents/${doc.id}/chat`)).status, 204);
  const refreshed = (await call('GET', '/api/documents')).body.find((d) => d.id === doc.id);
  assert.deepEqual(refreshed.aiChat, []);
});

test('nhập nhiều buổi học (bulk): lưu buổi hợp lệ và bỏ qua buổi trùng giờ', async () => {
  const res = await call('POST', '/api/slots/bulk', {
    slots: [
      { title: 'Môn trùng giờ', category: 'STUDY', dayOfWeek: 1, startTime: '13:00', endTime: '14:00' },
      { title: 'Kỹ thuật phần mềm', category: 'STUDY', dayOfWeek: 5, startTime: '16:15', endTime: '17:30' },
    ],
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.added.length, 1);
  assert.equal(res.body.skipped.length, 1);
});

test('chia nhỏ việc dài (POST /api/tasks/split) tạo chuỗi buổi cùng splitGroup', async () => {
  const deadline = `${addDays(nowVN().slice(0, 10), 6)}T22:00`;
  const res = await call('POST', '/api/tasks/split', {
    title: 'Ôn thi giữa kỳ Cloud',
    subject: 'Cloud Computing',
    totalMin: 360,
    sessionMin: 90,
    priority: 'HIGH',
    deadline,
    important: true,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.tasks.length, 4);
  assert.ok(res.body.splitGroup);
  assert.ok(res.body.tasks.every((t) => t.durationMin === 90 && t.splitGroup === res.body.splitGroup));
  assert.equal(res.body.tasks[0].title, 'Ôn thi giữa kỳ Cloud (Buổi 1/4)');
});

test('API thống kê (/api/stats), cài đặt (/api/settings) và lời nhắc (/api/nudges)', async () => {
  const st = await call('GET', '/api/stats?weeks=4');
  assert.equal(st.status, 200);
  assert.ok(st.body.total >= 28);
  assert.equal(st.body.byWeek.length, 4);
  assert.equal(st.body.byDaypart.length, 3);
  assert.ok(st.body.advice.length >= 1 && st.body.advice.length <= 3);

  const cur = await call('GET', '/api/settings');
  assert.equal(cur.status, 200);
  assert.equal(cur.body.weeklyDay, 7);
  assert.equal(cur.body.lunchStart, '11:45');

  const upd = await call('PUT', '/api/settings', { weeklyOn: true, weeklyDay: 7, weeklyTime: '19:30', dailyOn: true, dailyTime: '00:00' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.weeklyTime, '19:30');

  const nudges = await call('GET', '/api/nudges');
  assert.equal(nudges.status, 200);
  assert.ok(nudges.body.some((n) => n.type === 'DAILY'));

  const seen = await call('POST', '/api/nudges/DAILY/seen');
  assert.equal(seen.status, 204);
  const after = await call('GET', '/api/nudges');
  assert.ok(!after.body.some((n) => n.type === 'DAILY'));
});