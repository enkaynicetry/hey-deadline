// Phần AI: phối hợp Gemini (PDF, ảnh, text) và Groq (text nhanh, ảnh dự phòng).
// Không cần SDK ngoài: dùng fetch + AbortSignal.timeout(25000) có sẵn của Node 24.
const { fail } = require('../errors');
const { addDays } = require('./time');
const { freeMinutes } = require('./scheduler');
const pdfParse = require('pdf-parse');
const sample = require('../../seed/sample-analysis.json');

const TIMEOUT_MS = 25000;
const GEMINI_MODELS = () =>
  process.env.GEMINI_MODEL
    ? [process.env.GEMINI_MODEL.trim()]
    : ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'];
const GROQ_TEXT_MODEL = () => process.env.GROQ_TEXT_MODEL || 'openai/gpt-oss-20b';
const GROQ_VISION_MODEL = () => process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b';

const hasGemini = () => Boolean(process.env.GEMINI_API_KEY?.trim());
const hasGroq = () => Boolean(process.env.GROQ_API_KEY?.trim());

// Bảng 12 tiết chuẩn của trường (45p/tiết, nghỉ 15p sau tiết 3 & 9, nghỉ trưa 30p giữa tiết 6–7)
const UTE_PERIODS = {
  1: ['07:30', '08:15'],
  2: ['08:15', '09:00'],
  3: ['09:00', '09:45'],
  4: ['10:00', '10:45'],
  5: ['10:45', '11:30'],
  6: ['11:30', '12:15'],
  7: ['12:45', '13:30'],
  8: ['13:30', '14:15'],
  9: ['14:15', '15:00'],
  10: ['15:15', '16:00'],
  11: ['16:00', '16:45'],
  12: ['16:45', '17:30'],
};

function periodsToTime(startPeriod, endPeriod) {
  const s = UTE_PERIODS[startPeriod];
  const e = UTE_PERIODS[endPeriod];
  if (!s || !e || startPeriod > endPeriod) return null;
  return { startTime: s[0], endTime: e[1] };
}

/** Quy đổi nhãn thứ tiếng Việt ("Thứ 2".."Thứ 7", "Chủ nhật") sang dayOfWeek 1..7 bằng code để AI không bao giờ lệch 1 thứ. */
function parseDayLabel(label, fallbackDay) {
  const s = String(label || '').trim().toLowerCase();
  if (/chủ\s*nhật|chu\s*nhat|\bcn\b|sunday|\bsun\b/.test(s)) return 7;
  const m = s.match(/(?:thứ|thu|t)\s*([2-7])/);
  if (m) return Number(m[1]) - 1;
  if (/\bmon/.test(s)) return 1;
  if (/\btue/.test(s)) return 2;
  if (/\bwed/.test(s)) return 3;
  if (/\bthu/.test(s)) return 4;
  if (/\bfri/.test(s)) return 5;
  if (/\bsat/.test(s)) return 6;
  const n = Number(fallbackDay);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n : null;
}

function mode() {
  if (hasGemini() && hasGroq()) return 'gemini+groq';
  if (hasGemini()) return 'gemini';
  if (hasGroq()) return 'groq';
  return 'sample';
}

/** Bóc JSON an toàn dù model có bọc ```json ... ``` hoặc thêm chữ thừa. */
function extractJson(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('AI không trả về JSON hợp lệ');
  }
}

async function callGemini({ prompt, file, timeoutMs = TIMEOUT_MS }) {
  const key = process.env.GEMINI_API_KEY.trim();
  const parts = [{ text: prompt }];
  if (file) {
    parts.push({ inlineData: { mimeType: file.mimeType, data: file.buffer.toString('base64') } });
  }
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  });

  let lastErr = null;
  for (const model of GEMINI_MODELS()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body,
    });
    if (res.ok) {
      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      return { source: 'gemini', data: extractJson(text) };
    }
    const errText = (await res.text()).slice(0, 200);
    lastErr = new Error(`Gemini (${model}) HTTP ${res.status}: ${errText}`);
    if (res.status === 404 || res.status === 429 || res.status === 503) {
      console.warn(`[ai] ${lastErr.message} -> thử model Gemini dự phòng`);
      continue;
    }
    throw lastErr;
  }
  throw lastErr;
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'quiz', 'tasks'],
  properties: {
    summary: { type: 'array', items: { type: 'string' } },
    quiz: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'options', 'answer', 'explain'],
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          answer: { type: 'integer' },
          explain: { type: 'string' },
        },
      },
    },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'durationMin', 'priority', 'deadline'],
        properties: {
          title: { type: 'string' },
          durationMin: { type: 'integer' },
          priority: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
          deadline: { type: 'string' },
        },
      },
    },
  },
};

async function callGroq({ prompt, image, schema }) {
  const key = process.env.GROQ_API_KEY.trim();
  const model = image ? GROQ_VISION_MODEL() : GROQ_TEXT_MODEL();
  const content = image
    ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.buffer.toString('base64')}` } },
      ]
    : prompt;

  const response_format =
    !image && schema
      ? { type: 'json_schema', json_schema: { name: 'response', strict: true, schema } }
      : { type: 'json_object' };

  const payload = {
    model,
    temperature: 0.2,
    response_format,
    messages: [
      { role: 'system', content: 'Bạn là trợ lý học tập sinh viên Việt Nam. Chỉ trả về duy nhất một đối tượng JSON hợp lệ bằng tiếng Việt.' },
      { role: 'user', content },
    ],
  };
  if (/gpt-oss/i.test(model)) {
    payload.reasoning_effort = 'low';
    payload.max_completion_tokens = 4000;
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Groq HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  return { source: 'groq', data: extractJson(text) };
}

/** Chạy lần lượt các provider khả dụng; bên đầu lỗi thì tự chuyển sang bên dự phòng. */
async function runProviders(runners) {
  let lastErr = null;
  for (const [name, fn] of runners) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      console.warn(`[ai] ${name} lỗi: ${err.message}`);
    }
  }
  const timedOut = lastErr?.name === 'TimeoutError' || lastErr?.name === 'AbortError';
  throw fail(502, timedOut ? 'AI phản hồi quá 25 giây. Hãy thử lại sau.' : 'Không gọi được dịch vụ AI lúc này. Hãy thử lại sau.');
}

// ---------- Chuẩn hóa đầu ra để tránh lỗi giao diện ----------
const VALID_PRI = new Set(['HIGH', 'MEDIUM', 'LOW']);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d\d-\d\d$/;

function clampDuration(min) {
  const n = Math.round((Number(min) || 60) / 15) * 15;
  return Math.max(30, Math.min(240, n));
}

function normalizeQuiz(rawQuiz) {
  const parseAnswer = (rawAns, opts) => {
    if (Number.isInteger(rawAns) && rawAns >= 0 && rawAns < opts.length) return rawAns;
    const s = String(rawAns ?? '').trim().toUpperCase();
    if (/^[0-3]$/.test(s)) return Number(s);
    const idx = ['A', 'B', 'C', 'D'].indexOf(s[0]);
    if (idx >= 0 && idx < opts.length) return idx;
    const matchIdx = opts.findIndex((o) => o.toLowerCase() === String(rawAns || '').trim().toLowerCase());
    return matchIdx >= 0 ? matchIdx : 0;
  };

  return Array.isArray(rawQuiz)
    ? rawQuiz
        .map((q) => {
          const rawOpts = q?.options ?? q?.choices;
          const options = Array.isArray(rawOpts)
            ? rawOpts.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
            : rawOpts && typeof rawOpts === 'object'
              ? Object.values(rawOpts).map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
              : [];
          return {
            question: String(q?.question || '').trim(),
            options,
            answer: parseAnswer(q?.answer ?? q?.correctAnswer, options),
            explain: String(q?.explain || q?.explanation || '').trim(),
          };
        })
        .filter((q) => q.question && q.options.length >= 2)
        .slice(0, 5)
    : [];
}

function isValidDate(d) {
  return DATE_RE.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);
}

/**
 * Chuẩn hóa hạn nộp AI trả về sang "YYYY-MM-DDTHH:MM" (giờ VN).
 * Hỗ trợ: YYYY-MM-DDTHH:MM, có giây (:00), dấu cách thay T, có múi giờ (+07:00/Z), chỉ có ngày, hoặc DD/MM/YYYY.
 * Không đọc được thì trả null (TUYỆT ĐỐI không tự bịa hạn mới).
 */
function parseDeadline(raw, today, fallbackInDays, fallbackTime) {
  const s = String(raw ?? '').trim();
  if (s) {
    // 1. ISO có múi giờ (VD: 2027-01-12T23:59:00+07:00 hoặc 2027-01-12T16:59:00Z)
    const tzMatch = s.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/i);
    if (tzMatch && isValidDate(tzMatch[1]) && TIME_RE.test(tzMatch[2])) {
      const ms = Date.parse(s.replace(' ', 'T'));
      if (!Number.isNaN(ms)) return new Date(ms + 7 * 3600000).toISOString().slice(0, 16);
    }

    // 2. ISO giờ địa phương không múi giờ (VD: 2027-01-12T23:59, 2027-01-12T23:59:00, 2027-01-12 23:59)
    const localMatch = s.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?$/);
    if (localMatch && isValidDate(localMatch[1]) && TIME_RE.test(localMatch[2])) {
      return `${localMatch[1]}T${localMatch[2]}`;
    }

    // 3. Chỉ có ngày ISO (VD: 2027-01-12 -> 2027-01-12T23:59)
    if (isValidDate(s)) return `${s}T23:59`;

    // 4. Ngày kiểu Việt Nam DD/MM/YYYY hoặc DD-MM-YYYY (có thể kèm HH:MM)
    const vnMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[T ](\d{1,2}:\d\d))?$/);
    if (vnMatch) {
      const dateStr = `${vnMatch[3]}-${vnMatch[2].padStart(2, '0')}-${vnMatch[1].padStart(2, '0')}`;
      const timeStr = vnMatch[4] ? vnMatch[4].padStart(5, '0') : '23:59';
      if (isValidDate(dateStr) && TIME_RE.test(timeStr)) return `${dateStr}T${timeStr}`;
    }

    // Có chuỗi nhưng không hiểu được -> trả null, không tự bịa
    return null;
  }

  // Chỉ dùng deadlineInDays nếu dữ liệu (VD: bản mẫu) có truyền tường minh
  if (today && Number.isInteger(fallbackInDays) && fallbackInDays >= 0 && fallbackInDays <= 60) {
    const time = TIME_RE.test(fallbackTime) ? fallbackTime : '23:59';
    return `${addDays(today, fallbackInDays)}T${time}`;
  }
  return null;
}

function normalizeAnalysis(raw, doc, today) {
  const summary = Array.isArray(raw.summary)
    ? raw.summary.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 7)
    : [];

  const quiz = normalizeQuiz(raw.quiz);

  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .map((t) => {
          const title = String(t?.title || '').trim().slice(0, 120);
          const priority = VALID_PRI.has(t?.priority) ? t.priority : 'MEDIUM';
          const deadline = parseDeadline(t?.deadline, today, t?.deadlineInDays, t?.time);
          return {
            title,
            subject: doc.subject,
            durationMin: clampDuration(t?.durationMin),
            priority,
            deadline,
            ...(deadline ? {} : { deadlineMissing: true }),
          };
        })
        .filter((t) => t.title)
        .slice(0, 6)
    : [];

  return { summary, quiz, tasks };
}

function normalizeTimetable(raw) {
  const list = Array.isArray(raw?.slots) ? raw.slots : [];
  const out = [];
  for (const item of list) {
    const title = String(item?.title || '').trim().slice(0, 120);
    const dayOfWeek = parseDayLabel(item?.dayLabel, item?.dayOfWeek);
    if (!title || !dayOfWeek) continue;

    // Ưu tiên quy đổi từ Tiết (1–12) theo bảng giờ UTE để tránh AI tính nhầm phút
    const fromPeriods = periodsToTime(Number(item?.startPeriod), Number(item?.endPeriod));
    const startTime = fromPeriods ? fromPeriods.startTime : String(item?.startTime || '').trim();
    const endTime = fromPeriods ? fromPeriods.endTime : String(item?.endTime || '').trim();
    if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime) || startTime >= endTime) continue;

    out.push({ title, category: 'STUDY', dayOfWeek, startTime, endTime, isRecurring: true });
  }
  return out;
}

const QUIZ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['quiz'],
  properties: { quiz: ANALYSIS_SCHEMA.properties.quiz },
};

const CHAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer'],
  properties: { answer: { type: 'string' } },
};

/** Dựng danh sách provider phù hợp với loại file (PDF / ảnh / text) dùng chung cho phân tích, đổi đề và chat. */
function buildDocRunners({ doc, buffer, prompt, schema }) {
  const isPdf = doc.mimeType === 'application/pdf';
  const isImage = doc.mimeType.startsWith('image/');
  const isText = doc.mimeType.startsWith('text/');

  const runners = [];
  if (isPdf) {
    if (hasGemini()) {
      runners.push(['gemini', () => callGemini({ prompt, file: { buffer, mimeType: doc.mimeType } })]);
    }
    if (hasGroq()) {
      runners.push([
        'groq-pdf',
        async () => {
          const parsed = await pdfParse(buffer);
          const content = String(parsed.text || '').replace(/\s+/g, ' ').trim().slice(0, 14000);
          if (content.length < 100) throw new Error('File PDF dạng ảnh scan không có chữ để Groq đọc.');
          return callGroq({ prompt: `${prompt}\n\nNội dung trích từ PDF:\n"""\n${content}\n"""`, schema });
        },
      ]);
    }
  } else if (isImage) {
    if (hasGemini()) runners.push(['gemini', () => callGemini({ prompt, file: { buffer, mimeType: doc.mimeType } })]);
    if (hasGroq()) runners.push(['groq', () => callGroq({ prompt, image: { buffer, mimeType: doc.mimeType } })]);
  } else if (isText) {
    const content = buffer.toString('utf8').slice(0, 14000);
    const fullPrompt = `${prompt}\n\nNội dung tài liệu:\n"""\n${content}\n"""`;
    if (hasGroq()) runners.push(['groq', () => callGroq({ prompt: fullPrompt, schema })]);
    if (hasGemini()) runners.push(['gemini', () => callGemini({ prompt: fullPrompt })]);
  } else {
    throw fail(400, 'Định dạng tài liệu này chưa hỗ trợ phân tích AI.');
  }
  return runners;
}

// ---------- 1. Phân tích tài liệu ----------
async function analyzeDocument({ doc, now, readFile }) {
  const today = now.slice(0, 10);
  if (!hasGemini() && !hasGroq()) {
    return {
      source: 'sample',
      summary: sample.summary,
      quiz: sample.quiz,
      tasks: sample.tasks.map(({ deadlineInDays, time, ...t }) => ({
        ...t,
        subject: doc.subject,
        deadline: `${addDays(today, deadlineInDays)}T${time}`,
      })),
    };
  }

  const buffer = await readFile();
  const basePrompt = [
    `Hôm nay là ${today}. Phân tích tài liệu môn "${doc.subject}" (tên file: "${doc.fileName}") và trả về JSON có đúng 3 trường:`,
    '1. "summary": mảng 5 ý chính ngắn gọn bằng tiếng Việt.',
    '2. "quiz": mảng đúng 5 câu hỏi trắc nghiệm { "question", "options": [4 đáp án], "answer": 0..3, "explain" }.',
    '3. "tasks": CHỈ trích xuất các bài tập, báo cáo, kỳ thi hoặc hạn nộp ĐƯỢC NHẮC TỚI TRỰC TIẾP trong tài liệu. Nếu tài liệu chỉ là slide lý thuyết hoặc mã giả và KHÔNG có bài tập/hạn nộp nào, BẮT BUỘC trả về mảng rỗng []. Nếu có việc nhưng tài liệu KHÔNG ghi rõ ngày hạn nộp, để "deadline": "" (tuyệt đối không tự bịa ngày). Định dạng mỗi phần tử: { "title", "durationMin" (bội số 15, 30–240), "priority": "HIGH"|"MEDIUM"|"LOW", "deadline": "YYYY-MM-DDTHH:MM" hoặc "" }.',
  ].join('\n');

  const runners = buildDocRunners({ doc, buffer, prompt: basePrompt, schema: ANALYSIS_SCHEMA });
  const { source, data } = await runProviders(runners);
  return { source, ...normalizeAnalysis(data, doc, today) };
}

// ---------- 1b. Tạo bộ 5 câu trắc nghiệm mới (không trùng câu cũ) ----------
async function generateMoreQuiz({ doc, readFile, previousQuestions = [] }) {
  if (!hasGemini() && !hasGroq()) {
    return { source: 'sample', quiz: sample.quiz };
  }
  const buffer = await readFile();
  const avoid = previousQuestions.slice(0, 15).map((q, i) => `${i + 1}. ${q}`).join('\n');
  const prompt = [
    `Tạo một bộ ĐỀ MỚI gồm đúng 5 câu hỏi trắc nghiệm bằng tiếng Việt dựa trên tài liệu môn "${doc.subject}" (tên file: "${doc.fileName}").`,
    avoid ? `KHÔNG lặp lại hoặc hỏi trùng ý với các câu đã có sau:\n${avoid}` : '',
    'Trả về JSON dạng: { "quiz": [ { "question": "...", "options": ["...", "...", "...", "..."], "answer": 0..3, "explain": "..." } ] }.',
  ].filter(Boolean).join('\n\n');

  const runners = buildDocRunners({ doc, buffer, prompt, schema: QUIZ_SCHEMA });
  const { source, data } = await runProviders(runners);
  return { source, quiz: normalizeQuiz(data?.quiz) };
}

// ---------- 1c. Hỏi đáp trực tiếp với tài liệu (kiểu NotebookLM) ----------
async function chatWithDocument({ doc, question, history = [], readFile }) {
  if (!hasGemini() && !hasGroq()) {
    return {
      source: 'sample',
      answer: `Chế độ mẫu (chưa cấu hình API key): câu hỏi "${question}" về tài liệu "${doc.fileName}" sẽ được AI trả lời dựa trên nội dung file khi bật Gemini hoặc Groq.`,
    };
  }
  const buffer = await readFile();
  const recent = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Sinh viên' : 'Trợ lý'}: ${m.text}`)
    .join('\n');
  const summaryNote = Array.isArray(doc.aiSummary) && doc.aiSummary.length ? `Tóm tắt đã có:\n- ${doc.aiSummary.join('\n- ')}` : '';
  const prompt = [
    `Bạn là trợ lý học tập kiểu NotebookLM cho môn "${doc.subject}" (tài liệu: "${doc.fileName}").`,
    'Hãy trả lời ngắn gọn, rõ ràng, dễ hiểu bằng tiếng Việt, bám sát nội dung tài liệu. Nếu tài liệu không đề cập đến chi tiết người dùng hỏi, hãy nói rõ điều đó trước rồi mới giải thích bổ sung ngắn gọn.',
    summaryNote,
    recent ? `Lịch sử trò chuyện gần đây:\n${recent}` : '',
    `Câu hỏi mới của sinh viên: ${question}`,
    'Trả về JSON đúng dạng: { "answer": "câu trả lời tiếng Việt" }.',
  ].filter(Boolean).join('\n\n');

  const runners = buildDocRunners({ doc, buffer, prompt, schema: CHAT_SCHEMA });
  const { source, data } = await runProviders(runners);
  const answer = String(data?.answer || '').trim();
  if (!answer) throw fail(502, 'AI chưa trả lời được câu hỏi này. Hãy thử hỏi lại.');
  return { source, answer };
}

// ---------- 2. Góp ý lịch tuần ----------
const DAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

async function adviseSchedule({ week, slots, blocks, tasks, now, stats = null }) {
  const free = freeMinutes({ slots, blocks, now, from: week.from });
  if (!hasGemini() && !hasGroq()) {
    const tips = [];
    const load = week.days.map((d) => ({ ...d, min: d.taskMin }));
    const top = load.reduce((a, b) => (b.min > a.min ? b : a));
    if (top.min >= 180) tips.push(`${DAYS[top.dayOfWeek]} có ${Math.round(top.min / 6) / 10} giờ tự học, nhiều nhất tuần. Nếu mệt, hãy chuyển bớt một việc ưu tiên thấp sang ngày khác.`);
    const late = blocks.filter((b) => b.isOverdue);
    if (late.length) tips.push(`"${late[0].title}" đang xếp sau hạn chót. Hãy xin gia hạn hoặc rút ngắn thời lượng.`);
    const evening = blocks.filter((b) => b.startTime >= '20:00' && b.priority === 'HIGH');
    if (evening.length) tips.push(`"${evening[0].title}" là việc quan trọng nhưng bắt đầu lúc ${evening[0].startTime}. Nếu dời được một lịch sinh hoạt buổi chiều, bạn sẽ có giờ tốt hơn.`);
    const waiting = tasks.filter((t) => t.status === 'TODO').length;
    if (waiting) tips.push(`Còn ${waiting} việc chưa có giờ làm. Bấm "Xếp lịch cho tôi" để đưa vào lịch.`);
    tips.push(`Từ giờ đến hết tuần bạn còn khoảng ${Math.round(free / 60)} giờ trống. Nên chừa lại một buổi để nghỉ hoặc bù khi có việc đột xuất.`);
    return { source: 'sample', tips: tips.slice(0, 3) };
  }

  const snapshot = {
    week: `${week.from}..${week.to}`,
    freeHours: Math.round(free / 60),
    unscheduledCount: tasks.filter((t) => t.status === 'TODO').length,
    days: week.days.map((d) => ({ day: DAYS[d.dayOfWeek], date: d.date, taskMin: d.taskMin, deadlines: d.deadlines.length })),
    overdueBlocks: blocks.filter((b) => b.isOverdue).map((b) => b.title),
    lateEveningHigh: blocks.filter((b) => b.startTime >= '20:00' && b.priority === 'HIGH').map((b) => ({ title: b.title, startTime: b.startTime })),
    stats,
  };
  const prompt = `Dựa trên dữ liệu lịch tuần của sinh viên dưới đây, hãy đưa ra đúng 3 lời khuyên ngắn gọn, thực tế bằng tiếng Việt. Trả về JSON { "tips": ["...", "...", "..."] }.\n\n${JSON.stringify(snapshot)}`;

  const runners = [];
  if (hasGroq()) runners.push(['groq', () => callGroq({ prompt })]);
  if (hasGemini()) runners.push(['gemini', () => callGemini({ prompt })]);

  const { source, data } = await runProviders(runners);
  const tips = Array.isArray(data?.tips) ? data.tips.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3) : [];
  return { source, tips };
}

// ---------- 3. Đọc ảnh Thời khóa biểu 12 tiết UTE ----------
async function parseTimetableImage({ buffer, mimeType }) {
  if (!hasGemini() && !hasGroq()) {
    throw fail(400, 'Chưa cấu hình GEMINI_API_KEY hoặc GROQ_API_KEY để đọc ảnh thời khóa biểu.');
  }
  const prompt = [
    'Đọc ảnh thời khóa biểu sinh viên Việt Nam và trích xuất TẤT CẢ các buổi học cố định hằng tuần.',
    'QUAN TRỌNG VỀ THỨ: Hãy chép NGUYÊN VĂN chữ ở cột thứ trong ảnh vào trường "dayLabel" (chỉ dùng một trong 7 giá trị: "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"). Tuyệt đối không tự đổi sang số.',
    'QUAN TRỌNG VỀ TIẾT: Nếu trong ô môn học có ghi "Tiết: a -> b" (ví dụ "Tiết: 1 -> 4" hoặc "Tiết: 7 -> 10"), hãy điền đúng số nguyên vào "startPeriod" và "endPeriod" (1..12).',
    'Trả về JSON dạng: { "slots": [ { "title": "Tên môn học (ngắn gọn, bỏ mã học phần nếu dài)", "dayLabel": "Thứ 2", "startPeriod": 1, "endPeriod": 3, "startTime": "07:30", "endTime": "09:45" } ] }.',
    'Chỉ lấy các môn học thật có trong ảnh, không tự bịa thêm.',
  ].join('\n');

  const runners = [];
  // Ưu tiên Groq Vision (trả kết quả ~3s, đọc bảng TKB chuẩn xác) rồi mới dự phòng Gemini để luôn dưới giới hạn 30s của API Gateway
  if (hasGroq()) runners.push(['groq', () => callGroq({ prompt, image: { buffer, mimeType } })]);
  if (hasGemini()) runners.push(['gemini', () => callGemini({ prompt, file: { buffer, mimeType }, timeoutMs: 12000 })]);

  const { source, data } = await runProviders(runners);
  return { source, slots: normalizeTimetable(data) };
}

module.exports = { analyzeDocument, generateMoreQuiz, chatWithDocument, adviseSchedule, parseTimetableImage, mode, UTE_PERIODS, periodsToTime, parseDayLabel, parseDeadline, normalizeAnalysis, normalizeTimetable, normalizeQuiz };