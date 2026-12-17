import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { calculateGrade, percentage } from './grades.js';
import { round2, toISODate } from './utils.js';

function setDownloadHeaders(res, filename, contentType) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
}

function safeName(s) {
  return String(s || 'report').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
}

async function sendXlsx(res, { filename, sheetName, columns, rows }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName || 'Report');
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
  ws.getRow(1).font = { bold: true };
  for (const row of rows) ws.addRow(row);
  setDownloadHeaders(res, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await wb.xlsx.write(res);
  res.end();
}

function sendPdf(res, { filename, title, subtitle, columns, rows }) {
  const doc = new PDFDocument({ margin: 36, size: 'A4' });
  setDownloadHeaders(res, filename, 'application/pdf');
  doc.pipe(res);

  doc.fontSize(18).fillColor('#0b1f4d').text('Wisdom Wealth Connect', { continued: true }).fillColor('#333').fontSize(18).text(` — ${title}`);
  if (subtitle) doc.moveDown(0.2).fontSize(10).fillColor('#555').text(subtitle);
  doc.moveDown(0.5);
  doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(36, doc.y).lineTo(559, doc.y).stroke();
  doc.moveDown(0.5);

  const colWidths = columns.map((c) => c.width || Math.floor(523 / columns.length));
  const startX = 36;
  let y = doc.y;

  const drawRow = (values, { bold = false, fill = null } = {}) => {
    const rowHeight = 18;
    if (y > 760) {
      doc.addPage();
      y = 36;
    }
    if (fill) {
      doc.save().rect(startX, y - 2, 523, rowHeight).fill(fill).restore();
    }
    doc.fontSize(9).fillColor('#111').font(bold ? 'Helvetica-Bold' : 'Helvetica');
    let x = startX;
    values.forEach((v, i) => {
      const w = colWidths[i];
      doc.text(String(v ?? ''), x + 2, y, { width: w - 4, ellipsis: true, lineBreak: false });
      x += w;
    });
    y += rowHeight;
  };

  drawRow(columns.map((c) => c.header), { bold: true, fill: '#eef3f8' });
  doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(startX, y - 2).lineTo(559, y - 2).stroke();
  for (const row of rows) {
    drawRow(columns.map((c) => row[c.key]));
  }

  doc.moveDown(1);
  doc.fontSize(8).fillColor('#777').text(`Generated ${new Date().toISOString()}`, 36, 780, { align: 'right' });
  doc.end();
}

export async function sendReport(res, { format, filenameBase, title, subtitle, columns, rows }) {
  const fmt = (format || 'pdf').toLowerCase();
  if (fmt === 'xlsx' || fmt === 'excel') {
    return sendXlsx(res, {
      filename: `${safeName(filenameBase)}.xlsx`,
      sheetName: title.slice(0, 31),
      columns,
      rows,
    });
  }
  return sendPdf(res, {
    filename: `${safeName(filenameBase)}.pdf`,
    title,
    subtitle,
    columns,
    rows,
  });
}

// Column/row builders for each report type
export function buildMarksReport(rows) {
  return {
    title: 'Marks Report',
    columns: [
      { header: 'Student', key: 'student', width: 22 },
      { header: 'Admission No', key: 'admissionNo', width: 14 },
      { header: 'Class', key: 'className', width: 12 },
      { header: 'Exam', key: 'exam', width: 18 },
      { header: 'Subject', key: 'subject', width: 16 },
      { header: 'Marks', key: 'marks', width: 10 },
      { header: 'Max', key: 'maxMarks', width: 8 },
      { header: '%', key: 'percentage', width: 8 },
      { header: 'Grade', key: 'grade', width: 8 },
    ],
    rows: rows.map((r) => {
      const pct = percentage(r.marks_obtained, r.max_marks);
      return {
        student: r.student_name,
        admissionNo: r.admission_no,
        className: r.class_name,
        exam: r.exam_name,
        subject: r.subject_name,
        marks: Number(r.marks_obtained),
        maxMarks: Number(r.max_marks),
        percentage: pct,
        grade: calculateGrade(pct),
      };
    }),
  };
}

export function buildAttendanceReport(rows) {
  return {
    title: 'Attendance Report',
    columns: [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Student', key: 'student', width: 22 },
      { header: 'Admission No', key: 'admissionNo', width: 14 },
      { header: 'Class', key: 'className', width: 12 },
      { header: 'Status', key: 'status', width: 10 },
      { header: 'Remarks', key: 'remarks', width: 24 },
    ],
    rows: rows.map((r) => ({
      date: toISODate(r.attendance_date),
      student: r.student_name,
      admissionNo: r.admission_no,
      className: r.class_name,
      status: r.status,
      remarks: r.remarks || '',
    })),
  };
}

export function buildHomeworkReport(rows) {
  return {
    title: 'Homework Report',
    columns: [
      { header: 'Title', key: 'title', width: 26 },
      { header: 'Class', key: 'className', width: 12 },
      { header: 'Subject', key: 'subject', width: 14 },
      { header: 'Teacher', key: 'teacher', width: 18 },
      { header: 'Due Date', key: 'dueDate', width: 12 },
      { header: 'Submissions', key: 'submissions', width: 10 },
      { header: 'Pending', key: 'pending', width: 10 },
    ],
    rows: rows.map((r) => ({
      title: r.title,
      className: r.class_name,
      subject: r.subject_name,
      teacher: r.teacher_name || '',
      dueDate: toISODate(r.due_date),
      submissions: Number(r.submitted_count || 0),
      pending: Number(r.pending_count || 0),
    })),
  };
}

export function buildObservationsReport(rows) {
  return {
    title: 'Teacher Observations Report',
    columns: [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Student', key: 'student', width: 20 },
      { header: 'Class', key: 'className', width: 10 },
      { header: 'Teacher', key: 'teacher', width: 18 },
      { header: 'Subject', key: 'subject', width: 12 },
      { header: 'Rating', key: 'rating', width: 8 },
      { header: 'Notes', key: 'notes', width: 30 },
    ],
    rows: rows.map((r) => ({
      date: toISODate(r.observation_date),
      student: r.student_name,
      className: r.class_name || '',
      teacher: r.teacher_name || '',
      subject: r.subject_name || '',
      rating: r.rating ?? '',
      notes: r.notes || r.improvement_areas || '',
    })),
  };
}

export function buildPerformanceReport(rows) {
  return {
    title: 'Performance Report',
    columns: [
      { header: 'Student', key: 'student', width: 22 },
      { header: 'Admission No', key: 'admissionNo', width: 14 },
      { header: 'Class', key: 'className', width: 12 },
      { header: 'Exam', key: 'exam', width: 18 },
      { header: 'Total', key: 'total', width: 10 },
      { header: 'Max', key: 'max', width: 10 },
      { header: '%', key: 'percentage', width: 10 },
      { header: 'Grade', key: 'grade', width: 8 },
    ],
    rows: rows.map((r) => {
      const pct = percentage(r.total_obtained, r.total_max);
      return {
        student: r.student_name,
        admissionNo: r.admission_no,
        className: r.class_name,
        exam: r.exam_name,
        total: Number(r.total_obtained),
        max: Number(r.total_max),
        percentage: pct,
        grade: calculateGrade(pct),
      };
    }),
  };
}

export function buildReportCardReport(reportCard) {
  return {
    title: 'Report Card',
    subtitle: `${reportCard.student.fullName} (${reportCard.student.admissionNo}) — ${reportCard.student.className} — ${reportCard.exam.name}`,
    columns: [
      { header: 'Subject', key: 'subject', width: 28 },
      { header: 'Marks Obtained', key: 'marksObtained', width: 14 },
      { header: 'Max Marks', key: 'maxMarks', width: 12 },
      { header: 'Percentage', key: 'percentage', width: 12 },
      { header: 'Grade', key: 'grade', width: 10 },
    ],
    rows: [
      ...reportCard.subjects.map((s) => ({
        subject: s.subject,
        marksObtained: s.marksObtained,
        maxMarks: s.maxMarks,
        percentage: s.percentage,
        grade: s.grade,
      })),
      {
        subject: 'TOTAL',
        marksObtained: reportCard.totalObtained,
        maxMarks: reportCard.totalMax,
        percentage: reportCard.percentage,
        grade: reportCard.grade,
      },
    ],
  };
}
