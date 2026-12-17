export function ok(res, data, message, status = 200) {
  const body = { success: true, data };
  if (message) body.message = message;
  return res.status(status).json(body);
}

export function fail(res, status, code, message, details) {
  const body = { success: false, error: { code, message } };
  if (details !== undefined) body.error.details = details;
  return res.status(status).json(body);
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function parsePagination(query, defaults = { page: 1, pageSize: 20, maxPageSize: 100 }) {
  const page = Math.max(1, parseInt(query.page, 10) || defaults.page);
  const rawSize = parseInt(query.pageSize, 10) || defaults.pageSize;
  const pageSize = Math.min(defaults.maxPageSize, Math.max(1, rawSize));
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset, limit: pageSize };
}

export function likeParam(value) {
  return `%${String(value || '').trim()}%`;
}

export function toISODate(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function fullName(first, last) {
  return [first, last].filter(Boolean).join(' ').trim();
}

export function safeFileName(name) {
  return String(name || 'file')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 180) || 'file';
}

export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export function mapPgError(err) {
  if (!err || typeof err !== 'object') return null;
  if (err.code === '23505') return { status: 409, code: 'CONFLICT', message: 'A record with these details already exists.' };
  if (err.code === '23503') return { status: 400, code: 'INVALID_REFERENCE', message: 'Referenced record does not exist.' };
  if (err.code === '23514') return { status: 400, code: 'VALIDATION_ERROR', message: 'A value violates a data constraint.' };
  if (err.code === '22P02') return { status: 400, code: 'VALIDATION_ERROR', message: 'Invalid value format.' };
  return null;
}
