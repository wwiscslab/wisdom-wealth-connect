import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, likeParam, toISODate } from '../utils.js';
import { accessibleStudentClause, requireStudentAccess } from '../access.js';

const router = Router();

// HTML forms submit blank optional inputs as empty strings. Treat those as
// absent so valid partial payloads are not rejected by validation.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);
const optionalText = z.preprocess(emptyToNull, z.string().trim().optional().nullable());
const optionalEmail = z.preprocess(emptyToNull, z.string().trim().email('Enter a valid email address.').optional().nullable());
const optionalUuid = z.preprocess(emptyToNull, z.string().uuid('Select a valid value.').optional().nullable());

const studentSchema = z.object({
  admissionNo: z.string({ error: 'Required.' }).trim().min(1, 'Required.'),
  rollNo: optionalText,
  firstName: z.string({ error: 'Required.' }).trim().min(1, 'Required.'),
  lastName: z.string({ error: 'Required.' }).trim().min(1, 'Required.'),
  email: optionalEmail,
  phone: optionalText,
  dateOfBirth: optionalText,
  gender: z.preprocess(emptyToNull, z.enum(['Male', 'Female', 'Other']).optional().nullable()),
  address: optionalText,
  classId: optionalUuid,
  academicYearId: optionalUuid,
  admissionDate: optionalText,
  active: z.boolean().optional(),
  password: z.preprocess(emptyToNull, z.string().min(6, 'Use at least 6 characters.').optional().nullable()), // for creating linked user
});

const FIELD_LABELS = {
  admissionNo: 'Admission No',
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  classId: 'Class',
  academicYearId: 'Academic year',
  password: 'Password',
};

// Return the first real field error instead of a vague payload message so the
// user can see exactly which value needs fixing.
function validationMessage(parsed) {
  const flat = parsed.error.flatten();
  const fieldMessages = Object.entries(flat.fieldErrors || {})
    .flatMap(([field, messages]) => (messages || []).map((m) => `${FIELD_LABELS[field] || field}: ${m}`));
  return fieldMessages[0] || flat.formErrors?.[0] || 'Invalid student payload.';
}

function shapeStudentList(row) {
  return {
    id: row.id,
    admissionNo: row.admission_no,
    firstName: row.first_name,
    lastName: row.last_name,
    fullName: `${row.first_name} ${row.last_name}`.trim(),
    className: row.class_name || null,
    classId: row.class_id || null,
    email: row.email || null,
    phone: row.phone || null,
    active: row.active,
  };
}

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role === 'parent' || req.user.role === 'student') {
    // Parents/students can list but only scoped (student sees self, parent sees children)
    // Contract says "Role-scoped list" - allow but scope.
  }
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const search = (req.query.search || '').trim();
  const classId = req.query.classId || null;

  const where = [];
  const params = [];
  let idx = 1;

  const access = accessibleStudentClause(req, 's', idx);
  where.push(`(${access.sql})`);
  params.push(...access.params);
  idx = access.nextIndex;


  if (search) {
    params.push(likeParam(search));
    where.push(`(s.first_name ILIKE $${idx} OR s.last_name ILIKE $${idx} OR s.admission_no ILIKE $${idx} OR COALESCE(u.email,'') ILIKE $${idx})`);
    idx++;
  }
  if (classId) {
    params.push(classId);
    where.push(`s.class_id = $${idx++}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRes = await query(
    `SELECT COUNT(*)::int AS total
     FROM students s
     LEFT JOIN users u ON u.id = s.user_id
     LEFT JOIN classes c ON c.id = s.class_id
     ${whereSql}`,
    params
  );
  const total = countRes.rows[0]?.total || 0;

  params.push(limit, offset);
  const { rows } = await query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.class_id, s.active,
            c.name AS class_name, u.email, u.phone
     FROM students s
     LEFT JOIN users u ON u.id = s.user_id
     LEFT JOIN classes c ON c.id = s.class_id
     ${whereSql}
     ORDER BY s.last_name, s.first_name
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );

  return ok(res, { items: rows.map(shapeStudentList), total, page, pageSize });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!(await requireStudentAccess(req, res, id))) return;

  const { rows } = await query(
    `SELECT s.*, c.name AS class_name, u.email, u.phone
     FROM students s
     LEFT JOIN users u ON u.id = s.user_id
     LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.id = $1`,
    [id]
  );
  const s = rows[0];
  if (!s) return fail(res, 404, 'NOT_FOUND', 'Student not found.');

  const [parentsRes, marksRes, attRes, hwRes, obsRes, busRes] = await Promise.all([
    query(
      `SELECT p.id, u.full_name, sp.relation, u.phone, u.email
       FROM student_parents sp
       JOIN parents p ON p.id = sp.parent_id
       JOIN users u ON u.id = p.user_id
       WHERE sp.student_id = $1
       ORDER BY sp.is_primary DESC, u.full_name`,
      [id]
    ),
    query(
      `SELECT e.name AS exam_name, sub.name AS subject, m.marks_obtained, m.max_marks,
              ROUND((m.marks_obtained / NULLIF(m.max_marks,0)) * 100, 2) AS percentage,
              grade_from_percentage((m.marks_obtained / NULLIF(m.max_marks,0)) * 100) AS grade
       FROM marks m
       JOIN exams e ON e.id = m.exam_id
       JOIN subjects sub ON sub.id = m.subject_id
       WHERE m.student_id = $1
       ORDER BY e.created_at DESC, sub.name`,
      [id]
    ),
    query(
      `SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'present')::int AS present,
          COUNT(*) FILTER (WHERE status = 'absent')::int AS absent
       FROM attendance WHERE student_id = $1`,
      [id]
    ),
    query(
      `SELECT h.id, h.title, h.description, sub.name AS subject, sub.id AS subject_id,
              c.name AS class_name, c.id AS class_id, u.full_name AS teacher_name,
              h.due_date, h.created_at,
              COALESCE(hs.status, 'pending') AS status_for_viewer
       FROM homework h
       JOIN subjects sub ON sub.id = h.subject_id
       JOIN classes c ON c.id = h.class_id
       LEFT JOIN teachers t ON t.id = h.teacher_id
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = $1
       WHERE h.class_id = $2
       ORDER BY h.due_date DESC
       LIMIT 20`,
      [id, s.class_id]
    ),
    query(
      `SELECT o.id, o.student_id, o.subject_id, o.observation_date, o.academic_performance, o.behaviour,
              o.discipline, o.participation, o.strengths, o.improvement_areas, o.notes, o.rating,
              u.full_name AS teacher_name, sub.name AS subject_name
       FROM observations o
       LEFT JOIN teachers t ON t.id = o.teacher_id
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN subjects sub ON sub.id = o.subject_id
       WHERE o.student_id = $1
       ORDER BY o.observation_date DESC
       LIMIT 20`,
      [id]
    ),
    query(
      `SELECT b.bus_no, b.route_name, bs.stop_name AS pickup_stop
       FROM bus_allocations ba
       JOIN buses b ON b.id = ba.bus_id
       LEFT JOIN bus_stops bs ON bs.id = ba.pickup_stop_id
       WHERE ba.student_id = $1 AND ba.active = TRUE
       ORDER BY ba.start_date DESC
       LIMIT 1`,
      [id]
    ),
  ]);

  const att = attRes.rows[0] || { total: 0, present: 0, absent: 0 };
  const attendanceSummary = {
    percentage: att.total > 0 ? Math.round((att.present / att.total) * 10000) / 100 : 0,
    present: att.present,
    absent: att.absent,
    total: att.total,
  };

  return ok(res, {
    student: {
      ...shapeStudentList(s),
      dateOfBirth: toISODate(s.date_of_birth),
      gender: s.gender,
      address: s.address,
    },
    parents: parentsRes.rows.map((p) => ({
      id: p.id,
      fullName: p.full_name,
      relation: p.relation,
      phone: p.phone,
      email: p.email,
    })),
    academic: marksRes.rows.map((m) => ({
      examName: m.exam_name,
      subject: m.subject,
      marksObtained: Number(m.marks_obtained),
      maxMarks: Number(m.max_marks),
      percentage: Number(m.percentage),
      grade: m.grade,
    })),
    attendanceSummary,
    homework: hwRes.rows.map((h) => ({
      id: h.id,
      title: h.title,
      description: h.description,
      subject: h.subject,
      subjectId: h.subject_id,
      className: h.class_name,
      classId: h.class_id,
      teacherName: h.teacher_name,
      dueDate: toISODate(h.due_date),
      statusForViewer: h.status_for_viewer,
      createdAt: h.created_at,
    })),
    observations: obsRes.rows.map((o) => ({
      id: o.id,
      studentId: o.student_id,
      subjectId: o.subject_id,
      observationDate: toISODate(o.observation_date),
      academicPerformance: o.academic_performance,
      behaviour: o.behaviour,
      discipline: o.discipline,
      participation: o.participation,
      strengths: o.strengths,
      improvementAreas: o.improvement_areas,
      notes: o.notes,
      rating: o.rating,
      teacherName: o.teacher_name,
      subjectName: o.subject_name,
    })),
    bus: busRes.rows[0] ? {
      busNo: busRes.rows[0].bus_no,
      routeName: busRes.rows[0].route_name,
      pickupStop: busRes.rows[0].pickup_stop,
    } : null,
  });
}));

router.post('/', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = studentSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', validationMessage(parsed), parsed.error.flatten());
  const d = parsed.data;

  // If email provided, create a user account for the student
  let userId = null;
  if (d.email) {
    const bcrypt = (await import('bcryptjs')).default;
    const hash = await bcrypt.hash(d.password || 'student123', 10);
    const u = await query(
      `INSERT INTO users (email, password_hash, full_name, role, phone)
       VALUES ($1, $2, $3, 'student', $4)
       RETURNING id`,
      [d.email.toLowerCase(), hash, `${d.firstName} ${d.lastName}`.trim(), d.phone || null]
    );
    userId = u.rows[0].id;
  }

  const { rows } = await query(
    `INSERT INTO students (user_id, admission_no, roll_no, first_name, last_name, date_of_birth, gender, address, class_id, academic_year_id, admission_date, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      userId, d.admissionNo, d.rollNo || null, d.firstName, d.lastName,
      d.dateOfBirth || null, d.gender || null, d.address || null,
      d.classId || null, d.academicYearId || null, d.admissionDate || null,
      d.active ?? true,
    ]
  );
  const s = rows[0];
  // fetch with join
  const full = await query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.class_id, s.active,
            c.name AS class_name, u.email, u.phone
     FROM students s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.id = $1`,
    [s.id]
  );
  return ok(res, shapeStudentList(full.rows[0]), 'Student created.', 201);
}));

router.patch('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = studentSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', validationMessage(parsed), parsed.error.flatten());
  const d = parsed.data;

  const existing = await query('SELECT * FROM students WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Student not found.');
  const cur = existing.rows[0];

  // Update linked user fields if present
  if (cur.user_id && (d.email !== undefined || d.phone !== undefined || d.firstName !== undefined || d.lastName !== undefined)) {
    const fullName = `${d.firstName ?? cur.first_name} ${d.lastName ?? cur.last_name}`.trim();
    await query(
      `UPDATE users SET email = COALESCE($1, email), phone = COALESCE($2, phone), full_name = $3 WHERE id = $4`,
      [d.email ? d.email.toLowerCase() : null, d.phone ?? null, fullName, cur.user_id]
    );
  }

  // Reactivating/deactivating a student must also restore/remove their login.
  if (cur.user_id && d.active !== undefined) {
    await query('UPDATE users SET active = $1 WHERE id = $2', [d.active, cur.user_id]);
  }

  const { rows } = await query(
    `UPDATE students SET
       admission_no = COALESCE($1, admission_no),
       roll_no = COALESCE($2, roll_no),
       first_name = COALESCE($3, first_name),
       last_name = COALESCE($4, last_name),
       date_of_birth = COALESCE($5, date_of_birth),
       gender = COALESCE($6, gender),
       address = COALESCE($7, address),
       class_id = CASE WHEN $8::boolean THEN $9 ELSE class_id END,
       academic_year_id = CASE WHEN $10::boolean THEN $11 ELSE academic_year_id END,
       admission_date = COALESCE($12, admission_date),
       active = COALESCE($13, active)
     WHERE id = $14 RETURNING *`,
    [
      d.admissionNo ?? null,
      d.rollNo ?? null,
      d.firstName ?? null,
      d.lastName ?? null,
      d.dateOfBirth ?? null,
      d.gender ?? null,
      d.address ?? null,
      d.classId !== undefined, d.classId ?? null,
      d.academicYearId !== undefined, d.academicYearId ?? null,
      d.admissionDate ?? null,
      d.active ?? null,
      id,
    ]
  );
  const full = await query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.class_id, s.active,
            c.name AS class_name, u.email, u.phone
     FROM students s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.id = $1`,
    [rows[0].id]
  );
  return ok(res, shapeStudentList(full.rows[0]), 'Student updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id, user_id, active FROM students WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Student not found.');
  const student = existing.rows[0];

  // First delete marks the student inactive; deleting again removes it for good.
  if (student.active) {
    await withTransaction(async (client) => {
      await client.query('UPDATE students SET active = FALSE WHERE id = $1', [id]);
      if (student.user_id) await client.query('UPDATE users SET active = FALSE WHERE id = $1', [student.user_id]);
    });
    return ok(res, { id, active: false, deleted: false }, 'Student marked inactive. Delete again to remove permanently.');
  }

  await withTransaction(async (client) => {
    await client.query('DELETE FROM students WHERE id = $1', [id]);
    if (student.user_id) await client.query('DELETE FROM users WHERE id = $1', [student.user_id]);
  });
  return ok(res, { id, deleted: true }, 'Student deleted permanently.');
}));

const linkParentSchema = z.object({
  parentId: z.string().uuid(),
  relation: z.string().min(1).default('Guardian'),
});

router.post('/:id/link-parent', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = linkParentSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid payload.', parsed.error.flatten());
  const student = await query('SELECT id FROM students WHERE id = $1', [id]);
  if (student.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Student not found.');
  const parent = await query('SELECT id FROM parents WHERE id = $1', [parsed.data.parentId]);
  if (parent.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Parent not found.');
  await query(
    `INSERT INTO student_parents (student_id, parent_id, relation)
     VALUES ($1, $2, $3)
     ON CONFLICT (student_id, parent_id) DO UPDATE SET relation = EXCLUDED.relation`,
    [id, parsed.data.parentId, parsed.data.relation]
  );
  return ok(res, { studentId: id, parentId: parsed.data.parentId, relation: parsed.data.relation }, 'Parent linked.');
}));

export default router;
