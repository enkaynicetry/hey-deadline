// B6: Dải nhắc lập lịch và phần cài giờ nhắc
import { api } from './api.js';
import { h, icon, iconBtn, busy, toast, field, DAYS, nowVN, today, addDays, dow, mondayOf, dayName } from './ui.js';
import { DEFAULTS, dueTypes, nextTimes } from './nudge-rules.js';
import { openCalendar } from './calendar.js';

// ---------- Gọi API; backend chưa có thì lưu và tính ngay trên trình duyệt ----------
let noApi = false; // đã gặp 404 thì thôi hỏi lại
async function withFallback(call, local) {
  if (!noApi) {
    try {
      return await call();
    } catch (e) {
      if (e.status !== 404) throw e;
      noApi = true;
    }
  }
  return local();
}
const key = (user) => `hey-deadline-settings:${user.id}`;
const readLocal = (user) => ({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(key(user)) || '{}') });
const writeLocal = (user, change) => {
  const s = { ...readLocal(user), ...change };
  localStorage.setItem(key(user), JSON.stringify(s));
  return s;
};

const getSettings = (user) => withFallback(() => api.get('/settings'), () => readLocal(user));
const saveSettings = (user, s) => withFallback(() => api.put('/settings', s), () => writeLocal(user, s));
const markSeen = (user, type) => withFallback(() => api.post(`/nudges/${type}/seen`), () => writeLocal(user, { [type === 'WEEKLY' ? 'weeklySeen' : 'dailySeen']: nowVN() }));
const getNudges = (user) => withFallback(() => api.get('/nudges'), async () => {
  const types = dueTypes(readLocal(user), nowVN());
  return Promise.all(types.map(async (type) => {
    if (type === 'WEEKLY') return { type, waiting: (await api.get('/tasks')).filter((t) => t.status === 'TODO').length };
    const tomorrow = addDays(today(), 1);
    const [pending, week] = await Promise.all([api.get('/checkin'), api.get('/schedule?from=' + tomorrow)]);
    return { type, unmarked: pending.length, tomorrow: week.blocks.filter((b) => b.date === tomorrow && b.status !== 'DONE').sort((a, b) => a.startTime.localeCompare(b.startTime)) };
  }));
});

// ---------- Dải nhắc trên đầu mọi màn hình ----------
function describe(n) {
  if (n.type === 'WEEKLY') {
    const next = dow(today()) >= 5; // cuối tuần thì lập cho tuần tới, đầu tuần thì lập cho tuần này
    return {
      title: `Dành 5 phút lập lịch ${next ? 'tuần tới' : 'tuần này'}`,
      text: n.waiting ? `${n.waiting} việc chưa có giờ làm.` : 'Mọi việc đã có giờ làm. Xem lại tuần và thêm việc mới nếu có.',
      action: 'Mở lịch',
      open: () => openCalendar({ week: addDays(mondayOf(today()), next ? 7 : 0) }),
    };
  }
  const plan = n.tomorrow.length
    ? `Ngày mai có ${n.tomorrow.length} việc, bắt đầu lúc ${n.tomorrow[0].startTime} với ${n.tomorrow[0].title}.`
    : 'Ngày mai chưa có việc nào.';
  return n.unmarked
    ? { title: `Còn ${n.unmarked} việc chưa đánh dấu`, text: plan, action: 'Đánh dấu ngay', open: () => openCalendar({ week: mondayOf(today()), checkin: true }) }
    : { title: 'Xem trước ngày mai', text: plan, action: 'Mở lịch', open: () => openCalendar({ week: mondayOf(addDays(today(), 1)), day: addDays(today(), 1) }) };
}

/** Vẽ lại dải nhắc. Mỗi lúc chỉ hiện một lời nhắc; đóng cái này thì tới cái kế. */
export async function refreshNudges(box, { user, goTo }) {
  const n = (await getNudges(user))[0];
  const id = n ? JSON.stringify(n) : '';
  if (box.dataset.id === id) return; // không đổi thì giữ nguyên, tránh mất tiêu điểm bàn phím
  box.dataset.id = id;
  if (!n) return box.replaceChildren();
  const d = describe(n);
  const close = async () => {
    await markSeen(user, n.type);
    await refreshNudges(box, { user, goTo });
  };
  const act = h('button', { type: 'button', className: 'btn primary slim', onclick: () => busy(act, 'Đang mở…', async () => { await close(); d.open(); goTo('lich'); }) }, d.action);
  box.replaceChildren(h('section', { className: 'checkin-bar nudge' + (n.unmarked ? ' marks' : ''), 'aria-label': 'Nhắc lập lịch' },
    h('div', { className: 'checkin-copy' },
      h('span', { className: 'checkin-icon', 'aria-hidden': 'true' }, icon('bell', 20)),
      h('div', {}, h('h2', {}, d.title), h('p', { className: 'small muted' }, d.text))),
    h('div', { className: 'nudge-acts' }, act, iconBtn('close', 'Ẩn lời nhắc này', () => close().catch((e) => toast(e.message, true))))));
}

// ---------- Cài giờ nhắc ----------
export async function settingsPanel({ user, refreshNudges: refresh }) {
  let s = await getSettings(user);
  const check = (on, text) => {
    const input = h('input', { type: 'checkbox', checked: on, onchange: sync });
    return { input, el: h('label', { className: 'check' }, input, h('strong', {}, text)) };
  };
  const weekly = check(s.weeklyOn, 'Lập lịch hằng tuần');
  const daily = check(s.dailyOn, 'Xem lại mỗi tối');
  const day = h('select', {}, DAYS.slice(1).map((n, i) => h('option', { value: i + 1, selected: i + 1 === s.weeklyDay }, n)));
  const weeklyTime = h('input', { type: 'time', value: s.weeklyTime, required: true });
  const dailyTime = h('input', { type: 'time', value: s.dailyTime, required: true });
  const next = h('p', { className: 'small muted', 'aria-live': 'polite' });
  const save = h('button', { className: 'btn primary' }, 'Lưu giờ nhắc');

  function sync() {
    day.disabled = weeklyTime.disabled = !weekly.input.checked;
    dailyTime.disabled = !daily.input.checked;
  }
  function showNext() {
    const at = Object.values(nextTimes(s, nowVN())).filter(Boolean).sort()[0];
    next.textContent = at ? `Lần nhắc tới: ${at.slice(11)}, ${dayName(at.slice(0, 10)).toLowerCase()}.` : 'Bạn đang tắt cả hai lời nhắc.';
  }
  const form = h('form', { className: 'panel nudge-set', noValidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (!weeklyTime.value || !dailyTime.value) return toast('Hãy chọn giờ nhắc.', true);
    busy(save, 'Đang lưu…', async () => {
      s = await saveSettings(user, { weeklyOn: weekly.input.checked, weeklyDay: Number(day.value), weeklyTime: weeklyTime.value, dailyOn: daily.input.checked, dailyTime: dailyTime.value });
      showNext();
      toast('Đã lưu giờ nhắc');
      await refresh();
    });
  } },
    h('div', {}, h('h2', {}, 'Nhắc lập lịch'), h('p', { className: 'small muted' }, 'Tới giờ, lời nhắc hiện trên đầu app.')),
    h('fieldset', {}, h('legend', { className: 'sr' }, 'Nhắc hằng tuần'), weekly.el, h('div', { className: 'row' }, field('Thứ', day), field('Giờ', weeklyTime))),
    h('fieldset', {}, h('legend', { className: 'sr' }, 'Nhắc mỗi tối'), daily.el, h('div', { className: 'row' }, field('Giờ', dailyTime))),
    h('div', { className: 'nudge-foot' }, next, save),
    noApi && h('p', { className: 'small muted' }, 'Giờ nhắc đang lưu trên trình duyệt này, chưa đồng bộ sang máy khác.'));
  sync();
  showNext();
  return form;
}
