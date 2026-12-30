// Danh sách công việc và hộp thoại thêm/sửa việc
import { api } from './api.js';
import { h, icon, iconBtn, toast, openDialog, field, chips, PRIORITY, today, addDays, dow, dur, dayName, timeLeft, minutesUntil } from './ui.js';

const LENGTHS = [[30, '30 phút'], [60, '1 giờ'], [90, '1 giờ 30'], [120, '2 giờ'], [150, '2 giờ 30'], [180, '3 giờ'], [240, '4 giờ']];
const TOTAL_LENGTHS = [[180, '3 giờ'], [240, '4 giờ'], [300, '5 giờ'], [360, '6 giờ'], [480, '8 giờ']];
const SESSION_LENGTHS = [[60, '1 giờ'], [90, '1 giờ 30'], [120, '2 giờ']];

function previewSplitText(totalMin, sessionMin) {
  let left = totalMin;
  const parts = [];
  while (left > 0) {
    if (left <= sessionMin) { parts.push(left); break; }
    if (left - sessionMin < 30) {
      const half = Math.ceil(left / 2 / 15) * 15;
      parts.push(half, left - half);
      break;
    }
    parts.push(sessionMin);
    left -= sessionMin;
  }
  const allSame = parts.every((p) => p === parts[0]);
  const desc = allSame ? `${parts.length} buổi × ${dur(parts[0])}` : `${parts.length} buổi (${parts.map(dur).join(', ')})`;
  return `Sẽ tạo ${desc}, tự động rải mỗi ngày 1 buổi trước hạn chót.`;
}

/** Gợi ý tên môn từ các việc đã có */
export async function subjectInput(value = '') {
  const [tasks, slots] = await Promise.all([api.get('/tasks'), api.get('/slots')]).catch(() => [[], []]);
  const names = [...new Set([...tasks.map((t) => t.subject), ...slots.filter((s) => s.category === 'STUDY').map((s) => s.title)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'vi'));
  const list = h('datalist', { id: 'subjects' }, names.map((n) => h('option', { value: n })));
  const input = h('input', { name: 'subject', value, autocomplete: 'off' });
  input.setAttribute('list', 'subjects');
  return { input, list };
}

/** task có id: sửa. Không có id: thêm mới (có thể điền sẵn, ví dụ từ tài liệu). */
export async function taskDialog({ task = {}, onSaved }) {
  const editing = Boolean(task.id);
  const { input: subject, list } = await subjectInput(task.subject);
  const title = h('input', { name: 'title', value: task.title || '', autocomplete: 'off', placeholder: 'Ví dụ: Ôn thi giữa kỳ Cloud' });
  const [d0, t0] = (task.deadline || `${addDays(today(), 2)}T23:59`).split('T');
  const date = h('input', { type: 'date', value: d0 });
  const time = h('input', { type: 'time', value: t0 });
  const important = h('input', { type: 'checkbox', checked: task.important === true });
  const splitCheck = !editing && h('input', { type: 'checkbox', checked: false });
  const sunday = addDays(today(), 7 - dow(today()));
  const quick = [['Hôm nay', today()], ['Ngày mai', addDays(today(), 1)], ['Chủ nhật', sunday]];
  const mark = () => form.querySelectorAll('[name=quick]').forEach((r) => (r.checked = r.value === date.value));
  const lengths = LENGTHS.some(([m]) => m === (task.durationMin || 60)) ? LENGTHS : [...LENGTHS, [task.durationMin, dur(task.durationMin)]];

  const singleDurBox = h('div', { className: 'dur-box' },
    chips('Cần bao lâu', 'len', lengths, task.durationMin || 60),
    h('p', { className: 'small muted' }, 'App sẽ tự tìm 1 khoảng trống đúng thời lượng này trước hạn chót.'));

  const splitNote = h('p', { className: 'small split-preview' });
  const updateSplitNote = () => {
    const tot = Number(form?.elements.totalLen?.value || 360);
    const ses = Number(form?.elements.sesLen?.value || 90);
    splitNote.textContent = previewSplitText(tot, ses);
  };
  const splitDurBox = !editing && h('div', { className: 'dur-box', style: { display: 'none' } },
    chips('Tổng thời gian cần', 'totalLen', TOTAL_LENGTHS, 360, updateSplitNote),
    chips('Mỗi buổi học', 'sesLen', SESSION_LENGTHS, 90, updateSplitNote),
    splitNote);

  const syncSplit = () => {
    if (!splitCheck) return;
    const on = splitCheck.checked;
    singleDurBox.style.display = on ? 'none' : '';
    splitDurBox.style.display = on ? '' : 'none';
    if (on) updateSplitNote();
  };
  if (splitCheck) splitCheck.addEventListener('change', syncSplit);

  const { form, close } = openDialog({
    title: editing ? 'Sửa việc' : 'Thêm việc',
    submit: editing ? 'Lưu' : 'Thêm việc',
    body: [
      field('Việc cần làm', title), field('Môn hoặc nhãn', subject), list,
      splitCheck && h('label', { className: 'check' }, splitCheck, 'Chia thành nhiều buổi (bài ôn thi / đồ án dài)'),
      singleDurBox,
      splitDurBox,
      chips('Hạn chót', 'quick', quick.map(([n, d]) => [d, n]), d0, (e) => (date.value = e.target.value)),
      h('div', { className: 'row' }, field('Ngày', date), field('Giờ', time)),
      chips('Ưu tiên', 'pri', [['HIGH', 'Cao'], ['MEDIUM', 'Vừa'], ['LOW', 'Thấp']], task.priority || 'MEDIUM'),
      h('label', { className: 'check' }, important, 'Quan trọng, nhắc tôi qua email'),
    ],
    extra: editing && h('button', { type: 'button', className: 'btn urgent push', onclick: async () => {
      try {
        await api.del('/tasks/' + task.id);
        close();
        toast(`Đã xóa "${task.title}"`);
        await onSaved?.();
      } catch (e) { toast(e.message, true); }
    } }, 'Xóa'),
    onSubmit: async (f) => {
      const common = { title: title.value, subject: subject.value, priority: f.elements.pri.value, deadline: `${date.value}T${time.value}`, important: important.checked };
      if (!editing && splitCheck?.checked) {
        const res = await api.post('/tasks/split', { ...common, totalMin: +f.elements.totalLen.value, sessionMin: +f.elements.sesLen.value });
        toast(`Đã tạo ${res.tasks.length} buổi học. Bấm "Xếp lịch" để tự rải vào các ngày.`);
        await onSaved?.(res.tasks);
        return;
      }
      const body = { ...common, durationMin: +f.elements.len.value };
      const saved = editing ? await api.patch('/tasks/' + task.id, body) : await api.post('/tasks', body);
      const lost = editing && task.status === 'SCHEDULED' && saved.status === 'TODO';
      toast(lost ? 'Đã lưu. Việc này cần xếp lịch lại.' : editing ? 'Đã lưu' : 'Đã thêm việc');
      await onSaved?.(saved);
    },
  });
  date.addEventListener('change', mark);
  updateSplitNote();
  title.focus();
}

export async function tasksPage(box, { refreshBadge }) {
  let filter = '';

  async function load() {
    const [tasks, blocks] = await Promise.all([api.get('/tasks'), Promise.all([0, 7, 14].map((n) => api.get('/schedule?from=' + addDays(today(), n)))).then((w) => w.flatMap((x) => x.blocks))]);
    draw(tasks, new Map(blocks.map((b) => [b.taskId, b])));
    refreshBadge().catch(() => {});
  }
  const change = async (t, body, msg) => {
    try {
      await api.patch('/tasks/' + t.id, body);
      if (msg) toast(msg);
    } catch (e) { toast(e.message, true); }
    await load();
  };

  function draw(all, blockOf) {
    const subjects = [...new Set(all.map((t) => t.subject || 'Khác'))].sort((a, b) => a.localeCompare(b, 'vi'));
    if (!subjects.includes(filter)) filter = '';
    const tasks = all.filter((t) => !filter || (t.subject || 'Khác') === filter).sort((a, b) => a.deadline.localeCompare(b.deadline));
    const open = tasks.filter((t) => t.status !== 'DONE');
    const left = (t) => minutesUntil(t.deadline);
    const groups = [
      ['Quá hạn', open.filter((t) => left(t) < 0), 'bad'],
      ['Trong 24 giờ tới', open.filter((t) => left(t) >= 0 && left(t) <= 1440)],
      ['Trong 7 ngày tới', open.filter((t) => left(t) > 1440 && left(t) <= 10080)],
      ['Sau đó', open.filter((t) => left(t) > 10080)],
      ['Đã xong', tasks.filter((t) => t.status === 'DONE')],
    ].filter(([, list]) => list.length);
    const add = () => taskDialog({ onSaved: load });
    const total = open.reduce((s, t) => s + t.durationMin, 0);

    box.replaceChildren(
      h('div', { className: 'head' },
        h('div', {}, h('h1', {}, 'Công việc'), h('p', {}, open.length ? `Còn ${open.length} việc, tổng ${dur(total)}` : 'Không còn việc nào đang chờ')),
        h('div', { className: 'acts' }, h('button', { className: 'btn primary', onclick: add }, icon('plus'), 'Thêm việc'))),
      subjects.length > 1 ? h('div', { className: 'filters', role: 'group', 'aria-label': 'Lọc theo môn' }, ['', ...subjects].map((s) => h('button', { type: 'button', 'aria-pressed': String(filter === s), onclick: () => { filter = s; draw(all, blockOf); } }, s || 'Tất cả'))) : '',
      ...(groups.length ? groups.map(([name, list, cls]) => h('section', { className: 'group ' + (cls || '') }, h('h2', {}, name, h('span', {}, String(list.length))), h('div', { className: 'panel' }, list.map((t) => row(t, blockOf.get(t.id)))))) : [h('div', { className: 'panel empty' }, h('h2', {}, 'Chưa có việc nào'), h('p', {}, 'Thêm bài tập, buổi ôn thi hay việc nhà. App sẽ tìm giờ trống để bạn làm trước hạn.'), h('button', { className: 'btn primary', onclick: add }, 'Thêm việc đầu tiên'))]));
  }

  function row(t, block) {
    const done = t.status === 'DONE';
    const soon = !done && minutesUntil(t.deadline) <= 1440;
    return h('article', { className: 'task' + (done ? ' done' : '') },
      h('label', { className: 'tick' }, h('span', { className: 'sr' }, `Đánh dấu xong: ${t.title}`), h('input', { type: 'checkbox', checked: done, onchange: () => change(t, { status: done ? 'TODO' : 'DONE' }, done ? 'Đã mở lại việc này' : 'Đã xong 1 việc') })),
      h('div', {},
        h('div', { className: 't' }, t.title),
        h('div', { className: 'meta' }, !done && h('span', { className: 'tag ' + t.priority }, PRIORITY[t.priority]), h('span', {}, t.subject || 'Khác'), h('span', {}, dur(t.durationMin)),
          !done && h('span', {}, block ? `Làm lúc ${block.startTime}, ${dayName(block.date).toLowerCase()}` : 'Chưa xếp giờ'))),
      h('div', { className: 'when' + (soon ? ' bad' : '') }, h('b', {}, done ? '' : timeLeft(t.deadline)), ' ', h('span', { className: 'muted small' }, `Hạn ${t.deadline.slice(11)}, ${dayName(t.deadline.slice(0, 10)).toLowerCase()}`)),
      h('div', { className: 'acts' },
        iconBtn('star', t.important ? 'Bỏ đánh dấu quan trọng' : 'Đánh dấu quan trọng', () => change(t, { important: !t.important }), t.important ? 'on' : ''),
        iconBtn('edit', 'Sửa', () => taskDialog({ task: t, onSaved: load }))));
  }

  await load();
}
