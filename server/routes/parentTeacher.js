import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination } from '../utils.js';

const router = Router();

const linkSchema = z.object({
  parentId: z.string().uuid(),
  teacherId: z.string().uuid(),
});

const fromSql = `
  FROM parent_teacher_links ptl
  JOIN parents p ON p.id = ptl.parent_id
  JOIN users pu ON pu.id = p.user_id
  JOIN teachers t ON t.id = ptl.teacher_id
  JOIN users tu ON tu.id = t.user_id`;

const selectSql = `
  SELECT ptl.id, ptl.parent_id, ptl.teacher_id, ptl.created_at,
         pu.full_name AS parent_name, pu.email AS parent_email,
         tu.full_name AS teacher_name, tu.email AS teacher_email
  ${fromSql}`;

function shape(r) {
  return {
    id: r.id,
    parentId: r.parent_id,
    parentName: r.parent_name,
    parentEmail: r.parent_email,
    teacherId: r.teacher_id,
    teacherName: r.teacher_name,
    teacherEmail: r.teacher_email,
    createdAt: r.created_at,
  };
}

router.get('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const search = (req.query.search || '').trim();
  const params = [];
  const where = [];
  let idx = 1;
  if (search) {
    params.push(`%${search}%`);
    where.push(`(pu.full_name ILIKE $${idx} OR pu.email ILIKE $${idx} OR tu.full_name ILIKE $${idx} OR tu.email ILIKE $${idx})`);
    idx++;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereSql}`, params);
  params.push(limit, offset);
  const { rows } = await query(
    `${selectSql} ${whereSql} ORDER BY pu.full_name, tu.full_name LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );
  return ok(res, {
    items: rows.map(shape),
    total: count.rows[0].total,
    page,
    pageSize,
  });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = linkSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid parent–teacher link.', parsed.error.flatten());
  const { parentId, teacherId } = parsed.data;

  const parent = await query('SELECT id FROM parents WHERE id = $1', [parentId]);
  if (parent.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Parent not found.');
  const teacher = await query('SELECT id FROM teachers WHERE id = $1', [teacherId]);
  if (teacher.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Teacher not found.');
  const duplicate = await query(
    'SELECT id FROM parent_teacher_links WHERE parent_id = $1 AND teacher_id = $2',
    [parentId, teacherId]
  );
  if (duplicate.rowCount > 0) return fail(res, 409, 'CONFLICT', 'This parent is already linked to this teacher.');

  const { rows } = await query(
    'INSERT INTO parent_teacher_links (parent_id, teacher_id) VALUES ($1, $2) RETURNING id',
    [parentId, teacherId]
  );
  const full = await query(`${selectSql} WHERE ptl.id = $1`, [rows[0].id]);
  return ok(res, shape(full.rows[0]), 'Parent linked to teacher.', 201);
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const result = await query('DELETE FROM parent_teacher_links WHERE id = $1', [id]);
  if (result.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Link not found.');
  return ok(res, { id }, 'Parent–teacher link removed.');
}));

export default router;
