const BASE = '/api';
const CSRF_COOKIE = 'csrf_token';
const CSRF_STORAGE_KEY = 'campusone_csrf';
let csrfToken = sessionStorage.getItem(CSRF_STORAGE_KEY) || '';

function readCsrfCookie() {
  if (typeof document === 'undefined') return '';
  const entry = document.cookie.split('; ').find((c) => c.startsWith(`${CSRF_COOKIE}=`));
  if (!entry) return '';
  return decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1));
}

export function setCsrfToken(token) {
  csrfToken = token || '';
  if (csrfToken) sessionStorage.setItem(CSRF_STORAGE_KEY, csrfToken);
  else sessionStorage.removeItem(CSRF_STORAGE_KEY);
}

export function getCsrfToken() {
  // The CSRF cookie is intentionally JS-readable and is the authoritative token.
  // Reading it here keeps writes working after reloads and across tabs, where
  // sessionStorage may be empty or hold a token from a previous login.
  const cookieToken = readCsrfCookie();
  if (cookieToken) {
    if (cookieToken !== csrfToken) setCsrfToken(cookieToken);
    return cookieToken;
  }
  return csrfToken;
}

export class ApiError extends Error {
  constructor(message, { status, code, details, payload } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.payload = payload;
  }
}

function parseFilename(contentDisposition) {
  if (!contentDisposition) return 'download';
  const utf8 = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8 && utf8[1]) return decodeURIComponent(utf8[1]);
  const plain = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (plain && plain[1]) return plain[1];
  return 'download';
}

async function parseJsonResponse(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { success: false, error: { code: 'INVALID_JSON', message: 'Server returned an invalid response.' } };
  }
}

async function request(path, { method = 'GET', body, headers = {}, isForm = false, raw = false } = {}) {
  const opts = {
    method,
    credentials: 'include',
    headers: { ...headers },
  };

  if (!isForm) {
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  } else {
    opts.body = body; // FormData; do not set Content-Type
  }

  if (method !== 'GET' && method !== 'HEAD') {
    const token = getCsrfToken();
    if (token) opts.headers['x-csrf-token'] = token;
  }

  let res;
  try {
    res = await fetch(`${BASE}${path}`, opts);
  } catch (err) {
    throw new ApiError('Unable to reach the server. Please check your connection.', {
      status: 0,
      code: 'NETWORK_ERROR',
      details: err.message,
    });
  }

  if (raw) {
    if (!res.ok) {
      // try to parse json error
      let payload = null;
      try { payload = await res.json(); } catch { /* ignore */ }
      const message = payload?.error?.message || `Request failed (${res.status})`;
      throw new ApiError(message, {
        status: res.status,
        code: payload?.error?.code || 'HTTP_ERROR',
        details: payload?.error?.details,
        payload,
      });
    }
    return res;
  }

  const payload = await parseJsonResponse(res);

  if (!res.ok || (payload && payload.success === false)) {
    const message = payload?.error?.message || payload?.message || `Request failed (${res.status})`;
    throw new ApiError(message, {
      status: res.status,
      code: payload?.error?.code || 'HTTP_ERROR',
      details: payload?.error?.details,
      payload,
    });
  }

  // Some endpoints might return raw data without envelope (like /health) - handle gracefully
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'success')) {
    return payload.data;
  }
  return payload;
}

export const api = {
  get: (path) => request(path, { method: 'GET' }),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  delete: (path, body) => request(path, { method: 'DELETE', body }),
  upload: (path, formData, method = 'POST') => request(path, { method, body: formData, isForm: true }),
  downloadBlob: async (path, fallbackName = 'download') => {
    const res = await request(path, { method: 'GET', raw: true });
    const blob = await res.blob();
    const filename = parseFilename(res.headers.get('Content-Disposition')) || fallbackName;
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    return { filename };
  },
};

export default api;
