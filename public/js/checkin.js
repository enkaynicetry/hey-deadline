// B3: Dải nhắc và hộp thoại đánh dấu kết quả (tối đa 2 lần bấm cho mỗi việc)
import { api } from './api.js';
import { h, icon, toast, dur, dayName } from './ui.js';

export const REASONS = [
  ['URGENT', 'Việc đột xuất'],
  ['UNDERESTIMATED', 'Không đủ giờ'],
  ['TIRED', 'Mệt'],
  ['FORGOT', 'Quên'],
  ['OTHER', 'Khác'],
];

const REMAINING_OPTS = [30, 45, 60, 90, 120, 150, 180, 240];

/** Dải nhắc trên màn hình Lịch tuần khi có block đã qua giờ chưa đánh dấu. */
export function checkinBanner(pending, { onStart }) {
  const names = pending.slice(0, 2).map((b) => b.title).join(', ');
  const more = pending.length > 2 ? ` và ${pending.length - 2} việc khác` : '';
  return h('section', { className: 'checkin-bar', role: 'region', 'aria-label': 'Đánh dấu việc đã qua giờ' },
    h('div', { className: 'checkin-copy' },
      h('span', { className: 'checkin-icon', 'aria-hidden': 'true' }, icon('clock', 20)),
      h('div', {},
        h('h2', {}, `${pending.length} việc đã qua giờ, bạn làm tới đâu rồi?`),
        h('p', { className: 'small muted' }, `${names}${more}`))),
    h('button', { type: 'button', className: 'btn primary slim', onclick: onStart }, 'Đánh dấu ngay'));
}

/**
 * Hộp thoại hỏi lần lượt từng việc đã qua giờ. Tối đa 2 lần bấm cho mỗi việc.
 * Có onSchedule (mở từ nút Xếp lịch): hỏi xong hoặc bỏ qua thì xếp lịch luôn, bấm đóng thì không xếp.
 */
export function openCheckinDialog(items, { onDone, onSchedule }) {
  const queue = [...items];
  if (!queue.length) return;

  let idx = 0;
  let step = null; // null | 'DONE' | 'PARTIAL' | 'MISSED'
  let saving = false;
  let customMinVal = '';
  const summary = { done: 0, rescheduled: [], unplaced: [] };

  const body = h('div', { className: 'ck-body' });
  const err = h('p', { className: 'error', role: 'alert' });
  const heading = h('h2', { id: 'ck-title' }, 'Đánh dấu kết quả');
  const skipBtn = h('button', { type: 'button', className: 'btn quiet push', onclick: () => (onSchedule ? finish(true) : advance()) }, onSchedule ? 'Bỏ qua, xếp luôn' : 'Để sau');
  const closeBtn = h('button', { type: 'button', className: 'btn quiet', onclick: () => finish() }, 'Đóng');

  const dlg = h('dialog', { className: 'ck-dialog', 'aria-labelledby': 'ck-title', onclose: () => dlg.remove(), oncancel: (e) => { e.preventDefault(); if (!saving) finish(); }, onmousedown: (e) => e.target === dlg && !saving && finish() },
    h('div', { className: 'ck-wrap' },
      h('div', { className: 'top' }, heading, h('button', { type: 'button', className: 'icon', title: 'Đóng', 'aria-label': 'Đóng', onclick: () => !saving && finish() }, icon('close'))),
      body,
      err,
      h('footer', {}, skipBtn, closeBtn)));

  function finish(schedule = false) {
    dlg.close();
    if (schedule && onSchedule) onSchedule();
    else if (summary.done || summary.rescheduled.length || summary.unplaced.length) {
      onDone?.(summary);
    }
  }

  function advance() {
    idx++;
    step = null;
    customMinVal = '';
    err.textContent = '';
    if (idx >= queue.length) {
      finish(true);
      return;
    }
    render();
  }

  async function submit(payload) {
    if (saving) return;
    const item = queue[idx];
    saving = true;
    err.textContent = '';
    render();
    try {
      const r = await api.post('/checkin', { blockId: item.id, ...payload });
      if (payload.result === 'DONE') {
        summary.done++;
        toast(`Đã đánh dấu xong "${item.title}"`);
      } else if (r.block) {
        summary.rescheduled.push({
          taskId: item.taskId,
          title: item.title,
          from: { date: item.date, startTime: item.startTime, endTime: item.endTime },
          to: { date: r.block.date, startTime: r.block.startTime, endTime: r.block.endTime },
          isOverdue: r.block.isOverdue,
        });
        toast(`Đã xếp lại "${item.title}" vào ${r.block.startTime}, ${dayName(r.block.date).toLowerCase()}`);
      } else {
        summary.unplaced.push(item.title);
        toast(`Đã lưu "${item.title}" (14 ngày tới hết chỗ trống)`, true);
      }
      saving = false;
      advance();
    } catch (e) {
      saving = false;
      err.textContent = e.message;
      render();
    }
  }

  function doneOptions(item) {
    const p = item.plannedMin || 60;
    const candidates = [...new Set([
      Math.max(15, p - 30),
      Math.max(15, p - 15),
      p,
      Math.min(600, p + 15),
      Math.min(600, p + 30),
      Math.min(600, p + 60),
    ])].sort((a, b) => a - b);

    const customInput = h('input', {
      type: 'number',
      min: 5,
      max: 600,
      step: 5,
      value: customMinVal,
      placeholder: 'Số phút khác...',
      'aria-label': 'Số phút thực tế khác',
      oninput: (e) => { customMinVal = e.target.value; },
    });

    return h('div', { className: 'ck-sub' },
      h('p', { className: 'ck-label' }, 'Mất bao lâu? (bấm 1 nút để lưu ngay)'),
      h('div', { className: 'ck-picks' }, candidates.map((m) =>
        h('button', {
          type: 'button',
          className: 'btn slim' + (m === p ? ' primary' : ''),
          disabled: saving,
          onclick: () => submit({ result: 'DONE', actualMin: m }),
        }, m === p ? `Đúng dự kiến (${dur(m)})` : dur(m)))),
      h('form', {
        className: 'ck-custom',
        onsubmit: (e) => {
          e.preventDefault();
          const n = Math.round(Number(customInput.value));
          if (!Number.isInteger(n) || n < 5 || n > 600) {
            err.textContent = 'Nhập số phút từ 5 đến 600.';
            return;
          }
          submit({ result: 'DONE', actualMin: n });
        },
      }, customInput, h('button', { type: 'submit', className: 'btn slim', disabled: saving }, 'Lưu phút này')));
  }

  function partialOptions(item) {
    const opts = REMAINING_OPTS.filter((m) => m <= 240);
    return h('div', { className: 'ck-sub' },
      h('p', { className: 'ck-label' }, 'Còn cần bao lâu nữa? (bấm để tự xếp giờ mới)'),
      h('div', { className: 'ck-picks' }, opts.map((m) =>
        h('button', {
          type: 'button',
          className: 'btn slim' + (m === Math.min(60, item.plannedMin) ? ' primary' : ''),
          disabled: saving,
          onclick: () => submit({ result: 'PARTIAL', remainingMin: m }),
        }, dur(m)))));
  }

  function missedOptions() {
    return h('div', { className: 'ck-sub' },
      h('p', { className: 'ck-label' }, 'Lý do chưa làm? (bấm 1 lần để xếp lại giờ mới)'),
      h('div', { className: 'ck-picks' }, REASONS.map(([code, label]) =>
        h('button', {
          type: 'button',
          className: 'btn slim',
          disabled: saving,
          onclick: () => submit({ result: 'MISSED', reason: code }),
        }, label))));
  }

  function render() {
    const item = queue[idx];
    heading.textContent = queue.length > 1 ? `Đánh dấu kết quả (${idx + 1}/${queue.length})` : 'Đánh dấu kết quả';
    skipBtn.style.display = onSchedule || idx < queue.length - 1 ? '' : 'none';
    skipBtn.disabled = saving;
    closeBtn.disabled = saving;

    const choices = [
      ['DONE', 'Xong', 'done'],
      ['PARTIAL', 'Làm dở', 'partial'],
      ['MISSED', 'Chưa làm', 'missed'],
    ];

    body.replaceChildren(...[
      onSchedule && h('p', { className: 'ck-hint small' }, 'Đánh dấu xong, app xếp lịch ngay. Nếu bỏ qua, các buổi này không vào thống kê và không đánh dấu lại được.'),
      queue.length > 1 && h('div', { className: 'steps', 'aria-hidden': 'true' },
        queue.map((_, i) => h('i', { className: i < idx ? 'ok' : i === idx ? 'cur' : '' }))),
      h('div', { className: 'ck-card' },
        h('strong', {}, item.title),
        h('div', { className: 'meta' },
          item.subject && h('span', {}, item.subject),
          h('span', {}, `${item.startTime}–${item.endTime}, ${dayName(item.date).toLowerCase()}`),
          h('span', {}, `Dự kiến ${dur(item.plannedMin)}`))),
      h('div', { className: 'ck-choices', role: 'group', 'aria-label': 'Chọn trạng thái' },
        choices.map(([code, label, cls]) => h('button', {
          type: 'button',
          className: `ck-choice ${cls}${step === code ? ' active' : ''}`,
          'aria-pressed': String(step === code),
          disabled: saving,
          onclick: () => { step = code; err.textContent = ''; render(); },
        }, label))),
      saving && h('p', { className: 'small muted' }, 'Đang lưu và cập nhật lịch…'),
      !saving && step === 'DONE' && doneOptions(item),
      !saving && step === 'PARTIAL' && partialOptions(item),
      !saving && step === 'MISSED' && missedOptions(),
    ].filter(Boolean));
  }

  document.body.append(dlg);
  render();
  dlg.showModal();
}
