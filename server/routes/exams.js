import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail } from '../utils.js';

const router = Router();

const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

const examSchema = z.object({
  name: z.string().min(1),
  examType: z.string().min(1),
  academicYearId: z.preprocess(emptyToNull, z.string().uuid().optional().nullable()),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  maxMarksDefault: z.number().int().positive().optional(),
  isPublished: z.boolean().optional(),
});

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const where = req.user.role === 'admin' ? '' : 'WHERE is_published = TRUE';
  const { rows } = await query(
    `SELECT id, name, exam_type, academic_year_id, start_date, end_date, max_marks_default, is_published
     FROM exams ${where} ORDER BY created_at DESC, name`
  );
  return ok(res, { items: rows.map((r) => ({
    id: r.id, name: r.name, examType: r.exam_type, academicYearId: r.academic_year_id,
    startDate: r.start_date, endDate: r.end_date, maxMarksDefault: r.max_marks_default, isPublished: r.is_published,
  })), total: rows.length, page: 1, pageSize: rows.length || 1 });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = examSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid exam payload.', parsed.error.flatten());
  const d = parsed.data;
  // The UI leaves academic year optional; default to the current year.
  let academicYearId = d.academicYearId || null;
  if (!academicYearId) {
    const { rows: years } = await query('SELECT id FROM academic_years WHERE is_current = TRUE ORDER BY start_date DESC LIMIT 1');
    academicYearId = years[0]?.id || null;
  }
  if (!academicYearId) return fail(res, 400, 'VALIDATION_ERROR', 'Create an academic year first.');
  const { rows } = await query(
    `INSERT INTO exams (name, exam_type, academic_year_id, start_date, end_date, max_marks_default, is_published)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [d.name, d.examType, academicYearId, d.startDate || null, d.endDate || null, d.maxMarksDefault ?? 100, d.isPublished ?? false]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, examType: r.exam_type, academicYearId: r.academic_year_id, startDate: r.start_date, endDate: r.end_date, maxMarksDefault: r.max_marks_default, isPublished: r.is_published }, 'Exam created.', 201);
}));

router.patch('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = examSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid exam payload.', parsed.error.flatten());
  const d = parsed.data;
  const existing = await query('SELECT id FROM exams WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Exam not found.');
  const { rows } = await query(
    `UPDATE exams SET
       name = COALESCE($1, name),
       exam_type = COALESCE($2, exam_type),
       academic_year_id = COALESCE($3, academic_year_id),
       start_date = CASE WHEN $4::boolean THEN $5 ELSE start_date END,
       end_date = CASE WHEN $6::boolean THEN $7 ELSE end_date END,
       max_marks_default = COALESCE($8, max_marks_default),
       is_published = COALESCE($9, is_published)
     WHERE id = $10 RETURNING *`,
    [d.name ?? null, d.examType ?? null, d.academicYearId ?? null, d.startDate !== undefined, d.startDate ?? null, d.endDate !== undefined, d.endDate ?? null, d.maxMarksDefault ?? null, d.isPublished ?? null, id]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, examType: r.exam_type, academicYearId: r.academic_year_id, startDate: r.start_date, endDate: r.end_date, maxMarksDefault: r.max_marks_default, isPublished: r.is_published }, 'Exam updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM exams WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Exam not found.');
  await query('DELETE FROM exams WHERE id = $1', [id]);
  return ok(res, { id }, 'Exam deleted.');
}));

export default router;
