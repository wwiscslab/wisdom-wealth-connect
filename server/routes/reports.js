import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, fail, round2 } from '../utils.js';
import { requireStudentAccess, accessibleClassIdsForTeacher, getLinkedChildrenIds } from '../access.js';
import { calculateReportCard } from '../grades.js';
import { sendReport, buildMarksReport, buildAttendanceReport, buildHomeworkReport, buildObservationsReport, buildPerformanceReport, buildReportCardReport } from '../reports.js';

const router = Router();

async function resolveStudentScope(req, params, alias = 's', startIdx = 1) {
  // returns { clause, params, nextIdx } to AND into WHERE
  let idx = startIdx;
  const role = req.user.role;
  if (role === 'admin') return { clause: 'TRUE', params: [], nextIdx: idx };
  if (role === 'teacher') {
    params.push(req.user.teacherId);
    const clause = `EXISTS (SELECT 1 FROM teacher_assignments ta WHERE ta.teacher_id = $${idx} AND ta.class_id = ${alias}.class_id)
      OR EXISTS (SELECT 1 FROM classes c WHERE c.id = ${alias}.class_id AND c.class_teacher_id = $${idx})`;
    return { clause, params: [req.user.teacherId], nextIdx: idx + 1 };
  }
  if (role === 'student') {
    return { clause: `${alias}.id = $${idx}`, params: [req.user.studentId], nextIdx: idx + 1 };
  }
  if (role === 'parent') {
    const ids = await getLinkedChildrenIds(req.user.parentId);
    return { clause: `${alias}.id = ANY($${idx}::uuid[])`, params: [ids.length ? ids : ['00000000-0000-0000-0000-000000000000']], nextIdx: idx + 1 };
  }
  return { clause: 'FALSE', params: [], nextIdx: idx };
}

router.get('/:type', requireAuth, asyncHandler(async (req, res) => {
  const { type } = req.params;
  const format = (req.query.format || 'pdf').toLowerCase();
  const { classId, examId, studentId, subjectId, from, to, month } = req.query;

  if (type === 'marks') {
    const params = [];
    const where = [];
    let idx = 1;
    const scope = await resolveStudentScope(req);
    params.push(...scope.params); where.push(`(${scope.clause})`); idx = scope.nextIdx;
    if (classId) { params.push(classId); where.push(`s.class_id = $${idx++}`); }
    if (examId) { params.push(examId); where.push(`m.exam_id = $${idx++}`); }
    if (studentId) { params.push(studentId); where.push(`m.student_id = $${idx++}`); }
    if (subjectId) { params.push(subjectId); where.push(`m.subject_id = $${idx++}`); }
    const { rows } = await query(
      `SELECT s.first_name || ' ' || s.last_name AS student_name, s.admission_no, c.name AS class_name,
              e.name AS exam_name, sub.name AS subject_name, m.marks_obtained, m.max_marks
       FROM marks m
       JOIN students s ON s.id = m.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       JOIN exams e ON e.id = m.exam_id
       JOIN subjects sub ON sub.id = m.subject_id
       WHERE ${where.join(' AND ')}
       ORDER BY c.name, s.last_name, s.first_name, sub.name`,
      params
    );
    const report = buildMarksReport(rows);
    return sendReport(res, { format, filenameBase: 'marks-report', title: report.title, columns: report.columns, rows: report.rows });
  }

  if (type === 'attendance') {
    const params = [];
    const where = [];
    let idx = 1;
    const scope = await resolveStudentScope(req);
    params.push(...scope.params); where.push(`(${scope.clause})`); idx = scope.nextIdx;
    if (classId) { params.push(classId); where.push(`a.class_id = $${idx++}`); }
    if (studentId) { params.push(studentId); where.push(`a.student_id = $${idx++}`); }
    if (from) { params.push(from); where.push(`a.attendance_date >= $${idx++}`); }
    if (to) { params.push(to); where.push(`a.attendance_date <= $${idx++}`); }
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      params.push(month, month);
      where.push(`a.attendance_date >= TO_DATE($${idx++}, 'YYYY-MM') AND a.attendance_date < TO_DATE($${idx++}, 'YYYY-MM') + INTERVAL '1 month'`);
    }
    const { rows } = await query(
      `SELECT a.attendance_date, s.first_name || ' ' || s.last_name AS student_name, s.admission_no,
              c.name AS class_name, a.status, a.remarks
       FROM attendance a
       JOIN students s ON s.id = a.student_id
       LEFT JOIN classes c ON c.id = a.class_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.attendance_date DESC, c.name, s.last_name`,
      params
    );
    const report = buildAttendanceReport(rows);
    return sendReport(res, { format, filenameBase: 'attendance-report', title: report.title, columns: report.columns, rows: report.rows });
  }

  if (type === 'homework') {
    const params = [];
    const where = [];
    let idx = 1;
    // Scope by class access
    if (req.user.role === 'teacher') {
      params.push(req.user.teacherId);
      where.push(`(ta.teacher_id = $${idx} OR cl.class_teacher_id = $${idx} OR h.teacher_id = $${idx})`);
      idx++;
    } else if (req.user.role === 'student') {
      params.push(req.user.studentId);
      where.push(`h.class_id = (SELECT class_id FROM students WHERE id = $${idx++})`);
    } else if (req.user.role === 'parent') {
      const ids = await getLinkedChildrenIds(req.user.parentId);
      params.push(ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
      where.push(`h.class_id IN (SELECT class_id FROM students WHERE id = ANY($${idx++}::uuid[]))`);
    } else {
      where.push('TRUE');
    }
    if (classId) { params.push(classId); where.push(`h.class_id = $${idx++}`); }
    if (subjectId) { params.push(subjectId); where.push(`h.subject_id = $${idx++}`); }
    const joinTA = req.user.role === 'teacher' ? 'LEFT JOIN teacher_assignments ta ON ta.class_id = h.class_id AND ta.subject_id = h.subject_id' : '';
    const { rows } = await query(
      `SELECT DISTINCT h.id, h.title, h.due_date, cl.name AS class_name, sub.name AS subject_name,
              tu.full_name AS teacher_name,
              COUNT(hs.id) FILTER (WHERE hs.status IN ('submitted','late','graded')) OVER (PARTITION BY h.id)::int AS submitted_count,
              COUNT(hs.id) FILTER (WHERE hs.status = 'pending' OR hs.status IS NULL) OVER (PARTITION BY h.id)::int AS pending_count
       FROM homework h
       JOIN classes cl ON cl.id = h.class_id
       JOIN subjects sub ON sub.id = h.subject_id
       LEFT JOIN teachers t ON t.id = h.teacher_id
       LEFT JOIN users tu ON tu.id = t.user_id
       LEFT JOIN homework_submissions hs ON hs.homework_id = h.id
       ${joinTA}
       WHERE ${where.join(' AND ')}
       ORDER BY h.due_date DESC`,
      params
    );
    // Deduplicate (due to join)
    const seen = new Set();
    const deduped = rows.filter((r) => { if (seen.has(r.id)) return false; seen.add(r.id); return true; });
    const report = buildHomeworkReport(deduped);
    return sendReport(res, { format, filenameBase: 'homework-report', title: report.title, columns: report.columns, rows: report.rows });
  }

  if (type === 'observations') {
    const params = [];
    const where = [];
    let idx = 1;
    const scope = await resolveStudentScope(req);
    params.push(...scope.params); where.push(`(${scope.clause})`); idx = scope.nextIdx;
    if (studentId) { params.push(studentId); where.push(`o.student_id = $${idx++}`); }
    if (classId) { params.push(classId); where.push(`s.class_id = $${idx++}`); }
    if (from) { params.push(from); where.push(`o.observation_date >= $${idx++}`); }
    if (to) { params.push(to); where.push(`o.observation_date <= $${idx++}`); }
    const { rows } = await query(
      `SELECT o.observation_date, s.first_name || ' ' || s.last_name AS student_name, c.name AS class_name,
              tu.full_name AS teacher_name, sub.name AS subject_name, o.rating, o.notes, o.improvement_areas
       FROM observations o
       JOIN students s ON s.id = o.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN teachers t ON t.id = o.teacher_id
       LEFT JOIN users tu ON tu.id = t.user_id
       LEFT JOIN subjects sub ON sub.id = o.subject_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.observation_date DESC`,
      params
    );
    const report = buildObservationsReport(rows);
    return sendReport(res, { format, filenameBase: 'observations-report', title: report.title, columns: report.columns, rows: report.rows });
  }

  if (type === 'performance') {
    const params = [];
    const where = [];
    let idx = 1;
    const scope = await resolveStudentScope(req);
    params.push(...scope.params); where.push(`(${scope.clause})`); idx = scope.nextIdx;
    if (classId) { params.push(classId); where.push(`s.class_id = $${idx++}`); }
    if (examId) { params.push(examId); where.push(`m.exam_id = $${idx++}`); }
    const { rows } = await query(
      `SELECT s.first_name || ' ' || s.last_name AS student_name, s.admission_no, c.name AS class_name,
              e.name AS exam_name, SUM(m.marks_obtained) AS total_obtained, SUM(m.max_marks) AS total_max
       FROM marks m
       JOIN students s ON s.id = m.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       JOIN exams e ON e.id = m.exam_id
       WHERE ${where.join(' AND ')}
       GROUP BY s.id, s.first_name, s.last_name, s.admission_no, c.name, e.id, e.name
       ORDER BY c.name, e.name, total_obtained DESC`,
      params
    );
    const report = buildPerformanceReport(rows);
    return sendReport(res, { format, filenameBase: 'performance-report', title: report.title, columns: report.columns, rows: report.rows });
  }

  if (type === 'report-card') {
    if (!studentId) return fail(res, 400, 'VALIDATION_ERROR', 'studentId query parameter is required for report-card.');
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
        `SELECT e.id, e.name FROM exams e JOIN marks m ON m.exam_id = e.id AND m.student_id = $1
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
       WHERE m.student_id = $1 AND m.exam_id = $2 ORDER BY sub.name`,
      [studentId, exam.id]
    );
    let rank = null, classSize = null, classAverage = null;
    if (student.class_id) {
      const totals = await query(
        `SELECT m.student_id, SUM(m.marks_obtained) AS obtained, SUM(m.max_marks) AS max_total
         FROM marks m JOIN students s ON s.id = m.student_id
         WHERE m.exam_id = $1 AND s.class_id = $2 GROUP BY m.student_id`,
        [exam.id, student.class_id]
      );
      const list = totals.rows.map((r) => ({ studentId: r.student_id, pct: r.max_total > 0 ? (Number(r.obtained) / Number(r.max_total)) * 100 : 0 })).sort((a, b) => b.pct - a.pct);
      classSize = list.length;
      if (list.length > 0) classAverage = round2(list.reduce((a, b) => a + b.pct, 0) / list.length);
      const idx = list.findIndex((r) => r.studentId === studentId);
      if (idx >= 0) rank = idx + 1;
    }
    const att = await query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='present')::int AS present FROM attendance WHERE student_id = $1`, [studentId]);
    const a = att.rows[0];
    const attendancePercentage = a.total > 0 ? round2((a.present / a.total) * 100) : null;
    const reportCard = calculateReportCard({
      student: { id: student.id, fullName: student.full_name, admissionNo: student.admission_no, className: student.class_name },
      exam: { id: exam.id, name: exam.name },
      marks: marksRes.rows.map((r) => ({ subject: r.subject, marksObtained: r.marks_obtained, maxMarks: r.max_marks })),
      rank, classSize, classAverage, attendancePercentage, teacherRemarks: null,
    });
    const report = buildReportCardReport(reportCard);
    return sendReport(res, { format, filenameBase: `report-card-${student.admission_no}`, title: report.title, subtitle: report.subtitle, columns: report.columns, rows: report.rows });
  }

  return fail(res, 404, 'NOT_FOUND', `Unknown report type: ${type}`);
}));

export default router;
