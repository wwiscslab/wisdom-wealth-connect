import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, ok, fail, round2 } from '../utils.js';
import { calculateGrade } from '../grades.js';
import { accessibleClassIdsForTeacher } from '../access.js';

const router = Router();

router.get('/performance', requireAuth, asyncHandler(async (req, res) => {
  const { classId, examId } = req.query;
  const params = [];
  const where = [];
  let idx = 1;

  // Role scoping
  if (req.user.role === 'teacher') {
    const classIds = await accessibleClassIdsForTeacher(req);
    if (classIds.length === 0) {
      return ok(res, { toppers: [], needsImprovement: [], subjectAverages: [], classComparison: [], distribution: [] });
    }
    params.push(classIds); where.push(`s.class_id = ANY($${idx++}::uuid[])`);
  } else if (req.user.role === 'student') {
    params.push(req.user.studentId); where.push(`s.id = $${idx++}`);
  } else if (req.user.role === 'parent') {
    // limit to linked children
    const { rows } = await query('SELECT student_id FROM student_parents WHERE parent_id = $1', [req.user.parentId]);
    const ids = rows.map((r) => r.student_id);
    if (ids.length === 0) return ok(res, { toppers: [], needsImprovement: [], subjectAverages: [], classComparison: [], distribution: [] });
    params.push(ids); where.push(`s.id = ANY($${idx++}::uuid[])`);
  }

  if (classId) { params.push(classId); where.push(`s.class_id = $${idx++}`); }
  if (examId) { params.push(examId); where.push(`m.exam_id = $${idx++}`); }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  // Per-student totals
  const totalsRes = await query(
    `SELECT s.id AS student_id, s.first_name || ' ' || s.last_name AS name, s.class_id, c.name AS class_name,
            SUM(m.marks_obtained) AS obtained, SUM(m.max_marks) AS max_total
     FROM marks m
     JOIN students s ON s.id = m.student_id
     LEFT JOIN classes c ON c.id = s.class_id
     ${whereSql}
     GROUP BY s.id, s.first_name, s.last_name, s.class_id, c.name`,
    params
  );

  const totals = totalsRes.rows.map((r) => {
    const pct = r.max_total > 0 ? round2((Number(r.obtained) / Number(r.max_total)) * 100) : 0;
    return { studentId: r.student_id, name: r.name, className: r.class_name, percentage: pct, grade: calculateGrade(pct) };
  }).sort((a, b) => b.percentage - a.percentage);

  const toppers = totals.slice(0, 5).map((t) => ({ studentId: t.studentId, name: t.name, percentage: t.percentage, grade: t.grade }));

  // Needs improvement: students below 50% overall or any subject below 35%
  const weakSubjectRes = await query(
    `SELECT s.id AS student_id, s.first_name || ' ' || s.last_name AS name,
            sub.name AS subject,
            ROUND((m.marks_obtained / NULLIF(m.max_marks,0)) * 100, 2) AS pct
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     ${whereSql}
     AND (m.marks_obtained / NULLIF(m.max_marks,0)) * 100 < 50
     ORDER BY pct ASC
     LIMIT 10`,
    params
  );
  const needsImprovement = weakSubjectRes.rows.map((r) => ({
    studentId: r.student_id,
    name: r.name,
    percentage: Number(r.pct),
    grade: calculateGrade(Number(r.pct)),
    subject: r.subject,
  }));

  // Subject averages
  const subjRes = await query(
    `SELECT sub.name AS subject,
            ROUND(AVG((m.marks_obtained / NULLIF(m.max_marks,0)) * 100)::numeric, 2) AS average,
            ROUND((COUNT(*) FILTER (WHERE (m.marks_obtained / NULLIF(m.max_marks,0)) * 100 >= 35)::numeric / NULLIF(COUNT(*),0)) * 100, 2) AS pass_rate
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     ${whereSql}
     GROUP BY sub.name
     ORDER BY sub.name`,
    params
  );
  const subjectAverages = subjRes.rows.map((r) => ({
    subject: r.subject,
    average: Number(r.average),
    passRate: Number(r.pass_rate),
  }));

  // Class comparison (scoped by role; if classId filter applied it's just that class)
  const classParams = [];
  const classWhere = [];
  let cidx = 1;
  if (req.user.role === 'teacher') {
    const classIds = await accessibleClassIdsForTeacher(req);
    classParams.push(classIds); classWhere.push(`s.class_id = ANY($${cidx++}::uuid[])`);
  } else if (req.user.role === 'student') {
    classParams.push(req.user.studentId); classWhere.push(`s.id = $${cidx++}`);
  } else if (req.user.role === 'parent') {
    const { rows } = await query('SELECT student_id FROM student_parents WHERE parent_id = $1', [req.user.parentId]);
    const ids = rows.map((r) => r.student_id);
    classParams.push(ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
    classWhere.push(`s.id = ANY($${cidx++}::uuid[])`);
  }
  if (examId) { classParams.push(examId); classWhere.push(`m.exam_id = $${cidx++}`); }
  const classWhereSql = classWhere.length ? `WHERE ${classWhere.join(' AND ')}` : '';
  const classRes = await query(
    `SELECT c.name AS class_name,
            ROUND(AVG((m.marks_obtained / NULLIF(m.max_marks,0)) * 100)::numeric, 2) AS average
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN classes c ON c.id = s.class_id
     ${classWhereSql}
     GROUP BY c.name
     ORDER BY c.name`,
    classParams
  );
  const classComparison = classRes.rows.map((r) => ({ className: r.class_name, average: Number(r.average) }));

  // Distribution by grade (overall per-student percentage)
  const distCounts = {};
  for (const t of totals) {
    distCounts[t.grade] = (distCounts[t.grade] || 0) + 1;
  }
  const gradeOrder = ['A+', 'A', 'B+', 'B', 'C', 'D', 'F'];
  const distribution = gradeOrder.filter((g) => distCounts[g]).map((g) => ({ grade: g, count: distCounts[g] }));

  return ok(res, { toppers, needsImprovement, subjectAverages, classComparison, distribution });
}));

export default router;
