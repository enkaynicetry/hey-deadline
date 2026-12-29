// Nhập Thời khóa biểu từ ảnh chụp (tự quy đổi 12 tiết HCMUTE qua AI)
import { api } from './api.js';
import { h, icon, iconBtn, toast, busy, DAYS } from './ui.js';

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được file ảnh này.'));
    reader.readAsDataURL(file);
  });
}

export function openTimetableDialog({ onSaved }) {
  let fileInfo = null; // { name, size, mimeType, dataUrl }
  let parsed = null; // { source, rows: [{ checked, title, dayOfWeek, startTime, endTime }] }

  const err = h('p', { className: 'error', role: 'alert' });
  const body = h('div', { className: 'tt-body' });
  const saveBtn = h('button', { type: 'button', className: 'btn primary', style: { display: 'none' } }, 'Lưu vào lịch');
  const close = () => dlg.close();

  const dlg = h('dialog', { className: 'wide', 'aria-labelledby': 'tt-title', onclose: () => dlg.remove(), onmousedown: (e) => e.target === dlg && close() },
    h('div', { className: 'ck-wrap' },
      h('div', { className: 'top' },
        h('h2', { id: 'tt-title' }, 'Nhập thời khóa biểu từ ảnh'),
        iconBtn('close', 'Đóng', close)),
      body,
      err,
      h('footer', {},
        h('button', { type: 'button', className: 'btn quiet', onclick: close }, 'Đóng'),
        saveBtn)));

  async function pickImage(file) {
    err.textContent = '';
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) {
      err.textContent = 'Chỉ nhận ảnh PNG, JPG hoặc WebP.';
      return;
    }
    if (file.size > MAX_BYTES) {
      err.textContent = 'Ảnh lớn hơn 5 MB. Hãy chọn ảnh nhẹ hơn.';
      return;
    }
    try {
      const dataUrl = await readDataUrl(file);
      fileInfo = { name: file.name, size: file.size, mimeType: file.type, dataUrl };
      parsed = null;
      render();
    } catch (e) {
      err.textContent = e.message;
    }
  }

  function updateSaveButton() {
    if (!parsed) {
      saveBtn.style.display = 'none';
      return;
    }
    const count = parsed.rows.filter((r) => r.checked).length;
    saveBtn.style.display = '';
    saveBtn.disabled = count === 0;
    saveBtn.textContent = count ? `Lưu ${count} buổi vào lịch` : 'Chọn ít nhất 1 buổi';
  }

  saveBtn.addEventListener('click', () => busy(saveBtn, 'Đang lưu lịch…', async () => {
    err.textContent = '';
    const chosen = parsed.rows.filter((r) => r.checked);
    if (!chosen.length) {
      err.textContent = 'Hãy chọn ít nhất 1 buổi học để lưu.';
      return;
    }
    const payload = chosen.map((r) => ({
      title: r.title.trim(),
      category: 'STUDY',
      dayOfWeek: Number(r.dayOfWeek),
      startTime: r.startTime,
      endTime: r.endTime,
    }));
    const res = await api.post('/slots/bulk', { slots: payload });
    const msg = res.skipped.length
      ? `Đã thêm ${res.added.length} buổi học, bỏ qua ${res.skipped.length} buổi trùng giờ.`
      : `Đã thêm ${res.added.length} buổi học vào lịch cố định.`;
    toast(msg);
    close();
    await onSaved?.(res);
  }));

  function renderRow(row, index) {
    const cb = h('input', { type: 'checkbox', checked: row.checked, 'aria-label': `Chọn ${row.title || 'buổi học'}`, onchange: () => { row.checked = cb.checked; updateSaveButton(); } });
    const title = h('input', { type: 'text', value: row.title, placeholder: 'Tên môn học', 'aria-label': 'Tên môn học', oninput: () => { row.title = title.value; } });
    const day = h('select', { 'aria-label': 'Thứ', onchange: () => { row.dayOfWeek = Number(day.value); } },
      DAYS.slice(1).map((name, i) => h('option', { value: i + 1, selected: i + 1 === row.dayOfWeek }, name)));
    const start = h('input', { type: 'time', value: row.startTime, 'aria-label': 'Giờ bắt đầu', onchange: () => { row.startTime = start.value; } });
    const end = h('input', { type: 'time', value: row.endTime, 'aria-label': 'Giờ kết thúc', onchange: () => { row.endTime = end.value; } });

    return h('div', { className: 'tt-row' },
      cb,
      title,
      day,
      h('div', { className: 'tt-times' }, start, h('span', { className: 'muted' }, '–'), end),
      iconBtn('trash', 'Xóa dòng này', () => {
        parsed.rows.splice(index, 1);
        render();
      }));
  }

  function render() {
    const fileInput = h('input', {
      type: 'file',
      accept: '.png,.jpg,.jpeg,.webp',
      'aria-label': 'Chọn ảnh thời khóa biểu',
      onchange: () => { pickImage(fileInput.files[0]); fileInput.value = ''; },
    });

    const drop = h('div', {
      className: 'dropzone tt-drop',
      ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); },
      ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); pickImage(e.dataTransfer.files[0]); },
    },
      h('strong', {}, fileInfo ? 'Chọn ảnh TKB khác' : 'Chọn hoặc thả ảnh thời khóa biểu vào đây'),
      h('span', { className: 'small muted' }, 'PNG, JPG, WebP (≤ 5 MB) · Tự quy đổi 12 tiết trường (07:30–17:30)'),
      fileInput);

    const scanBtn = fileInfo && h('button', {
      type: 'button',
      className: 'btn primary',
      onclick: () => busy(scanBtn, 'AI đang đọc thời khóa biểu…', async () => {
        err.textContent = '';
        const res = await api.post('/slots/parse-timetable', {
          imageBase64: fileInfo.dataUrl,
          mimeType: fileInfo.mimeType,
        });
        parsed = {
          source: res.source,
          rows: (res.slots || []).map((s) => ({ checked: true, title: s.title, dayOfWeek: s.dayOfWeek, startTime: s.startTime, endTime: s.endTime })),
        };
        if (!parsed.rows.length) {
          err.textContent = 'AI chưa tìm thấy buổi học rõ ràng trong ảnh này. Bạn có thể thử ảnh nét hơn hoặc bấm "+ Thêm buổi" bên dưới.';
        }
        render();
      }),
    }, icon('image', 18), parsed ? 'Đọc lại ảnh này' : 'AI đọc thời khóa biểu');

    const previewBox = fileInfo && h('div', { className: 'tt-preview' },
      h('img', { src: fileInfo.dataUrl, alt: 'Xem trước thời khóa biểu' }),
      h('div', { className: 'tt-meta' },
        h('strong', {}, fileInfo.name),
        h('span', { className: 'small muted' }, `${Math.max(1, Math.round(fileInfo.size / 1024))} KB`),
        scanBtn));

    const resultsBox = parsed && h('div', { className: 'tt-results' },
      h('div', { className: 'tt-res-head' },
        h('div', {},
          h('strong', {}, `Kiểm tra lại trước khi lưu (${parsed.rows.length} buổi)`),
          h('span', { className: 'ai-pill' }, `AI: ${parsed.source === 'groq' ? 'Groq' : 'Gemini'}`)),
        h('button', {
          type: 'button',
          className: 'btn slim',
          onclick: () => {
            parsed.rows.push({ checked: true, title: '', dayOfWeek: 1, startTime: '07:30', endTime: '09:45' });
            render();
          },
        }, icon('plus', 16), 'Thêm buổi')),
      parsed.rows.length
        ? h('div', { className: 'tt-list' }, parsed.rows.map((row, i) => renderRow(row, i)))
        : h('p', { className: 'small muted' }, 'Chưa có buổi học nào trong danh sách.'));

    body.replaceChildren(...[drop, previewBox, resultsBox].filter(Boolean));
    updateSaveButton();
  }

  document.body.append(dlg);
  render();
  dlg.showModal();
}
