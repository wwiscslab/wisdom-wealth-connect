// Legacy demo-data generator. Not used by clean installs, reset, or tests.
// Kept only as a reference for generating sample data locally.
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../server/db.js';

const DEMO_PASSWORDS = {
  admin: 'admin123',
  teacher: 'teacher123',
  student: 'student123',
  parent: 'parent123',
};

async function getOrCreateUser(client, { email, fullName, role, phone, password }) {
  const existing = await client.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (existing.rowCount > 0) {
    const hash = await bcrypt.hash(password, 10);
    await client.query(
      `UPDATE users SET full_name = $1, role = $2, phone = $3, password_hash = $4, active = TRUE, must_change_password = FALSE WHERE id = $5`,
      [fullName, role, phone || null, hash, existing.rows[0].id]
    );
    return existing.rows[0].id;
  }
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await client.query(
    `INSERT INTO users (email, password_hash, full_name, role, phone, active)
     VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
    [email.toLowerCase(), hash, fullName, role, phone || null]
  );
  return rows[0].id;
}

async function upsertAcademicYear(client) {
  const name = '2026-27';
  const existing = await client.query('SELECT id FROM academic_years WHERE name = $1', [name]);
  if (existing.rowCount > 0) {
    await client.query(`UPDATE academic_years SET is_current = FALSE WHERE name <> $1`, [name]);
    await client.query(`UPDATE academic_years SET is_current = TRUE, start_date='2026-04-01', end_date='2027-03-31' WHERE id = $1`, [existing.rows[0].id]);
    return existing.rows[0].id;
  }
  await client.query(`UPDATE academic_years SET is_current = FALSE`);
  const { rows } = await client.query(
    `INSERT INTO academic_years (name, start_date, end_date, is_current) VALUES ($1,'2026-04-01','2027-03-31',TRUE) RETURNING id`,
    [name]
  );
  return rows[0].id;
}

async function upsertSubject(client, { name, code, type }) {
  const ex = await client.query('SELECT id FROM subjects WHERE code = $1', [code]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE subjects SET name=$1, type=$2 WHERE id=$3', [name, type, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query('INSERT INTO subjects (name, code, type) VALUES ($1,$2,$3) RETURNING id', [name, code, type]);
  return rows[0].id;
}

async function upsertClass(client, { name, gradeLevel, section, academicYearId }) {
  const ex = await client.query(
    'SELECT id FROM classes WHERE academic_year_id = $1 AND grade_level = $2 AND section = $3',
    [academicYearId, gradeLevel, section]
  );
  if (ex.rowCount > 0) {
    await client.query('UPDATE classes SET name=$1 WHERE id=$2', [name, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    'INSERT INTO classes (name, grade_level, section, academic_year_id) VALUES ($1,$2,$3,$4) RETURNING id',
    [name, gradeLevel, section, academicYearId]
  );
  return rows[0].id;
}

async function upsertTeacher(client, { userId, employeeNo, qualification, specialization }) {
  const ex = await client.query('SELECT id FROM teachers WHERE user_id = $1', [userId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE teachers SET employee_no=$1, qualification=$2, specialization=$3, active=TRUE WHERE id=$4',
      [employeeNo, qualification, specialization, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const byNo = await client.query('SELECT id FROM teachers WHERE employee_no = $1', [employeeNo]);
  if (byNo.rowCount > 0) {
    await client.query('UPDATE teachers SET user_id=$1, qualification=$2, specialization=$3, active=TRUE WHERE id=$4',
      [userId, qualification, specialization, byNo.rows[0].id]);
    return byNo.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO teachers (user_id, employee_no, qualification, specialization, joining_date, active)
     VALUES ($1,$2,$3,$4,'2022-04-01',TRUE) RETURNING id`,
    [userId, employeeNo, qualification, specialization]
  );
  return rows[0].id;
}

async function upsertParent(client, { userId, occupation, address }) {
  const ex = await client.query('SELECT id FROM parents WHERE user_id = $1', [userId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE parents SET occupation=$1, address=$2, active=TRUE WHERE id=$3', [occupation, address, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    'INSERT INTO parents (user_id, occupation, address, active) VALUES ($1,$2,$3,TRUE) RETURNING id',
    [userId, occupation, address]
  );
  return rows[0].id;
}

async function upsertStudent(client, { userId, admissionNo, rollNo, firstName, lastName, dob, gender, address, classId, academicYearId }) {
  const ex = await client.query('SELECT id FROM students WHERE admission_no = $1', [admissionNo]);
  if (ex.rowCount > 0) {
    await client.query(
      `UPDATE students SET user_id=$1, roll_no=$2, first_name=$3, last_name=$4, date_of_birth=$5, gender=$6, address=$7, class_id=$8, academic_year_id=$9, active=TRUE WHERE id=$10`,
      [userId, rollNo, firstName, lastName, dob, gender, address, classId, academicYearId, ex.rows[0].id]
    );
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO students (user_id, admission_no, roll_no, first_name, last_name, date_of_birth, gender, address, class_id, academic_year_id, admission_date, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'2026-04-01',TRUE) RETURNING id`,
    [userId, admissionNo, rollNo, firstName, lastName, dob, gender, address, classId, academicYearId]
  );
  return rows[0].id;
}

async function linkParent(client, studentId, parentId, relation, isPrimary = false) {
  await client.query(
    `INSERT INTO student_parents (student_id, parent_id, relation, is_primary)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (student_id, parent_id) DO UPDATE SET relation = EXCLUDED.relation, is_primary = EXCLUDED.is_primary`,
    [studentId, parentId, relation, isPrimary]
  );
}

async function ensureAssignment(client, { teacherId, classId, subjectId, academicYearId }) {
  await client.query(
    `INSERT INTO teacher_assignments (teacher_id, class_id, subject_id, academic_year_id)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (teacher_id, class_id, subject_id, academic_year_id) DO NOTHING`,
    [teacherId, classId, subjectId, academicYearId]
  );
}

async function upsertExam(client, { name, examType, academicYearId, isPublished }) {
  const ex = await client.query('SELECT id FROM exams WHERE name = $1 AND academic_year_id = $2', [name, academicYearId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE exams SET exam_type=$1, is_published=$2 WHERE id=$3', [examType, isPublished, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO exams (name, exam_type, academic_year_id, start_date, end_date, max_marks_default, is_published)
     VALUES ($1,$2,$3,'2026-09-01','2026-09-15',100,$4) RETURNING id`,
    [name, examType, academicYearId, isPublished]
  );
  return rows[0].id;
}

async function upsertMark(client, { examId, studentId, subjectId, marksObtained, maxMarks }) {
  await client.query(
    `INSERT INTO marks (exam_id, student_id, subject_id, marks_obtained, max_marks)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (exam_id, student_id, subject_id) DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained, max_marks = EXCLUDED.max_marks`,
    [examId, studentId, subjectId, marksObtained, maxMarks]
  );
}

async function upsertAttendance(client, { studentId, classId, date, status }) {
  await client.query(
    `INSERT INTO attendance (student_id, class_id, attendance_date, status)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (student_id, attendance_date) DO UPDATE SET status = EXCLUDED.status, class_id = EXCLUDED.class_id`,
    [studentId, classId, date, status]
  );
}

async function ensureHomework(client, { title, description, subjectId, classId, teacherId, dueDate }) {
  const ex = await client.query('SELECT id FROM homework WHERE title = $1 AND class_id = $2 AND subject_id = $3', [title, classId, subjectId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE homework SET description=$1, teacher_id=$2, due_date=$3 WHERE id=$4', [description, teacherId, dueDate, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO homework (title, description, subject_id, class_id, teacher_id, due_date)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [title, description, subjectId, classId, teacherId, dueDate]
  );
  return rows[0].id;
}

async function ensureSubmission(client, { homeworkId, studentId, status, notes }) {
  const ex = await client.query('SELECT id FROM homework_submissions WHERE homework_id=$1 AND student_id=$2', [homeworkId, studentId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE homework_submissions SET status=$1, notes=$2, submitted_at = COALESCE(submitted_at, NOW()) WHERE id=$3', [status, notes, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO homework_submissions (homework_id, student_id, status, notes, submitted_at)
     VALUES ($1,$2,$3,$4, NOW()) RETURNING id`,
    [homeworkId, studentId, status, notes]
  );
  return rows[0].id;
}

async function ensureObservation(client, { studentId, teacherId, subjectId, date, rating, notes, strengths, improvementAreas, academicPerformance, behaviour, discipline, participation }) {
  const ex = await client.query(
    'SELECT id FROM observations WHERE student_id=$1 AND teacher_id=$2 AND observation_date=$3 AND subject_id IS NOT DISTINCT FROM $4',
    [studentId, teacherId, date, subjectId]
  );
  const payload = [studentId, teacherId, subjectId, date, academicPerformance, behaviour, discipline, participation, strengths, improvementAreas, notes, rating];
  if (ex.rowCount > 0) {
    await client.query(
      `UPDATE observations SET academic_performance=$5, behaviour=$6, discipline=$7, participation=$8, strengths=$9, improvement_areas=$10, notes=$11, rating=$12 WHERE id=$13`,
      [...payload.slice(0, 12), ex.rows[0].id]
    );
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO observations (student_id, teacher_id, subject_id, observation_date, academic_performance, behaviour, discipline, participation, strengths, improvement_areas, notes, rating)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    payload
  );
  return rows[0].id;
}

async function ensureBus(client, { busNo, driverName, driverPhone, capacity, routeName }) {
  const ex = await client.query('SELECT id FROM buses WHERE bus_no=$1', [busNo]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE buses SET driver_name=$1, driver_phone=$2, capacity=$3, route_name=$4, active=TRUE WHERE id=$5',
      [driverName, driverPhone, capacity, routeName, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO buses (bus_no, driver_name, driver_phone, capacity, route_name, start_time, return_time, active)
     VALUES ($1,$2,$3,$4,$5,'07:00','15:30',TRUE) RETURNING id`,
    [busNo, driverName, driverPhone, capacity, routeName]
  );
  return rows[0].id;
}

async function ensureStop(client, { busId, stopName, sequence, pickupTime, dropTime }) {
  const ex = await client.query('SELECT id FROM bus_stops WHERE bus_id=$1 AND sequence=$2', [busId, sequence]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE bus_stops SET stop_name=$1, pickup_time=$2, drop_time=$3 WHERE id=$4', [stopName, pickupTime, dropTime, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    'INSERT INTO bus_stops (bus_id, stop_name, sequence, pickup_time, drop_time) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [busId, stopName, sequence, pickupTime, dropTime]
  );
  return rows[0].id;
}

async function ensureAllocation(client, { busId, studentId, pickupStopId, dropStopId }) {
  const ex = await client.query('SELECT id FROM bus_allocations WHERE student_id=$1 AND active=TRUE', [studentId]);
  if (ex.rowCount > 0) {
    await client.query('UPDATE bus_allocations SET bus_id=$1, pickup_stop_id=$2, drop_stop_id=$3 WHERE id=$4', [busId, pickupStopId, dropStopId, ex.rows[0].id]);
    return ex.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO bus_allocations (bus_id, student_id, pickup_stop_id, drop_stop_id, start_date, active)
     VALUES ($1,$2,$3,$4,'2026-04-01',TRUE) RETURNING id`,
    [busId, studentId, pickupStopId, dropStopId]
  );
  return rows[0].id;
}

export async function seedDatabase() {
  await withTransaction(async (client) => {
    const ayId = await upsertAcademicYear(client);

    // Subjects
    const subjects = {};
    for (const s of [
      { name: 'English', code: 'ENG', type: 'Theory' },
      { name: 'Mathematics', code: 'MAT', type: 'Theory' },
      { name: 'Physics', code: 'PHY', type: 'Theory' },
      { name: 'Chemistry', code: 'CHE', type: 'Theory' },
      { name: 'Biology', code: 'BIO', type: 'Theory' },
      { name: 'History & Civics', code: 'HIS', type: 'Theory' },
      { name: 'Geography', code: 'GEO', type: 'Theory' },
      { name: 'Computer Applications', code: 'CAP', type: 'Practical' },
    ]) {
      subjects[s.code] = await upsertSubject(client, s);
    }

    // Classes
    const classIXA = await upsertClass(client, { name: 'Class IX A', gradeLevel: 9, section: 'A', academicYearId: ayId });
    const classIXB = await upsertClass(client, { name: 'Class IX B', gradeLevel: 9, section: 'B', academicYearId: ayId });
    const classXA = await upsertClass(client, { name: 'Class X A', gradeLevel: 10, section: 'A', academicYearId: ayId });

    // Users & teachers
    const adminId = await getOrCreateUser(client, { email: 'admin@wisdomwealthconnect.com', fullName: 'School Administrator', role: 'admin', phone: '9000000001', password: DEMO_PASSWORDS.admin });
    const t1User = await getOrCreateUser(client, { email: 'teacher1@wisdomwealthconnect.com', fullName: 'Ms. Anjali Sharma', role: 'teacher', phone: '9000000011', password: DEMO_PASSWORDS.teacher });
    const t2User = await getOrCreateUser(client, { email: 'teacher2@wisdomwealthconnect.com', fullName: 'Mr. Rajesh Kumar', role: 'teacher', phone: '9000000012', password: DEMO_PASSWORDS.teacher });
    const t3User = await getOrCreateUser(client, { email: 'teacher3@wisdomwealthconnect.com', fullName: 'Mrs. Priya Nair', role: 'teacher', phone: '9000000013', password: DEMO_PASSWORDS.teacher });

    const teacher1 = await upsertTeacher(client, { userId: t1User, employeeNo: 'EMP-T001', qualification: 'M.Sc Mathematics', specialization: 'Mathematics' });
    const teacher2 = await upsertTeacher(client, { userId: t2User, employeeNo: 'EMP-T002', qualification: 'M.A English', specialization: 'English' });
    const teacher3 = await upsertTeacher(client, { userId: t3User, employeeNo: 'EMP-T003', qualification: 'M.Sc Physics', specialization: 'Science' });

    // Assign class teachers
    await client.query('UPDATE classes SET class_teacher_id=$1 WHERE id=$2', [teacher1, classIXA]);
    await client.query('UPDATE classes SET class_teacher_id=$1 WHERE id=$2', [teacher2, classIXB]);
    await client.query('UPDATE classes SET class_teacher_id=$1 WHERE id=$2', [teacher3, classXA]);

    // Teacher assignments
    for (const classId of [classIXA, classIXB, classXA]) {
      await ensureAssignment(client, { teacherId: teacher1, classId, subjectId: subjects.MAT, academicYearId: ayId });
      await ensureAssignment(client, { teacherId: teacher2, classId, subjectId: subjects.ENG, academicYearId: ayId });
      await ensureAssignment(client, { teacherId: teacher3, classId, subjectId: subjects.PHY, academicYearId: ayId });
      await ensureAssignment(client, { teacherId: teacher3, classId, subjectId: subjects.CHE, academicYearId: ayId });
      await ensureAssignment(client, { teacherId: teacher1, classId, subjectId: subjects.CAP, academicYearId: ayId });
    }
    await ensureAssignment(client, { teacherId: teacher2, classId: classIXA, subjectId: subjects.HIS, academicYearId: ayId });
    await ensureAssignment(client, { teacherId: teacher2, classId: classIXA, subjectId: subjects.GEO, academicYearId: ayId });
    await ensureAssignment(client, { teacherId: teacher3, classId: classIXA, subjectId: subjects.BIO, academicYearId: ayId });

    // Parents
    const p1User = await getOrCreateUser(client, { email: 'parent1@wisdomwealthconnect.com', fullName: 'Mr. Sanjay Mehta', role: 'parent', phone: '9000000021', password: DEMO_PASSWORDS.parent });
    const p2User = await getOrCreateUser(client, { email: 'parent2@wisdomwealthconnect.com', fullName: 'Mrs. Kavita Rao', role: 'parent', phone: '9000000022', password: DEMO_PASSWORDS.parent });
    const p3User = await getOrCreateUser(client, { email: 'parent3@wisdomwealthconnect.com', fullName: 'Mr. Amit Verma', role: 'parent', phone: '9000000023', password: DEMO_PASSWORDS.parent });
    const p4User = await getOrCreateUser(client, { email: 'parent4@wisdomwealthconnect.com', fullName: 'Mrs. Sunita Iyer', role: 'parent', phone: '9000000024', password: DEMO_PASSWORDS.parent });
    const parent1 = await upsertParent(client, { userId: p1User, occupation: 'Engineer', address: '12 Park Street, Mumbai' });
    const parent2 = await upsertParent(client, { userId: p2User, occupation: 'Doctor', address: '45 Lake Road, Mumbai' });
    const parent3 = await upsertParent(client, { userId: p3User, occupation: 'Accountant', address: '78 Hill View, Mumbai' });
    const parent4 = await upsertParent(client, { userId: p4User, occupation: 'Teacher', address: '9 Garden Lane, Mumbai' });

    // Students (12)
    const studentDefs = [
      { email: 'student1@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-001', rollNo: '1', firstName: 'Aarav', lastName: 'Mehta', dob: '2011-04-12', gender: 'Male', classId: classIXA, parentId: parent1, relation: 'Father' },
      { email: 'student2@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-002', rollNo: '2', firstName: 'Diya', lastName: 'Rao', dob: '2011-07-25', gender: 'Female', classId: classIXA, parentId: parent2, relation: 'Mother' },
      { email: 'student3@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-003', rollNo: '3', firstName: 'Rohan', lastName: 'Verma', dob: '2011-01-30', gender: 'Male', classId: classIXA, parentId: parent3, relation: 'Father' },
      { email: 'student4@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-004', rollNo: '4', firstName: 'Ananya', lastName: 'Iyer', dob: '2011-09-14', gender: 'Female', classId: classIXA, parentId: parent4, relation: 'Mother' },
      { email: 'student5@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-005', rollNo: '1', firstName: 'Kabir', lastName: 'Singh', dob: '2011-03-08', gender: 'Male', classId: classIXB, parentId: parent1, relation: 'Guardian' },
      { email: 'student6@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-006', rollNo: '2', firstName: 'Meera', lastName: 'Patel', dob: '2011-11-22', gender: 'Female', classId: classIXB, parentId: parent2, relation: 'Guardian' },
      { email: 'student7@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-007', rollNo: '3', firstName: 'Arjun', lastName: 'Nair', dob: '2011-06-05', gender: 'Male', classId: classIXB, parentId: parent3, relation: 'Guardian' },
      { email: 'student8@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-008', rollNo: '4', firstName: 'Sara', lastName: 'Khan', dob: '2011-12-18', gender: 'Female', classId: classIXB, parentId: parent4, relation: 'Guardian' },
      { email: 'student9@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-009', rollNo: '1', firstName: 'Vivaan', lastName: 'Das', dob: '2010-05-10', gender: 'Male', classId: classXA, parentId: parent1, relation: 'Guardian' },
      { email: 'student10@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-010', rollNo: '2', firstName: 'Isha', lastName: 'Gupta', dob: '2010-08-02', gender: 'Female', classId: classXA, parentId: parent2, relation: 'Guardian' },
      { email: 'student11@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-011', rollNo: '3', firstName: 'Aditya', lastName: 'Joshi', dob: '2010-02-27', gender: 'Male', classId: classXA, parentId: parent3, relation: 'Guardian' },
      { email: 'student12@wisdomwealthconnect.com', admissionNo: 'ICSE-2026-012', rollNo: '4', firstName: 'Riya', lastName: 'Sen', dob: '2010-10-19', gender: 'Female', classId: classXA, parentId: parent4, relation: 'Guardian' },
    ];

    const studentIds = {};
    for (const s of studentDefs) {
      const userId = await getOrCreateUser(client, { email: s.email, fullName: `${s.firstName} ${s.lastName}`, role: 'student', phone: null, password: DEMO_PASSWORDS.student });
      const sid = await upsertStudent(client, {
        userId, admissionNo: s.admissionNo, rollNo: s.rollNo, firstName: s.firstName, lastName: s.lastName,
        dob: s.dob, gender: s.gender, address: 'Mumbai, Maharashtra', classId: s.classId, academicYearId: ayId,
      });
      studentIds[s.admissionNo] = { id: sid, classId: s.classId };
      await linkParent(client, sid, s.parentId, s.relation, true);
    }

    // Exams
    const exam1 = await upsertExam(client, { name: 'Unit Test 1 2026', examType: 'Unit Test', academicYearId: ayId, isPublished: true });
    const exam2 = await upsertExam(client, { name: 'Half Yearly 2026', examType: 'Half Yearly', academicYearId: ayId, isPublished: true });

    // Marks for each student across core subjects
    const markSubjects = ['ENG', 'MAT', 'PHY', 'CHE', 'BIO'];
    const baseScores = {
      'ICSE-2026-001': 88, 'ICSE-2026-002': 92, 'ICSE-2026-003': 74, 'ICSE-2026-004': 81,
      'ICSE-2026-005': 69, 'ICSE-2026-006': 85, 'ICSE-2026-007': 58, 'ICSE-2026-008': 77,
      'ICSE-2026-009': 91, 'ICSE-2026-010': 83, 'ICSE-2026-011': 66, 'ICSE-2026-012': 45,
    };
    for (const def of studentDefs) {
      const base = baseScores[def.admissionNo] || 70;
      for (let i = 0; i < markSubjects.length; i++) {
        const code = markSubjects[i];
        // skip BIO for class X in this simple seed? include for all
        const variation = ((i * 7 + def.rollNo.charCodeAt(0)) % 11) - 5;
        const score1 = Math.max(25, Math.min(99, base + variation));
        const score2 = Math.max(25, Math.min(99, base + variation - 3));
        await upsertMark(client, { examId: exam1, studentId: studentIds[def.admissionNo].id, subjectId: subjects[code], marksObtained: score1, maxMarks: 100 });
        await upsertMark(client, { examId: exam2, studentId: studentIds[def.admissionNo].id, subjectId: subjects[code], marksObtained: score2, maxMarks: 100 });
      }
    }

    // Attendance for recent 10 school days
    const today = new Date();
    const dates = [];
    for (let i = 14; i >= 1 && dates.length < 10; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const day = d.getDay();
      if (day === 0 || day === 6) continue;
      dates.push(d.toISOString().slice(0, 10));
    }
    const statuses = ['present', 'present', 'present', 'present', 'late', 'absent', 'present', 'present', 'leave', 'present'];
    for (const def of studentDefs) {
      for (let i = 0; i < dates.length; i++) {
        const status = def.admissionNo === 'ICSE-2026-012' && i % 4 === 0 ? 'absent' : statuses[(i + Number(def.rollNo)) % statuses.length];
        await upsertAttendance(client, { studentId: studentIds[def.admissionNo].id, classId: def.classId, date: dates[i], status });
      }
    }

    // Homework
    const hw1 = await ensureHomework(client, { title: 'Quadratic Equations Worksheet', description: 'Solve questions 1-20 from Chapter 5.', subjectId: subjects.MAT, classId: classIXA, teacherId: teacher1, dueDate: '2026-12-20' });
    const hw2 = await ensureHomework(client, { title: 'Essay on Climate Change', description: 'Write a 500-word essay on climate change impacts.', subjectId: subjects.ENG, classId: classIXA, teacherId: teacher2, dueDate: '2026-12-18' });
    const hw3 = await ensureHomework(client, { title: 'Physics Lab Record', description: 'Complete the lab record for experiments 1-3.', subjectId: subjects.PHY, classId: classIXB, teacherId: teacher3, dueDate: '2026-12-22' });

    // Submissions
    await ensureSubmission(client, { homeworkId: hw1, studentId: studentIds['ICSE-2026-001'].id, status: 'submitted', notes: 'Completed all questions.' });
    await ensureSubmission(client, { homeworkId: hw1, studentId: studentIds['ICSE-2026-002'].id, status: 'graded', notes: 'Done.' });
    await ensureSubmission(client, { homeworkId: hw1, studentId: studentIds['ICSE-2026-003'].id, status: 'pending', notes: null });
    await ensureSubmission(client, { homeworkId: hw2, studentId: studentIds['ICSE-2026-001'].id, status: 'submitted', notes: 'Essay attached.' });
    await ensureSubmission(client, { homeworkId: hw3, studentId: studentIds['ICSE-2026-005'].id, status: 'submitted', notes: 'Lab record completed.' });

    // Observations
    await ensureObservation(client, { studentId: studentIds['ICSE-2026-001'].id, teacherId: teacher1, subjectId: subjects.MAT, date: '2026-12-10', rating: 4, academicPerformance: 'Good understanding of algebra.', behaviour: 'Well behaved', discipline: 'Excellent', participation: 'Active in class', strengths: 'Problem solving', improvementAreas: 'Speed in calculations', notes: 'Consistent performer.' });
    await ensureObservation(client, { studentId: studentIds['ICSE-2026-012'].id, teacherId: teacher1, subjectId: subjects.MAT, date: '2026-12-10', rating: 2, academicPerformance: 'Needs support in basics.', behaviour: 'Distracted at times', discipline: 'Needs improvement', participation: 'Low', strengths: 'Creative thinking', improvementAreas: 'Focus and practice', notes: 'Recommend extra practice sessions.' });
    await ensureObservation(client, { studentId: studentIds['ICSE-2026-002'].id, teacherId: teacher2, subjectId: subjects.ENG, date: '2026-12-11', rating: 5, academicPerformance: 'Excellent writing skills.', behaviour: 'Polite and helpful', discipline: 'Excellent', participation: 'Very active', strengths: 'Communication', improvementAreas: 'Can explore more genres', notes: 'Top performer in English.' });

    // Buses
    const bus1 = await ensureBus(client, { busNo: 'BUS-01', driverName: 'Ramesh Patil', driverPhone: '9800000001', capacity: 40, routeName: 'City Centre' });
    const bus2 = await ensureBus(client, { busNo: 'BUS-02', driverName: 'Suresh Yadav', driverPhone: '9800000002', capacity: 35, routeName: 'North Suburbs' });

    const b1s1 = await ensureStop(client, { busId: bus1, stopName: 'Park Gate', sequence: 1, pickupTime: '07:10', dropTime: '15:50' });
    const b1s2 = await ensureStop(client, { busId: bus1, stopName: 'Main Market', sequence: 2, pickupTime: '07:25', dropTime: '15:35' });
    const b1s3 = await ensureStop(client, { busId: bus1, stopName: 'Railway Station', sequence: 3, pickupTime: '07:40', dropTime: '15:20' });
    const b2s1 = await ensureStop(client, { busId: bus2, stopName: 'Green Valley', sequence: 1, pickupTime: '07:05', dropTime: '15:55' });
    const b2s2 = await ensureStop(client, { busId: bus2, stopName: 'Hilltop Colony', sequence: 2, pickupTime: '07:20', dropTime: '15:40' });

    await ensureAllocation(client, { busId: bus1, studentId: studentIds['ICSE-2026-001'].id, pickupStopId: b1s1, dropStopId: b1s1 });
    await ensureAllocation(client, { busId: bus1, studentId: studentIds['ICSE-2026-002'].id, pickupStopId: b1s2, dropStopId: b1s2 });
    await ensureAllocation(client, { busId: bus2, studentId: studentIds['ICSE-2026-003'].id, pickupStopId: b2s1, dropStopId: b2s1 });
    await ensureAllocation(client, { busId: bus2, studentId: studentIds['ICSE-2026-009'].id, pickupStopId: b2s2, dropStopId: b2s2 });

    // Audit log sample
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details)
       SELECT $1, 'seed', 'system', NULL, $2::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE action = 'seed' AND entity_type = 'system')`,
      [adminId, JSON.stringify({ note: 'Initial demo data seeded' })]
    );
  });

  console.log('[seed] Database seeded successfully.');
  console.log('[seed] Demo logins: admin@wisdomwealthconnect.com/admin123, teacher1@wisdomwealthconnect.com/teacher123, student1@wisdomwealthconnect.com/student123, parent1@wisdomwealthconnect.com/parent123');
}
