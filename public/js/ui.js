// Hàm dựng giao diện và định dạng dùng chung.

/** Tạo phần tử. Chuỗi luôn thành text nên dữ liệu người dùng không thể chèn HTML. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && !['list', 'form'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  check: 'M4 12l5 5L20 6',
  book: 'M5 4h13v16H6.5A1.5 1.5 0 0 1 5 18.5zM5 18a2 2 0 0 1 2-2h11',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14', edit: 'M4 20h4L19 9l-4-4L4 16z', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  star: 'M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  image: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 16l5-5 4 4 3-3 4 4',
  send: 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  chat: 'M4 5h16v11H8l-4 4z',
  chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-10',
};
export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true })) s.setAttribute(k, v);
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', PATHS[name]);
  s.append(p);
  return s;
}
export const iconBtn = (name, label, onclick, cls = '') => h('button', { type: 'button', className: 'icon ' + cls, title: label, 'aria-label': label, onclick }, icon(name));

let timer;
export function toast(msg, bad = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(timer);
  timer = setTimeout(() => (t.className = ''), bad ? 6000 : 3500);
}

/** Chạy việc bất đồng bộ của một nút: khóa nút, đổi chữ, báo lỗi nếu có. */
export async function busy(btn, label, fn) {
  const old = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(label);
  try {
    return await fn();
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
    btn.replaceChildren(...old);
  }
}

/** Hộp thoại có form. onSubmit ném lỗi thì lỗi hiện ngay trong hộp thoại. */
export function openDialog({ title, body, submit, submitClass = 'primary', extra, onSubmit }) {
  const err = h('p', { className: 'error', role: 'alert' });
  const ok = submit && h('button', { className: 'btn ' + submitClass }, submit);
  const heading = h('h2', { id: 'dlg-title' }, title);
  const close = () => dlg.close();
  const form = h('form', { method: 'dialog', noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (ok) ok.disabled = true;
    try {
      await onSubmit?.(form);
      close();
    } catch (x) {
      err.textContent = x.message;
    } finally {
      if (ok) ok.disabled = false;
    }
  } },
    h('div', { className: 'top' }, heading, iconBtn('close', 'Đóng', close)),
    body, err,
    h('footer', {}, extra, h('button', { type: 'button', className: 'btn quiet', onclick: close }, submit ? 'Hủy' : 'Đóng'), ok));
  const dlg = h('dialog', { 'aria-labelledby': 'dlg-title', onclose: () => dlg.remove(), onmousedown: (e) => e.target === dlg && close() }, form);
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, form, close, heading, ok };
}

export const field = (label, input) => h('label', { className: 'field' }, h('span', {}, label), input);
export const chips = (legend, name, options, value, onchange) =>
  h('fieldset', {}, h('legend', {}, legend), h('div', { className: 'chips' }, options.map(([v, text]) =>
    h('label', {}, h('input', { type: 'radio', name, value: v, checked: String(v) === String(value), onchange }), h('span', {}, text)))));

// ---------- Ngày giờ (mọi thứ là giờ Việt Nam) ----------
export const DAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const MIN = 60000;
export const nowVN = () => new Date(Date.now() + 420 * MIN).toISOString().slice(0, 16);
export const today = () => nowVN().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(d) + n * 1440 * MIN).toISOString().slice(0, 10);
export const dow = (d) => new Date(d).getUTCDay() || 7;
export const mondayOf = (d) => addDays(d, 1 - dow(d));
export const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const minutesUntil = (dt) => (Date.parse(dt + 'Z') - Date.parse(nowVN() + 'Z')) / MIN;
export const dur = (m) => [Math.floor(m / 60) && `${Math.floor(m / 60)} giờ`, m % 60 && `${m % 60} phút`].filter(Boolean).join(' ') || '0 phút';
export function dayName(d) {
  const n = (Date.parse(d) - Date.parse(today())) / (1440 * MIN);
  return n === 0 ? 'Hôm nay' : n === 1 ? 'Ngày mai' : n === -1 ? 'Hôm qua' : `${DAYS[dow(d)]}, ${dm(d)}`;
}
export function timeLeft(dt) {
  const m = minutesUntil(dt);
  const a = Math.abs(m);
  const s = a < 60 ? `${a} phút` : a < 1440 ? `${Math.floor(a / 60)} giờ` : `${Math.floor(a / 1440)} ngày`;
  return m < 0 ? `Quá hạn ${s}` : `Còn ${s}`;
}
export const PRIORITY = { HIGH: 'Ưu tiên cao', MEDIUM: 'Ưu tiên vừa', LOW: 'Ưu tiên thấp' };

/** Một dòng "việc X: giờ cũ → giờ mới". */
export function moveRow(c) {
  return h('li', { className: 'move' + (c.isOverdue ? ' bad' : '') },
    h('strong', {}, c.title), ': ',
    h('s', {}, `${dayName(c.from.date)} ${c.from.startTime}`), ' → ',
    c.to ? `${dayName(c.to.date)} ${c.to.startTime}` : 'không còn chỗ trống',
    c.isOverdue && c.to ? ' (trễ hạn)' : '');
}
