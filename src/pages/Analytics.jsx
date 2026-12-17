import { useEffect, useState } from 'react';
import { BarChart3, TrendingUp, AlertTriangle, Award } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';
import api from '../lib/api.js';
import { PageHeader, Card, CardBody, CardHeader, FormField, Select, LoadingState, ErrorState, EmptyState, Badge, GradeBadge } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { pct } from '../lib/utils.js';

const COLORS = ['#0b1f4d', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-800">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} style={{ color: p.color || p.fill }}>{p.name}: <span className="font-semibold text-slate-900">{p.value}</span></p>
      ))}
    </div>
  );
}

export default function AnalyticsPage() {
  const [meta, setMeta] = useState({ classes: [], exams: [] });
  const [filters, setFilters] = useState({ classId: '', examId: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => { try { setMeta(await api.get('/meta')); } catch { /* ignore */ } })();
  }, []);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.examId) params.set('examId', filters.examId);
      const res = await api.get(`/analytics/performance?${params.toString()}`);
      setData(res || {});
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [filters.classId, filters.examId]); // eslint-disable-line

  const toppers = asList(data?.toppers);
  const needsImprovement = asList(data?.needsImprovement);
  const subjectAverages = asList(data?.subjectAverages);
  const classComparison = asList(data?.classComparison);
  const distribution = asList(data?.distribution);

  return (
    <div>
      <PageHeader title="Performance Analytics" description="Analyze class and subject performance to identify strengths and gaps." />

      <Card className="mb-6">
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
            <FormField label="Class">
              <Select value={filters.classId} onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value }))}>
                <option value="">All classes</option>
                {asList(meta?.classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Exam">
              <Select value={filters.examId} onChange={(e) => setFilters((f) => ({ ...f, examId: e.target.value }))}>
                <option value="">All exams</option>
                {asList(meta?.exams).map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
              </Select>
            </FormField>
          </div>
        </CardBody>
      </Card>

      {loading ? <LoadingState message="Loading analytics..." /> : error ? <ErrorState message={error} onRetry={load} /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-[#0b1f4d]" /><h2 className="text-base font-semibold text-slate-900">Subject averages</h2></div>
                <p className="mt-0.5 text-sm text-slate-500">Average performance by subject.</p>
              </CardHeader>
              <CardBody className="h-80">
                {subjectAverages.length === 0 ? <EmptyState title="No subject data" message="Subject averages will appear when marks are available." /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectAverages} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="subject" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="average" name="Average %" fill="#0b1f4d" radius={[6, 6, 0, 0]} barSize={34} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-blue-600" /><h2 className="text-base font-semibold text-slate-900">Class comparison</h2></div>
                <p className="mt-0.5 text-sm text-slate-500">Compare average scores across classes.</p>
              </CardHeader>
              <CardBody className="h-80">
                {classComparison.length === 0 ? <EmptyState title="No class comparison data" message="Class comparisons will appear when marks are available." /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={classComparison} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="className" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="average" name="Average %" fill="#3b82f6" radius={[6, 6, 0, 0]} barSize={34} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <h2 className="text-base font-semibold text-slate-900">Grade distribution</h2>
                <p className="mt-0.5 text-sm text-slate-500">How grades are distributed.</p>
              </CardHeader>
              <CardBody className="h-80">
                {distribution.length === 0 ? <EmptyState title="No distribution data" message="Grade distribution will appear when marks are available." /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={distribution} dataKey="count" nameKey="grade" cx="50%" cy="50%" innerRadius={60} outerRadius={95} paddingAngle={3} label={({ grade, count }) => `${grade}: ${count}`}>
                        {distribution.map((entry, index) => (
                          <Cell key={entry.grade || index} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2"><Award className="h-4 w-4 text-emerald-600" /><h2 className="text-base font-semibold text-slate-900">Toppers</h2></div>
                <p className="mt-0.5 text-sm text-slate-500">Top performing students.</p>
              </CardHeader>
              <CardBody className="space-y-3">
                {toppers.length === 0 ? <EmptyState title="No toppers data" message="Top performers will appear here." /> : toppers.map((t, i) => (
                  <div key={`topper-${t.studentId || 'na'}-${i}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">{i + 1}</span>
                      <div>
                        <p className="text-sm font-medium text-slate-900">{t.name}</p>
                        <p className="text-xs text-slate-500">{pct(t.percentage)}</p>
                      </div>
                    </div>
                    <GradeBadge grade={t.grade} />
                  </div>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-500" /><h2 className="text-base font-semibold text-slate-900">Needs improvement</h2></div>
                <p className="mt-0.5 text-sm text-slate-500">Students who may need support.</p>
              </CardHeader>
              <CardBody className="space-y-3">
                {needsImprovement.length === 0 ? <EmptyState title="No concerns flagged" message="Students needing support will appear here." /> : needsImprovement.map((t, i) => (
                  <div key={`improve-${t.studentId || 'na'}-${t.subject || 'all'}-${i}`} className="flex items-center justify-between gap-3 rounded-xl border border-amber-100 bg-amber-50/40 px-3 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{t.name}</p>
                      <p className="text-xs text-slate-500">{pct(t.percentage)}{t.subject ? ` • ${t.subject}` : ''}</p>
                    </div>
                    <GradeBadge grade={t.grade} />
                  </div>
                ))}
              </CardBody>
            </Card>
          </div>

          {subjectAverages.length > 0 && (
            <Card>
              <CardHeader>
                <h2 className="text-base font-semibold text-slate-900">Subject pass rates</h2>
                <p className="mt-0.5 text-sm text-slate-500">Average score and pass rate per subject.</p>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-5 py-3 text-left font-semibold text-slate-600">Subject</th>
                      <th className="px-5 py-3 text-left font-semibold text-slate-600">Average</th>
                      <th className="px-5 py-3 text-left font-semibold text-slate-600">Pass rate</th>
                      <th className="px-5 py-3 text-left font-semibold text-slate-600">Performance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {subjectAverages.map((s) => (
                      <tr key={s.subject}>
                        <td className="px-5 py-3 font-medium text-slate-900">{s.subject}</td>
                        <td className="px-5 py-3 text-slate-700">{pct(s.average)}</td>
                        <td className="px-5 py-3 text-slate-700">{s.passRate != null ? pct(s.passRate) : '—'}</td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${Number(s.average) >= 75 ? 'bg-emerald-500' : Number(s.average) >= 50 ? 'bg-blue-500' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, Number(s.average) || 0)}%` }} />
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
      )}
    </div>
  );
}
