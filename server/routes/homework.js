import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, toISODate } from '../utils.js';
import { accessibleStudentClause, assertTeacherClassSubjectAccess, getLinkedChildrenIds } from '../access.js';
import { createUploader, publicUploadUrl } from '../upload.js';

const router = Router();
const upload = createUploader();

function mapHomeworkRow(r) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    subject: r.subject_name,
    subjectId: r.subject_id,
    className: r.class_name,
    classId: r.class_id,
    teacherName: r.teacher_name || null,
    dueDate: toISODate(r.due_date),
    attachments: r.attachments || [],
    submissions: r.submissions || [],
    statusForViewer: r.status_for_viewer || 'pending',
    createdAt: r.created_at,
  };
}

async function attachDetails(homeworkIds, viewer) {
  if (homeworkIds.length === 0) return { attachmentsByHw: {}, submissionsByHw: {} };
  const att = await query(
    `SELECT id, homework_id, file_name, stored_name, file_path, mime_type, size_bytes, uploaded_at
     FROM homework_attachments WHERE homework_id = ANY($1::uuid[]) ORDER BY uploaded_at`,
    [homeworkIds]
  );
  const sub = await query(
    `SELECT hs.id, hs.homework_id, hs.student_id, hs.status, hs.submitted_at, hs.file_name, hs.stored_name, hs.file_path, hs.remarks, hs.notes,
            s.first_name || ' ' || s.last_name AS student_name
     FROM homework_submissions hs
     JOIN students s ON s.id = hs.student_id
     WHERE hs.homework_id = ANY($1::uuid[])
     ORDER BY student_name`,
    [homeworkIds]
  );
  const attachmentsByHw = {};
  for (const a of att.rows) {
    attachmentsByHw[a.homework_id] ||= [];
    attachmentsByHw[a.homework_id].push({
      id: a.id,
      fileName: a.file_name,
      url: publicUploadUrl(a.stored_name),
    });
  }
  const submissionsByHw = {};
  for (const s of sub.rows) {
    // Role scoping: students see only their own submission; parents see linked children; teacher/admin see all
    if (viewer.role === 'student' && s.student_id !== viewer.studentId) continue;
    if (viewer.role === 'parent') {
      // viewer.childIds should be set by caller
      if (!viewer.childIds || !viewer.childIds.includes(s.student_id)) continue;
    }
    submissionsByHw[s.homework_id] ||= [];
    submissionsByHw[s.homework_id].push({
      id: s.id,
      studentId: s.student_id,
      studentName: s.student_name,
      status: s.status,
      submittedAt: s.submitted_at,
      fileName: s.file_name,
      remarks: s.remarks,
      notes: s.notes,
      url: s.stored_name ? publicUploadUrl(s.stored_name) : null,
    });
  }
  return { attachmentsByHw, submissionsByHw };
}

function statusForViewer(row, viewer, submissionsByHw) {
  if (viewer.role === 'student') {
    const subs = submissionsByHw[row.id] || [];
    return subs[0]?.status || 'pending';
  }
  if (viewer.role === 'parent') {
    const subs = submissionsByHw[row.id] || [];
    if (subs.length === 0) return 'pending';
    // if any pending show pending, else show latest
    if (subs.some((s) => s.status === 'pending')) return 'pending';
    return subs[0].status;
  }
  // teacher/admin: summarize
  const subs = submissionsByHw[row.id] || [];
  if (subs.length === 0) return 'pending';
  const pending = subs.filter((s) => s.status === 'pending').length;
  if (pending === 0) return 'graded';
  return 'pending';
}

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const { studentId, classId, subjectId, status } = req.query;
  const viewer = { ...req.user };

  // Resolve scoping
  const params = [];
  const where = [];
  let idx = 1;

  if (req.user.role === 'admin') {
    // no restriction
  } else if (req.user.role === 'teacher') {
    const teacherId = req.user.teacherId;
    params.push(teacherId);
    where.push(`(ta.teacher_id = $${idx} OR c.class_teacher_id = $${idx} OR h.teacher_id = $${idx})`);
    idx++;
  } else if (req.user.role === 'student') {
    params.push(req.user.studentId);
    where.push(`h.class_id = (SELECT class_id FROM students WHERE id = $${idx})`);
    idx++;
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    viewer.childIds = childIds;
    if (childIds.length === 0) {
      return ok(res, { items: [], total: 0, page, pageSize });
    }
    params.push(childIds);
    where.push(`h.class_id IN (SELECT class_id FROM students WHERE id = ANY($${idx}::uuid[]))`);
    idx++;
  }

  if (classId) { params.push(classId); where.push(`h.class_id = $${idx++}`); }
  if (subjectId) { params.push(subjectId); where.push(`h.subject_id = $${idx++}`); }
  if (studentId) {
    // filter to homework relevant to a student (by their class) + enforce access
    if (req.user.role === 'student' && studentId !== req.user.studentId) {
      return fail(res, 403, 'FORBIDDEN', 'You do not have access to this student.');
    }
    if (req.user.role === 'parent') {
      const childIds = viewer.childIds || await getLinkedChildrenIds(req.user.parentId);
      if (!childIds.includes(studentId)) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this student.');
    }
    params.push(studentId);
    where.push(`h.class_id = (SELECT class_id FROM students WHERE id = $${idx++})`);
  }

  // status filter applies to viewer's perspective; we'll filter post-query for simplicity
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const joinTeacherScope = req.user.role === 'teacher'
    ? `LEFT JOIN teacher_assignments ta ON ta.class_id = h.class_id AND ta.subject_id = h.subject_id`
    : '';

  const baseFrom = `
    FROM homework h
    JOIN subjects sub ON sub.id = h.subject_id
    JOIN classes c ON c.id = h.class_id
    LEFT JOIN teachers t ON t.id = h.teacher_id
    LEFT JOIN users tu ON tu.id = t.user_id
    ${joinTeacherScope}
  `;

  const countRes = await query(`SELECT COUNT(DISTINCT h.id)::int AS total ${baseFrom} ${whereSql}`, params);
  const total = countRes.rows[0]?.total || 0;

  params.push(limit, offset);
  const { rows } = await query(
    `SELECT DISTINCT h.id, h.title, h.description, h.subject_id, h.class_id, h.due_date, h.created_at,
            sub.name AS subject_name, c.name AS class_name, tu.full_name AS teacher_name
     ${baseFrom}
     ${whereSql}
     ORDER BY h.due_date DESC, h.created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );

  const ids = rows.map((r) => r.id);
  const { attachmentsByHw, submissionsByHw } = await attachDetails(ids, viewer);

  let items = rows.map((r) => {
    r.attachments = attachmentsByHw[r.id] || [];
    r.submissions = submissionsByHw[r.id] || [];
    r.status_for_viewer = statusForViewer(r, viewer, submissionsByHw);
    return mapHomeworkRow(r);
  });

  if (status) {
    items = items.filter((i) => i.statusForViewer === status);
  }

  return ok(res, { items, total: status ? items.length : total, page, pageSize });
}));

router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { rows } = await query(
    `SELECT h.id, h.title, h.description, h.subject_id, h.class_id, h.due_date, h.created_at,
            sub.name AS subject_name, c.name AS class_name, tu.full_name AS teacher_name
     FROM homework h
     JOIN subjects sub ON sub.id = h.subject_id
     JOIN classes c ON c.id = h.class_id
     LEFT JOIN teachers t ON t.id = h.teacher_id
     LEFT JOIN users tu ON tu.id = t.user_id
     WHERE h.id = $1`,
    [id]
  );
  if (rows.length === 0) return fail(res, 404, 'NOT_FOUND', 'Homework not found.');
  const r = rows[0];

  // Access check
  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, r.class_id, r.subject_id);
    // Also allow class teacher
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
  } else if (req.user.role === 'student') {
    const s = await query('SELECT class_id FROM students WHERE id = $1', [req.user.studentId]);
    if (s.rowCount === 0 || s.rows[0].class_id !== r.class_id) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    const s = await query('SELECT 1 FROM students WHERE id = ANY($1::uuid[]) AND class_id = $2 LIMIT 1', [childIds, r.class_id]);
    if (s.rowCount === 0) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
  }

  const viewer = { ...req.user };
  if (viewer.role === 'parent') viewer.childIds = await getLinkedChildrenIds(req.user.parentId);
  const { attachmentsByHw, submissionsByHw } = await attachDetails([id], viewer);
  r.attachments = attachmentsByHw[id] || [];
  r.submissions = submissionsByHw[id] || [];
  r.status_for_viewer = statusForViewer(r, viewer, submissionsByHw);
  return ok(res, mapHomeworkRow(r));
}));

const createSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().nullable(),
  subjectId: z.string().uuid(),
  classId: z.string().uuid(),
  dueDate: z.string().min(1),
});

router.post('/', requireAuth, requireRole('admin', 'teacher'), upload.array('files', 10), asyncHandler(async (req, res) => {
  // multipart fields come as strings
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid homework payload.', parsed.error.flatten());
  const d = parsed.data;

  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, d.classId, d.subjectId);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You are not assigned to this class/subject.');
  }

  // Resolve teacher_id for creator if teacher
  let teacherId = null;
  if (req.user.role === 'teacher') teacherId = req.user.teacherId;
  else if (req.body.teacherId) teacherId = req.body.teacherId;

  const created = await withTransaction(async (client) => {
    const hw = await client.query(
      `INSERT INTO homework (title, description, subject_id, class_id, teacher_id, due_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [d.title, d.description || null, d.subjectId, d.classId, teacherId, d.dueDate, req.user.id]
    );
    const hwRow = hw.rows[0];
    const files = req.files || [];
    for (const f of files) {
      await client.query(
        `INSERT INTO homework_attachments (homework_id, file_name, stored_name, file_path, mime_type, size_bytes)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [hwRow.id, f.originalname, f.filename, f.path, f.mimetype, f.size]
      );
    }
    return hwRow;
  });

  // Return full shape
  const { rows } = await query(
    `SELECT h.id, h.title, h.description, h.subject_id, h.class_id, h.due_date, h.created_at,
            sub.name AS subject_name, c.name AS class_name, tu.full_name AS teacher_name
     FROM homework h
     JOIN subjects sub ON sub.id = h.subject_id
     JOIN classes c ON c.id = h.class_id
     LEFT JOIN teachers t ON t.id = h.teacher_id
     LEFT JOIN users tu ON tu.id = t.user_id
     WHERE h.id = $1`,
    [created.id]
  );
  const viewer = { ...req.user };
  const { attachmentsByHw, submissionsByHw } = await attachDetails([created.id], viewer);
  const r = rows[0];
  r.attachments = attachmentsByHw[created.id] || [];
  r.submissions = submissionsByHw[created.id] || [];
  r.status_for_viewer = statusForViewer(r, viewer, submissionsByHw);
  return ok(res, mapHomeworkRow(r), 'Homework created.', 201);
}));

const patchSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  subjectId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  dueDate: z.string().optional(),
});

router.patch('/:id', requireAuth, requireRole('admin', 'teacher'), upload.array('files', 10), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid homework payload.', parsed.error.flatten());
  const d = parsed.data;
  const existing = await query('SELECT * FROM homework WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Homework not found.');
  const cur = existing.rows[0];

  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, cur.class_id, cur.subject_id);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
    // If changing class/subject, also check new assignment
    const newClass = d.classId || cur.class_id;
    const newSubject = d.subjectId || cur.subject_id;
    const allowedNew = await assertTeacherClassSubjectAccess(req, newClass, newSubject);
    if (!allowedNew) return fail(res, 403, 'FORBIDDEN', 'You are not assigned to the target class/subject.');
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE homework SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         subject_id = COALESCE($3, subject_id),
         class_id = COALESCE($4, class_id),
         due_date = COALESCE($5, due_date)
       WHERE id = $6`,
      [d.title ?? null, d.description ?? null, d.subjectId ?? null, d.classId ?? null, d.dueDate ?? null, id]
    );
    const files = req.files || [];
    for (const f of files) {
      await client.query(
        `INSERT INTO homework_attachments (homework_id, file_name, stored_name, file_path, mime_type, size_bytes)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, f.originalname, f.filename, f.path, f.mimetype, f.size]
      );
    }
  });

  const { rows } = await query(
    `SELECT h.id, h.title, h.description, h.subject_id, h.class_id, h.due_date, h.created_at,
            sub.name AS subject_name, c.name AS class_name, tu.full_name AS teacher_name
     FROM homework h
     JOIN subjects sub ON sub.id = h.subject_id
     JOIN classes c ON c.id = h.class_id
     LEFT JOIN teachers t ON t.id = h.teacher_id
     LEFT JOIN users tu ON tu.id = t.user_id
     WHERE h.id = $1`,
    [id]
  );
  const viewer = { ...req.user };
  if (viewer.role === 'parent') viewer.childIds = await getLinkedChildrenIds(req.user.parentId);
  const { attachmentsByHw, submissionsByHw } = await attachDetails([id], viewer);
  const r = rows[0];
  r.attachments = attachmentsByHw[id] || [];
  r.submissions = submissionsByHw[id] || [];
  r.status_for_viewer = statusForViewer(r, viewer, submissionsByHw);
  return ok(res, mapHomeworkRow(r), 'Homework updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT * FROM homework WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Homework not found.');
  const cur = existing.rows[0];
  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, cur.class_id, cur.subject_id);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
  }
  await query('DELETE FROM homework WHERE id = $1', [id]);
  return ok(res, { id }, 'Homework deleted.');
}));

// Student submission
router.post('/:id/submission', requireAuth, requireRole('student'), upload.single('file'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const hw = await query('SELECT * FROM homework WHERE id = $1', [id]);
  if (hw.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Homework not found.');
  const h = hw.rows[0];
  // Ensure student is in the class
  const s = await query('SELECT class_id FROM students WHERE id = $1', [req.user.studentId]);
  if (s.rowCount === 0 || s.rows[0].class_id !== h.class_id) {
    return fail(res, 403, 'FORBIDDEN', 'You are not in this class.');
  }
  const file = req.file;
  const notes = req.body?.notes || null;
  const now = new Date();
  const due = new Date(h.due_date);
  due.setHours(23, 59, 59, 999);
  const status = now > due ? 'late' : 'submitted';

  const { rows } = await query(
    `INSERT INTO homework_submissions (homework_id, student_id, status, submitted_at, notes, file_name, stored_name, file_path)
     VALUES ($1,$2,$3,NOW(),$4,$5,$6,$7)
     ON CONFLICT (homework_id, student_id) DO UPDATE SET
       status = EXCLUDED.status,
       submitted_at = NOW(),
       notes = COALESCE(EXCLUDED.notes, homework_submissions.notes),
       file_name = COALESCE(EXCLUDED.file_name, homework_submissions.file_name),
       stored_name = COALESCE(EXCLUDED.stored_name, homework_submissions.stored_name),
       file_path = COALESCE(EXCLUDED.file_path, homework_submissions.file_path)
     RETURNING *`,
    [id, req.user.studentId, status, notes, file?.originalname || null, file?.filename || null, file?.path || null]
  );
  const sub = rows[0];
  return ok(res, {
    id: sub.id,
    homeworkId: sub.homework_id,
    studentId: sub.student_id,
    status: sub.status,
    submittedAt: sub.submitted_at,
    fileName: sub.file_name,
    notes: sub.notes,
    remarks: sub.remarks,
    url: sub.stored_name ? publicUploadUrl(sub.stored_name) : null,
  }, 'Submission saved.', 201);
}));

const gradeSubmissionSchema = z.object({
  status: z.enum(['pending', 'submitted', 'late', 'graded']).optional(),
  remarks: z.string().optional().nullable(),
});

router.patch('/:id/submission/:submissionId', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id, submissionId } = req.params;
  const parsed = gradeSubmissionSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid submission payload.', parsed.error.flatten());
  const hw = await query('SELECT * FROM homework WHERE id = $1', [id]);
  if (hw.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Homework not found.');
  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, hw.rows[0].class_id, hw.rows[0].subject_id);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this homework.');
  }
  const sub = await query('SELECT * FROM homework_submissions WHERE id = $1 AND homework_id = $2', [submissionId, id]);
  if (sub.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Submission not found.');
  const { rows } = await query(
    `UPDATE homework_submissions SET
       status = COALESCE($1, status),
       remarks = COALESCE($2, remarks),
       graded_by = $3,
       graded_at = NOW()
     WHERE id = $4 RETURNING *`,
    [parsed.data.status ?? null, parsed.data.remarks ?? null, req.user.id, submissionId]
  );
  const s = rows[0];
  return ok(res, {
    id: s.id,
    homeworkId: s.homework_id,
    studentId: s.student_id,
    status: s.status,
    submittedAt: s.submitted_at,
    fileName: s.file_name,
    remarks: s.remarks,
  }, 'Submission updated.');
}));

export default router;
