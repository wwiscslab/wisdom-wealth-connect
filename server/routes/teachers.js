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
  password: z.string().min(6).default('teacher123'),
  phone: z.string().optional().nullable(),
  employeeNo: z.string().min(1),
  qualification: z.string().optional().nullable(),
  specialization: z.string().optional().nullable(),
  joiningDate: z.string().optional().nullable(),
});

const patchSchema = createSchema.partial().extend({ active: z.boolean().optional() });

router.get('/', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const search = (req.query.search || '').trim();
  const params = [];
  const where = [];
  let idx = 1;
  if (search) {
    params.push(likeParam(search));
    where.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx} OR t.employee_no ILIKE $${idx})`);
    idx++;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query(
    `SELECT COUNT(*)::int AS total FROM teachers t JOIN users u ON u.id = t.user_id ${whereSql}`,
    params
  );
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT t.id, t.user_id, t.employee_no, t.qualification, t.specialization, t.joining_date, t.active,
            u.full_name, u.email, u.phone
     FROM teachers t JOIN users u ON u.id = t.user_id
     ${whereSql}
     ORDER BY u.full_name
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );
  return ok(res, {
    items: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      employeeNo: r.employee_no,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      qualification: r.qualification,
      specialization: r.specialization,
      joiningDate: r.joining_date,
      active: r.active,
    })),
    total: count.rows[0].total,
    page,
    pageSize,
  });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid teacher payload.', parsed.error.flatten());
  const d = parsed.data;
  const hash = await bcrypt.hash(d.password, 10);

  const result = await withTransaction(async (client) => {
    const u = await client.query(
      `INSERT INTO users (email, password_hash, full_name, role, phone)
       VALUES ($1,$2,$3,'teacher',$4) RETURNING id`,
      [d.email.toLowerCase(), hash, d.fullName, d.phone || null]
    );
    const t = await client.query(
      `INSERT INTO teachers (user_id, employee_no, qualification, specialization, joining_date)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [u.rows[0].id, d.employeeNo, d.qualification || null, d.specialization || null, d.joiningDate || null]
    );
    return { userId: u.rows[0].id, teacher: t.rows[0] };
  });

  return ok(res, {
    id: result.teacher.id,
    userId: result.userId,
    employeeNo: result.teacher.employee_no,
    fullName: d.fullName,
    email: d.email.toLowerCase(),
    phone: d.phone || null,
    qualification: result.teacher.qualification,
    specialization: result.teacher.specialization,
    joiningDate: result.teacher.joining_date,
    active: true,
  }, 'Teacher created.', 201);
}));

router.patch('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid teacher payload.', parsed.error.flatten());
  const d = parsed.data;
  const existing = await query('SELECT * FROM teachers WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Teacher not found.');
  const cur = existing.rows[0];

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE teachers SET
         employee_no = COALESCE($1, employee_no),
         qualification = COALESCE($2, qualification),
         specialization = COALESCE($3, specialization),
         joining_date = COALESCE($4, joining_date)
       WHERE id = $5`,
      [d.employeeNo ?? null, d.qualification ?? null, d.specialization ?? null, d.joiningDate ?? null, id]
    );
    if (d.active !== undefined) {
      await client.query('UPDATE teachers SET active = $1 WHERE id = $2', [d.active, id]);
      await client.query('UPDATE users SET active = $1 WHERE id = $2', [d.active, cur.user_id]);
    }
    const fields = [];
    const vals = [];
    let i = 1;
    if (d.fullName !== undefined) { fields.push(`full_name = $${i++}`); vals.push(d.fullName); }
    if (d.email !== undefined) { fields.push(`email = $${i++}`); vals.push(d.email.toLowerCase()); }
    if (d.phone !== undefined) { fields.push(`phone = $${i++}`); vals.push(d.phone); }
    if (d.password !== undefined) { fields.push(`password_hash = $${i++}`); vals.push(await bcrypt.hash(d.password, 10)); }
    if (fields.length) {
      vals.push(cur.user_id);
      await client.query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${i}`, vals);
    }
  });

  const { rows } = await query(
    `SELECT t.id, t.user_id, t.employee_no, t.qualification, t.specialization, t.joining_date, t.active,
            u.full_name, u.email, u.phone
     FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
    [id]
  );
  const r = rows[0];
  return ok(res, {
    id: r.id, userId: r.user_id, employeeNo: r.employee_no, fullName: r.full_name,
    email: r.email, phone: r.phone, qualification: r.qualification, specialization: r.specialization,
    joiningDate: r.joining_date, active: r.active,
  }, 'Teacher updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id, user_id, active FROM teachers WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Teacher not found.');
  const teacher = existing.rows[0];

  if (teacher.active) {
    await withTransaction(async (client) => {
      await client.query('UPDATE teachers SET active = FALSE WHERE id = $1', [id]);
      await client.query('UPDATE users SET active = FALSE WHERE id = $1', [teacher.user_id]);
    });
    return ok(res, { id, active: false, deleted: false }, 'Teacher marked inactive. Delete again to remove permanently.');
  }

  await withTransaction(async (client) => {
    await client.query('DELETE FROM teachers WHERE id = $1', [id]);
    await client.query('DELETE FROM users WHERE id = $1', [teacher.user_id]);
  });
  return ok(res, { id, deleted: true }, 'Teacher deleted permanently.');
}));

export default router;
