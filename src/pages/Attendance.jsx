import { useEffect, useMemo, useState } from 'react';
import { Save, CalendarCheck } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Button, Card, CardBody, CardHeader, FormField, Select, Input, LoadingState, ErrorState, EmptyState, AttendancePill, Badge } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { todayISO, formatDate, pct, monthISO } from '../lib/utils.js';

const STATUS_OPTIONS = ['present', 'absent', 'late', 'leave'];

export default function AttendancePage() {
  const { isAdmin, isTeacher, isStudent, isParent, user } = useAuth();
  const toast = useToast();
  const canMark = isAdmin || isTeacher;

  const [meta, setMeta] = useState({ classes: [] });
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [month, setMonth] = useState(monthISO());
  const [records, setRecords] = useState([]); // for bulk marking
  const [saving, setSaving] = useState(false);

  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [studentId, setStudentId] = useState(isStudent ? (user?.studentId || '') : '');
  const [studentOptions, setStudentOptions] = useState([]);

  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const m = await api.get('/meta');
        setMeta(m || {});
        setClasses(asList(m?.classes));
      } catch { /* ignore */ }
    })();
  }, []);

  // Load students for selectors (role-scoped)
  useEffect(() => {
    (async () => {
      try {
        const params = new URLSearchParams();
        params.set('page', '1');
        params.set('pageSize', '200');
        if (classId) params.set('classId', classId);
        const data = await api.get(`/students?${params.toString()}`);
        const list = asList(data?.items || data);
        setStudentOptions(list);
        if (canMark) {
          setStudents(list);
          setRecords((prev) => {
            const prevMap = new Map(prev.map((r) => [r.studentId, r]));
            return list.map((s) => ({
              studentId: s.id,
              name: s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim(),
              status: prevMap.get(s.id)?.status || 'present',
              remarks: prevMap.get(s.id)?.remarks || '',
            }));
          });
        }
      } catch {
        if (canMark) { setStudents([]); setRecords([]); }
      }
    })();
  }, [classId, canMark]);

  // for student default
  useEffect(() => {
    if (isStudent && user?.studentId) setStudentId(user.studentId);
  }, [isStudent, user]);

  const loadHistory = async () => {
    setHistoryLoading(true); setHistoryError('');
    try {
      const params = new URLSearchParams();
      if (classId) params.set('classId', classId);
      if (date) params.set('date', date);
      if (studentId) params.set('studentId', studentId);
      params.set('page', '1');
      params.set('pageSize', '100');
      const data = await api.get(`/attendance?${params.toString()}`);
      setHistory(asList(data?.items || data));
    } catch (err) { setHistoryError(err.message); }
    finally { setHistoryLoading(false); }
  };

  const loadSummary = async () => {
    setSummaryLoading(true);
    try {
      const params = new URLSearchParams();
      if (studentId) params.set('studentId', studentId);
      if (classId) params.set('classId', classId);
      if (month) {
        const [y, m] = month.split('-');
        if (y) params.set('year', y);
        if (m) params.set('month', m);
      }
      const data = await api.get(`/attendance/summary?${params.toString()}`);
      setSummary(data || null);
    } catch {
      setSummary(null);
    } finally { setSummaryLoading(false); }
  };

  useEffect(() => { loadHistory(); }, [classId, date, studentId]); // eslint-disable-line
  useEffect(() => { loadSummary(); }, [classId, month, studentId]); // eslint-disable-line

  const setStatus = (studentId, status) => {
    setRecords((prev) => prev.map((r) => r.studentId === studentId ? { ...r, status } : r));
  };
  const setRemark = (studentId, remarks) => {
    setRecords((prev) => prev.map((r) => r.studentId === studentId ? { ...r, remarks } : r));
  };
  const markAll = (status) => setRecords((prev) => prev.map((r) => ({ ...r, status })));

  const saveBulk = async () => {
    if (!classId) { toast.error('Select a class first.'); return; }
    if (!date) { toast.error('Select a date.'); return; }
    if (records.length === 0) { toast.error('No students to mark.'); return; }
    setSaving(true);
    try {
      await api.post('/attendance/bulk', {
        date,
        classId,
        records: records.map((r) => ({ studentId: r.studentId, status: r.status, remarks: r.remarks || undefined })),
      });
      toast.success('Attendance saved.');
      loadHistory();
      loadSummary();
    } catch (err) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const summaryCards = [
    { label: 'Present', value: summary?.present ?? '—', tone: 'text-emerald-700', bg: 'bg-emerald-50' },
    { label: 'Absent', value: summary?.absent ?? '—', tone: 'text-rose-700', bg: 'bg-rose-50' },
    { label: 'Late', value: summary?.late ?? '—', tone: 'text-amber-700', bg: 'bg-amber-50' },
    { label: 'Leave', value: summary?.leave ?? '—', tone: 'text-blue-700', bg: 'bg-blue-50' },
    { label: 'Attendance %', value: summary?.percentage != null ? pct(summary.percentage) : '—', tone: 'text-[#0b1f4d]', bg: 'bg-slate-100' },
  ];

  return (
    <div>
      <PageHeader
        title="Attendance"
        description="Track daily attendance and review monthly summaries."
      />

      <Card className="mb-6">
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FormField label="Class">
              <Select value={classId} onChange={(e) => { setClassId(e.target.value); if (!isStudent) setStudentId(''); }}>
                <option value="">{canMark ? 'Select class' : 'All classes'}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField label="Month (summary)">
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </FormField>
            {!isStudent && (
              <FormField label="Student">
                <Select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                  <option value="">All students</option>
                  {studentOptions.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()}</option>)}
                </Select>
              </FormField>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Summary */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        {summaryCards.map((c) => (
          <div key={c.label} className={`rounded-2xl border border-slate-200/80 p-4 ${c.bg}`}>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{c.label}</p>
            <p className={`mt-2 text-2xl font-bold ${c.tone}`}>{summaryLoading ? '…' : c.value}</p>
          </div>
        ))}
      </div>

      <div className={`grid grid-cols-1 gap-6 ${canMark ? 'xl:grid-cols-2' : ''}`}>
        {canMark && (
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Mark attendance</h2>
                  <p className="mt-0.5 text-sm text-slate-500">Bulk mark attendance for the selected class and date.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {STATUS_OPTIONS.map((s) => (
                    <button key={s} type="button" onClick={() => markAll(s)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium capitalize text-slate-600 hover:bg-slate-50">
                      All {s}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardBody>
              {!classId ? (
                <EmptyState icon={CalendarCheck} title="Select a class" message="Choose a class to load students for attendance marking." />
              ) : records.length === 0 ? (
                <EmptyState title="No students found" message="There are no students in the selected class." />
              ) : (
                <div className="space-y-3">
                  <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr>
                          <th className="px-4 py-3 text-left font-semibold text-slate-600">Student</th>
                          <th className="px-4 py-3 text-left font-semibold text-slate-600">Status</th>
                          <th className="px-4 py-3 text-left font-semibold text-slate-600">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {records.map((r) => (
                          <tr key={r.studentId}>
                            <td className="px-4 py-3 font-medium text-slate-900">{r.name || '—'}</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1.5">
                                {STATUS_OPTIONS.map((s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => setStatus(r.studentId, s)}
                                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                                      r.status === s
                                        ? s === 'present' ? 'bg-emerald-600 text-white'
                                        : s === 'absent' ? 'bg-rose-600 text-white'
                                        : s === 'late' ? 'bg-amber-500 text-white'
                                        : 'bg-blue-600 text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                  >
                                    {s}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <input
                                value={r.remarks}
                                onChange={(e) => setRemark(r.studentId, e.target.value)}
                                placeholder="Optional"
                                className="w-full min-w-[140px] rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={saveBulk} loading={saving} icon={Save}>Save attendance</Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        )}

        <Card className={!canMark ? 'xl:col-span-2' : ''}>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Attendance history</h2>
                <p className="mt-0.5 text-sm text-slate-500">Records for the selected filters.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={loadHistory}>Refresh</Button>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            {historyLoading ? <LoadingState /> : historyError ? <ErrorState message={historyError} onRetry={loadHistory} /> : history.length === 0 ? (
              <EmptyState title="No attendance records" message="Attendance entries will appear here." />
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Date</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Student</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Class</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Status</th>
                    <th className="px-5 py-3 text-left font-semibold text-slate-600">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {history.map((r, idx) => (
                    <tr key={r.id || idx} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 text-slate-700">{formatDate(r.date)}</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{r.studentName || '—'}</td>
                      <td className="px-5 py-3 text-slate-600">{r.className || '—'}</td>
                      <td className="px-5 py-3"><AttendancePill status={r.status} /></td>
                      <td className="px-5 py-3 text-slate-500">{r.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      {/* Monthly breakdown */}
      {summary?.monthly && asList(summary.monthly).length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <h2 className="text-base font-semibold text-slate-900">Monthly breakdown</h2>
            <p className="mt-0.5 text-sm text-slate-500">Attendance percentage by month.</p>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold text-slate-600">Month</th>
                  <th className="px-5 py-3 text-left font-semibold text-slate-600">Present</th>
                  <th className="px-5 py-3 text-left font-semibold text-slate-600">Total</th>
                  <th className="px-5 py-3 text-left font-semibold text-slate-600">Percentage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {asList(summary.monthly).map((m) => (
                  <tr key={m.month}>
                    <td className="px-5 py-3 font-medium text-slate-900">{m.month}</td>
                    <td className="px-5 py-3 text-slate-700">{m.present}</td>
                    <td className="px-5 py-3 text-slate-700">{m.total}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <span className="w-14 font-medium text-slate-900">{pct(m.percentage)}</span>
                        <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Number(m.percentage) || 0)}%` }} />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
