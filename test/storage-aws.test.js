// Chạy adapter S3 với một server S3 giả trên máy, không gọi AWS thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const files = new Map();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
    const found = files.get(url.pathname);
    if (req.method === 'PUT') {
      files.set(url.pathname, Buffer.concat(chunks));
      return res.end();
    }
    if (req.method === 'DELETE') {
      files.delete(url.pathname);
      return res.writeHead(204).end();
    }
    if (!found) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': url.searchParams.get('response-content-type') || 'application/octet-stream', 'Content-Length': found.length });
    res.end(req.method === 'HEAD' ? undefined : found);
  });
});

let storage;
test.before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, {
    DOCS_BUCKET: 'docs-test', AWS_REGION: 'ap-south-1', AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test',
    AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${server.address().port}`,
  });
  storage = require('../src/adapters/aws/storage');
});
test.after(() => server.close());

test('có đủ các hàm như bản local (trừ router chỉ local cần)', () => {
  const { router, ...local } = require('../src/adapters/local/storage');
  assert.deepEqual(Object.keys(storage).sort(), Object.keys(local).sort());
});

test('link tải lên: hạn 5 phút, khóa loại file, không kèm checksum của nội dung rỗng', async () => {
  const q = new URL(await storage.uploadUrl('u-1.pdf', { type: 'application/pdf' })).searchParams;
  assert.equal(q.get('X-Amz-Expires'), '300');
  assert.match(q.get('X-Amz-SignedHeaders'), /content-type/);
  assert.ok(![...q.keys()].some((k) => /checksum/i.test(k)), [...q.keys()].join());
});

test('tải lên, kiểm tra, đọc, tải về rồi xóa', async () => {
  const body = Buffer.from('Nội dung tiếng Việt');
  assert.equal(await storage.exists('u-2.md'), false);
  const put = await fetch(await storage.uploadUrl('u-2.md', { type: 'text/markdown' }), { method: 'PUT', headers: { 'Content-Type': 'text/markdown' }, body });
  assert.equal(put.status, 200);
  assert.equal(await storage.exists('u-2.md'), true);
  assert.deepEqual(await storage.read('u-2.md'), body);

  const link = await storage.downloadUrl('u-2.md', { name: 'Đề cương.md', type: 'text/markdown' });
  assert.match(new URL(link).searchParams.get('response-content-disposition'), /^inline; filename\*=UTF-8''%C4%90/);
  const got = await fetch(link);
  assert.equal(got.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await got.text(), body.toString());

  await storage.remove('u-2.md');
  assert.equal(await storage.exists('u-2.md'), false);
  await storage.write('u-3.txt', body);
  assert.deepEqual(await storage.read('u-3.txt'), body);
});
