// Chạy adapter Cognito và các route đăng nhập với một Cognito giả trên máy, không gọi AWS thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

const POOL = 'ap-south-1_test';
const CLIENT = 'client-test';
const ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${POOL}`;
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(user, claims = {}, key = privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ sub: user.id, email: user.email, name: user.name, iss: ISSUER, aud: CLIENT, token_use: 'id', iat: now, exp: now + 3600, ...claims })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

// ---------- Cognito giả ----------
const users = new Map();
const calls = [];
let resendLimited = false;
const error = (name) => Object.assign(new Error(name), { name });
const attrs = (list) => Object.fromEntries(list.map((a) => [a.Name, a.Value]));
const actions = {
  SignUp({ Username, Password, UserAttributes }) {
    if (users.has(Username)) throw error('UsernameExistsException');
    const user = { id: crypto.randomUUID(), password: Password, code: '123456', confirmed: false, ...attrs(UserAttributes) };
    users.set(Username, user);
    return { UserSub: user.id, UserConfirmed: false };
  },
  ConfirmSignUp({ Username, ConfirmationCode }) {
    const user = users.get(Username);
    if (user.confirmed) throw error('NotAuthorizedException');
    if (user.code !== ConfirmationCode) throw error('CodeMismatchException');
    user.confirmed = true;
    return {};
  },
  ResendConfirmationCode({ Username }) {
    if (resendLimited) throw error('LimitExceededException');
    users.get(Username).code = '654321';
    return {};
  },
  InitiateAuth({ AuthParameters: { USERNAME, PASSWORD } }) {
    const user = users.get(USERNAME);
    if (user?.password !== PASSWORD) throw error('NotAuthorizedException');
    if (!user.confirmed) throw error('UserNotConfirmedException');
    return { AuthenticationResult: { IdToken: idToken(user) } };
  },
  AdminCreateUser({ Username, UserAttributes, MessageAction }) {
    assert.equal(MessageAction, 'SUPPRESS');
    users.set(Username, { id: crypto.randomUUID(), confirmed: false, ...attrs(UserAttributes) });
    return {};
  },
  AdminSetUserPassword({ Username, Password, Permanent }) {
    Object.assign(users.get(Username), { password: Password, confirmed: Permanent });
    return {};
  },
};
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    const action = req.headers['x-amz-target'].split('.')[1];
    calls.push({ action, signed: Boolean(req.headers.authorization) });
    let status = 200;
    let out;
    try {
      out = actions[action](JSON.parse(raw));
    } catch (e) {
      status = 400;
      out = { __type: e.name, message: e.message };
    }
    res.writeHead(status, { 'Content-Type': 'application/x-amz-json-1.1' }).end(JSON.stringify(out));
  });
});

let auth;
let web;
let base;
test.before(async () => {
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, {
    COGNITO_USER_POOL_ID: POOL, COGNITO_CLIENT_ID: CLIENT, AWS_EC2_METADATA_DISABLED: 'true',
    AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test',
    AWS_ENDPOINT_URL_COGNITO_IDENTITY_PROVIDER: `http://127.0.0.1:${fake.address().port}`,
  });
  // Nạp sẵn khóa công khai để không phải tải từ AWS.
  const { CognitoJwtVerifier } = require('aws-jwt-verify');
  const create = CognitoJwtVerifier.create.bind(CognitoJwtVerifier);
  CognitoJwtVerifier.create = (props) => {
    const v = create(props);
    v.cacheJwks({ keys: [jwk] });
    return v;
  };
  auth = require('../src/adapters/aws/auth');
  const adapters = require('../src/adapters');
  adapters.auth = auth;
  web = require('../src/app').listen(0);
  base = `http://127.0.0.1:${web.address().port}/api/auth`;
});
test.after(() => {
  web.close();
  fake.close();
});

const post = async (path, body) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const me = async (token) => {
  const res = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
};
const person = { email: 'an@example.com', password: 'mat-khau-dai', name: 'Nguyễn An' };

test('có đủ các hàm như bản local', () => {
  for (const name of Object.keys(require('../src/adapters/local/auth'))) assert.equal(typeof auth[name], 'function', name);
});

test('đăng ký, nhập mã, đăng nhập rồi gọi API bằng token', async () => {
  const made = await post('/register', person);
  assert.equal(made.status, 201);
  assert.equal(made.body.needsConfirm, true);
  assert.equal((await post('/register', person)).status, 409);

  const wrong = await post('/confirm', { email: person.email, code: '000000' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /chưa đúng/);
  assert.equal((await post('/confirm', { email: person.email, code: '123456' })).status, 200);
  assert.equal((await post('/confirm', { email: person.email, code: '123456' })).status, 200, 'bấm lại sau khi đã xác nhận vẫn được');

  assert.equal((await post('/login', { ...person, password: 'sai-mat-khau' })).status, 401);
  const { status, body } = await post('/login', person);
  assert.equal(status, 200);
  assert.deepEqual(body.user, { id: made.body.user.id, email: person.email, name: person.name });
  assert.deepEqual((await me(body.token)).body, body.user);
  assert.ok(calls.every((c) => !c.signed), 'các lệnh này không cần quyền IAM');
});

test('chưa nhập mã: 403 và gửi mã mới, chỉ khi đúng mật khẩu', async () => {
  const late = { ...person, email: 'tre@example.com' };
  await post('/register', late);
  const resends = () => calls.filter((c) => c.action === 'ResendConfirmationCode').length;
  assert.equal((await post('/login', { ...late, password: 'sai-mat-khau' })).status, 401);
  assert.equal(resends(), 0);
  const r = await post('/login', late);
  assert.equal(r.status, 403);
  assert.match(r.body.error, /Mã mới đã được gửi/);
  assert.equal(resends(), 1);

  resendLimited = true;
  const limited = await post('/login', late);
  assert.equal(limited.status, 403, 'hết lượt gửi vẫn mở được màn hình nhập mã');
  assert.match(limited.body.error, /email gần nhất/);
  assert.equal((await post('/confirm', { email: late.email, code: '654321' })).status, 200);
  assert.equal((await post('/login', late)).status, 200);
});

test('từ chối token giả, hết hạn hoặc của ứng dụng khác', async () => {
  const user = { id: 'x', email: 'x@example.com', name: 'X' };
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.equal((await me(idToken(user))).status, 200);
  const bad = {
    'ký bằng khóa khác': idToken(user, {}, other),
    'hết hạn': idToken(user, { exp: Math.floor(Date.now() / 1000) - 60 }),
    'của ứng dụng khác': idToken(user, { aud: 'app-khac' }),
    'access token': idToken(user, { token_use: 'access' }),
    'chuỗi bất kỳ': 'abc',
  };
  for (const [name, token] of Object.entries(bad)) assert.equal((await me(token)).status, 401, name);
});

test('tạo tài khoản demo đã xác nhận, không gửi email', async () => {
  const demo = { email: 'demo@example.com', password: 'hey-deadline-demo', name: 'Minh Anh' };
  const { user } = await auth.createConfirmed(demo);
  assert.equal(user.email, demo.email);
  assert.equal((await auth.login(demo)).user.id, user.id);
});
