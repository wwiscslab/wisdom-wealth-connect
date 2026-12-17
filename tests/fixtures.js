import bcrypt from 'bcryptjs';
import { query } from '../server/db.js';

export const FIXTURE_PASSWORD = 'Fixture@123';

// Creates a complete but isolated set of records used only by the test suite.
// Nothing here is part of a clean installation.
export async function createFixtures() {
  const suffix = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const hash = await bcrypt.hash(FIXTURE_PASSWORD, 10);
  const f = {
    ids: { users: [], academicYears: [], classes: [], subjects: [], teachers: [], parents: [], students: [], exams: [], assignments: [] },
  };

  await query('UPDATE academic_years SET is_current = FALSE WHERE is_current = TRUE');
  const ay = await query(
    `INSERT INTO academic_years (name, start_date, end_date, is_current)
     VALUES ($1, DATE '2026-04-01', DATE '2027-03-31', TRUE) RETURNING id`,
    [`Fixture Year ${suffix}`]
  );
  f.academicYearId = ay.rows[0].id;
  f.ids.academicYears.push(f.academicYearId);

  async function createUser(role, label) {
    const email = `fixture-${label}-${suffix}@test.local`;
    const r = await query(
      `INSERT INTO users (email, password_hash, full_name, role, active) VALUES ($1,$2,$3,$4,TRUE) RETURNING id`,
      [email, hash, `Fixture ${label}`, role]
    );
    f.ids.users.push(r.rows[0].id);
    return { id: r.rows[0].id, email };
  }

  const admin = await createUser('admin', 'admin');
  const teacher = await createUser('teacher', 'teacher');
  const student1 = await createUser('student', 'student1');
  const student2 = await createUser('student', 'student2');
  const parent = await createUser('parent', 'parent');
  f.adminEmail = admin.email;
  f.teacherEmail = teacher.email;
  f.student1Email = student1.email;
  f.student2Email = student2.email;
  f.parentEmail = parent.email;

  const cls = await query(
    `INSERT INTO classes (name, grade_level, section, academic_year_id) VALUES ($1,9,$2,$3) RETURNING id`,
    [`Fixture Class ${suffix}`, `T-${suffix}`, f.academicYearId]
  );
  f.classId = cls.rows[0].id;
  f.ids.classes.push(f.classId);

  f.subjectIds = [];
  for (const label of ['Math', 'English']) {
    const sub = await query(
      `INSERT INTO subjects (name, code, type) VALUES ($1,$2,'Theory') RETURNING id`,
      [`Fixture ${label} ${suffix}`, `FIX-${label}-${suffix}`]
    );
    f.subjectIds.push(sub.rows[0].id);
    f.ids.subjects.push(sub.rows[0].id);
  }
  f.subjectId = f.subjectIds[0];

  const t = await query(
    `INSERT INTO teachers (user_id, employee_no, qualification, active) VALUES ($1,$2,'M.Ed',TRUE) RETURNING id`,
    [teacher.id, `FIXT-${suffix}`]
  );
  f.teacherId = t.rows[0].id;
  f.ids.teachers.push(f.teacherId);

  for (const subjectId of f.subjectIds) {
    const a = await query(
      `INSERT INTO teacher_assignments (teacher_id, class_id, subject_id, academic_year_id) VALUES ($1,$2,$3,$4) RETURNING id`,
      [f.teacherId, f.classId, subjectId, f.academicYearId]
    );
    f.ids.assignments.push(a.rows[0].id);
  }

  async function createStudent(userId, admissionNo, firstName, lastName) {
    const r = await query(
      `INSERT INTO students (user_id, admission_no, roll_no, first_name, last_name, gender, class_id, academic_year_id, admission_date, active)
       VALUES ($1,$2,$3,$4,$5,'Male',$6,$7,DATE '2026-04-01',TRUE) RETURNING id`,
      [userId, admissionNo, admissionNo.slice(-1), firstName, lastName, f.classId, f.academicYearId]
    );
    f.ids.students.push(r.rows[0].id);
    return r.rows[0].id;
  }
  f.studentId1 = await createStudent(student1.id, `FIX-${suffix}-1`, 'Fixture', 'One');
  f.studentId2 = await createStudent(student2.id, `FIX-${suffix}-2`, 'Fixture', 'Two');

  const p = await query(`INSERT INTO parents (user_id, occupation, active) VALUES ($1,'Test',TRUE) RETURNING id`, [parent.id]);
  f.parentId = p.rows[0].id;
  f.ids.parents.push(f.parentId);
  await query(`INSERT INTO student_parents (student_id, parent_id, relation, is_primary) VALUES ($1,$2,'Father',TRUE)`, [f.studentId1, f.parentId]);

  const e = await query(
    `INSERT INTO exams (name, exam_type, academic_year_id, is_published, max_marks_default) VALUES ($1,'Unit Test',$2,TRUE,100) RETURNING id`,
    [`Fixture Exam ${suffix}`, f.academicYearId]
  );
  f.examId = e.rows[0].id;
  f.ids.exams.push(f.examId);

  return f;
}

export async function removeFixtures(f) {
  if (!f) return;
  const students = f.ids.students;
  // Homework has a RESTRICT FK on subjects, so remove it before subjects.
  await query(`DELETE FROM homework WHERE class_id = $1 OR subject_id = ANY($2::uuid[])`, [f.classId, f.subjectIds]);
  await query(`DELETE FROM marks WHERE exam_id = $1 OR student_id = ANY($2::uuid[])`, [f.examId, students]);
  await query(`DELETE FROM attendance WHERE class_id = $1 OR student_id = ANY($2::uuid[])`, [f.classId, students]);
  await query(`DELETE FROM observations WHERE student_id = ANY($1::uuid[])`, [students]);
  await query(`DELETE FROM bus_allocations WHERE student_id = ANY($1::uuid[])`, [students]);
  await query(`DELETE FROM teacher_assignments WHERE id = ANY($1::uuid[])`, [f.ids.assignments]);
  await query(`DELETE FROM students WHERE id = ANY($1::uuid[])`, [students]);
  await query(`DELETE FROM parents WHERE id = ANY($1::uuid[])`, [f.ids.parents]);
  await query(`DELETE FROM teachers WHERE id = ANY($1::uuid[])`, [f.ids.teachers]);
  await query(`DELETE FROM exams WHERE id = ANY($1::uuid[])`, [f.ids.exams]);
  await query(`DELETE FROM subjects WHERE id = ANY($1::uuid[])`, [f.ids.subjects]);
  await query(`DELETE FROM classes WHERE id = ANY($1::uuid[])`, [f.ids.classes]);
  await query(`DELETE FROM academic_years WHERE id = ANY($1::uuid[])`, [f.ids.academicYears]);
  await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [f.ids.users]);
}
