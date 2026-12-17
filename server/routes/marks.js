import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, round2 } from '../utils.js';
import { assertTeacherClassSubjectAccess, requireStudentAccess, getLinkedChildrenIds } from '../access.js';
import { calculateGrade, percentage, calculateReportCard } from '../grades.js';

const router = Router();

function shapeMark(r) {
  const pct = percentage(r.marks_obtained, r.max_marks);
  return {
    id: r.id,
    examId: r.exam_id,
    examName: r.exam_name,
    studentId: r.student_id,
    studentName: r.student_name,
    admissionNo: r.admission_no,
    classId: r.class_id,
    className: r.class_name,
    subjectId: r.subject_id,
    subjectName: r.subject_name,
    marksObtained: Number(r.marks_obtained),
    maxMarks: Number(r.max_marks),
    percentage: pct,
    grade: calculateGrade(pct),
    remarks: r.remarks || null,
  };
}

const markSelect = `
  SELECT m.id, m.exam_id, e.name AS exam_name, m.student_id,
         s.first_name || ' ' || s.last_name AS student_name, s.admission_no, s.class_id,
         c.name AS class_name, m.subject_id, sub.name AS subject_name,
         m.marks_obtained, m.max_marks, m.remarks
  FROM marks m
  JOIN exams e ON e.id = m.exam_id
  JOIN students s ON s.id = m.student_id
  LEFT JOIN classes c ON c.id = s.class_id
  JOIN subjects sub ON sub.id = m.subject_id
`;

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const { studentId, classId, examId, subjectId } = req.query;
  const params = [];
  const where = [];
  let idx = 1;

  // Role scoping
  if (req.user.role === 'student') {
    params.push(req.user.studentId); where.push(`m.student_id = $${idx++}`);
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    if (childIds.length === 0) return ok(res, { items: [], total: 0, page: 1, pageSize: 100 });
    params.push(childIds); where.push(`m.student_id = ANY($${idx++}::uuid[])`);
  } else if (req.user.role === 'teacher') {
    params.push(req.user.teacherId);
    // teacher sees marks for classes/subjects they are assigned to
    where.push(`EXISTS (
      SELECT 1 FROM teacher_assignments ta
      WHERE ta.teacher_id = $${idx} AND ta.class_id = s.class_id AND ta.subject_id = m.subject_id
    )`);
    idx++;
  }

  if (studentId) { params.push(studentId); where.push(`m.student_id = $${idx++}`); }
  if (classId) { params.push(classId); where.push(`s.class_id = $${idx++}`); }
  if (examId) { params.push(examId); where.push(`m.exam_id = $${idx++}`); }
  if (subjectId) { params.push(subjectId); where.push(`m.subject_id = $${idx++}`); }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await query(`${markSelect} ${whereSql} ORDER BY e.created_at DESC, s.last_name, s.first_name, sub.name`, params);
  return ok(res, { items: rows.map(shapeMark), total: rows.length, page: 1, pageSize: rows.length || 1 });
}));

const bulkSchema = z.object({
  examId: z.string().uuid(),
  marks: z.array(z.object({
    studentId: z.string().uuid(),
    subjectId: z.string().uuid(),
    marksObtained: z.number().min(0),
    maxMarks: z.number().positive(),
  })).min(1),
});

router.post('/bulk', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const parsed = bulkSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid marks payload.', parsed.error.flatten());
  const { examId, marks } = parsed.data;

  const exam = await query('SELECT id FROM exams WHERE id = $1', [examId]);
  if (exam.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Exam not found.');

  // Validate access for teacher per row (class derived from student)
  if (req.user.role === 'teacher') {
    for (const m of marks) {
      const s = await query('SELECT class_id FROM students WHERE id = $1', [m.studentId]);
      if (s.rowCount === 0) return fail(res, 400, 'VALIDATION_ERROR', `Student not found: ${m.studentId}`);
      const allowed = await assertTeacherClassSubjectAccess(req, s.rows[0].class_id, m.subjectId);
      if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You are not assigned to this class/subject.');
      if (Number(m.marksObtained) > Number(m.maxMarks)) return fail(res, 400, 'VALIDATION_ERROR', 'Marks obtained cannot exceed max marks.');
    }
  } else {
    for (const m of marks) {
      if (Number(m.marksObtained) > Number(m.maxMarks)) return fail(res, 400, 'VALIDATION_ERROR', 'Marks obtained cannot exceed max marks.');
    }
  }

  const upserted = await withTransaction(async (client) => {
    const out = [];
    for (const m of marks) {
      const r = await client.query(
        `INSERT INTO marks (exam_id, student_id, subject_id, marks_obtained, max_marks, created_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (exam_id, student_id, subject_id) DO UPDATE SET
           marks_obtained = EXCLUDED.marks_obtained,
           max_marks = EXCLUDED.max_marks,
           created_by = EXCLUDED.created_by
         RETURNING id`,
        [examId, m.studentId, m.subjectId, m.marksObtained, m.maxMarks, req.user.id]
      );
      out.push(r.rows[0].id);
    }
    return out;
  });

  const { rows } = await query(`${markSelect} WHERE m.id = ANY($1::uuid[]) ORDER BY s.last_name, s.first_name, sub.name`, [upserted]);
  return ok(res, { items: rows.map(shapeMark), count: rows.length }, 'Marks saved.');
}));

const patchSchema = z.object({
  marksObtained: z.number().min(0).optional(),
  maxMarks: z.number().positive().optional(),
  remarks: z.string().optional().nullable(),
});

router.patch('/:id', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid mark payload.', parsed.error.flatten());
  const existing = await query(
    `SELECT m.*, s.class_id FROM marks m JOIN students s ON s.id = m.student_id WHERE m.id = $1`, [id]
  );
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Mark not found.');
  const cur = existing.rows[0];
  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, cur.class_id, cur.subject_id);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this mark.');
  }
  const marksObtained = parsed.data.marksObtained ?? Number(cur.marks_obtained);
  const maxMarks = parsed.data.maxMarks ?? Number(cur.max_marks);
  if (marksObtained > maxMarks) return fail(res, 400, 'VALIDATION_ERROR', 'Marks obtained cannot exceed max marks.');
  await query(
    `UPDATE marks SET marks_obtained = $1, max_marks = $2, remarks = COALESCE($3, remarks) WHERE id = $4`,
    [marksObtained, maxMarks, parsed.data.remarks ?? null, id]
  );
  const { rows } = await query(`${markSelect} WHERE m.id = $1`, [id]);
  return ok(res, shapeMark(rows[0]), 'Mark updated.');
}));

router.delete('/:id', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query(
    `SELECT m.*, s.class_id FROM marks m JOIN students s ON s.id = m.student_id WHERE m.id = $1`, [id]
  );
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Mark not found.');
  const cur = existing.rows[0];
  if (req.user.role === 'teacher') {
    const allowed = await assertTeacherClassSubjectAccess(req, cur.class_id, cur.subject_id);
    if (!allowed) return fail(res, 403, 'FORBIDDEN', 'You do not have access to this mark.');
  }
  await query('DELETE FROM marks WHERE id = $1', [id]);
  return ok(res, { id }, 'Mark deleted.');
}));

export default router;
