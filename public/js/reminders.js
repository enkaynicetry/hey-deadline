// Nhắc lịch: danh sách việc cần chú ý và email xem trước
import { api } from './api.js';
import { h, toast, busy, dayName, timeLeft } from './ui.js';
import { settingsPanel } from './nudges.js';

export async function remindersPage(box, ctx) {
  const { config } = ctx;
  const [{ items, email }, settings] = await Promise.all([api.get('/reminders/upcoming'), settingsPanel(ctx)]);
  const send = h('button', { className: 'btn primary', disabled: !items.length, onclick: () => busy(send, 'Đang gửi…', async () => {
    const r = await api.post('/reminders/send-now');
    toast(r.delivered ? `Đã gửi email tới ${email.to}` : 'Đã ghi email vào .data/mail.json (bản local chưa gửi thật)');
  }) }, 'Gửi email nhắc ngay');

  box.replaceChildren(
    h('div', { className: 'head' },
      h('div', {}, h('h1', {}, 'Nhắc lịch'), h('p', {}, 'Việc quan trọng trong 7 ngày tới và mọi việc hết hạn trong 24 giờ.')),
      h('div', { className: 'acts' }, send)),
    items.length
      ? h('div', { className: 'remind' },
        h('div', { className: 'remind-side' }, h('ul', { className: 'panel' }, items.map((t) => h('li', {},
          h('strong', {}, t.title), h('span', { className: 'left' + (t.minutesLeft <= 1440 ? ' bad' : '') }, timeLeft(t.deadline)),
          h('span', { className: 'small muted' }, t.block ? `Làm lúc ${t.block.startTime}, ${dayName(t.block.date).toLowerCase()}` : 'Chưa xếp giờ làm'),
          h('span', { className: 'small muted' }, `Hạn ${t.deadline.slice(11)}, ${dayName(t.deadline.slice(0, 10)).toLowerCase()}`)))), settings),
        h('article', { className: 'panel mail', 'aria-label': 'Email xem trước' },
          h('dl', {}, h('dt', {}, 'Tới'), h('dd', {}, email.to), h('dt', {}, 'Tiêu đề'), h('dd', {}, h('strong', {}, email.subject))),
          h('pre', {}, email.text)))
      : h('div', { className: 'remind-side' }, h('div', { className: 'panel empty' }, h('h2', {}, 'Không có gì cần nhắc'), h('p', {}, 'Đánh dấu sao một việc để được nhắc qua email trước hạn.'), h('a', { className: 'btn', href: '#viec', style: { 'text-decoration': 'none' } }, 'Mở danh sách việc')), settings),
    config.provider === 'local' ? h('p', { className: 'small muted', style: { 'margin-top': '12px' } }, 'Bản local chỉ ghi email vào file. Khi lên AWS, SNS sẽ gửi email thật.') : '');
}
