import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { query } from './db.js';
import { getConfig } from './env.js';
import { ok, fail } from './utils.js';

const COOKIE_NAME = 'school_token';
const CSRF_COOKIE = 'csrf_token';

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function cookieOptions(req) {
  const cfg = getConfig();
  // Detect https via direct or proxied request
  const secure = cfg.isProd || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60, // seconds
  };
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
  if (options.path) parts.push(`Path=${options.path}`);
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
  return parts.join('; ');
}

function clearCookie(res, name, options = {}) {
  const opts = { ...options, maxAge: 0, expires: new Date(0) };
  res.append('Set-Cookie', serializeCookie(name, '', opts));
}

function setCookie(res, name, value, options = {}) {
  res.append('Set-Cookie', serializeCookie(name, value, options));
}

export function cookieParserMiddleware(req, _res, next) {
  req.cookies = parseCookies(req);
  next();
}

function signToken(user) {
  const cfg = getConfig();
  return jwt.sign({ role: user.role }, cfg.jwtSecret, {
    subject: user.id,
    expiresIn: '8h',
  });
}

function verifyToken(token) {
  const cfg = getConfig();
  return jwt.verify(token, cfg.jwtSecret);
}

export function makeCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function shapeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    phone: row.phone ?? null,
    studentId: row.student_id ?? null,
    teacherId: row.teacher_id ?? null,
    parentId: row.parent_id ?? null,
    mustChangePassword: !!row.must_change_password,
  };
}

async function loadUserById(id) {
  const { rows } = await query(
    `SELECT u.id, u.email, u.full_name, u.role, u.phone, u.active, u.must_change_password,
            s.id AS student_id, t.id AS teacher_id, p.id AS parent_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id AND s.active = TRUE
     LEFT JOIN teachers t ON t.user_id = u.id AND t.active = TRUE
     LEFT JOIN parents p ON p.user_id = u.id AND p.active = TRUE
     WHERE u.id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return fail(res, 401, 'UNAUTHENTICATED', 'Authentication required.');
    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      return fail(res, 401, 'UNAUTHENTICATED', 'Session is invalid or expired.');
    }
    const row = await loadUserById(payload.sub);
    if (!row || !row.active) return fail(res, 401, 'UNAUTHENTICATED', 'Account is not available.');
    req.user = shapeUser(row);
    req.userRow = row;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return fail(res, 401, 'UNAUTHENTICATED', 'Authentication required.');
    if (!roles.includes(req.user.role)) {
      return fail(res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
    next();
  };
}

export function csrfProtection(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get('x-csrf-token');
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return fail(res, 403, 'CSRF_INVALID', 'Invalid or missing CSRF token.');
  }
  next();
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function loginHandler(req, res) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Invalid email or password.', parsed.error.flatten());
  }
  const { email, password } = parsed.data;
  const { rows } = await query(
    `SELECT u.id, u.email, u.full_name, u.role, u.phone, u.active, u.must_change_password, u.password_hash,
            s.id AS student_id, t.id AS teacher_id, p.id AS parent_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id AND s.active = TRUE
     LEFT JOIN teachers t ON t.user_id = u.id AND t.active = TRUE
     LEFT JOIN parents p ON p.user_id = u.id AND p.active = TRUE
     WHERE LOWER(u.email) = LOWER($1)`,
    [email]
  );
  const row = rows[0];
  if (!row || !row.active) {
    return fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  const match = await bcrypt.compare(password, row.password_hash);
  if (!match) {
    return fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const token = signToken(row);
  const csrfToken = makeCsrfToken();
  const opts = cookieOptions(req);
  setCookie(res, COOKIE_NAME, token, opts);
  // CSRF cookie is readable by JS (not httpOnly) so frontend can echo it; still scoped.
  setCookie(res, CSRF_COOKIE, csrfToken, { ...opts, httpOnly: false });
  await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [row.id]);

  return ok(res, { user: shapeUser(row), csrfToken });
}

export async function logoutHandler(req, res) {
  const opts = cookieOptions(req);
  clearCookie(res, COOKIE_NAME, { ...opts });
  clearCookie(res, CSRF_COOKIE, { ...opts, httpOnly: false });
  return ok(res, { loggedOut: true });
}

export async function meHandler(req, res) {
  // req.user is set by requireAuth
  return ok(res, { user: req.user });
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export async function changePasswordHandler(req, res) {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Invalid password payload.', parsed.error.flatten());
  }
  const { currentPassword, newPassword } = parsed.data;
  const { rows } = await query('SELECT id, password_hash FROM users WHERE id = $1', [req.user.id]);
  const row = rows[0];
  if (!row) return fail(res, 401, 'UNAUTHENTICATED', 'Account not found.');
  const match = await bcrypt.compare(currentPassword, row.password_hash);
  if (!match) return fail(res, 400, 'INVALID_PASSWORD', 'Current password is incorrect.');
  const hash = await bcrypt.hash(newPassword, 10);
  await query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [hash, req.user.id]);
  return ok(res, { changed: true });
}

export { COOKIE_NAME, CSRF_COOKIE };
