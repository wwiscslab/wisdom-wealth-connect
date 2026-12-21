import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, toISODate } from '../utils.js';
import { requireStudentAccess, accessibleStudentClause, getLinkedChildrenIds } from '../access.js';

const router = Router();

const emptyToNull = (v) => (v === '' || v === undefined ? null : v);
const optionalUuid = z.preprocess(emptyToNull, z.string().uuid().nullable().optional());
const optionalText = z.preprocess(emptyToNull, z.string().trim().nullable().optional());
const optionalRating = z.preprocess(
  (v) => (v === '' || v === undefined || v === null ? null : v),
  z.coerce.number().int().min(1).max(5).nullable().optional()
);

const schema = z.object({
  studentId: z.string().uuid('A valid student is required.'),
  subjectId: optionalUuid,
  observationDate: z.string().min(1, 'Observation date is required.'),
  academicPerformance: optionalText,
  behaviour: optionalText,
  discipline: optionalText,
  participation: optionalText,
  strengths: optionalText,
  improvementAreas: optionalText,
  notes: optionalText,
  rating: optionalRating,
});

function validationMessage(parsed) {
  const flat = parsed.error.flatten();
  const fieldMessages = Object.entries(flat.fieldErrors || {})
    .flatMap(([field, messages]) => (messages || []).map((m) => `${field}: ${m}`));
  return fieldMessages[0] || flat.formErrors?.[0] || 'Invalid observation payload.';
}

function shape(r) {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    className: r.class_name || null,
    teacherId: r.teacher_id,
    teacherName: r.teacher_name || null,
    subjectId: r.subject_id,
    subjectName: r.subject_name || null,
    observationDate: toISODate(r.observation_date),
    academicPerformance: r.academic_performance,
    behaviour: r.behaviour,
    discipline: r.discipline,
    participation: r.participation,
    strengths: r.strengths,
    improvementAreas: r.improvement_areas,
    notes: r.notes,
    rating: r.rating,
    createdAt: r.created_at,
  };
}

const baseSelect = `
  SELECT o.*, s.first_name || ' ' || s.last_name AS student_name, c.name AS class_name,
         tu.full_name AS teacher_name, sub.name AS subject_name
  FROM observations o
  JOIN students s ON s.id = o.student_id
  LEFT JOIN classes c ON c.id = s.class_id
  LEFT JOIN teachers t ON t.id = o.teacher_id
  LEFT JOIN users tu ON tu.id = t.user_id
  LEFT JOIN subjects sub ON sub.id = o.subject_id
`;

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const { studentId, teacherId, subjectId, from, to } = req.query;
  const params = [];
  const where = [];
  let idx = 1;

  // Role scoping via student access
  if (req.user.role === 'student') {
    params.push(req.user.studentId); where.push(`o.student_id = $${idx++}`);
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    if (childIds.length === 0) return ok(res, { items: [], total: 0, page, pageSize });
    params.push(childIds); where.push(`o.student_id = ANY($${idx++}::uuid[])`);
  } else if (req.user.role === 'teacher') {
    // teachers see observations for students in their classes OR observations they authored
    params.push(req.user.teacherId);
    where.push(`(o.teacher_id = $${idx} OR EXISTS (
      SELECT 1 FROM teacher_assignments ta WHERE ta.teacher_id = $${idx} AND ta.class_id = s.class_id
    ) OR EXISTS (SELECT 1 FROM classes cl WHERE cl.id = s.class_id AND cl.class_teacher_id = $${idx}))`);
    idx++;
  }
  // admin: no restriction

  if (studentId) { params.push(studentId); where.push(`o.student_id = $${idx++}`); }
  if (teacherId) { params.push(teacherId); where.push(`o.teacher_id = $${idx++}`); }
  if (subjectId) { params.push(subjectId); where.push(`o.subject_id = $${idx++}`); }
  if (from) { params.push(from); where.push(`o.observation_date >= $${idx++}::date`); }
  if (to) { params.push(to); where.push(`o.observation_date <= $${idx++}::date`); }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query(`SELECT COUNT(*)::int AS total FROM observations o JOIN students s ON s.id = o.student_id ${whereSql}`, params);
  params.push(limit, offset);
  const { rows } = await query(`${baseSelect} ${whereSql} ORDER BY o.observation_date DESC, o.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`, params);
  return ok(res, { items: rows.map(shape), total: count.rows[0].total, page, pageSize });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { rows } = await query(`${baseSelect} WHERE o.id = $1`, [req.params.id]);
  if (rows.length === 0) return fail(res, 404, 'NOT_FOUND', 'Observation not found.');
  const r = rows[0];
  // access check
  if (req.user.role === 'student' && r.student_id !== req.user.studentId) return fail(res, 403, 'FORBIDDEN', 'Access denied.');
  if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    if (!childIds.includes(r.student_id)) return fail(res, 403, 'FORBIDDEN', 'Access denied.');
  }
  if (req.user.role === 'teacher') {
    // allow if author or assigned to class
    if (r.teacher_id !== req.user.teacherId) {
      const allowed = await query(
        `SELECT 1 FROM teacher_assignments ta WHERE ta.teacher_id = $1 AND ta.class_id = (SELECT class_id FROM students WHERE id = $2)
         UNION SELECT 1 FROM classes c JOIN students s ON s.class_id = c.id WHERE s.id = $2 AND c.class_teacher_id = $1 LIMIT 1`,
        [req.user.teacherId, r.student_id]
      );
      if (allowed.rowCount === 0) return fail(res, 403, 'FORBIDDEN', 'Access denied.');
    }
  }
  return ok(res, shape(r));
}));

router.post('/', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', validationMessage(parsed), parsed.error.flatten());
  const d = parsed.data;
  if (!(await requireStudentAccess(req, res, d.studentId))) return;
  // teacher must be able to access that student (handled above). Also set teacher_id.
  let teacherId = null;
  if (req.user.role === 'teacher') teacherId = req.user.teacherId;
  else if (req.body.teacherId) teacherId = req.body.teacherId;
  const { rows } = await query(
    `INSERT INTO observations (student_id, teacher_id, subject_id, observation_date, academic_performance, behaviour, discipline, participation, strengths, improvement_areas, notes, rating, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [d.studentId, teacherId, d.subjectId || null, d.observationDate, d.academicPerformance || null, d.behaviour || null, d.discipline || null, d.participation || null, d.strengths || null, d.improvementAreas || null, d.notes || null, d.rating ?? null, req.user.id]
  );
  const full = await query(`${baseSelect} WHERE o.id = $1`, [rows[0].id]);
  return ok(res, shape(full.rows[0]), 'Observation created.', 201);
}));

router.patch('/:id', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = schema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', validationMessage(parsed), parsed.error.flatten());
  const existing = await query('SELECT * FROM observations WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Observation not found.');
  const cur = existing.rows[0];
  if (req.user.role === 'teacher' && cur.teacher_id !== req.user.teacherId) {
    return fail(res, 403, 'FORBIDDEN', 'Only the author teacher or admin can edit this observation.');
  }
  const d = parsed.data;
  if (d.studentId && !(await requireStudentAccess(req, res, d.studentId))) return;
  await query(
    `UPDATE observations SET
      student_id = COALESCE($1, student_id),
      subject_id = CASE WHEN $2::boolean THEN $3 ELSE subject_id END,
      observation_date = COALESCE($4, observation_date),
      academic_performance = COALESCE($5, academic_performance),
      behaviour = COALESCE($6, behaviour),
      discipline = COALESCE($7, discipline),
      participation = COALESCE($8, participation),
      strengths = COALESCE($9, strengths),
      improvement_areas = COALESCE($10, improvement_areas),
      notes = COALESCE($11, notes),
      rating = CASE WHEN $12::boolean THEN $13 ELSE rating END
     WHERE id = $14`,
    [
      d.studentId ?? null,
      d.subjectId !== undefined, d.subjectId ?? null,
      d.observationDate ?? null,
      d.academicPerformance ?? null, d.behaviour ?? null, d.discipline ?? null, d.participation ?? null,
      d.strengths ?? null, d.improvementAreas ?? null, d.notes ?? null,
      d.rating !== undefined, d.rating ?? null,
      id,
    ]
  );
  const full = await query(`${baseSelect} WHERE o.id = $1`, [id]);
  return ok(res, shape(full.rows[0]), 'Observation updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT * FROM observations WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Observation not found.');
  if (req.user.role === 'teacher' && existing.rows[0].teacher_id !== req.user.teacherId) {
    return fail(res, 403, 'FORBIDDEN', 'Only the author teacher or admin can delete this observation.');
  }
  await query('DELETE FROM observations WHERE id = $1', [id]);
  return ok(res, { id }, 'Observation deleted.');
}));

export default router;
