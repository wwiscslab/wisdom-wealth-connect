import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail, parsePagination, toISODate, round2 } from '../utils.js';
import { assertTeacherClassSubjectAccess, getLinkedChildrenIds, accessibleClassIdsForTeacher } from '../access.js';

const router = Router();

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const { studentId, classId, date, from, to, month, year } = req.query;
  const params = [];
  const where = [];
  let idx = 1;

  // Role scoping
  if (req.user.role === 'student') {
    params.push(req.user.studentId); where.push(`a.student_id = $${idx++}`);
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    if (childIds.length === 0) return ok(res, { items: [], total: 0, page, pageSize });
    params.push(childIds); where.push(`a.student_id = ANY($${idx++}::uuid[])`);
  } else if (req.user.role === 'teacher') {
    const classIds = await accessibleClassIdsForTeacher(req);
    if (classIds.length === 0) return ok(res, { items: [], total: 0, page, pageSize });
    params.push(classIds); where.push(`a.class_id = ANY($${idx++}::uuid[])`);
  }

  if (studentId) { params.push(studentId); where.push(`a.student_id = $${idx++}`); }
  if (classId) { params.push(classId); where.push(`a.class_id = $${idx++}`); }
  if (date) { params.push(date); where.push(`a.attendance_date = $${idx++}`); }
  if (from) { params.push(from); where.push(`a.attendance_date >= $${idx++}`); }
  if (to) { params.push(to); where.push(`a.attendance_date <= $${idx++}`); }
  if (month && year) {
    params.push(Number(year), Number(month));
    where.push(`EXTRACT(YEAR FROM a.attendance_date) = $${idx++} AND EXTRACT(MONTH FROM a.attendance_date) = $${idx++}`);
  } else if (year) {
    params.push(Number(year));
    where.push(`EXTRACT(YEAR FROM a.attendance_date) = $${idx++}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query(`SELECT COUNT(*)::int AS total FROM attendance a ${whereSql}`, params);
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT a.id, a.student_id, s.first_name || ' ' || s.last_name AS student_name,
            s.admission_no, a.class_id, c.name AS class_name, a.attendance_date, a.status, a.remarks
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     LEFT JOIN classes c ON c.id = a.class_id
     ${whereSql}
     ORDER BY a.attendance_date DESC, student_name
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );

  return ok(res, {
    items: rows.map((r) => ({
      id: r.id,
      studentId: r.student_id,
      studentName: r.student_name,
      admissionNo: r.admission_no,
      classId: r.class_id,
      className: r.class_name,
      date: toISODate(r.attendance_date),
      status: r.status,
      remarks: r.remarks,
    })),
    total: count.rows[0].total,
    page,
    pageSize,
  });
}));

const bulkSchema = z.object({
  date: z.string().min(1),
  classId: z.string().uuid(),
  records: z.array(z.object({
    studentId: z.string().uuid(),
    status: z.enum(['present', 'absent', 'late', 'leave']),
    remarks: z.string().optional().nullable(),
  })).min(1),
});

router.post('/bulk', requireAuth, requireRole('admin', 'teacher'), asyncHandler(async (req, res) => {
  const parsed = bulkSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid attendance payload.', parsed.error.flatten());
  const { date, classId, records } = parsed.data;

  const cls = await query('SELECT id FROM classes WHERE id = $1', [classId]);
  if (cls.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Class not found.');

  if (req.user.role === 'teacher') {
    // Teacher must be assigned to this class (any subject) or be class teacher
    const allowed = await query(
      `SELECT 1 FROM teacher_assignments WHERE teacher_id = $1 AND class_id = $2
       UNION SELECT 1 FROM classes WHERE id = $2 AND class_teacher_id = $1 LIMIT 1`,
      [req.user.teacherId, classId]
    );
    if (allowed.rowCount === 0) return fail(res, 403, 'FORBIDDEN', 'You are not assigned to this class.');
  }

  // Verify all students belong to class
  const studentIds = records.map((r) => r.studentId);
  const students = await query('SELECT id, class_id FROM students WHERE id = ANY($1::uuid[])', [studentIds]);
  const studentMap = new Map(students.rows.map((s) => [s.id, s]));
  for (const rec of records) {
    const s = studentMap.get(rec.studentId);
    if (!s) return fail(res, 400, 'VALIDATION_ERROR', `Student not found: ${rec.studentId}`);
    if (s.class_id !== classId) return fail(res, 400, 'VALIDATION_ERROR', 'One or more students do not belong to this class.');
  }

  const result = await withTransaction(async (client) => {
    const out = [];
    for (const rec of records) {
      const r = await client.query(
        `INSERT INTO attendance (student_id, class_id, attendance_date, status, remarks, marked_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (student_id, attendance_date) DO UPDATE SET
           class_id = EXCLUDED.class_id,
           status = EXCLUDED.status,
           remarks = EXCLUDED.remarks,
           marked_by = EXCLUDED.marked_by
         RETURNING id`,
        [rec.studentId, classId, date, rec.status, rec.remarks || null, req.user.id]
      );
      out.push(r.rows[0].id);
    }
    return out;
  });

  return ok(res, { date, classId, count: result.length }, 'Attendance saved.');
}));

router.get('/summary', requireAuth, asyncHandler(async (req, res) => {
  const { studentId, classId, month, year } = req.query;
  const params = [];
  const where = [];
  let idx = 1;

  // Role scoping
  if (req.user.role === 'student') {
    params.push(req.user.studentId); where.push(`a.student_id = $${idx++}`);
  } else if (req.user.role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    if (childIds.length === 0) {
      return ok(res, { present: 0, absent: 0, late: 0, leave: 0, total: 0, percentage: 0, monthly: [], annual: { percentage: 0, present: 0, total: 0 } });
    }
    params.push(childIds); where.push(`a.student_id = ANY($${idx++}::uuid[])`);
  } else if (req.user.role === 'teacher') {
    const classIds = await accessibleClassIdsForTeacher(req);
    if (classIds.length === 0) {
      return ok(res, { present: 0, absent: 0, late: 0, leave: 0, total: 0, percentage: 0, monthly: [], annual: { percentage: 0, present: 0, total: 0 } });
    }
    params.push(classIds); where.push(`a.class_id = ANY($${idx++}::uuid[])`);
  }

  if (studentId) { params.push(studentId); where.push(`a.student_id = $${idx++}`); }
  if (classId) { params.push(classId); where.push(`a.class_id = $${idx++}`); }

  const baseWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // Overall (scoped) counts
  const overall = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status = 'present')::int AS present,
       COUNT(*) FILTER (WHERE status = 'absent')::int AS absent,
       COUNT(*) FILTER (WHERE status = 'late')::int AS late,
       COUNT(*) FILTER (WHERE status = 'leave')::int AS leave
     FROM attendance a ${baseWhere}`,
    params
  );
  const o = overall.rows[0];

  // Monthly breakdown (last 12 months or filtered year)
  const monthlyParams = [...params];
  let monthlyWhere = baseWhere;
  if (year) {
    monthlyParams.push(Number(year));
    monthlyWhere += (monthlyWhere ? ' AND ' : 'WHERE ') + `EXTRACT(YEAR FROM a.attendance_date) = $${monthlyParams.length}`;
  }
  const monthly = await query(
    `SELECT to_char(date_trunc('month', a.attendance_date), 'YYYY-MM') AS month,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'present')::int AS present
     FROM attendance a
     ${monthlyWhere}
     GROUP BY date_trunc('month', a.attendance_date)
     ORDER BY date_trunc('month', a.attendance_date) DESC
     LIMIT 12`,
    monthlyParams
  );

  // Annual (current year or specified)
  const annualParams = [...params];
  const targetYear = year ? Number(year) : new Date().getFullYear();
  annualParams.push(targetYear);
  const annualWhere = (baseWhere ? baseWhere + ' AND ' : 'WHERE ') + `EXTRACT(YEAR FROM a.attendance_date) = $${annualParams.length}`;
  const annual = await query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'present')::int AS present
     FROM attendance a ${annualWhere}`,
    annualParams
  );
  const an = annual.rows[0];

  // If a specific month+year requested, compute filtered "current" summary too
  let summarySource = o;
  if (month && year) {
    const filteredParams = [...params, Number(year), Number(month)];
    const filteredWhere = (baseWhere ? baseWhere + ' AND ' : 'WHERE ') + `EXTRACT(YEAR FROM a.attendance_date) = $${filteredParams.length - 1} AND EXTRACT(MONTH FROM a.attendance_date) = $${filteredParams.length}`;
    const filtered = await query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'present')::int AS present,
              COUNT(*) FILTER (WHERE status = 'absent')::int AS absent,
              COUNT(*) FILTER (WHERE status = 'late')::int AS late,
              COUNT(*) FILTER (WHERE status = 'leave')::int AS leave
       FROM attendance a ${filteredWhere}`,
      filteredParams
    );
    summarySource = filtered.rows[0];
  }

  const total = summarySource.total || 0;
  const present = summarySource.present || 0;

  return ok(res, {
    present,
    absent: summarySource.absent || 0,
    late: summarySource.late || 0,
    leave: summarySource.leave || 0,
    total,
    percentage: total > 0 ? round2((present / total) * 100) : 0,
    monthly: monthly.rows.map((r) => ({
      month: r.month,
      percentage: r.total > 0 ? round2((r.present / r.total) * 100) : 0,
      present: r.present,
      total: r.total,
    })).reverse(),
    annual: {
      percentage: an.total > 0 ? round2((an.present / an.total) * 100) : 0,
      present: an.present,
      total: an.total,
    },
  });
}));

export default router;
