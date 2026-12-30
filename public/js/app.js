// Đăng nhập, điều hướng giữa 5 màn hình
import { api, session } from './api.js';
import { h, icon, field, busy, toast } from './ui.js';
import { calendarPage } from './calendar.js';
import { tasksPage } from './tasks.js';
import { docsPage } from './docs.js';
import { statsPage } from './stats.js';
import { remindersPage } from './reminders.js';
import { refreshNudges as drawNudges } from './nudges.js';

const PAGES = {
  lich: { label: 'Lịch tuần', icon: 'calendar', render: calendarPage },
  viec: { label: 'Công việc', icon: 'check', render: tasksPage },
  'tai-lieu': { label: 'Tài liệu', icon: 'book', render: docsPage },
  'thong-ke': { label: 'Thống kê', icon: 'chart', render: statsPage },
  nhac: { label: 'Nhắc lịch', icon: 'bell', render: remindersPage },
};
const root = document.getElementById('root');
let config = {};
let user = null;
let main, nav, nudgeBox;

const current = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'lich');

/** Mở một màn hình; đang ở đó rồi thì vẽ lại. */
const goTo = (id) => (current() === id ? show() : (location.hash = '#' + id));
const refreshNudges = () => drawNudges(nudgeBox, { user, goTo });

async function show() {
  if (!user) return;
  const id = current();
  for (const a of nav.querySelectorAll('a')) a.hash === '#' + id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.title = `${PAGES[id].label} · Hey! Deadline`;
  const box = h('div', {});
  main.replaceChildren(nudgeBox, box);
  try {
    await PAGES[id].render(box, { config, user, refreshBadge, refreshNudges });
  } catch (e) {
    if (user) box.replaceChildren(h('div', { className: 'panel empty' }, h('h2', {}, 'Chưa tải được màn hình này'), h('p', {}, e.message), h('button', { className: 'btn', onclick: show }, 'Thử lại')));
  }
}

async function refreshBadge() {
  const { items } = await api.get('/reminders/upcoming');
  const link = nav.querySelector('a[href="#nhac"]');
  link.querySelector('b')?.remove();
  if (items.length) link.append(h('b', { 'aria-label': `${items.length} việc cần nhắc` }, String(items.length)));
}

function enter(u) {
  user = u;
  if (!location.hash) history.replaceState(null, '', '#lich');
  main = h('main', { tabIndex: -1 });
  nudgeBox = h('div', { className: 'nudges', role: 'status' });
  nav = h('nav', { className: 'nav', 'aria-label': 'Chính' },
    h('div', { className: 'brand' }, h('i', { 'aria-hidden': 'true' }), 'Hey! Deadline'),
    Object.entries(PAGES).map(([id, p]) => h('a', { href: '#' + id }, icon(p.icon), p.label)),
    h('div', { className: 'me' },
      h('strong', {}, u.name),
      h('span', {}, config.provider === 'local' ? 'Đang chạy trên máy này' : u.email),
      h('button', { type: 'button', onclick: () => { session.clear(); leave(); } }, 'Đăng xuất')));
  root.replaceChildren(h('div', { className: 'shell' }, nav, main));
  show();
  refreshBadge().catch(() => {});
  refreshNudges().catch(() => {});
}

function leave() {
  user = null;
  loginPage();
}

function loginPage(mode = 'login') {
  document.title = 'Đăng nhập · Hey! Deadline';
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const signup = mode === 'register';
  const input = (name, type, extra) => h('input', { name, type, required: true, ...extra });
  const name = signup && input('name', 'text', { autocomplete: 'name' });
  const email = input('email', 'email', { autocomplete: 'email' });
  const password = input('password', 'password', { autocomplete: signup ? 'new-password' : 'current-password' });
  const err = h('p', { className: 'error', role: 'alert' });
  const login = async (body) => {
    const r = await api.post('/auth/login', body);
    session.set(r.token);
    enter(r.user);
  };
  const submit = h('button', { className: 'btn primary' }, signup ? 'Tạo tài khoản' : 'Đăng nhập');
  const form = h('form', { noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    submit.disabled = true;
    try {
      const body = { email: email.value, password: password.value };
      if (signup) await api.post('/auth/register', { ...body, name: name.value }); // Cognito: thêm bước nhập mã khi needsConfirm = true
      await login(body);
    } catch (x) {
      err.textContent = x.message;
      submit.disabled = false;
    }
  } },
    h('h2', {}, signup ? 'Tạo tài khoản' : 'Đăng nhập'),
    signup && field('Tên của bạn', name), field('Email', email), field(signup ? 'Mật khẩu (ít nhất 8 ký tự)' : 'Mật khẩu', password), err, submit,
    config.demo && !signup && h('button', { type: 'button', className: 'btn', onclick: (e) => busy(e.currentTarget, 'Đang vào…', () => login(config.demo)) }, 'Vào thử bằng tài khoản demo'),
    h('button', { type: 'button', className: 'link', onclick: () => loginPage(signup ? 'login' : 'register') }, signup ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký'));

  const cell = (cls, area, text) => h('i', { className: cls, style: { 'grid-area': area } }, text);
  root.replaceChildren(h('div', { className: 'login' },
    h('section', { className: 'boardside' },
      h('div', { className: 'brand', style: { padding: '0' } }, h('i', { 'aria-hidden': 'true' }), 'Hey! Deadline'),
      h('h1', {}, 'Lịch thay đổi, việc vẫn kịp hạn'),
      h('div', { className: 'mini', 'aria-hidden': 'true' },
        ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'].map((d) => h('b', {}, d)),
        cell('f', '2/1/5/2', 'Cloud'), cell('f', '2/2/4/3', 'Mạng'), cell('f', '4/3/7/4', 'Windows'), cell('f', '3/4/5/5', 'Tiếng Anh'), cell('f', '2/5/5/6', 'CSDL'),
        cell('k', '6/1/8/2', 'Bài tập'), cell('u', '5/2/8/3', 'Họp đột xuất'), cell('g', '8/2/10/3', 'Slide'), cell('k', '7/4/9/5', 'Slide'), cell('k', '7/5/9/6', 'Ôn thi'))),
    h('section', { className: 'formside' }, form)));
  (name || email).focus();
}

addEventListener('hashchange', show);
setInterval(() => { if (user && !document.hidden) refreshNudges().catch(() => {}); }, 60000);
addEventListener('visibilitychange', () => { if (user && !document.hidden) refreshNudges().catch(() => {}); });
addEventListener('app:logout', () => { if (user) { leave(); toast('Phiên đăng nhập đã hết. Hãy đăng nhập lại.', true); } });

try {
  config = await api.get('/config');
  session.get() ? enter(await api.get('/auth/me')) : loginPage();
} catch {
  loginPage();
}
