import { round2 } from './utils.js';

export function calculateGrade(percentage) {
  const p = Number(percentage);
  if (Number.isNaN(p)) return 'F';
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B+';
  if (p >= 60) return 'B';
  if (p >= 50) return 'C';
  if (p >= 35) return 'D';
  return 'F';
}

export function percentage(obtained, max) {
  const m = Number(max);
  if (!m) return 0;
  return round2((Number(obtained) / m) * 100);
}

/**
 * Build a report card payload from raw rows.
 * @param {object} opts
 * @param {object} opts.student - {id, fullName, admissionNo, className}
 * @param {object} opts.exam - {id, name}
 * @param {Array} opts.marks - [{subject, marksObtained, maxMarks}]
 * @param {number|null} opts.rank
 * @param {number|null} opts.classSize
 * @param {number|null} opts.classAverage
 * @param {number|null} opts.attendancePercentage
 * @param {string|null} opts.teacherRemarks
 */
export function calculateReportCard({
  student,
  exam,
  marks,
  rank = null,
  classSize = null,
  classAverage = null,
  attendancePercentage = null,
  teacherRemarks = null,
}) {
  const subjects = marks.map((m) => {
    const pct = percentage(m.marksObtained, m.maxMarks);
    return {
      subject: m.subject,
      marksObtained: Number(m.marksObtained),
      maxMarks: Number(m.maxMarks),
      percentage: pct,
      grade: calculateGrade(pct),
    };
  });

  const totalObtained = round2(subjects.reduce((sum, s) => sum + Number(s.marksObtained), 0));
  const totalMax = round2(subjects.reduce((sum, s) => sum + Number(s.maxMarks), 0));
  const overallPct = totalMax > 0 ? round2((totalObtained / totalMax) * 100) : 0;

  return {
    student: {
      id: student.id,
      fullName: student.fullName,
      admissionNo: student.admissionNo,
      className: student.className,
    },
    exam: {
      id: exam.id,
      name: exam.name,
    },
    subjects,
    totalObtained,
    totalMax,
    percentage: overallPct,
    grade: calculateGrade(overallPct),
    rank,
    classSize,
    classAverage: classAverage == null ? null : round2(classAverage),
    attendancePercentage: attendancePercentage == null ? null : round2(attendancePercentage),
    teacherRemarks: teacherRemarks ?? null,
  };
}
