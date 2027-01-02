// Gọi backend. Luôn dùng đường dẫn tương đối nên chạy giống nhau ở localhost và CloudFront.
const KEY = 'hey-deadline-token';
export const session = {
  get: () => localStorage.getItem(KEY),
  set: (t) => localStorage.setItem(KEY, t),
  clear: () => localStorage.removeItem(KEY),
};

async function call(method, url, body) {
  const token = session.get();
  let res;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  if (res.status === 401 && token) {
    session.clear();
    dispatchEvent(new Event('app:logout'));
  }
  throw Object.assign(new Error(data?.error || 'Máy chủ gặp lỗi. Hãy thử lại.'), { status: res.status, fromApi: Boolean(data) });
}

export const api = {
  get: (u) => call('GET', u),
  post: (u, b = {}) => call('POST', u, b),
  put: (u, b) => call('PUT', u, b),
  patch: (u, b) => call('PATCH', u, b),
  del: (u) => call('DELETE', u),
};

/** Upload 3 bước: xin link -> đưa file thẳng lên kho -> báo đã xong. */
export async function uploadFile(file, subject) {
  const { id, uploadUrl, headers } = await api.post('/documents/upload-url', { fileName: file.name, size: file.size, subject });
  const put = await fetch(uploadUrl, { method: 'PUT', headers, body: file }).catch(() => null);
  if (!put?.ok) throw new Error('Tải file lên chưa được. Hãy thử lại.');
  return api.post(`/documents/${id}/confirm`);
}
