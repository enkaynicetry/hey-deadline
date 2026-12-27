// Kho tài liệu: tải lên, tóm tắt, trắc nghiệm, deadline tìm thấy
import { api, uploadFile } from './api.js';
import { h, icon, iconBtn, toast, busy, openDialog, field, dur, dayName, PRIORITY } from './ui.js';
import { subjectInput, taskDialog } from './tasks.js';

const ext = (n) => n.split('.').pop().toUpperCase().slice(0, 4);
const size = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`);
const quizState = new Map(); // giữ bài đang làm khi chuyển tab

export async function docsPage(box, { refreshBadge }) {
  let docs = [];
  let openId = null;
  let tab = 'summary';

  async function load(id = openId) {
    docs = await api.get('/documents');
    openId = docs.some((d) => d.id === id) ? id : docs[0]?.id;
    draw();
  }

  async function pickFile(file) {
    if (!file) return;
    const { input, list } = await subjectInput(docs.find((d) => d.id === openId)?.subject);
    openDialog({
      title: 'Tải tài liệu lên',
      submit: 'Tải lên',
      body: [h('p', {}, `${file.name} (${size(file.size)})`), field('Môn học', input), list],
      onSubmit: async () => {
        const doc = await uploadFile(file, input.value);
        toast('Đã tải lên');
        tab = 'summary';
        await load(doc.id);
      },
    });
  }

  function draw() {
    const file = h('input', { type: 'file', accept: '.pdf,.txt,.md,.png,.jpg,.jpeg', 'aria-label': 'Chọn tài liệu để tải lên', onchange: () => { pickFile(file.files[0]); file.value = ''; } });
    const drop = h('div', { className: 'dropzone', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); pickFile(e.dataTransfer.files[0]); } },
      h('strong', {}, 'Chọn hoặc thả file vào đây'), h('span', { className: 'small muted' }, 'PDF, TXT, MD, PNG, JPG, tối đa 15 MB'), file);
    const bySubject = Map.groupBy(docs, (d) => d.subject);
    const doc = docs.find((d) => d.id === openId);
    box.replaceChildren(
      h('div', { className: 'head' }, h('div', {}, h('h1', {}, 'Tài liệu'), h('p', {}, 'Tải tài liệu lên để lấy ý chính, câu hỏi ôn tập và hạn nộp.'))),
      h('div', { className: 'docs' },
        h('div', {}, drop, docs.length > 0 && h('div', { className: 'panel shelf' }, [...bySubject].map(([s, list]) => h('section', {}, h('h2', {}, s), list.map((d) =>
          h('button', { type: 'button', 'aria-current': d.id === openId && 'true', onclick: () => { openId = d.id; tab = 'summary'; draw(); if (innerWidth <= 900) box.querySelector('.reader').scrollIntoView({ block: 'start' }); } },
            h('span', { className: 'ext' }, ext(d.fileName)), h('span', {}, h('strong', {}, d.fileName), h('span', { className: 'small muted' }, d.status === 'ANALYZED' ? 'Đã phân tích' : 'Chưa phân tích')))))))),
        doc ? reader(doc) : h('div', { className: 'panel empty' }, h('h2', {}, 'Chưa có tài liệu'), h('p', {}, 'Bắt đầu bằng đề cương hoặc slide của môn sắp thi.'))));
  }

  function reader(doc) {
    const run = h('button', { className: 'btn primary', onclick: () => busy(run, 'Đang đọc tài liệu…', async () => { await api.post(`/documents/${doc.id}/analyze`); quizState.delete(doc.id); await load(doc.id); }) }, 'Phân tích bằng AI');
    const head = h('header', {},
      h('div', {}, h('h1', {}, doc.fileName), h('p', { className: 'muted small' }, `${doc.subject} · ${size(doc.size)}`)),
      h('div', { style: { display: 'flex', gap: '4px' } },
        h('button', { className: 'btn slim', onclick: async () => {
          const w = window.open('', '_blank'); // mở trước để trình duyệt không chặn popup
          try { const { url } = await api.get(`/documents/${doc.id}/download-url`); w ? (w.opener = null, w.location = url) : (location.href = url); } catch (e) { w?.close(); toast(e.message, true); }
        } }, 'Mở file'),
        iconBtn('trash', 'Xóa tài liệu', () => openDialog({ title: 'Xóa tài liệu?', body: h('p', {}, `"${doc.fileName}" và phần phân tích sẽ bị xóa hẳn.`), submit: 'Xóa tài liệu', submitClass: 'urgent solid', onSubmit: async () => { await api.del('/documents/' + doc.id); toast('Đã xóa tài liệu'); await load(); } }))));

    if (doc.status !== 'ANALYZED') {
      return h('article', { className: 'panel reader' }, head, h('div', { style: { display: 'grid', gap: '14px', 'justify-items': 'start', 'padding-top': '6px' } },
        h('p', { style: { 'max-width': '56ch' } }, 'AI sẽ tóm tắt ý chính, soạn 5 câu trắc nghiệm và tìm các hạn nộp có trong tài liệu.'), run));
    }
    const TABS = { summary: ['Ý chính', summary], quiz: ['Trắc nghiệm', quiz], tasks: [`Hạn nộp (${doc.aiExtractedTasks.length})`, found] };
    const body = h('div', { role: 'tabpanel' });
    const bar = h('div', { className: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([id, [name]]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => pick(id) }, name)));
    const pick = (id) => {
      tab = id;
      for (const b of bar.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
      TABS[id][1](doc, body);
    };
    pick(tab);
    return h('article', { className: 'panel reader' }, head, bar, doc.aiSource === 'sample' && h('p', { className: 'sample' }, 'Kết quả mẫu, chưa nối Gemini nên không phản ánh nội dung file này.'), body);
  }

  const summary = (doc, el) => el.replaceChildren(h('ul', { className: 'points' }, doc.aiSummary.map((s) => h('li', {}, s))));

  /** Trắc nghiệm: từng câu một, chấm ngay, xem lại câu sai ở cuối. */
  function quiz(doc, el) {
    const q = doc.aiQuiz;
    const st = quizState.get(doc.id) || { i: 0, picks: [] };
    quizState.set(doc.id, st);
    const right = st.picks.filter((p, i) => p === q[i].answer).length;
    const steps = h('div', { className: 'steps', 'aria-hidden': 'true' }, q.map((x, i) => h('i', { className: st.picks[i] != null ? (st.picks[i] === x.answer ? 'ok' : 'no') : i === st.i ? 'cur' : '' })));
    if (st.i >= q.length) {
      const wrong = q.filter((x, i) => st.picks[i] !== x.answer);
      el.replaceChildren(h('div', { className: 'quiz' }, steps, h('p', { className: 'score' }, `${right}/${q.length}`),
        wrong.length ? h('div', {}, h('h2', { style: { 'font-size': '16px', 'margin-bottom': '10px' } }, 'Câu cần xem lại'), h('ul', { className: 'points' }, wrong.map((x) => h('li', {}, h('strong', {}, x.question), h('br'), `${x.options[x.answer]}. ${x.explain}`)))) : h('p', {}, 'Bạn trả lời đúng hết.'),
        h('div', {}, h('button', { className: 'btn', onclick: () => { quizState.delete(doc.id); quiz(doc, el); } }, 'Làm lại'))));
      return;
    }
    const x = q[st.i];
    const pick = st.picks[st.i];
    const answered = pick != null;
    const next = answered && h('button', { className: 'btn primary', onclick: () => { st.i++; quiz(doc, el); } }, st.i === q.length - 1 ? 'Xem kết quả' : 'Câu tiếp theo');
    el.replaceChildren(h('div', { className: 'quiz' }, steps, h('p', { className: 'muted small' }, `Câu ${st.i + 1} trên ${q.length}`), h('h2', {}, x.question),
      h('div', { className: 'opts' }, x.options.map((o, i) => h('button', { type: 'button', disabled: answered, className: answered ? (i === x.answer ? 'ok' : i === pick ? 'no' : '') : '', onclick: () => { st.picks[st.i] = i; quiz(doc, el); } }, o, answered && i === x.answer && h('em', {}, 'Đáp án đúng'), answered && i === pick && i !== x.answer && h('em', {}, 'Bạn chọn')))),
      answered && h('p', { role: 'status' }, x.explain), next && h('div', {}, next)));
    next && next.focus();
  }

  function found(doc, el) {
    if (!doc.aiExtractedTasks.length) return el.replaceChildren(h('p', { className: 'muted' }, 'Tài liệu này không nhắc tới hạn nộp nào.'));
    el.replaceChildren(h('ul', { className: 'found' }, doc.aiExtractedTasks.map((t) => {
      const add = h('button', { className: 'btn', onclick: () => taskDialog({ task: { ...t, important: true }, onSaved: () => { add.replaceChildren('Đã thêm'); add.disabled = true; refreshBadge().catch(() => {}); } }) }, icon('plus', 16), 'Thêm vào việc cần làm');
      return h('li', {}, h('div', {}, h('strong', {}, t.title), h('p', { className: 'small muted' }, `Hạn ${t.deadline.slice(11)}, ${dayName(t.deadline.slice(0, 10)).toLowerCase()} · ${dur(t.durationMin)} · ${PRIORITY[t.priority].toLowerCase()}`)), add);
    })));
  }

  await load();
}
