import { useEffect, useMemo, useState } from 'react';
import {
  Users, GraduationCap, CalendarCheck, BookOpen, TrendingUp, AlertTriangle,
  Clock, ClipboardList, Activity,
} from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, CardHeader, CardBody, PageHeader, StatCard, LoadingState, ErrorState, Badge, EmptyState } from '../components/ui.jsx';
import { formatDate, pct } from '../lib/utils.js';

const CHART_COLORS = {
  navy: '#0b1f4d',
  blue: '#3b82f6',
  sky: '#7dd3fc',
  green: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  slate: '#94a3b8',
};

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-800">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} style={{ color: p.color }} className="flex items-center gap-2">
          <span>{p.name}:</span>
          <span className="font-semibold text-slate-900">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { user, isAdmin, isTeacher, isStudent, isParent } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const stats = data?.stats || {};
  const charts = data?.charts || {};
  const recent = data?.recent || {};
  const alerts = data?.alerts || [];

  const statCards = useMemo(() => {
    const cards = [];
    if (isAdmin || isTeacher) {
      cards.push({
        label: 'Total Students',
        value: stats.students ?? '—',
        icon: Users,
        tone: 'navy',
        subtext: isTeacher ? 'In your classes' : 'Active enrollments',
      });
    }
    if (isAdmin) {
      cards.push({
        label: 'Teachers',
        value: stats.teachers ?? '—',
        icon: GraduationCap,
        tone: 'blue',
        subtext: 'Active faculty members',
      });
    }
    cards.push({
      label: "Today's Attendance",
      value: stats.todayAttendance?.percentage != null ? pct(stats.todayAttendance.percentage) : '—',
      icon: CalendarCheck,
      tone: 'green',
      subtext: stats.todayAttendance
        ? `${stats.todayAttendance.present ?? 0} present / ${stats.todayAttendance.total ?? 0} total`
        : 'No attendance recorded',
    });
    cards.push({
      label: 'Homework',
      value: stats.homework?.pending ?? '—',
      icon: BookOpen,
      tone: 'amber',
      subtext: stats.homework
        ? `${stats.homework.submitted ?? 0} submitted, ${stats.homework.overdue ?? 0} overdue`
        : 'Pending assignments',
    });
    cards.push({
      label: 'Average Performance',
      value: stats.averagePerformance != null ? pct(stats.averagePerformance) : '—',
      icon: TrendingUp,
      tone: 'blue',
      subtext: 'Across published exams',
    });
    if (isStudent || isParent) {
      cards.push({
        label: 'Attendance Rate',
        value: stats.averageAttendance != null ? pct(stats.averageAttendance) : '—',
        icon: Activity,
        tone: 'green',
        subtext: 'Overall attendance',
      });
    }
    return cards.slice(0, 4);
  }, [stats, isAdmin, isTeacher, isStudent, isParent]);

  const attendanceTrend = (charts.attendanceTrend || []).map((d) => ({
    ...d,
    label: d.date ? formatDate(d.date).replace(/ \d{4}/, '') : d.label,
  }));
  const subjectPerf = charts.performanceBySubject || [];
  const classPerf = charts.classPerformance || [];

  return (
    <div>
      <PageHeader
        title={`Good ${getGreeting()}, ${user?.fullName?.split(' ')[0] || 'there'}`}
        description={isParent
          ? "Here's an overview for your child."
          : isStudent
            ? "Here's your personal overview."
            : "Here's an overview of what's happening across your school."}
      />

      {loading ? (
        <LoadingState message="Loading dashboard..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="space-y-6">
          {/* Stat cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {statCards.map((card) => (
              <StatCard key={card.label} {...card} />
            ))}
          </div>

          {/* Charts row */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Attendance Trend</h2>
                    <p className="mt-0.5 text-sm text-slate-500">Daily presence overview</p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">Recent</span>
                </div>
              </CardHeader>
              <CardBody className="h-80">
                {attendanceTrend.length === 0 ? (
                  <EmptyState title="No attendance trend yet" message="Attendance chart will appear once attendance is recorded." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={attendanceTrend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="presentGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={CHART_COLORS.blue} stopOpacity={0.25} />
                          <stop offset="95%" stopColor={CHART_COLORS.blue} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Area type="monotone" dataKey="present" name="Present" stroke={CHART_COLORS.blue} fill="url(#presentGrad)" strokeWidth={2.5} />
                      <Area type="monotone" dataKey="absent" name="Absent" stroke={CHART_COLORS.rose} fill="transparent" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>
                <h2 className="text-base font-semibold text-slate-900">Subject Performance</h2>
                <p className="mt-0.5 text-sm text-slate-500">Average scores by subject</p>
              </CardHeader>
              <CardBody className="h-80">
                {subjectPerf.length === 0 ? (
                  <EmptyState title="No performance data" message="Subject averages will appear once marks are recorded." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectPerf} layout="vertical" margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="subject" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} width={80} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="average" name="Average %" fill={CHART_COLORS.navy} radius={[0, 6, 6, 0]} barSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            {/* Class performance */}
            <Card className="xl:col-span-2">
              <CardHeader>
                <h2 className="text-base font-semibold text-slate-900">
                  {isParent ? 'Child Performance' : isStudent ? 'Your Performance' : 'Class Performance'}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {isParent
                    ? 'Average scores for your child'
                    : isStudent
                      ? 'Your average scores'
                      : 'Average performance across classes'}
                </p>
              </CardHeader>
              <CardBody className="h-72">
                {classPerf.length === 0 ? (
                  <EmptyState title="No class performance data" message="Class comparisons will appear when marks are available." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={classPerf} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="className" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="average" name="Average %" fill={CHART_COLORS.blue} radius={[6, 6, 0, 0]} barSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>

            {/* Alerts */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <h2 className="text-base font-semibold text-slate-900">Alerts</h2>
                </div>
                <p className="mt-0.5 text-sm text-slate-500">Items that need attention</p>
              </CardHeader>
              <CardBody className="space-y-3">
                {alerts.length === 0 ? (
                  <div className="py-8 text-center">
                    <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-slate-900">All clear</p>
                    <p className="mt-1 text-xs text-slate-500">No alerts at the moment.</p>
                  </div>
                ) : (
                  alerts.slice(0, 6).map((alert, idx) => (
                    <div key={alert.id || idx} className="flex gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                      <div className={`mt-0.5 h-2 w-2 flex-shrink-0 rounded-full ${alert.type === 'danger' ? 'bg-rose-500' : alert.type === 'warning' ? 'bg-amber-500' : 'bg-blue-500'}`} />
                      <p className="text-sm text-slate-700">{alert.message}</p>
                    </div>
                  ))
                )}
              </CardBody>
            </Card>
          </div>

          {/* Recent activity */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
            <RecentList
              title="Recent Homework"
              icon={BookOpen}
              items={recent.homework || []}
              empty="No recent homework."
              render={(item) => ({
                title: item.title,
                meta: `${item.subject || 'Subject'} • Due ${formatDate(item.dueDate)}`,
                badge: item.statusForViewer || item.status || 'pending',
              })}
            />
            <RecentList
              title="Recent Observations"
              icon={ClipboardList}
              items={recent.observations || []}
              empty="No recent observations."
              render={(item) => ({
                title: item.studentName || 'Student observation',
                meta: `${item.subject || 'General'} • ${formatDate(item.observationDate)}`,
                badge: item.rating ? `Rating ${item.rating}/5` : null,
              })}
            />
            <RecentList
              title="Recent Attendance"
              icon={Clock}
              items={recent.attendance || []}
              empty="No recent attendance records."
              render={(item) => ({
                title: item.studentName || item.className || 'Attendance record',
                meta: `${formatDate(item.date)}${item.className ? ` • ${item.className}` : ''}`,
                badge: item.status || null,
                badgeTone: item.status === 'present' ? 'green' : item.status === 'absent' ? 'rose' : item.status === 'late' ? 'amber' : 'blue',
              })}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function RecentList({ title, icon: Icon, items, empty, render }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-[#0b1f4d]" />
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        </div>
      </CardHeader>
      <CardBody className="space-y-3">
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">{empty}</p>
        ) : (
          items.slice(0, 5).map((item, idx) => {
            const r = render(item);
            return (
              <div key={item.id || idx} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{r.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{r.meta}</p>
                </div>
                {r.badge && <Badge tone={r.badgeTone || 'slate'} className="flex-shrink-0 capitalize">{r.badge}</Badge>}
              </div>
            );
          })
        )}
      </CardBody>
    </Card>
  );
}

function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
