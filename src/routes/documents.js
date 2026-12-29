const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { db, storage } = require('../adapters');
const { fail } = require('../errors');
const { text } = require('./validate');
const { nowVN } = require('../core/time');
const gemini = require('../core/gemini');

const r = Router();
const TYPES = { '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const MAX = 15 * 1024 * 1024;

async function find(req) {
  const doc = await db.get(req.user.id, 'doc', req.params.id);
  if (!doc) throw fail(404, 'Tài liệu này không còn tồn tại.');
  return doc;
}

r.get('/', async (req, res) => {
  const docs = await db.list(req.user.id, 'doc');
  res.json(docs.filter((d) => d.status !== 'PENDING').sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
});

r.post('/upload-url', async (req, res) => {
  const fileName = path.basename(text(req.body.fileName, 'tên file', 200));
  const ext = path.extname(fileName).toLowerCase();
  if (!TYPES[ext]) throw fail(400, 'Chỉ nhận file PDF, TXT, MD, PNG hoặc JPG.');
  if (!(req.body.size > 0)) throw fail(400, 'File này trống.');
  if (req.body.size > MAX) throw fail(400, 'File lớn hơn 15 MB. Hãy chọn file nhỏ hơn.');
  const id = randomUUID();
  const doc = { id, userId: req.user.id, subject: text(req.body.subject, 'môn học', 60), fileName, mimeType: TYPES[ext], size: req.body.size, fileKey: `${req.user.id}-${id}${ext}`, status: 'PENDING', createdAt: nowVN() };
  await db.put('doc', doc);
  res.status(201).json({ id, uploadUrl: await storage.uploadUrl(doc.fileKey, { type: doc.mimeType }), headers: { 'Content-Type': doc.mimeType } });
});

r.post('/:id/confirm', async (req, res) => {
  const doc = await find(req);
  if (!(await storage.exists(doc.fileKey))) throw fail(409, 'File chưa tải lên xong. Hãy thử lại.');
  const done = doc.status === 'PENDING' ? { ...doc, status: 'UPLOADED' } : doc;
  await db.put('doc', done);
  res.json(done);
});

r.get('/:id/download-url', async (req, res) => {
  const doc = await find(req);
  res.json({ url: await storage.downloadUrl(doc.fileKey, { name: doc.fileName, type: doc.mimeType }) });
});

r.post('/:id/analyze', async (req, res) => {
  const doc = await find(req);
  if (doc.status === 'PENDING') throw fail(409, 'File chưa tải lên xong.');
  const out = await gemini.analyzeDocument({ doc, now: nowVN(), readFile: () => storage.read(doc.fileKey) });
  const done = { ...doc, status: 'ANALYZED', aiSource: out.source, aiSummary: out.summary, aiQuiz: out.quiz, aiExtractedTasks: out.tasks };
  await db.put('doc', done);
  res.json(done);
});

r.post('/:id/quiz', async (req, res) => {
  const doc = await find(req);
  if (doc.status === 'PENDING') throw fail(409, 'File chưa tải lên xong.');
  const previousQuestions = (doc.aiQuiz || []).map((q) => q.question);
  const out = await gemini.generateMoreQuiz({ doc, readFile: () => storage.read(doc.fileKey), previousQuestions });
  const done = { ...doc, status: 'ANALYZED', aiSource: out.source, aiQuiz: out.quiz };
  await db.put('doc', done);
  res.json(done);
});

r.post('/:id/chat', async (req, res) => {
  const doc = await find(req);
  if (doc.status === 'PENDING') throw fail(409, 'File chưa tải lên xong.');
  const question = text(req.body.question, 'câu hỏi', 500);
  const history = Array.isArray(doc.aiChat) ? doc.aiChat : [];
  const out = await gemini.chatWithDocument({ doc, question, history, readFile: () => storage.read(doc.fileKey) });
  const at = nowVN();
  const nextChat = [...history, { role: 'user', text: question, at }, { role: 'assistant', text: out.answer, source: out.source, at }].slice(-20);
  const done = { ...doc, aiChat: nextChat };
  await db.put('doc', done);
  res.json({ answer: out.answer, source: out.source, chat: nextChat });
});

r.delete('/:id/chat', async (req, res) => {
  const doc = await find(req);
  await db.put('doc', { ...doc, aiChat: [] });
  res.status(204).end();
});

r.delete('/:id', async (req, res) => {
  const doc = await find(req);
  await storage.remove(doc.fileKey);
  await db.remove(req.user.id, 'doc', doc.id);
  res.status(204).end();
});

module.exports = r;
