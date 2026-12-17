import { query } from './db.js';
import { fail } from './utils.js';

/**
 * Returns a SQL fragment (and params) that restricts student rows visible to the requester.
 * `alias` is the SQL alias for the students table (e.g. 's').
 * The returned sql is a condition suitable for AND-ing into a WHERE clause.
 */
export function accessibleStudentClause(req, alias = 's', startIndex = 1) {
  const role = req.user?.role;
  if (role === 'admin') {
    return { sql: 'TRUE', params: [], nextIndex: startIndex };
  }
  if (role === 'teacher') {
    const teacherId = req.user.teacherId;
    // Teacher can see students in classes they are assigned to (any subject) or where they are class teacher.
    return {
      sql: `EXISTS (
        SELECT 1 FROM teacher_assignments ta
        WHERE ta.teacher_id = $${startIndex} AND ta.class_id = ${alias}.class_id
      ) OR EXISTS (
        SELECT 1 FROM classes c
        WHERE c.id = ${alias}.class_id AND c.class_teacher_id = $${startIndex}
      )`,
      params: [teacherId],
      nextIndex: startIndex + 1,
    };
  }
  if (role === 'student') {
    return {
      sql: `${alias}.id = $${startIndex}`,
      params: [req.user.studentId],
      nextIndex: startIndex + 1,
    };
  }
  if (role === 'parent') {
    return {
      sql: `EXISTS (
        SELECT 1 FROM student_parents sp
        WHERE sp.student_id = ${alias}.id AND sp.parent_id = $${startIndex}
      )`,
      params: [req.user.parentId],
      nextIndex: startIndex + 1,
    };
  }
  return { sql: 'FALSE', params: [], nextIndex: startIndex };
}

/**
 * Ensures the current user can access the given studentId. Sends 403/404 as appropriate and returns false if not allowed.
 */
export async function assertStudentAccess(req, studentId) {
  const { sql, params } = accessibleStudentClause(req, 's', 2);
  const { rows } = await query(
    `SELECT s.id FROM students s WHERE s.id = $1 AND (${sql})`,
    [studentId, ...params]
  );
  return rows.length > 0;
}

export async function requireStudentAccess(req, res, studentId) {
  // First check existence
  const exists = await query('SELECT id FROM students WHERE id = $1', [studentId]);
  if (exists.rowCount === 0) {
    fail(res, 404, 'NOT_FOUND', 'Student not found.');
    return false;
  }
  const allowed = await assertStudentAccess(req, studentId);
  if (!allowed) {
    fail(res, 403, 'FORBIDDEN', 'You do not have access to this student.');
    return false;
  }
  return true;
}

/**
 * Checks if a teacher is assigned to a class+subject. Admin always allowed.
 */
export async function assertTeacherClassSubjectAccess(req, classId, subjectId) {
  if (req.user.role === 'admin') return true;
  if (req.user.role !== 'teacher') return false;
  const teacherId = req.user.teacherId;
  if (!teacherId) return false;
  // If subjectId is null/undefined, just check class assignment
  if (!subjectId) {
    const { rows } = await query(
      `SELECT 1 FROM teacher_assignments WHERE teacher_id = $1 AND class_id = $2 LIMIT 1`,
      [teacherId, classId]
    );
    if (rows.length > 0) return true;
    const ct = await query('SELECT 1 FROM classes WHERE id = $1 AND class_teacher_id = $2', [classId, teacherId]);
    return ct.rowCount > 0;
  }
  const { rows } = await query(
    `SELECT 1 FROM teacher_assignments WHERE teacher_id = $1 AND class_id = $2 AND subject_id = $3 LIMIT 1`,
    [teacherId, classId, subjectId]
  );
  return rows.length > 0;
}

export async function requireTeacherClassSubjectAccess(req, res, classId, subjectId) {
  const ok = await assertTeacherClassSubjectAccess(req, classId, subjectId);
  if (!ok) {
    fail(res, 403, 'FORBIDDEN', 'You are not assigned to this class/subject.');
    return false;
  }
  return true;
}

/**
 * Returns list of class IDs accessible to a teacher (for scoping list endpoints). Admin returns null (meaning all).
 */
export async function accessibleClassIdsForTeacher(req) {
  if (req.user.role === 'admin') return null;
  if (req.user.role !== 'teacher') return [];
  const teacherId = req.user.teacherId;
  if (!teacherId) return [];
  const { rows } = await query(
    `SELECT class_id AS id FROM teacher_assignments WHERE teacher_id = $1
     UNION
     SELECT id AS id FROM classes WHERE class_teacher_id = $1`,
    [teacherId]
  );
  return rows.map((r) => r.id);
}

/**
 * For endpoints that take a studentId query param: enforce role scoping.
 * Returns the resolved studentId (possibly forced to own) or { error }.
 */
export function resolveScopedStudentId(req, requestedStudentId) {
  const role = req.user.role;
  if (role === 'student') {
    return { studentId: req.user.studentId };
  }
  if (role === 'parent') {
    // parent must specify a linked child or we default to first linked child; but better require access check later.
    return { studentId: requestedStudentId || null };
  }
  return { studentId: requestedStudentId || null };
}

export async function getLinkedChildrenIds(parentId) {
  const { rows } = await query('SELECT student_id FROM student_parents WHERE parent_id = $1', [parentId]);
  return rows.map((r) => r.student_id);
}
