// B5: Thống kê thói quen và lời khuyên
import { api } from './api.js';
import { h, icon, dur, dm, addDays, mondayOf, today, openDialog, toast } from './ui.js';
import { REASONS } from './checkin.js';
import { sampleStats } from './stats-sample.js';

const MIN_LOGS = 5; // ít hơn thì chưa kết luận
const RESULTS = [['done', 'Xong'], ['partial', 'Làm dở'], ['missed', 'Chưa làm']];
const PARTS = { MORNING: ['Sáng', 'trước 12:00'], AFTERNOON: ['Chiều', '12:00–18:00'], EVENING: ['Tối', 'từ 18:00'] };
const ADVICE_ICON = { SUBJECT_RATIO: 'clock', DAYPART: 'calendar', REASON: 'bolt', OVERLOAD: 'check' };
const reasonName = Object.fromEntries(REASONS);

const pct = (x) => `${Math.round(x * 100)}%`;
const times = (x) => x.toFixed(1).replace('.', ',');
const weekTotal = (w) => w.done + w.partial + w.missed;
/** "7–13/12", hoặc "28/12–3/1" khi tuần nằm giữa hai tháng. */
const weekRange = (from) => {
  const [d1, m1] = dm(from).split('/').map(Number);
  const [d2, m2] = dm(addDays(from, 6)).split('/').map(Number);
  return m1 === m2 ? `${d1}–${d2}/${m2}` : `${d1}/${m1}–${d2}/${m2}`;
};
const needMore = (n) => `Chưa đủ dữ liệu, cần thêm ${MIN_LOGS - n} lần`;

async function load({ config, user }) {
  try {
    return await api.get('/stats?weeks=4');
  } catch (e) {
    // Backend chưa có API: chỉ tài khoản demo được xem số liệu mẫu, tài khoản thật thì báo lỗi.
    if (e.status === 404 && user.email === config.demo?.email) return sampleStats([-21, -14, -7, 0].map((n) => addDays(mondayOf(today()), n)));
    throw e.status === 404 ? new Error('Phần thống kê chưa sẵn sàng. Kết quả bạn đánh dấu vẫn được lưu lại.') : e;
  }
}

// ---------- Áp dụng lời khuyên về thời lượng ----------
// Nhớ các việc đã tăng giờ để bấm lần nữa không nhân chồng lên.
const ADJUSTED = 'hey-deadline-adjusted';
const adjusted = () => new Set(JSON.parse(localStorage.getItem(ADJUSTED) || '[]'));

async function applyRatio({ subject, ratio }) {
  const done = adjusted();
  const list = (await api.get('/tasks'))
    .filter((t) => t.subject === subject && t.status !== 'DONE' && !done.has(t.id))
    .map((t) => ({ ...t, next: Math.min(240, Math.ceil((t.durationMin * ratio) / 15 - 1e-9) * 15) })) // API nhận bội số của 15, tối đa 4 giờ
    .filter((t) => t.next > t.durationMin);
  if (!list.length) return toast(`Không còn việc ${subject} nào cần tăng giờ.`);

  openDialog({
    title: 'Tăng thời lượng',
    submit: `Áp dụng cho ${list.length} việc`,
    body: h('div', { className: 'st-apply' },
      h('ul', {}, list.map((t) => h('li', {}, h('strong', {}, t.title), h('span', {}, h('s', {}, dur(t.durationMin)), ' → ', dur(t.next))))),
      h('p', { className: 'small muted' }, 'Giờ đã xếp của các việc này sẽ được gỡ ra. Sau đó bạn mở Lịch tuần và bấm Xếp lịch cho tôi.')),
    onSubmit: async () => {
      for (const t of list) {
        await api.patch(`/tasks/${t.id}`, { durationMin: t.next });
        localStorage.setItem(ADJUSTED, JSON.stringify([...adjusted().add(t.id)]));
      }
      toast(`Đã tăng thời lượng ${list.length} việc. Hãy xếp lịch lại.`);
      location.hash = '#lich';
    },
  });
}

// ---------- Các phần của màn hình ----------
function advicePanel(advice) {
  return h('section', { className: 'panel st-advice', 'aria-labelledby': 'st-advice' },
    h('h2', { id: 'st-advice' }, 'Lời khuyên cho tuần tới'),
    advice.length
      ? h('ul', {}, advice.slice(0, 3).map((a) => h('li', {},
        icon(ADVICE_ICON[a.type] || 'star'),
        h('p', {}, a.text),
        a.type === 'SUBJECT_RATIO' && h('button', { type: 'button', className: 'btn slim', 'aria-label': `Áp dụng: tăng thời lượng việc ${a.subject}`, onclick: () => applyRatio(a).catch((e) => toast(e.message, true)) }, 'Áp dụng'))))
      : h('p', { className: 'muted' }, 'Chưa có điều gì cần chỉnh. Cứ tiếp tục đánh dấu mỗi tối.'));
}

function weekChart(byWeek) {
  const max = Math.max(...byWeek.map(weekTotal), 1);
  return h('div', { className: 'st-weeks' }, byWeek.map((w, i) => {
    const total = weekTotal(w);
    const now = i === byWeek.length - 1;
    const range = weekRange(w.from);
    const parts = RESULTS.map(([k, name]) => `${name} ${w[k]}`).join(', ');
    return h('div', { className: 'st-week', tabIndex: 0, role: 'img', 'aria-label': `Tuần ${range}: ${total ? parts : 'chưa đánh dấu buổi nào'}` },
      h('div', { className: 'st-plot' },
        h('b', {}, total ? pct(w.done / total) : '–'),
        h('div', { className: 'st-stack', style: { height: `${(total / max) * 100}px` } },
          [...RESULTS].reverse().map(([k]) => w[k] > 0 && h('i', { className: k, style: { 'flex-grow': w[k] } })))),
      h('span', { className: 'small' }, now ? 'Tuần này' : range),
      h('div', { className: 'st-tip', 'aria-hidden': 'true' }, total
        ? RESULTS.map(([k, name]) => h('span', {}, h('i', { className: k }), name, h('b', {}, String(w[k]))))
        : 'Chưa đánh dấu buổi nào'));
  }));
}

function donePanel(s) {
  return h('section', { className: 'panel st-done', 'aria-labelledby': 'st-done' },
    h('div', {},
      h('h2', { id: 'st-done' }, 'Hoàn thành bao nhiêu?'),
      h('p', { className: 'st-hero' }, pct(s.doneRate)),
      h('p', { className: 'muted' }, `${s.byWeek.reduce((n, w) => n + w.done, 0)} trong ${s.total} buổi làm xong`)),
    h('div', {},
      h('ul', { className: 'st-legend' }, RESULTS.map(([k, name]) => h('li', {}, h('i', { className: k }), name))),
      weekChart(s.byWeek),
      h('details', {},
        h('summary', {}, 'Xem bảng số liệu'),
        h('table', {},
          h('thead', {}, h('tr', {}, ['Tuần từ', 'Xong', 'Làm dở', 'Chưa làm'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', {}, s.byWeek.map((w) => h('tr', {}, h('th', { scope: 'row' }, dm(w.from)), RESULTS.map(([k]) => h('td', {}, String(w[k]))))))))));
}

function onTimePanel(s) {
  return h('section', { className: 'panel', 'aria-labelledby': 'st-ontime' },
    h('h2', { id: 'st-ontime' }, 'Có kịp hạn không?'),
    s.onTimeRate == null
      ? h('p', { className: 'muted' }, 'Chưa có việc nào làm xong để so với hạn.')
      : [h('p', { className: 'st-big' }, pct(s.onTimeRate)),
        h('p', { className: 'muted' }, 'số lần làm xong là kịp hạn. ', s.avgLateMin == null ? 'Chưa trễ lần nào.' : ['Khi trễ, trung bình trễ ', h('strong', { className: 'st-late' }, dur(Math.round(s.avgLateMin))), '.'])]);
}

function reasonPanel(reasons) {
  const max = Math.max(...reasons.map((r) => r.count), 1);
  return h('section', { className: 'panel', 'aria-labelledby': 'st-reason' },
    h('h2', { id: 'st-reason' }, 'Vì sao chưa xong?'),
    reasons.length
      ? h('ul', { className: 'st-rows' }, reasons.map((r) => h('li', {},
        h('span', {}, reasonName[r.reason] || r.reason),
        h('div', { className: 'st-track' }, h('i', { className: 'done', style: { width: `${(r.count / max) * 100}%` } })),
        h('b', {}, `${r.count} lần`))))
      : h('p', { className: 'muted' }, 'Bạn chưa bỏ dở buổi nào.'));
}

function subjectPanel(list) {
  const max = Math.max(...list.flatMap((x) => [x.plannedMin, x.actualMin]), 1);
  const bar = (cls, m, label) => h('div', { className: 'st-bar', title: `${label}: ${dur(m)}` }, h('i', { className: cls, style: { width: `${(m / max) * 100}%` } }), h('span', { className: 'small' }, dur(m)));
  return h('section', { className: 'panel', 'aria-labelledby': 'st-subject' },
    h('h2', { id: 'st-subject' }, 'Môn nào hay đoán thiếu giờ?'),
    list.length
      ? [h('ul', { className: 'st-legend' }, h('li', {}, h('i', { className: 'missed' }), 'Dự kiến'), h('li', {}, h('i', { className: 'done' }), 'Thực tế')),
        h('ul', { className: 'st-subjects' }, list.map((x) => h('li', {},
          h('div', {}, h('strong', {}, x.subject || 'Không ghi môn'),
            h('span', { className: 'small muted' }, x.count < MIN_LOGS ? needMore(x.count) : x.ratio >= 1.05 ? `Lâu gấp ${times(x.ratio)} lần dự kiến` : x.ratio <= 0.95 ? 'Nhanh hơn dự kiến' : 'Đúng dự kiến')),
          bar('missed', x.plannedMin, 'Dự kiến'), bar('done', x.actualMin, 'Thực tế'))))]
      : h('p', { className: 'muted' }, 'Khi đánh dấu Xong, hãy chọn thời gian thật để app so sánh.'));
}

function daypartPanel(list) {
  return h('section', { className: 'panel', 'aria-labelledby': 'st-part' },
    h('h2', { id: 'st-part' }, 'Buổi nào làm tốt nhất?'),
    h('p', { className: 'small muted' }, 'Phần trăm số buổi làm xong'),
    h('ul', { className: 'st-rows' }, list.map((p) => h('li', {},
      h('span', {}, PARTS[p.part][0], h('small', { className: 'muted' }, PARTS[p.part][1])),
      h('div', { className: 'st-track' }, h('i', { className: 'done', style: { width: pct(p.rate ?? 0) } })),
      h('b', {}, p.total ? pct(p.rate) : '–'),
      h('small', { className: 'muted' }, p.total >= MIN_LOGS ? `Xong ${p.done} trong ${p.total} buổi` : needMore(p.total))))));
}

export async function statsPage(box, ctx) {
  const s = await load(ctx);
  const head = h('div', { className: 'head' }, h('div', {}, h('h1', {}, 'Thống kê'),
    h('p', {}, `4 tuần gần nhất, ${s.total} buổi đã đánh dấu.`)));
  if (s.total < MIN_LOGS) {
    box.replaceChildren(head, h('div', { className: 'panel empty' },
      h('h2', {}, needMore(s.total)),
      h('p', {}, 'Sau mỗi buổi, đánh dấu Xong, Làm dở hoặc Chưa làm ở Lịch tuần. App cần ít nhất 5 lần để số liệu đáng tin.'),
      h('a', { className: 'btn', href: '#lich', style: { 'text-decoration': 'none' } }, 'Mở Lịch tuần')));
    return;
  }
  box.replaceChildren(head,
    s.sampleCount > 0 && h('p', { className: 'st-note' }, h('strong', {}, 'Dữ liệu mẫu: '), s.sampleCount === s.total ? 'mọi số liệu ở đây được tạo sẵn để demo.' : `${s.sampleCount} trong ${s.total} buổi được tạo sẵn để demo.`) || '',
    h('div', { className: 'stats' },
      advicePanel(s.advice), donePanel(s),
      h('div', { className: 'st-two' }, onTimePanel(s), reasonPanel(s.reasons), subjectPanel(s.bySubject), daypartPanel(s.byDaypart))));
}
