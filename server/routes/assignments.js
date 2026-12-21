import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail } from '../utils.js';

const router = Router();

const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);
const createSchema = z.object({
  teacherId: z.string().uuid(),
  classId: z.string().uuid(),
  subjectId: z.string().uuid(),
  academicYearId: z.preprocess(emptyToNull, z.string().uuid().optional().nullable()),
});

const selectSql = `
  SELECT ta.id, ta.teacher_id, ta.class_id, ta.subject_id, ta.academic_year_id,
         u.full_name AS teacher_name, c.name AS class_name,
         s.name AS subject_name, ay.name AS academic_year_name
  FROM teacher_assignments ta
  JOIN teachers t ON t.id = ta.teacher_id
  JOIN users u ON u.id = t.user_id
  LEFT JOIN classes c ON c.id = ta.class_id
  LEFT JOIN subjects s ON s.id = ta.subject_id
  LEFT JOIN academic_years ay ON ay.id = ta.academic_year_id`;

function shape(r) {
  return {
    id: r.id,
    teacherId: r.teacher_id,
    classId: r.class_id,
    subjectId: r.subject_id,
    academicYearId: r.academic_year_id,
    teacherName: r.teacher_name,
    className: r.class_name,
    subjectName: r.subject_name,
    academicYearName: r.academic_year_name,
  };
}

router.get('/', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const teacherId = req.user.role === 'teacher' ? req.user.teacherId : null;
  const { rows } = await query(`${selectSql} ${teacherId ? 'WHERE ta.teacher_id = $1' : ''} ORDER BY u.full_name, c.name, s.name`, teacherId ? [teacherId] : []);
  return ok(res, { items: rows.map(shape), total: rows.length });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid assignment payload.', parsed.error.flatten());
  const d = parsed.data;

  let academicYearId = d.academicYearId || null;
  if (!academicYearId) {
    const { rows: years } = await query('SELECT id FROM academic_years WHERE is_current = TRUE ORDER BY start_date DESC LIMIT 1');
    academicYearId = years[0]?.id || null;
  }
  if (!academicYearId) return fail(res, 400, 'VALIDATION_ERROR', 'Create an academic year first.');

  const duplicate = await query(
    `SELECT id FROM teacher_assignments
     WHERE teacher_id = $1 AND class_id = $2 AND subject_id = $3 AND academic_year_id = $4`,
    [d.teacherId, d.classId, d.subjectId, academicYearId]
  );
  if (duplicate.rowCount > 0) return fail(res, 409, 'CONFLICT', 'This teacher is already assigned to this class and subject for the academic year.');

  const { rows } = await query(
    `INSERT INTO teacher_assignments (teacher_id, class_id, subject_id, academic_year_id)
     VALUES ($1,$2,$3,$4) RETURNING id`,
    [d.teacherId, d.classId, d.subjectId, academicYearId]
  );
  const full = await query(`${selectSql} WHERE ta.id = $1`, [rows[0].id]);
  return ok(res, shape(full.rows[0]), 'Assignment created.', 201);
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { rows } = await query('DELETE FROM teacher_assignments WHERE id = $1 RETURNING id', [req.params.id]);
  if (rows.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Assignment not found.');
  return ok(res, { id: rows[0].id }, 'Assignment removed.');
}));

export default router;
