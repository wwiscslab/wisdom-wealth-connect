import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, ok } from '../utils.js';

const router = Router();

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const [classes, subjects, exams, academicYears, teachers, buses, parents] = await Promise.all([
    query(
      `SELECT c.id, c.name, c.grade_level, c.section, c.academic_year_id
       FROM classes c
       ORDER BY c.grade_level, c.section`
    ),
    query(`SELECT id, name, code, type FROM subjects ORDER BY name`),
    query(
      `SELECT id, name, exam_type, is_published, academic_year_id
       FROM exams
       ${req.user.role === 'admin' ? '' : 'WHERE is_published = TRUE'}
       ORDER BY created_at DESC, name`
    ),
    query(`SELECT id, name, is_current, start_date, end_date FROM academic_years ORDER BY start_date DESC`),
    query(
      `SELECT t.id, t.user_id, u.full_name
       FROM teachers t
       JOIN users u ON u.id = t.user_id
       WHERE t.active = TRUE AND u.active = TRUE
       ORDER BY u.full_name`
    ),
    query(`SELECT id, bus_no, route_name FROM buses WHERE active = TRUE ORDER BY bus_no`),
    query(
      `SELECT p.id, p.user_id, u.full_name, u.email
       FROM parents p
       JOIN users u ON u.id = p.user_id
       WHERE p.active = TRUE AND u.active = TRUE
       ORDER BY u.full_name`
    ),
  ]);

  let classRows = classes.rows;
  let subjectRows = subjects.rows;

  if (req.user.role === 'teacher') {
    const assignments = await query(
      'SELECT DISTINCT class_id, subject_id FROM teacher_assignments WHERE teacher_id = $1',
      [req.user.teacherId]
    );
    const classTeacher = await query('SELECT id FROM classes WHERE class_teacher_id = $1', [req.user.teacherId]);
    const allowedClassIds = new Set([
      ...assignments.rows.map((r) => r.class_id),
      ...classTeacher.rows.map((r) => r.id),
    ]);
    const allowedSubjectIds = new Set(assignments.rows.map((r) => r.subject_id));
    classRows = classRows.filter((c) => allowedClassIds.has(c.id));
    if (allowedSubjectIds.size > 0) {
      subjectRows = subjectRows.filter((s) => allowedSubjectIds.has(s.id));
    }
  } else if (req.user.role === 'student') {
    const own = await query('SELECT class_id FROM students WHERE id = $1', [req.user.studentId]);
    const allowed = new Set(own.rows.map((r) => r.class_id));
    classRows = classRows.filter((c) => allowed.has(c.id));
  } else if (req.user.role === 'parent') {
    const linked = await query(
      `SELECT DISTINCT s.class_id FROM students s
       JOIN student_parents sp ON sp.student_id = s.id
       WHERE sp.parent_id = $1`,
      [req.user.parentId]
    );
    const allowed = new Set(linked.rows.map((r) => r.class_id));
    classRows = classRows.filter((c) => allowed.has(c.id));
  }

  return ok(res, {
    classes: classRows.map((r) => ({
      id: r.id,
      name: r.name,
      gradeLevel: r.grade_level,
      section: r.section,
      academicYearId: r.academic_year_id,
    })),
    subjects: subjectRows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      type: r.type,
    })),
    exams: exams.rows.map((r) => ({
      id: r.id,
      name: r.name,
      examType: r.exam_type,
      isPublished: r.is_published,
    })),
    academicYears: academicYears.rows.map((r) => ({
      id: r.id,
      name: r.name,
      isCurrent: r.is_current,
    })),
    teachers: teachers.rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      userId: r.user_id,
    })),
    parents: parents.rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      userId: r.user_id,
    })),
    buses: buses.rows.map((r) => ({
      id: r.id,
      busNo: r.bus_no,
      routeName: r.route_name,
    })),
  });
}));

export default router;
