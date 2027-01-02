// Lịch tuần: xếp lịch tự động, lịch đột xuất, lịch cố định
import { api } from './api.js';
import { h, icon, iconBtn, toast, busy, openDialog, field, chips, moveRow, DAYS, PRIORITY, today, nowVN, addDays, mondayOf, mins, hhmm, dm, dow, dur, dayName, timeLeft } from './ui.js';
import { taskDialog } from './tasks.js';
import { checkinBanner, openCheckinDialog } from './checkin.js';
import { openTimetableDialog } from './timetable.js';

const START = 420; // 07:00
const END = 1380; // 23:00
let from = null; // thứ 2 của tuần đang xem
let picked = null; // ngày đang chọn trên điện thoại
let startCheckin = false; // mở hộp thoại đánh dấu ngay khi vào màn hình

/** Đặt tuần (và ngày) sẽ hiện ở lần mở Lịch tuần kế tiếp. */
export function openCalendar({ week, day, checkin = false }) {
  from = week;
  picked = day ?? (week === mondayOf(today()) ? today() : week);
  startCheckin = checkin;
}

export async function calendarPage(box, { refreshBadge }) {
  from ??= mondayOf(today());
  picked ??= today();
  let notice = null;
  let effect = {}; // { drop: true } hoặc { moved: Set(taskId) } để diễn hoạt sau khi đổi lịch
  let advice = null;

  async function load() {
    const [week, tasks, pending] = await Promise.all([
      api.get('/schedule?from=' + from),
      api.get('/tasks'),
      api.get('/checkin').catch(() => []),
    ]);
    draw(week, tasks, pending);
    if (startCheckin && pending.length) openCheckinDialog(pending, { onDone: handleCheckinDone });
    startCheckin = false;
    effect = {};
    refreshBadge().catch(() => {});
  }
  const go = (d) => {
    from = d;
    picked = d === mondayOf(today()) ? today() : d;
    advice = null;
    return load().catch((e) => toast(e.message, true));
  };

  async function handleCheckinDone(summary) {
    if (summary.rescheduled.length) {
      effect = { moved: new Set(summary.rescheduled.map((c) => c.taskId)) };
      const late = summary.rescheduled.some((c) => c.isOverdue);
      notice = { bad: late, title: `Đã xếp lại giờ mới cho ${summary.rescheduled.length} việc`, rows: summary.rescheduled.map(moveRow) };
    }
    await load();
  }

  function draw(week, tasks, pending = []) {
    const pendingById = new Map(pending.map((p) => [p.id, p]));
    const waiting = tasks.filter((t) => t.status === 'TODO').sort((a, b) => a.deadline.localeCompare(b.deadline));
    const need = waiting.reduce((s, t) => s + t.durationMin, 0);
    const isNow = from === mondayOf(today());
    const free = Math.round(week.freeMin / 60);

    const sentence = waiting.length
      ? `${waiting.length} việc chưa có giờ làm, cần ${dur(need)}. ${week.freeMin ? `Tuần này còn trống khoảng ${free} giờ.` : ''}`
      : `Mọi việc đã có giờ làm.${week.freeMin ? ` Tuần này còn trống khoảng ${free} giờ.` : ''}`;

    const auto = h('button', { className: 'btn' + (waiting.length ? ' primary' : ''), onclick: askThenSchedule }, icon('calendar'), waiting.length ? 'Xếp lịch cho tôi' : 'Xếp lại từ đầu');
    const schedule = () => busy(auto, 'Đang xếp…', async () => {
      const r = await api.post('/schedule/auto');
      effect = { drop: true };
      const bad = [...r.late.map((b) => `${b.title}: xếp lúc ${b.startTime}, ${dayName(b.date).toLowerCase()}, sau hạn chót`), ...r.unplaced.map((t) => `${t.title}: không còn chỗ trong 14 ngày tới`)];
      notice = bad.length ? { bad: true, title: `${bad.length} việc không kịp hạn`, rows: bad.map((x) => h('li', { className: 'move' }, x)) } : null;
      toast(r.blocks.length ? `Đã xếp ${r.blocks.length} việc vào lịch` : 'Không có việc nào cần xếp');
      await load();
    });
    /** Xếp lại sẽ xóa các buổi đã qua giờ, nên hỏi đánh dấu trước để không mất kết quả. */
    async function askThenSchedule() {
      const late = await busy(auto, 'Đang kiểm tra…', () => api.get('/checkin'));
      if (late?.length) openCheckinDialog(late, { onDone: handleCheckinDone, onSchedule: schedule });
      else if (late) await schedule();
    }

    const importTkb = h('button', { className: 'btn', onclick: () => openTimetableDialog({
      onSaved: async (res) => {
        if (res.changes?.length) {
          effect = { moved: new Set(res.changes.map((c) => c.taskId)) };
          notice = { bad: res.changes.some((c) => c.isOverdue), title: `Đã dời ${res.changes.length} việc sau khi nhập TKB`, rows: res.changes.map(moveRow) };
        }
        await load();
      },
    }) }, icon('image', 18), 'Nhập TKB từ ảnh');

    box.replaceChildren(
      h('div', { className: 'head' },
        h('div', {},
          h('div', { className: 'weekbar' },
            h('h1', {}, `${isNow ? 'Tuần này' : 'Tuần'} ${dm(week.from)}–${dm(week.to)}`),
            iconBtn('left', 'Tuần trước', () => go(addDays(from, -7))),
            iconBtn('right', 'Tuần sau', () => go(addDays(from, 7))),
            !isNow && h('button', { className: 'btn slim', onclick: () => go(mondayOf(today())) }, 'Về tuần này')),
          h('p', {}, sentence)),
        h('div', { className: 'acts' },
          importTkb,
          h('button', { className: 'btn urgent', onclick: () => busyDialog({ mode: 'urgent', date: picked < today() ? today() : picked }) }, icon('bolt'), 'Có lịch đột xuất'),
          auto)),
      pending.length > 0 ? checkinBanner(pending, { onStart: () => openCheckinDialog(pending, { onDone: handleCheckinDone }) }) : '',
      notice ? noticeBox() : '',
      h('div', { className: 'cal' },
        h('div', {}, weekGrid(week, tasks, pendingById, handleCheckinDone), legend()),
        h('aside', { className: 'rail' }, waitingPanel(waiting), advicePanel())));
  }

  function noticeBox() {
    return h('section', { className: 'notice' + (notice.bad ? ' bad' : ''), role: 'status' },
      h('h2', {}, notice.title),
      iconBtn('close', 'Đóng thông báo', (e) => { notice = null; e.currentTarget.closest('.notice').remove(); }),
      h('ul', {}, notice.rows));
  }

  /** Chia cột song song khi 2 lịch trùng giờ (vd: lịch kiểm tra/đột xuất trùng giờ học TKB). */
  function layoutOverlaps(items) {
    const sorted = [...items]
      .map((item) => ({ item, a: Math.max(mins(item.startTime), START), b: Math.min(mins(item.endTime), END) }))
      .filter((x) => x.b > x.a)
      .sort((x, y) => Number(x.item.category === 'URGENT') - Number(y.item.category === 'URGENT') || x.a - y.a || x.b - y.b);

    const clusters = [];
    for (const entry of sorted) {
      const cluster = clusters.find((c) => c.some((e) => e.a < entry.b && entry.a < e.b));
      if (cluster) cluster.push(entry);
      else clusters.push([entry]);
    }

    const layout = new Map();
    for (const cluster of clusters) {
      const colEnds = [];
      const placed = [];
      for (const entry of cluster) {
        let col = colEnds.findIndex((end) => end <= entry.a);
        if (col === -1) {
          col = colEnds.length;
          colEnds.push(entry.b);
        } else {
          colEnds[col] = entry.b;
        }
        placed.push({ entry, col });
      }
      const cols = colEnds.length;
      for (const { entry, col } of placed) layout.set(entry.item, { col, cols });
    }
    return layout;
  }

  function weekGrid(week, tasks, pendingById, handleCheckinDone) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const now = nowVN();
    const pick = (date) => {
      picked = date;
      for (const el of panel.querySelectorAll('[data-date]')) el.classList.toggle('sel', el.dataset.date === date);
      dueLine.replaceChildren(...dueText(date));
      dueLine.hidden = !dueLine.childNodes.length;
    };
    const dueText = (date) => week.days.find((d) => d.date === date)?.deadlines.map((x) => h('div', {}, `Hạn ${x.time}: ${x.title}`)) || [];
    const dueLine = h('div', { className: 'daydue' });

    const heads = week.days.map((d) => h('button', { type: 'button', className: `day${d.date === today() ? ' today' : ''}${d.deadlines.length ? ' has' : ''}`, 'data-date': d.date, onclick: () => pick(d.date) },
      h('span', { className: 'd' }, d.dayOfWeek === 7 ? 'CN' : DAYS[d.dayOfWeek], h('b', {}, String(+d.date.slice(8)))),
      d.deadlines.slice(0, d.deadlines.length > 2 ? 1 : 2).map((x) => h('span', { className: 'due', title: `Hạn chót ${x.time}: ${x.title}` }, x.title)),
      d.deadlines.length > 2 && h('span', { className: 'due', title: d.deadlines.slice(1).map((x) => x.title).join(', ') }, `và ${d.deadlines.length - 1} hạn khác`)));

    let n = 0;
    const restWindows = Array.isArray(week.restWindows) ? week.restWindows : [];
    const cols = week.days.map((d, colIdx) => {
      const slots = week.slots.filter((s) => (s.isRecurring ? s.dayOfWeek === d.dayOfWeek : s.date === d.date));
      const slotLayout = layoutOverlaps(slots);
      const blocks = week.blocks.filter((b) => b.date === d.date).sort((a, b) => a.startTime.localeCompare(b.startTime));
      const restBands = restWindows.map((w) => {
        const a = Math.max(mins(w.startTime), START);
        const b = Math.min(mins(w.endTime), END);
        if (b <= a) return null;
        return h('div', {
          className: 'rest-band',
          'aria-hidden': 'true',
          title: `${w.label} (${w.startTime}–${w.endTime})`,
          style: { '--t': (a - START) / 60, '--l': (b - a) / 60 },
        }, colIdx === 0 || d.date === picked ? h('span', {}, w.label) : '');
      });
      const col = h('div', { className: `col${d.date === today() ? ' today' : d.date < today() ? ' past' : ''}`, 'data-date': d.date, onclick: (e) => {
        if (e.target !== col) return;
        const r = col.getBoundingClientRect();
        const at = START + Math.floor((((e.clientY - r.top) / r.height) * (END - START)) / 30) * 30;
        const past = `${d.date}T${hhmm(Math.min(at + 60, END))}` <= nowVN();
        busyDialog({ mode: past ? 'weekly' : 'urgent', date: d.date, start: Math.min(at, END - 60) });
      } },
        restBands,
        slots.map((s) => {
          const pos = slotLayout.get(s) || { col: 0, cols: 1 };
          return event(s, s.category, { onclick: () => slotDialog(s), col: pos.col, cols: pos.cols });
        }),
        blocks.map((b) => {
          const pendingItem = pendingById.get(b.id);
          return event(b, `${b.priority}${b.isOverdue ? ' late' : ''}${b.status === 'DONE' ? ' done' : ''}${pendingItem ? ' need-ck' : ''}${effect.drop && b.status !== 'DONE' ? ' drop' : ''}${effect.moved?.has(b.taskId) ? ' moved' : ''}`, { i: n++, onclick: () => blockDialog(b, byId.get(b.taskId), pendingItem, handleCheckinDone) });
        }));
      const m = mins(now.slice(11));
      if (d.date === today() && m >= START && m <= END) col.append(h('div', { className: 'now', style: { top: `calc(var(--h) * ${(m - START) / 60})` } }));
      return col;
    });
    const hours = h('div', { className: 'hours', 'aria-hidden': 'true' }, Array.from({ length: 15 }, (_, i) => h('span', { style: { top: `calc(var(--h) * ${i + 1})` } }, `${i + 8}:00`)));
    const panel = h('section', { className: 'panel week', 'aria-label': 'Lịch tuần' }, h('div', { className: 'days' }, h('span', { className: 'corner' }, week.days.some((d) => d.deadlines.length) && 'Hạn'), heads), dueLine, h('div', { className: 'grid' }, hours, cols));
    pick(week.days.some((d) => d.date === picked) ? picked : week.from);
    return panel;
  }

  function event(x, cls, { onclick, i = 0, col = 0, cols = 1 }) {
    const a = Math.max(mins(x.startTime), START);
    const b = Math.min(mins(x.endTime), END);
    if (b <= a) return null;
    const len = b - a;
    return h('button', { type: 'button', className: `ev ${cls}${len < 60 ? ' tiny' : len < 90 ? ' short' : ''}${cols > 1 ? ' split-ev' : ''}`, onclick, title: `${x.title}, ${x.startTime}–${x.endTime}`, style: { '--t': (a - START) / 60, '--l': len / 60, '--i': i, '--col': col, '--cols': cols, '--lines': len < 75 ? 1 : len < 120 ? 2 : 3 } },
      h('strong', {}, x.title), h('small', {}, len < 60 ? x.startTime : `${x.startTime}–${x.endTime}`), x.isOverdue && len >= 90 && h('small', {}, 'Trễ hạn'));
  }

  const legend = () => h('div', { className: 'key-bar' },
    h('div', { className: 'key' }, [['HIGH', 'Việc ưu tiên cao'], ['MEDIUM', 'vừa'], ['LOW', 'thấp'], ['STUDY', 'Giờ học'], ['LIFE', 'Sinh hoạt, làm thêm'], ['REST', 'Nghỉ trưa / Ăn tối'], ['URGENT', 'Đột xuất / Kiểm tra']].map(([c, t]) => h('span', {}, h('i', { className: c }), t))),
    h('button', { type: 'button', className: 'btn slim', onclick: () => busyDialog({ mode: 'weekly', date: picked || today() }) }, icon('plus', 16), 'Lịch cố định / Part-time'));

  function waitingPanel(waiting) {
    return h('section', { className: 'panel' },
      h('header', {}, h('h2', {}, 'Chờ xếp lịch'), h('button', { className: 'btn slim', onclick: () => taskDialog({ onSaved: load }) }, icon('plus', 16), 'Thêm việc')),
      waiting.length
        ? h('ul', { className: 'todo' }, waiting.map((t) => h('li', {}, h('button', { type: 'button', onclick: () => taskDialog({ task: t, onSaved: load }) }, h('strong', {}, t.title), h('span', { className: 'small muted' }, `${dur(t.durationMin)} · hạn ${dayName(t.deadline.slice(0, 10)).toLowerCase()} ${t.deadline.slice(11)}`)))))
        : h('p', { className: 'muted small' }, 'Không còn việc nào chờ. Thêm việc mới rồi bấm xếp lịch để đưa vào chỗ trống.'));
  }

  function advicePanel() {
    const list = h('div', {});
    const ask = h('button', { className: 'btn slim', onclick: () => busy(ask, 'Đang đọc lịch…', async () => { advice = await api.post('/schedule/ai-advice', { from }); fill(); }) }, 'Góp ý');
    const fill = () => list.replaceChildren(advice
      ? h('div', {},
          h('ul', { className: 'tips' }, advice.tips.map((t) => h('li', {}, t))),
          advice.source === 'sample'
            ? h('p', { className: 'small muted', style: { 'margin-top': '10px' } }, 'Bản mẫu, tính từ lịch của bạn (chưa nối API key).')
            : h('p', { className: 'small muted', style: { 'margin-top': '10px' } }, `Góp ý bởi AI (${advice.source === 'groq' ? 'Groq' : 'Gemini'}).`))
      : h('p', { className: 'small muted' }, 'Xem tuần này có ngày nào quá tải không.'));
    fill();
    return h('section', { className: 'panel' }, h('header', {}, h('h2', {}, 'Góp ý lịch'), ask), list);
  }

  // ---------- Hộp thoại ----------
  function blockDialog(b, t, pendingItem, handleCheckinDone) {
    if (!t) return;
    const done = t.status === 'DONE';
    const d = openDialog({
      title: b.title,
      body: [
        h('dl', { className: 'facts' },
          [['Giờ làm', `${b.startTime}–${b.endTime}, ${dayName(b.date).toLowerCase()}`], ['Hạn chót', `${t.deadline.slice(11)}, ${dayName(t.deadline.slice(0, 10)).toLowerCase()} (${timeLeft(t.deadline).toLowerCase()})`], ['Môn', t.subject || 'Khác'], ['Mức', PRIORITY[t.priority]]].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        pendingItem && h('p', { className: 'small ck-hint' }, 'Buổi này đã qua giờ. Bạn nên đánh dấu kết quả (Xong / Làm dở / Chưa làm) để app tự xếp lại nếu cần.'),
      ],
      submit: pendingItem ? 'Đánh dấu kết quả' : done ? 'Chưa xong' : 'Đánh dấu xong',
      extra: h('button', { type: 'button', className: 'btn push', onclick: () => { d.close(); taskDialog({ task: t, onSaved: load }); } }, 'Sửa'),
      onSubmit: async () => {
        if (pendingItem) {
          d.close();
          openCheckinDialog([pendingItem], { onDone: handleCheckinDone });
          return;
        }
        await api.patch('/tasks/' + t.id, { status: done ? 'TODO' : 'DONE' });
        toast(done ? 'Đã mở lại việc này' : 'Đã xong 1 việc');
        await load();
      },
    });
  }

  function slotDialog(s) {
    openDialog({
      title: s.title,
      body: h('p', {}, `${s.startTime}–${s.endTime}, ${s.isRecurring ? DAYS[s.dayOfWeek] + ' hằng tuần' : dayName(s.date).toLowerCase()}`),
      submit: s.isRecurring ? 'Xóa khỏi mọi tuần' : 'Xóa lịch này',
      submitClass: 'urgent',
      onSubmit: async () => {
        await api.del('/slots/' + s.id);
        toast('Đã xóa. Bấm xếp lịch nếu muốn dùng chỗ trống này.');
        await load();
      },
    });
  }

  /** Thêm giờ bận: đột xuất / lịch kiểm tra (1 lần, có xem trước) hoặc lịch cố định / part-time (nhiều thứ, nhiều ca). */
  function busyDialog({ mode, date, start }) {
    if (start == null) {
      const m = mins(nowVN().slice(11));
      start = date === today() ? Math.min(Math.max(Math.ceil(m / 30) * 30 + 30, START), END - 90) : 840;
    }
    const SHORT_DAYS = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const title = h('input', { name: 'title', autocomplete: 'off', placeholder: mode === 'urgent' ? 'Ví dụ: Họp nhóm, Kiểm tra giữa kỳ Cloud' : 'Ví dụ: Làm thêm quán cà phê, Tập gym' });
    const day = h('input', { type: 'date', value: date, min: today() });
    const t1 = h('input', { type: 'time', value: hhmm(start), step: 900 });
    const t2 = h('input', { type: 'time', value: hhmm(Math.min(start + 90, END)), step: 900 });
    const preview = h('div', { className: 'preview', 'aria-live': 'polite' });
    const dayBox = field('Ngày', day);
    const urgentTimeRow = h('div', { className: 'row' }, field('Bắt đầu', t1), field('Kết thúc', t2));
    const urgentHint = h('p', { className: 'small muted' }, 'Dùng cho việc đột xuất, họp gấp, hoặc lịch kiểm tra / thi trùng giờ học.');
    const kind = chips('Loại', 'cat', [['STUDY', 'Giờ học'], ['LIFE', 'Sinh hoạt, làm thêm']], mode === 'weekly' ? 'LIFE' : 'STUDY');

    // Nhiều ca giờ cho chế độ Lịch cố định / Part-time (mỗi ca chọn được nhiều thứ cùng lúc)
    const shifts = [{ days: new Set([dow(date)]), startTime: hhmm(start), endTime: hhmm(Math.min(start + 90, END)) }];
    const shiftsList = h('div', { className: 'shift-list' });
    const shiftSummary = h('p', { className: 'small muted' });
    const addShiftBtn = h('button', {
      type: 'button',
      className: 'btn slim',
      onclick: () => {
        shifts.push({ days: new Set(), startTime: '08:00', endTime: '12:00' });
        renderShifts();
      },
    }, icon('plus', 16), 'Thêm ca giờ khác');
    const weeklyBox = h('div', { className: 'weekly-box' }, shiftsList, h('div', { className: 'shift-foot' }, addShiftBtn, shiftSummary));

    function renderShifts() {
      const totalSlots = shifts.reduce((sum, s) => sum + s.days.size, 0);
      shiftSummary.textContent = totalSlots ? `Tổng: ${totalSlots} buổi cố định mỗi tuần` : 'Chọn ít nhất 1 thứ trong tuần';
      shiftsList.replaceChildren(...shifts.map((sh, idx) => {
        const st = h('input', { type: 'time', value: sh.startTime, step: 900, 'aria-label': 'Giờ bắt đầu ca', onchange: () => { sh.startTime = st.value; if (en.value <= st.value) { en.value = hhmm(Math.min(mins(st.value) + 90, 1439)); sh.endTime = en.value; } } });
        const en = h('input', { type: 'time', value: sh.endTime, step: 900, 'aria-label': 'Giờ kết thúc ca', onchange: () => { sh.endTime = en.value; } });
        return h('div', { className: 'shift-card' },
          h('div', { className: 'shift-top' },
            h('span', { className: 'small muted' }, shifts.length > 1 ? `Ca ${idx + 1}: chọn các thứ` : 'Chọn các thứ lặp lại hằng tuần'),
            shifts.length > 1 && iconBtn('trash', 'Xóa ca này', () => { shifts.splice(idx, 1); renderShifts(); })),
          h('div', { className: 'day-picks', role: 'group', 'aria-label': 'Chọn các thứ' },
            [1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
              const on = sh.days.has(dayNum);
              return h('button', {
                type: 'button',
                className: 'day-pill' + (on ? ' on' : ''),
                'aria-pressed': String(on),
                onclick: () => { on ? sh.days.delete(dayNum) : sh.days.add(dayNum); renderShifts(); },
              }, SHORT_DAYS[dayNum]);
            })),
          h('div', { className: 'row' }, field('Bắt đầu', st), field('Kết thúc', en)));
      }));
    }

    const body = () => ({ title: title.value, date: day.value, startTime: t1.value, endTime: t2.value });
    let seq = 0;

    async function refresh() {
      if (mode !== 'urgent') return;
      if (!day.value || !t1.value || !t2.value || t1.value >= t2.value) {
        preview.replaceChildren(h('p', { className: 'muted' }, 'Chọn ngày và giờ kết thúc sau giờ bắt đầu để xem trước ảnh hưởng.'));
        return;
      }
      const my = ++seq;
      let kids;
      try {
        const r = await api.post('/schedule/urgent', { ...body(), title: title.value.trim() || 'Đột xuất', preview: true });
        const late = r.changes.filter((c) => c.isOverdue).length;
        kids = [
          h('h3', {}, r.changes.length ? `Sẽ dời ${r.changes.length} việc${late ? `, ${late} việc trễ hạn` : ', tất cả vẫn kịp hạn'}` : 'Không việc nào bị ảnh hưởng'),
          r.changes.length > 0 && h('ul', {}, r.changes.map(moveRow)),
          ...r.conflicts.map((c) => h('p', { className: 'move' }, `Trùng giờ với ${c.title} (${c.startTime}–${c.endTime}). Lịch cố định giữ nguyên các tuần sau, buổi này sẽ hiển thị song song cạnh lịch học.`)),
        ];
      } catch (e) {
        kids = [h('p', { className: 'muted' }, e.message)];
      }
      if (my === seq) preview.replaceChildren(...kids.filter(Boolean));
    }

    const sync = () => {
      const urgent = mode === 'urgent';
      dayBox.hidden = urgentTimeRow.hidden = urgentHint.hidden = preview.hidden = !urgent;
      weeklyBox.hidden = kind.hidden = urgent;
      for (const el of [dayBox, urgentTimeRow, urgentHint, preview, weeklyBox, kind]) el.style.display = el.hidden ? 'none' : '';
      title.placeholder = urgent ? 'Ví dụ: Họp nhóm, Kiểm tra giữa kỳ Cloud' : 'Ví dụ: Làm thêm quán cà phê, Tập gym';
      if (!urgent) renderShifts();
      if (d) {
        d.heading.textContent = urgent ? 'Lịch đột xuất / Kiểm tra' : 'Thêm lịch cố định / Part-time';
        d.ok.textContent = urgent ? 'Thêm và dời lịch' : 'Lưu vào mọi tuần';
        d.ok.className = 'btn ' + (urgent ? 'urgent solid' : 'primary');
      }
      refresh();
    };
    let d;
    d = openDialog({
      title: ' ', submit: ' ',
      body: [
        chips('Loại lịch', 'mode', [['urgent', '1 lần (Đột xuất / Thi)'], ['weekly', 'Hằng tuần (Cố định / Part-time)']], mode, (e) => { mode = e.target.value; sync(); }),
        field('Tên', title), urgentHint, dayBox, urgentTimeRow, kind, weeklyBox, preview,
      ],
      onSubmit: async (form) => {
        const urgent = mode === 'urgent';
        if (urgent) {
          const r = await api.post('/schedule/urgent', body());
          effect = { moved: new Set(r.changes.map((c) => c.taskId)) };
          const late = r.changes.some((c) => c.isOverdue);
          notice = r.changes.length ? { bad: late, title: `Đã dời ${r.changes.length} việc vì "${r.slot.title}"`, rows: r.changes.map(moveRow) } : null;
          from = mondayOf(r.slot.date);
          picked = r.slot.date;
          toast(`Đã thêm "${r.slot.title}"`);
          await load();
          return;
        }
        const name = title.value.trim();
        if (!name) throw new Error('Bạn chưa nhập tên lịch.');
        const cat = form.elements.cat.value;
        const slotsPayload = [];
        for (const sh of shifts) {
          if (!sh.startTime || !sh.endTime || sh.startTime >= sh.endTime) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
          for (const dayOfWeek of [...sh.days].sort((a, b) => a - b)) {
            slotsPayload.push({ title: name, category: cat, dayOfWeek, startTime: sh.startTime, endTime: sh.endTime });
          }
        }
        if (!slotsPayload.length) throw new Error('Hãy chọn ít nhất 1 thứ trong tuần.');
        const r = await api.post('/slots/bulk', { slots: slotsPayload });
        if (!r.added.length && r.skipped.length) throw new Error(r.skipped[0].reason);
        effect = { moved: new Set(r.changes.map((c) => c.taskId)) };
        const late = r.changes.some((c) => c.isOverdue);
        notice = r.changes.length ? { bad: late, title: `Đã dời ${r.changes.length} việc vì "${name}"`, rows: r.changes.map(moveRow) } : null;
        toast(r.skipped.length ? `Đã thêm ${r.added.length} buổi, bỏ qua ${r.skipped.length} buổi trùng giờ.` : `Đã thêm ${r.added.length} buổi cố định hằng tuần.`);
        await load();
      },
    });
    for (const el of [day, t1, t2]) el.addEventListener('change', refresh);
    t1.addEventListener('change', () => { if (t1.value && t2.value <= t1.value) { t2.value = hhmm(Math.min(mins(t1.value) + 90, 1439)); refresh(); } });
    sync();
    title.focus();
  }

  await load();
}
