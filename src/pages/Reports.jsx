import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Filter } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Card, CardBody, CardHeader, Button, FormField, Select, Input } from '../components/ui.jsx';
import { asList } from '../lib/list.js';

const REPORTS = [
  { type: 'marks', title: 'Marks Report', description: 'Export marks by class, exam, or subject.', icon: FileSpreadsheet, filters: ['classId', 'examId', 'subjectId'] },
  { type: 'attendance', title: 'Attendance Report', description: 'Export attendance records for a class or period.', icon: FileText, filters: ['classId', 'from', 'to', 'month'] },
  { type: 'homework', title: 'Homework Report', description: 'Export homework assignments and submission status.', icon: FileText, filters: ['classId', 'subjectId', 'status'] },
  { type: 'observations', title: 'Observations Report', description: 'Export teacher observations and student feedback.', icon: FileText, filters: ['classId', 'studentId', 'subjectId', 'from', 'to'] },
  { type: 'performance', title: 'Performance Report', description: 'Export performance analytics summary.', icon: FileSpreadsheet, filters: ['classId', 'examId'] },
  { type: 'report-card', title: 'Report Card', description: 'Export an individual student report card.', icon: FileText, filters: ['studentId', 'examId'] },
];

export default function ReportsPage() {
  const { isStudent, isParent, user } = useAuth();
  const toast = useToast();
  const [meta, setMeta] = useState({ classes: [], subjects: [], exams: [] });
  const [students, setStudents] = useState([]);
  const [downloading, setDownloading] = useState('');
  const [filters, setFilters] = useState({
    classId: '', examId: '', subjectId: '', studentId: '', status: '', from: '', to: '', month: '',
  });

  useEffect(() => {
    (async () => {
      try { setMeta(await api.get('/meta')); } catch { /* ignore */ }
      try {
        const data = await api.get('/students?page=1&pageSize=200');
        setStudents(asList(data?.items || data));
      } catch { /* ignore for student/parent limited scope */ }
    })();
  }, []);

  useEffect(() => {
    if (isStudent && user?.studentId) setFilters((f) => ({ ...f, studentId: user.studentId }));
  }, [isStudent, user]);

  // Load students when class changes for report-card/observations convenience
  useEffect(() => {
    if (!filters.classId) return;
    (async () => {
      try {
        const data = await api.get(`/students?classId=${encodeURIComponent(filters.classId)}&page=1&pageSize=200`);
        setStudents(asList(data?.items || data));
      } catch { /* ignore */ }
    })();
  }, [filters.classId]);

  const download = async (type, format) => {
    const key = `${type}-${format}`;
    setDownloading(key);
    try {
      const params = new URLSearchParams();
      params.set('format', format);
      // only include relevant filters
      const report = REPORTS.find((r) => r.type === type);
      const allowed = new Set(report?.filters || []);
      if (allowed.has('classId') && filters.classId) params.set('classId', filters.classId);
      if (allowed.has('examId') && filters.examId) params.set('examId', filters.examId);
      if (allowed.has('subjectId') && filters.subjectId) params.set('subjectId', filters.subjectId);
      if (allowed.has('studentId') && filters.studentId) params.set('studentId', filters.studentId);
      if (allowed.has('status') && filters.status) params.set('status', filters.status);
      if (allowed.has('from') && filters.from) params.set('from', filters.from);
      if (allowed.has('to') && filters.to) params.set('to', filters.to);
      if (allowed.has('month') && filters.month) params.set('month', filters.month);

      // report-card requires studentId
      if (type === 'report-card' && !filters.studentId && !(isStudent && user?.studentId)) {
        toast.error('Select a student to export a report card.');
        return;
      }

      await api.downloadBlob(`/reports/${type}?${params.toString()}`, `${type}-report.${format === 'xlsx' ? 'xlsx' : 'pdf'}`);
      toast.success(`${type} report downloaded.`);
    } catch (err) {
      toast.error(err.message, 'Download failed');
    } finally {
      setDownloading('');
    }
  };

  const showStudentSelect = !isStudent; // parent can have children list from /students scope; student is fixed
  const studentValue = isStudent ? (user?.studentId || '') : filters.studentId;

  return (
    <div>
      <PageHeader title="Reports" description="Export school data as PDF or Excel files." />

      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Report filters</h2>
          </div>
          <p className="mt-0.5 text-sm text-slate-500">These filters are applied when relevant to the selected report.</p>
        </CardHeader>
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Class">
              <Select value={filters.classId} onChange={(e) => setFilters({ ...filters, classId: e.target.value })}>
                <option value="">All classes</option>
                {asList(meta.classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Exam">
              <Select value={filters.examId} onChange={(e) => setFilters({ ...filters, examId: e.target.value })}>
                <option value="">All exams</option>
                {asList(meta.exams).map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Subject">
              <Select value={filters.subjectId} onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}>
                <option value="">All subjects</option>
                {asList(meta.subjects).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
            {showStudentSelect ? (
              <FormField label="Student">
                <Select value={studentValue} onChange={(e) => setFilters({ ...filters, studentId: e.target.value })}>
                  <option value="">All / select student</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()}</option>)}
                </Select>
              </FormField>
            ) : (
              <FormField label="Student">
                <Input value={user?.fullName || 'Current student'} disabled />
              </FormField>
            )}
            <FormField label="Status (homework)">
              <Select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                <option value="">Any status</option>
                <option value="pending">Pending</option>
                <option value="submitted">Submitted</option>
                <option value="late">Late</option>
                <option value="graded">Graded</option>
              </Select>
            </FormField>
            <FormField label="From date">
              <Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
            </FormField>
            <FormField label="To date">
              <Input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
            </FormField>
            <FormField label="Month (attendance)">
              <Input type="month" value={filters.month} onChange={(e) => setFilters({ ...filters, month: e.target.value })} />
            </FormField>
          </div>
        </CardBody>
      </Card>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((report) => {
          const Icon = report.icon;
          // hide report-card student picker confusion? no, keep visible
          return (
            <Card key={report.type} className="flex flex-col">
              <CardBody className="flex flex-1 flex-col">
                <div className="flex items-start gap-4">
                  <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#0b1f4d]/10 text-[#0b1f4d]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{report.title}</h3>
                    <p className="mt-1 text-sm text-slate-500">{report.description}</p>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  {report.filters.map((f) => (
                    <span key={f} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">{f}</span>
                  ))}
                </div>
                <div className="mt-6 flex flex-1 items-end gap-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Download}
                    loading={downloading === `${report.type}-pdf`}
                    onClick={() => download(report.type, 'pdf')}
                  >
                    PDF
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Download}
                    loading={downloading === `${report.type}-xlsx`}
                    onClick={() => download(report.type, 'xlsx')}
                  >
                    Excel
                  </Button>
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
