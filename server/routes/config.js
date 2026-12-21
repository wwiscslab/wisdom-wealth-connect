import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination } from '../utils.js';

const router = Router();

// HTML forms submit blank optional inputs as empty strings; treat as absent.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);
const optionalUuid = z.preprocess(emptyToNull, z.string().uuid().optional().nullable());

// Classes
const classSchema = z.object({
  name: z.string().min(1),
  gradeLevel: z.coerce.number().int().min(1).max(12),
  section: z.string().min(1),
  academicYearId: optionalUuid,
  classTeacherId: optionalUuid,
});

router.get('/classes', requireAuth, asyncHandler(async (_req, res) => {
  const { rows } = await query(
    `SELECT c.*, ay.name AS academic_year_name, u.full_name AS class_teacher_name
     FROM classes c
     JOIN academic_years ay ON ay.id = c.academic_year_id
     LEFT JOIN teachers t ON t.id = c.class_teacher_id
     LEFT JOIN users u ON u.id = t.user_id
     ORDER BY c.grade_level, c.section`
  );
  return ok(res, { items: rows.map((r) => ({
    id: r.id, name: r.name, gradeLevel: r.grade_level, section: r.section,
    academicYearId: r.academic_year_id, academicYearName: r.academic_year_name,
    classTeacherId: r.class_teacher_id, classTeacherName: r.class_teacher_name,
  })), total: rows.length, page: 1, pageSize: rows.length || 1 });
}));

router.post('/classes', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = classSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid class payload.', parsed.error.flatten());
  const d = parsed.data;
  // The UI leaves academic year optional; default to the current year.
  let academicYearId = d.academicYearId || null;
  if (!academicYearId) {
    const { rows: years } = await query('SELECT id FROM academic_years WHERE is_current = TRUE ORDER BY start_date DESC LIMIT 1');
    academicYearId = years[0]?.id || null;
  }
  if (!academicYearId) return fail(res, 400, 'VALIDATION_ERROR', 'Create an academic year first.');
  const { rows } = await query(
    `INSERT INTO classes (name, grade_level, section, academic_year_id, class_teacher_id)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [d.name, d.gradeLevel, d.section, academicYearId, d.classTeacherId || null]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, gradeLevel: r.grade_level, section: r.section, academicYearId: r.academic_year_id, classTeacherId: r.class_teacher_id }, 'Class created.', 201);
}));

router.patch('/classes/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = classSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid class payload.', parsed.error.flatten());
  const existing = await query('SELECT id FROM classes WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Class not found.');
  const d = parsed.data;
  const { rows } = await query(
    `UPDATE classes SET
       name = COALESCE($1, name),
       grade_level = COALESCE($2, grade_level),
       section = COALESCE($3, section),
       academic_year_id = COALESCE($4, academic_year_id),
       class_teacher_id = CASE WHEN $5::boolean THEN $6 ELSE class_teacher_id END
     WHERE id = $7 RETURNING *`,
    [d.name ?? null, d.gradeLevel ?? null, d.section ?? null, d.academicYearId ?? null, d.classTeacherId !== undefined, d.classTeacherId ?? null, id]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, gradeLevel: r.grade_level, section: r.section, academicYearId: r.academic_year_id, classTeacherId: r.class_teacher_id }, 'Class updated.');
}));

router.delete('/classes/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM classes WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Class not found.');
  await query('DELETE FROM classes WHERE id = $1', [id]);
  return ok(res, { id }, 'Class deleted.');
}));

// Subjects
const subjectSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional().nullable(),
  type: z.string().optional(),
});

router.get('/subjects', requireAuth, asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT * FROM subjects ORDER BY name');
  return ok(res, { items: rows.map((r) => ({ id: r.id, name: r.name, code: r.code, type: r.type })), total: rows.length, page: 1, pageSize: rows.length || 1 });
}));

router.post('/subjects', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = subjectSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid subject payload.', parsed.error.flatten());
  const d = parsed.data;
  const code = d.code?.trim() || `${d.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 20)}-${Math.random().toString(36).slice(2, 6)}`;
  const { rows } = await query('INSERT INTO subjects (name, code, type) VALUES ($1,$2,$3) RETURNING *', [d.name, code, d.type || 'Theory']);
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, code: r.code, type: r.type }, 'Subject created.', 201);
}));

router.patch('/subjects/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = subjectSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid subject payload.', parsed.error.flatten());
  const existing = await query('SELECT id FROM subjects WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Subject not found.');
  const d = parsed.data;
  const { rows } = await query(
    `UPDATE subjects SET name = COALESCE($1,name), code = COALESCE($2,code), type = COALESCE($3,type) WHERE id = $4 RETURNING *`,
    [d.name ?? null, d.code?.trim() || null, d.type || null, id]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, code: r.code, type: r.type }, 'Subject updated.');
}));

router.delete('/subjects/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM subjects WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Subject not found.');
  await query('DELETE FROM subjects WHERE id = $1', [id]);
  return ok(res, { id }, 'Subject deleted.');
}));

// Academic years
const aySchema = z.object({
  name: z.string().min(1),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  isCurrent: z.boolean().optional(),
});

// The UI only asks for a name (e.g. "2026-27"), so derive Indian academic
// year dates (April–March) when explicit dates are not supplied.
function academicYearDates(name, startDate, endDate) {
  const match = String(name || '').match(/(\d{4})/);
  const year = match ? Number(match[1]) : new Date().getFullYear();
  return {
    startDate: startDate || `${year}-04-01`,
    endDate: endDate || `${year + 1}-03-31`,
  };
}

router.get('/academic-years', requireAuth, asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT * FROM academic_years ORDER BY start_date DESC');
  return ok(res, { items: rows.map((r) => ({ id: r.id, name: r.name, startDate: r.start_date, endDate: r.end_date, isCurrent: r.is_current })), total: rows.length, page: 1, pageSize: rows.length || 1 });
}));

router.post('/academic-years', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = aySchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid academic year payload.', parsed.error.flatten());
  const d = parsed.data;
  const dates = academicYearDates(d.name, d.startDate, d.endDate);
  if (d.isCurrent) await query('UPDATE academic_years SET is_current = FALSE WHERE is_current = TRUE');
  const { rows } = await query(
    `INSERT INTO academic_years (name, start_date, end_date, is_current) VALUES ($1,$2,$3,$4) RETURNING *`,
    [d.name, dates.startDate, dates.endDate, d.isCurrent ?? false]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, startDate: r.start_date, endDate: r.end_date, isCurrent: r.is_current }, 'Academic year created.', 201);
}));

router.patch('/academic-years/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = aySchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid academic year payload.', parsed.error.flatten());
  const existing = await query('SELECT id FROM academic_years WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Academic year not found.');
  const d = parsed.data;
  if (d.isCurrent === true) await query('UPDATE academic_years SET is_current = FALSE WHERE is_current = TRUE AND id <> $1', [id]);
  const { rows } = await query(
    `UPDATE academic_years SET
       name = COALESCE($1,name), start_date = COALESCE($2,start_date), end_date = COALESCE($3,end_date), is_current = COALESCE($4,is_current)
     WHERE id = $5 RETURNING *`,
    [d.name ?? null, d.startDate ?? null, d.endDate ?? null, d.isCurrent ?? null, id]
  );
  const r = rows[0];
  return ok(res, { id: r.id, name: r.name, startDate: r.start_date, endDate: r.end_date, isCurrent: r.is_current }, 'Academic year updated.');
}));

router.delete('/academic-years/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM academic_years WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Academic year not found.');
  await query('DELETE FROM academic_years WHERE id = $1', [id]);
  return ok(res, { id }, 'Academic year deleted.');
}));

// Audit logs
router.get('/audit-logs', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const count = await query('SELECT COUNT(*)::int AS total FROM audit_logs');
  const { rows } = await query(
    `SELECT al.*, u.full_name AS actor_name, u.email AS actor_email
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.actor_user_id
     ORDER BY al.created_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return ok(res, {
    items: rows.map((r) => ({
      id: r.id, actorUserId: r.actor_user_id, actorName: r.actor_name, actorEmail: r.actor_email,
      action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details, createdAt: r.created_at,
    })),
    total: count.rows[0].total,
    page,
    pageSize,
  });
}));

export default router;
