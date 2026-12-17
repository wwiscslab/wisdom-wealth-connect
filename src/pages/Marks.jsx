import { useEffect, useMemo, useState } from 'react';
import { Save, FileText } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Button, Card, CardBody, CardHeader, FormField, Select, Input, LoadingState, ErrorState, EmptyState, GradeBadge, Badge, Modal } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { pct } from '../lib/utils.js';

export default function MarksPage() {
  const { isAdmin, isTeacher, isStudent, isParent, user } = useAuth();
  const toast = useToast();
  const canManage = isAdmin || isTeacher;

  const [meta, setMeta] = useState({ classes: [], subjects: [], exams: [] });
  const [students, setStudents] = useState([]);
  const [filters, setFilters] = useState({ classId: '', examId: '', subjectId: '', studentId: '' });
  const [marks, setMarks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // bulk entry
  const [entryRows, setEntryRows] = useState([]);
  const [entryExamId, setEntryExamId] = useState('');
  const [entryClassId, setEntryClassId] = useState('');
  const [entrySubjectId, setEntrySubjectId] = useState('');
  const [entryMaxMarks, setEntryMaxMarks] = useState('100');
  const [saving, setSaving] = useState(false);

  // report card
  const [rcOpen, setRcOpen] = useState(false);
  const [rcLoading, setRcLoading] = useState(false);
  const [reportCard, setReportCard] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const m = await api.get('/meta');
        setMeta({ classes: asList(m?.classes), subjects: asList(m?.subjects), exams: asList(m?.exams) });
      } catch { /* ignore */ }
    })();
  }, []);

  // for student/parent, preselect own student if available
  useEffect(() => {
    if (isStudent && user?.studentId) setFilters((f) => ({ ...f, studentId: user.studentId }));
  }, [isStudent, user]);

  // load students for class (used by admin/teacher and for bulk entry)
  useEffect(() => {
    const classId = filters.classId || entryClassId;
    if (!classId) { setStudents([]); return; }
    (async () => {
      try {
        const data = await api.get(`/students?classId=${encodeURIComponent(classId)}&page=1&pageSize=200`);
        setStudents(asList(data?.items || data));
      } catch { setStudents([]); }
    })();
  }, [filters.classId, entryClassId]);

  const loadMarks = async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (filters.studentId) params.set('studentId', filters.studentId);
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.examId) params.set('examId', filters.examId);
      if (filters.subjectId) params.set('subjectId', filters.subjectId);
      const data = await api.get(`/marks?${params.toString()}`);
      setMarks(asList(data?.items || data));
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { loadMarks(); }, [filters.studentId, filters.classId, filters.examId, filters.subjectId]); // eslint-disable-line

  // build bulk entry rows when class+subject+exam selected
  useEffect(() => {
    if (!canManage || !entryClassId) { setEntryRows([]); return; }
    const classStudents = students; // already loaded for entryClassId
    setEntryRows((prev) => {
      const byId = new Map(prev.map((r) => [r.studentId, r]));
      return classStudents.map((s) => ({
        studentId: s.id,
        studentName: s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim(),
        marksObtained: byId.get(s.id)?.marksObtained ?? '',
      }));
    });
  }, [students, entryClassId, canManage]);

  const saveBulk = async (e) => {
    e.preventDefault();
    if (!entryExamId || !entrySubjectId || !entryClassId) { toast.error('Select exam, class, and subject.'); return; }
    const payload = {
      examId: entryExamId,
      marks: entryRows
        .filter((r) => r.marksObtained !== '' && r.marksObtained !== null && r.marksObtained !== undefined)
        .map((r) => ({
          studentId: r.studentId,
          subjectId: entrySubjectId,
          marksObtained: Number(r.marksObtained),
          maxMarks: Number(entryMaxMarks || 100),
        })),
    };
    if (payload.marks.length === 0) { toast.error('Enter marks for at least one student.'); return; }
    setSaving(true);
    try {
      await api.post('/marks/bulk', payload);
      toast.success('Marks saved successfully.');
      setFilters((f) => ({ ...f, classId: entryClassId, examId: entryExamId, subjectId: entrySubjectId }));
      loadMarks();
    } catch (err) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const openReportCard = async (studentId, examId) => {
    if (!studentId) { toast.error('Select a student to view report card.'); return; }
    setRcOpen(true); setRcLoading(true); setReportCard(null);
    try {
      const params = new URLSearchParams();
      if (examId) params.set('examId', examId);
      const data = await api.get(`/report-card/${studentId}${params.toString() ? `?${params.toString()}` : ''}`);
      setReportCard(data);
    } catch (err) { toast.error(err.message); setRcOpen(false); }
    finally { setRcLoading(false); }
  };

  const totals = useMemo(() => {
    if (marks.length === 0) return null;
    const obtained = marks.reduce((s, m) => s + Number(m.marksObtained || 0), 0);
    const max = marks.reduce((s, m) => s + Number(m.maxMarks || 0), 0);
    const percentage = max > 0 ? (obtained / max) * 100 : 0;
    return { obtained, max, percentage };
  }, [marks]);

  return (
    <div>
      <PageHeader
        title="Marks & Report Cards"
        description="View academic performance, enter marks, and generate report cards."
        action={
          <Button icon={FileText} variant="secondary" onClick={() => openReportCard(filters.studentId || (isStudent ? user?.studentId : ''), filters.examId)} disabled={!(filters.studentId || (isStudent && user?.studentId))}>
            View report card
          </Button>
        }
      />

      <Card className="mb-6">
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Class">
              <Select value={filters.classId} onChange={(e) => setFilters({ ...filters, classId: e.target.value, studentId: isStudent ? filters.studentId : '' })}>
                <option value="">All classes</option>
                {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Exam">
              <Select value={filters.examId} onChange={(e) => setFilters({ ...filters, examId: e.target.value })}>
                <option value="">All exams</option>
                {meta.exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Subject">
              <Select value={filters.subjectId} onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}>
                <option value="">All subjects</option>
                {meta.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
            {!isStudent && (
              <FormField label="Student">
                <Select value={filters.studentId} onChange={(e) => setFilters({ ...filters, studentId: e.target.value })} disabled={!filters.classId && !isParent}>
                  <option value="">{filters.classId ? 'All students in class' : 'Select class first'}</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()}</option>)}
                </Select>
              </FormField>
            )}
          </div>
        </CardBody>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className={canManage ? 'xl:col-span-2' : 'xl:col-span-3'}>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Marks</h2>
                <p className="mt-0.5 text-sm text-slate-500">Results based on selected filters.</p>
              </div>
              {totals && (
                <div className="text-right">
                  <p className="text-xs text-slate-500">Total</p>
                  <p className="text-sm font-semibold text-slate-900">{totals.obtained} / {totals.max} <span className="text-slate-400">({pct(totals.percentage)})</span></p>
                </div>
              )}
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={loadMarks} /> : marks.length === 0 ? <EmptyState title="No marks found" message="Select filters or wait for marks to be published." /> : (
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Student</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Exam</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Subject</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Marks</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">%</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {marks.map((m) => (
                    <tr key={m.id || `${m.studentId}-${m.subjectId}-${m.examId}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{m.studentName || '—'}</td>
                      <td className="px-5 py-3 text-slate-600">{m.examName || '—'}</td>
                      <td className="px-5 py-3 text-slate-600">{m.subject || m.subjectName || '—'}</td>
                      <td className="px-5 py-3 text-slate-700">{m.marksObtained ?? '—'} / {m.maxMarks ?? '—'}</td>
                      <td className="px-5 py-3 text-slate-700">{m.percentage != null ? pct(m.percentage) : '—'}</td>
                      <td className="px-5 py-3"><GradeBadge grade={m.grade} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        {canManage && (
          <Card>
            <CardHeader>
              <h2 className="text-base font-semibold text-slate-900">Bulk marks entry</h2>
              <p className="mt-0.5 text-sm text-slate-500">Select exam, class, subject and enter marks.</p>
            </CardHeader>
            <CardBody>
              <form onSubmit={saveBulk} className="space-y-4">
                <FormField label="Exam" required>
                  <Select required value={entryExamId} onChange={(e) => setEntryExamId(e.target.value)}>
                    <option value="">Select exam</option>
                    {meta.exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                  </Select>
                </FormField>
                <FormField label="Class" required>
                  <Select required value={entryClassId} onChange={(e) => setEntryClassId(e.target.value)}>
                    <option value="">Select class</option>
                    {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </FormField>
                <FormField label="Subject" required>
                  <Select required value={entrySubjectId} onChange={(e) => setEntrySubjectId(e.target.value)}>
                    <option value="">Select subject</option>
                    {meta.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                </FormField>
                <FormField label="Max marks">
                  <Input type="number" min="1" value={entryMaxMarks} onChange={(e) => setEntryMaxMarks(e.target.value)} />
                </FormField>

                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  {entryRows.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-500">Select a class to load students.</p>
                  ) : (
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Student</th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Marks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {entryRows.map((r, idx) => (
                          <tr key={r.studentId}>
                            <td className="px-3 py-2 text-slate-800">{r.studentName}</td>
                            <td className="px-3 py-2">
                              <input
                                type="number" min="0" max={entryMaxMarks || 100} step="0.5"
                                value={r.marksObtained}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setEntryRows((rows) => rows.map((row, i) => i === idx ? { ...row, marksObtained: v } : row));
                                }}
                                className="w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <Button type="submit" loading={saving} icon={Save} className="w-full">Save marks</Button>
              </form>
            </CardBody>
          </Card>
        )}
      </div>

      <Modal open={rcOpen} onClose={() => setRcOpen(false)} title="Report Card" description={reportCard ? `${reportCard.student?.fullName || ''} • ${reportCard.exam?.name || ''}` : ''} wide>
        {rcLoading ? <LoadingState /> : !reportCard ? <EmptyState title="No report card data" message="Select a student and exam that have marks recorded." /> : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SummaryBox label="Student" value={reportCard.student?.fullName} sub={reportCard.student?.admissionNo} />
              <SummaryBox label="Class" value={reportCard.student?.className} />
              <SummaryBox label="Overall" value={`${reportCard.percentage ?? '—'}%`} sub={`Grade ${reportCard.grade || '—'}`} />
              <SummaryBox label="Rank" value={reportCard.rank ? `#${reportCard.rank}` : '—'} sub={reportCard.classSize ? `of ${reportCard.classSize} students` : undefined} />
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Subject</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Marks</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Percentage</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {asList(reportCard.subjects).map((s, i) => (
                    <tr key={i}>
                      <td className="px-4 py-3 font-medium text-slate-900">{s.subject}</td>
                      <td className="px-4 py-3 text-slate-700">{s.marksObtained} / {s.maxMarks}</td>
                      <td className="px-4 py-3 text-slate-700">{pct(s.percentage)}</td>
                      <td className="px-4 py-3"><GradeBadge grade={s.grade} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50">
                  <tr>
                    <td className="px-4 py-3 font-semibold text-slate-900">Total</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{reportCard.totalObtained} / {reportCard.totalMax}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{pct(reportCard.percentage)}</td>
                    <td className="px-4 py-3"><GradeBadge grade={reportCard.grade} /></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Class average</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{reportCard.classAverage != null ? pct(reportCard.classAverage) : '—'}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Attendance</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{reportCard.attendancePercentage != null ? pct(reportCard.attendancePercentage) : '—'}</p>
              </div>
            </div>
            {reportCard.teacherRemarks && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Teacher remarks</p>
                <p className="mt-2 text-sm text-slate-700">{reportCard.teacherRemarks}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function SummaryBox({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-2 text-lg font-bold text-slate-900">{value || '—'}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
