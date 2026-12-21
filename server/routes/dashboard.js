import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, ok, round2 } from '../utils.js';
import { getLinkedChildrenIds, accessibleClassIdsForTeacher } from '../access.js';

const router = Router();

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const role = req.user.role;
  const today = new Date().toISOString().slice(0, 10);

  // Build scoping helpers
  let studentScopeSql = 'TRUE';
  let studentScopeParams = [];
  let classScopeSql = 'TRUE';
  let classScopeParams = [];
  let classIds = null;

  if (role === 'teacher') {
    classIds = await accessibleClassIdsForTeacher(req);
    if (classIds.length === 0) classIds = ['00000000-0000-0000-0000-000000000000'];
    studentScopeSql = `s.class_id = ANY($1::uuid[])`;
    studentScopeParams = [classIds];
    classScopeSql = `c.id = ANY($1::uuid[])`;
    classScopeParams = [classIds];
  } else if (role === 'student') {
    studentScopeSql = `s.id = $1`;
    studentScopeParams = [req.user.studentId];
  } else if (role === 'parent') {
    const childIds = await getLinkedChildrenIds(req.user.parentId);
    const ids = childIds.length ? childIds : ['00000000-0000-0000-0000-000000000000'];
    studentScopeSql = `s.id = ANY($1::uuid[])`;
    studentScopeParams = [ids];
  }

  // Stats
  const studentsCount = await query(`SELECT COUNT(*)::int AS c FROM students s WHERE s.active = TRUE AND ${studentScopeSql}`, studentScopeParams);
  const teachersCount = role === 'admin'
    ? await query(`SELECT COUNT(*)::int AS c FROM teachers WHERE active = TRUE`)
    : { rows: [{ c: 0 }] };

  // Today attendance (scoped)
  const attToday = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
       COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent,
       COUNT(*) FILTER (WHERE a.status = 'late')::int AS late
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     WHERE a.attendance_date = $1 AND ${studentScopeSql.replace(/\$1/g, '$2')}`,
    [today, ...studentScopeParams]
  );
  const at = attToday.rows[0];

  // Homework stats (scoped by class)
  let hwWhere = '';
  let hwParams = [];
  if (role === 'teacher') {
    hwWhere = 'WHERE h.class_id = ANY($1::uuid[])';
    hwParams = [classIds];
  } else if (role === 'student') {
    hwWhere = 'WHERE h.class_id = (SELECT class_id FROM students WHERE id = $1)';
    hwParams = [req.user.studentId];
  } else if (role === 'parent') {
    const ids = studentScopeParams[0];
    hwWhere = 'WHERE h.class_id IN (SELECT class_id FROM students WHERE id = ANY($1::uuid[]))';
    hwParams = [ids];
  }
  const hwStats = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE h.due_date < CURRENT_DATE)::int AS overdue
     FROM homework h ${hwWhere}`,
    hwParams
  );
  // pending/submitted from viewer perspective (approximate: count submissions)
  let pending = 0;
  let submitted = 0;
  if (role === 'student') {
    const sub = await query(
      `SELECT
         COUNT(*) FILTER (WHERE hs.status = 'pending' OR hs.id IS NULL)::int AS pending,
         COUNT(*) FILTER (WHERE hs.status IN ('submitted','late','graded'))::int AS submitted
       FROM homework h
       LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = $1
       WHERE h.class_id = (SELECT class_id FROM students WHERE id = $1)`,
      [req.user.studentId]
    );
    pending = sub.rows[0].pending;
    submitted = sub.rows[0].submitted;
  } else if (role === 'parent') {
    // Count each linked child's own submissions only — never aggregate the whole class.
    const ids = studentScopeParams[0];
    const sub = await query(
      `SELECT
         COUNT(*) FILTER (WHERE hs.status = 'pending' OR hs.id IS NULL)::int AS pending,
         COUNT(*) FILTER (WHERE hs.status IN ('submitted','late','graded'))::int AS submitted
       FROM homework h
       JOIN students s ON s.class_id = h.class_id AND s.id = ANY($1::uuid[])
       LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = s.id`,
      [ids]
    );
    pending = sub.rows[0]?.pending || 0;
    submitted = sub.rows[0]?.submitted || 0;
  } else {
    const sub = await query(
      `SELECT
         COUNT(*) FILTER (WHERE hs.status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE hs.status IN ('submitted','late','graded'))::int AS submitted
       FROM homework_submissions hs
       JOIN homework h ON h.id = hs.homework_id
       ${hwWhere}`,
      hwParams
    );
    pending = sub.rows[0]?.pending || 0;
    submitted = sub.rows[0]?.submitted || 0;
  }
  const overdue = hwStats.rows[0].overdue || 0;

  // Average performance (scoped)
  const perf = await query(
    `SELECT ROUND(AVG((m.marks_obtained / NULLIF(m.max_marks,0)) * 100)::numeric, 2) AS avg
     FROM marks m JOIN students s ON s.id = m.student_id WHERE ${studentScopeSql}`,
    studentScopeParams
  );
  const averagePerformance = Number(perf.rows[0].avg || 0);

  // Average attendance (scoped)
  const attAvg = await query(
    `SELECT ROUND((COUNT(*) FILTER (WHERE a.status = 'present')::numeric / NULLIF(COUNT(*),0)) * 100, 2) AS avg
     FROM attendance a JOIN students s ON s.id = a.student_id WHERE ${studentScopeSql}`,
    studentScopeParams
  );
  const averageAttendance = Number(attAvg.rows[0].avg || 0);

  // Charts
  const attendanceTrend = await query(
    `SELECT to_char(a.attendance_date, 'YYYY-MM-DD') AS date,
            COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
            COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent
     FROM attendance a JOIN students s ON s.id = a.student_id
     WHERE a.attendance_date >= CURRENT_DATE - INTERVAL '14 days' AND ${studentScopeSql}
     GROUP BY a.attendance_date
     ORDER BY a.attendance_date`,
    studentScopeParams
  );

  const performanceBySubject = await query(
    `SELECT sub.name AS subject,
            ROUND(AVG((m.marks_obtained / NULLIF(m.max_marks,0)) * 100)::numeric, 2) AS average
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     WHERE ${studentScopeSql}
     GROUP BY sub.name
     ORDER BY sub.name`,
    studentScopeParams
  );

  let classPerformance = [];
  if (role === 'admin' || role === 'teacher') {
    const cpParams = [];
    let cpWhere = '';
    if (role === 'teacher') { cpWhere = 'WHERE s.class_id = ANY($1::uuid[])'; cpParams.push(classIds); }
    const cp = await query(
      `SELECT c.name AS class_name,
              ROUND(AVG((m.marks_obtained / NULLIF(m.max_marks,0)) * 100)::numeric, 2) AS average
       FROM marks m
       JOIN students s ON s.id = m.student_id
       JOIN classes c ON c.id = s.class_id
       ${cpWhere}
       GROUP BY c.name ORDER BY c.name`,
      cpParams
    );
    classPerformance = cp.rows.map((r) => ({ className: r.class_name, average: Number(r.average) }));
  } else {
    classPerformance = performanceBySubject.rows.map((r) => ({ className: r.subject, average: Number(r.average) }));
  }

  // Recent
  const recentHomework = await query(
    `SELECT h.id, h.title, h.due_date, c.name AS class_name, sub.name AS subject
     FROM homework h
     JOIN classes c ON c.id = h.class_id
     JOIN subjects sub ON sub.id = h.subject_id
     ${hwWhere}
     ORDER BY h.created_at DESC LIMIT 5`,
    hwParams
  );

  // Recent observations (scoped)
  let obsWhere = '';
  let obsParams = [];
  if (role === 'student') { obsWhere = 'WHERE o.student_id = $1'; obsParams = [req.user.studentId]; }
  else if (role === 'parent') { obsWhere = 'WHERE o.student_id = ANY($1::uuid[])'; obsParams = [studentScopeParams[0]]; }
  else if (role === 'teacher') { obsWhere = 'WHERE o.teacher_id = $1'; obsParams = [req.user.teacherId]; }
  const recentObs = await query(
    `SELECT o.id, o.observation_date, o.notes, o.rating,
            s.first_name || ' ' || s.last_name AS student_name
     FROM observations o
     JOIN students s ON s.id = o.student_id
     ${obsWhere}
     ORDER BY o.created_at DESC LIMIT 5`,
    obsParams
  );

  const recentAttendance = await query(
    `SELECT a.attendance_date AS date,
            COUNT(*) FILTER (WHERE a.status='present')::int AS present,
            COUNT(*) FILTER (WHERE a.status='absent')::int AS absent,
            COUNT(*) FILTER (WHERE a.status='late')::int AS late
     FROM attendance a JOIN students s ON s.id = a.student_id
     WHERE ${studentScopeSql}
     GROUP BY a.attendance_date
     ORDER BY a.attendance_date DESC LIMIT 5`,
    studentScopeParams
  );

  // Alerts: low performers
  const lowPerf = await query(
    `SELECT sub.name AS subject, COUNT(*)::int AS count
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     WHERE ${studentScopeSql} AND (m.marks_obtained / NULLIF(m.max_marks,0)) * 100 < 40
     GROUP BY sub.name
     HAVING COUNT(*) > 0
     ORDER BY count DESC
     LIMIT 5`,
    studentScopeParams
  );

  const alerts = lowPerf.rows.map((r, i) => ({
    id: `alert-low-${i}-${r.subject}`,
    type: 'warning',
    message: role === 'student'
      ? `You are below 40% in ${r.subject}.`
      : role === 'parent'
        ? `${r.count === 1 ? 'Your child is' : `${r.count} of your children are`} below 40% in ${r.subject}.`
        : `${r.count} student${r.count === 1 ? '' : 's'} below 40% in ${r.subject}`,
  }));

  return ok(res, {
    stats: {
      students: studentsCount.rows[0].c,
      teachers: teachersCount.rows[0].c,
      todayAttendance: {
        present: at.present || 0,
        absent: at.absent || 0,
        late: at.late || 0,
        total: at.total || 0,
        percentage: at.total > 0 ? round2((at.present / at.total) * 100) : 0,
      },
      homework: { pending, submitted, overdue },
      averagePerformance,
      averageAttendance,
    },
    charts: {
      attendanceTrend: attendanceTrend.rows.map((r) => ({ date: r.date, present: r.present, absent: r.absent })),
      performanceBySubject: performanceBySubject.rows.map((r) => ({ subject: r.subject, average: Number(r.average) })),
      classPerformance,
    },
    recent: {
      homework: recentHomework.rows.map((r) => ({ id: r.id, title: r.title, dueDate: r.due_date, className: r.class_name, subject: r.subject })),
      observations: recentObs.rows.map((r) => ({ id: r.id, observationDate: r.observation_date, notes: r.notes, rating: r.rating, studentName: r.student_name })),
      attendance: recentAttendance.rows.map((r) => ({ date: r.date, present: r.present, absent: r.absent, late: r.late })),
    },
    alerts,
  });
}));

export default router;
