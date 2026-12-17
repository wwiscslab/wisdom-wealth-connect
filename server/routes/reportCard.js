import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, ok, fail, round2 } from '../utils.js';
import { requireStudentAccess } from '../access.js';
import { calculateReportCard } from '../grades.js';

const router = Router();

router.get('/:studentId', requireAuth, asyncHandler(async (req, res) => {
  const { studentId } = req.params;
  const { examId } = req.query;
  if (!(await requireStudentAccess(req, res, studentId))) return;

  const studentRes = await query(
    `SELECT s.id, s.admission_no, s.first_name || ' ' || s.last_name AS full_name, c.name AS class_name, s.class_id
     FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = $1`,
    [studentId]
  );
  if (studentRes.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Student not found.');
  const student = studentRes.rows[0];

  let exam;
  if (examId) {
    const e = await query('SELECT id, name, is_published FROM exams WHERE id = $1', [examId]);
    if (e.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Exam not found.');
    if (req.user.role !== 'admin' && !e.rows[0].is_published) return fail(res, 403, 'FORBIDDEN', 'Exam is not published.');
    exam = e.rows[0];
  } else {
    const e = await query(
      `SELECT e.id, e.name FROM exams e
       JOIN marks m ON m.exam_id = e.id AND m.student_id = $1
       ${req.user.role === 'admin' ? '' : 'WHERE e.is_published = TRUE'}
       ORDER BY e.created_at DESC LIMIT 1`,
      [studentId]
    );
    if (e.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'No exam results found for this student.');
    exam = e.rows[0];
  }

  const marksRes = await query(
    `SELECT sub.name AS subject, m.marks_obtained, m.max_marks
     FROM marks m JOIN subjects sub ON sub.id = m.subject_id
     WHERE m.student_id = $1 AND m.exam_id = $2
     ORDER BY sub.name`,
    [studentId, exam.id]
  );

  let rank = null;
  let classSize = null;
  let classAverage = null;
  if (student.class_id) {
    const totals = await query(
      `SELECT m.student_id, SUM(m.marks_obtained) AS obtained, SUM(m.max_marks) AS max_total
       FROM marks m
       JOIN students s ON s.id = m.student_id
       WHERE m.exam_id = $1 AND s.class_id = $2
       GROUP BY m.student_id`,
      [exam.id, student.class_id]
    );
    const list = totals.rows.map((r) => ({
      studentId: r.student_id,
      pct: r.max_total > 0 ? (Number(r.obtained) / Number(r.max_total)) * 100 : 0,
    })).sort((a, b) => b.pct - a.pct);
    classSize = list.length;
    if (list.length > 0) classAverage = round2(list.reduce((a, b) => a + b.pct, 0) / list.length);
    const idx = list.findIndex((r) => r.studentId === studentId);
    if (idx >= 0) rank = idx + 1;
  }

  const att = await query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'present')::int AS present
     FROM attendance WHERE student_id = $1`,
    [studentId]
  );
  const a = att.rows[0];
  const attendancePercentage = a.total > 0 ? round2((a.present / a.total) * 100) : null;

  const report = calculateReportCard({
    student: { id: student.id, fullName: student.full_name, admissionNo: student.admission_no, className: student.class_name },
    exam: { id: exam.id, name: exam.name },
    marks: marksRes.rows.map((r) => ({ subject: r.subject, marksObtained: r.marks_obtained, maxMarks: r.max_marks })),
    rank,
    classSize,
    classAverage,
    attendancePercentage,
    teacherRemarks: null,
  });

  return ok(res, report);
}));

export default router;
