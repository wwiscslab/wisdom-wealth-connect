import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, likeParam } from '../utils.js';

const router = Router();

const createSchema = z.object({
  fullName: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['admin', 'teacher', 'student', 'parent']),
  phone: z.string().optional().nullable(),
});
const patchSchema = createSchema.partial().extend({ active: z.boolean().optional() });

router.get('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const search = (req.query.search || '').trim();
  const role = req.query.role || null;
  const params = [];
  const where = [];
  let idx = 1;
  if (search) {
    params.push(likeParam(search));
    where.push(`(full_name ILIKE $${idx} OR email ILIKE $${idx})`);
    idx++;
  }
  if (role) { params.push(role); where.push(`role = $${idx++}`); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query(`SELECT COUNT(*)::int AS total FROM users ${whereSql}`, params);
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT id, email, full_name, role, phone, active, must_change_password, last_login_at, created_at
     FROM users ${whereSql} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );
  return ok(res, {
    items: rows.map((r) => ({
      id: r.id, email: r.email, fullName: r.full_name, role: r.role, phone: r.phone,
      active: r.active, mustChangePassword: r.must_change_password, lastLoginAt: r.last_login_at, createdAt: r.created_at,
    })),
    total: count.rows[0].total, page, pageSize,
  });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid user payload.', parsed.error.flatten());
  const d = parsed.data;
  const hash = await bcrypt.hash(d.password, 10);
  const { rows } = await query(
    `INSERT INTO users (email, password_hash, full_name, role, phone) VALUES ($1,$2,$3,$4,$5)
     RETURNING id, email, full_name, role, phone, active, must_change_password, created_at`,
    [d.email.toLowerCase(), hash, d.fullName, d.role, d.phone || null]
  );
  const r = rows[0];
  return ok(res, {
    id: r.id, email: r.email, fullName: r.full_name, role: r.role, phone: r.phone,
    active: r.active, mustChangePassword: r.must_change_password, createdAt: r.created_at,
  }, 'User created.', 201);
}));

router.patch('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid user payload.', parsed.error.flatten());
  const d = parsed.data;
  const existing = await query('SELECT id FROM users WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'User not found.');
  const fields = [];
  const vals = [];
  let i = 1;
  if (d.fullName !== undefined) { fields.push(`full_name = $${i++}`); vals.push(d.fullName); }
  if (d.email !== undefined) { fields.push(`email = $${i++}`); vals.push(d.email.toLowerCase()); }
  if (d.role !== undefined) { fields.push(`role = $${i++}`); vals.push(d.role); }
  if (d.phone !== undefined) { fields.push(`phone = $${i++}`); vals.push(d.phone); }
  if (d.active !== undefined) { fields.push(`active = $${i++}`); vals.push(d.active); }
  if (d.password !== undefined) { fields.push(`password_hash = $${i++}`); vals.push(await bcrypt.hash(d.password, 10)); }
  if (fields.length === 0) return fail(res, 400, 'VALIDATION_ERROR', 'No fields to update.');
  vals.push(id);
  const { rows } = await query(
    `UPDATE users SET ${fields.join(', ')} WHERE id = $${i}
     RETURNING id, email, full_name, role, phone, active, must_change_password, created_at`,
    vals
  );
  if (d.active !== undefined) {
    await query('UPDATE students SET active = $1 WHERE user_id = $2', [d.active, id]);
    await query('UPDATE teachers SET active = $1 WHERE user_id = $2', [d.active, id]);
    await query('UPDATE parents SET active = $1 WHERE user_id = $2', [d.active, id]);
  }
  const r = rows[0];
  return ok(res, {
    id: r.id, email: r.email, fullName: r.full_name, role: r.role, phone: r.phone,
    active: r.active, mustChangePassword: r.must_change_password, createdAt: r.created_at,
  }, 'User updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (id === req.user.id) return fail(res, 400, 'VALIDATION_ERROR', 'You cannot delete your own account.');
  const existing = await query(
    `SELECT u.id, u.role, u.active, s.id AS student_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id
     WHERE u.id = $1`,
    [id]
  );
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'User not found.');
  const user = existing.rows[0];
  if (user.role === 'admin') return fail(res, 400, 'VALIDATION_ERROR', 'Admin accounts cannot be deleted.');

  if (user.active) {
    await withTransaction(async (client) => {
      await client.query('UPDATE users SET active = FALSE WHERE id = $1', [id]);
      if (user.student_id) await client.query('UPDATE students SET active = FALSE WHERE id = $1', [user.student_id]);
      await client.query('UPDATE teachers SET active = FALSE WHERE user_id = $1', [id]);
      await client.query('UPDATE parents SET active = FALSE WHERE user_id = $1', [id]);
    });
    return ok(res, { id, active: false, deleted: false }, 'User marked inactive. Delete again to remove permanently.');
  }

  await withTransaction(async (client) => {
    if (user.student_id) await client.query('DELETE FROM students WHERE id = $1', [user.student_id]);
    await client.query('DELETE FROM users WHERE id = $1', [id]);
  });
  return ok(res, { id, deleted: true }, 'User deleted permanently.');
}));

export default router;
