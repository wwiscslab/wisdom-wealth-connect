import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Eye, RotateCcw, Users, Phone, Mail, MapPin } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import DataTable from '../components/DataTable.jsx';
import {
  PageHeader, Button, Modal, ConfirmDialog, FormField, Input, Select, Badge,
  Card, CardBody, Tabs, LoadingState, ErrorState, EmptyState, StatusBadge, GradeBadge, AttendancePill,
} from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { formatDate, pct } from '../lib/utils.js';

const emptyForm = {
  admissionNo: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  classId: '',
  dateOfBirth: '',
  gender: '',
  address: '',
  rollNo: '',
  password: '',
};

export default function StudentsPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState({ classes: [] });

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState('create');
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);

  const [viewOpen, setViewOpen] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [profileTab, setProfileTab] = useState('overview');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({ parentId: '', relation: 'Father' });
  const [linkSaving, setLinkSaving] = useState(false);
  const [parentOptions, setParentOptions] = useState([]);

  const loadMeta = async () => {
    try {
      const data = await api.get('/meta');
      setMeta({ classes: asList(data?.classes) });
    } catch {
      // non-blocking
    }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (classId) params.set('classId', classId);
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      const data = await api.get(`/students?${params.toString()}`);
      setRows(asList(data?.items || data));
      setTotal(data?.total ?? asList(data?.items || data).length);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { load(); }, [page, classId]); // eslint-disable-line

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      load();
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-line
  }, [search]);

  const openCreate = () => {
    setFormMode('create');
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (row) => {
    setFormMode('edit');
    setEditingId(row.id);
    setForm({
      admissionNo: row.admissionNo || '',
      firstName: row.firstName || '',
      lastName: row.lastName || '',
      email: row.email || '',
      phone: row.phone || '',
      classId: row.classId || '',
      dateOfBirth: row.dateOfBirth ? String(row.dateOfBirth).slice(0, 10) : '',
      gender: row.gender || '',
      address: row.address || '',
      rollNo: row.rollNo || '',
    });
    setFormOpen(true);
  };

  const openView = async (row) => {
    setViewOpen(true);
    setViewLoading(true);
    setProfile(null);
    setProfileTab('overview');
    try {
      const [data, parentData] = await Promise.all([
        api.get(`/students/${row.id}`),
        isAdmin ? api.get('/parents?page=1&pageSize=200').catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      ]);
      setProfile(data);
      setParentOptions(asList(parentData?.items));
    } catch (err) {
      toast.error(err.message, 'Could not load student');
      setViewOpen(false);
    } finally {
      setViewLoading(false);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    // The API requires these three fields. Validate here so the user sees a
    // clear message instead of a generic "Invalid student payload" error.
    if (!form.admissionNo.trim()) { toast.error('Admission No is required.'); return; }
    if (!form.firstName.trim()) { toast.error('First name is required.'); return; }
    if (!form.lastName.trim()) { toast.error('Last name is required.'); return; }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      toast.error('Enter a valid email address.'); return;
    }
    if (form.password && form.password.trim().length < 6) {
      toast.error('Password must be at least 6 characters.'); return;
    }
    setSaving(true);
    try {
      // Optional fields arrive as empty strings from the form; the API expects
      // either a valid value or no value at all.
      const payload = {};
      for (const [key, value] of Object.entries(form)) {
        if (typeof value === 'string') {
          const trimmed = value.trim();
          if (trimmed) payload[key] = trimmed;
        } else if (value !== null && value !== undefined) {
          payload[key] = value;
        }
      }
      if (formMode === 'create') {
        await api.post('/students', payload);
        toast.success('Student created successfully.');
      } else {
        await api.patch(`/students/${editingId}`, payload);
        toast.success('Student updated successfully.');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const reactivate = async (row) => {
    try {
      await api.patch(`/students/${row.id}`, { active: true });
      toast.success('Student reactivated.');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await api.delete(`/students/${deleteTarget.id}`);
      if (result?.deleted) toast.success('Student deleted permanently.');
      else toast.success('Student marked inactive. Delete again to remove permanently.');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const saveLink = async (e) => {
    e.preventDefault();
    const studentId = profile?.student?.id || profile?.student?._id;
    if (!studentId || !linkForm.parentId) return;
    setLinkSaving(true);
    try {
      await api.post(`/students/${studentId}/link-parent`, linkForm);
      setLinkOpen(false);
      toast.success('Parent linked.');
      setProfile(await api.get(`/students/${studentId}`));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLinkSaving(false);
    }
  };

  const columns = useMemo(() => [
    {
      header: 'Student',
      key: 'fullName',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.fullName || `${row.firstName || ''} ${row.lastName || ''}`.trim() || '—'}</p>
          <p className="text-xs text-slate-500">{row.admissionNo || 'No admission no.'}</p>
        </div>
      ),
    },
    { header: 'Class', key: 'className', render: (row) => row.className || '—' },
    { header: 'Email', key: 'email', render: (row) => row.email || '—' },
    { header: 'Phone', key: 'phone', render: (row) => row.phone || '—' },
    {
      header: 'Status',
      key: 'active',
      render: (row) => <StatusBadge status={row.active === false ? 'inactive' : 'active'} />,
      sortable: false,
    },
    {
      header: 'Actions',
      key: 'actions',
      sortable: false,
      render: (row) => (
        <div className="flex items-center gap-2">
          <button onClick={() => openView(row)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="View profile">
            <Eye className="h-4 w-4" />
          </button>
          {isAdmin && (
            <>
              <button onClick={() => openEdit(row)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700" title="Edit">
                <Pencil className="h-4 w-4" />
              </button>
              {row.active === false && (
                <button onClick={() => reactivate(row)} className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700" title="Reactivate">
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button onClick={() => setDeleteTarget(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700" title="Delete">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ], [isAdmin]); // eslint-disable-line

  const student = profile?.student || {};
  const parents = asList(profile?.parents);
  const academics = asList(profile?.academic);
  const attendanceSummary = profile?.attendanceSummary;
  const homework = asList(profile?.homework);
  const observations = asList(profile?.observations);
  const bus = profile?.bus;

  return (
    <div>
      <PageHeader
        title="Students"
        description="Manage student records, profiles, and academic context."
        action={isAdmin ? <Button icon={Plus} onClick={openCreate}>Add student</Button> : null}
      />

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name, admission no, email..."
        filters={
          <select
            value={classId}
            onChange={(e) => { setClassId(e.target.value); setPage(1); }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="">All classes</option>
            {meta.classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        }
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        emptyTitle="No students found"
        emptyMessage="Students will appear here once they are added to the system."
      />

      {/* Create/Edit modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formMode === 'create' ? 'Add student' : 'Edit student'}
        description="Enter the student details. Fields marked * are required by your workflow."
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button onClick={save} loading={saving}>{formMode === 'create' ? 'Create student' : 'Save changes'}</Button>
          </>
        }
      >
        <form id="student-form" onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Admission No" required>
            <Input required value={form.admissionNo} onChange={(e) => setForm({ ...form, admissionNo: e.target.value })} placeholder="e.g. ICSE-2026-001" />
          </FormField>
          <FormField label="Class">
            <Select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
              <option value="">Select class</option>
              {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </FormField>
          <FormField label="First name" required>
            <Input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
          </FormField>
          <FormField label="Last name" required>
            <Input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </FormField>
          <FormField label="Email">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </FormField>
          {formMode === 'create' && (
            <FormField label="Login password" hint="Required only if you enter an email. Leave blank to use student123.">
              <Input type="password" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </FormField>
          )}
          <FormField label="Phone">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </FormField>
          <FormField label="Date of birth">
            <Input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
          </FormField>
          <FormField label="Gender">
            <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">Select</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
            </Select>
          </FormField>
          <FormField label="Roll No">
            <Input value={form.rollNo} onChange={(e) => setForm({ ...form, rollNo: e.target.value })} />
          </FormField>
          <FormField label="Address" className="sm:col-span-2">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Residential address" />
          </FormField>
          {/* hidden submit so enter works; actual buttons are in footer */}
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      {/* View profile modal */}
      <Modal
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        title={student.fullName || 'Student profile'}
        description={student.admissionNo ? `${student.admissionNo}${student.className ? ` • ${student.className}` : ''}` : student.className || ''}
        wide
      >
        {viewLoading ? (
          <LoadingState message="Loading profile..." />
        ) : !profile ? (
          <EmptyState title="Profile unavailable" message="Could not load this student profile." />
        ) : (
          <div>
            <Tabs
              tabs={[
                { value: 'overview', label: 'Overview' },
                { value: 'academics', label: 'Academics', count: academics.length },
                { value: 'attendance', label: 'Attendance' },
                { value: 'homework', label: 'Homework', count: homework.length },
                { value: 'observations', label: 'Observations', count: observations.length },
                { value: 'bus', label: 'Transport' },
              ]}
              value={profileTab}
              onChange={setProfileTab}
            />
            <div className="pt-5">
              {profileTab === 'overview' && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <Card>
                    <CardBody className="space-y-4">
                      <h3 className="text-sm font-semibold text-slate-900">Student details</h3>
                      <InfoRow icon={Users} label="Name" value={student.fullName} />
                      <InfoRow icon={Mail} label="Email" value={student.email} />
                      <InfoRow icon={Phone} label="Phone" value={student.phone} />
                      <InfoRow icon={MapPin} label="Address" value={student.address} />
                      <div className="grid grid-cols-2 gap-4 pt-2 text-sm">
                        <div><p className="text-slate-500">Date of birth</p><p className="font-medium text-slate-900">{formatDate(student.dateOfBirth)}</p></div>
                        <div><p className="text-slate-500">Gender</p><p className="font-medium text-slate-900">{student.gender || '—'}</p></div>
                        <div><p className="text-slate-500">Class</p><p className="font-medium text-slate-900">{student.className || '—'}</p></div>
                        <div><p className="text-slate-500">Status</p><StatusBadge status={student.active === false ? 'inactive' : 'active'} /></div>
                      </div>
                    </CardBody>
                  </Card>
                  <Card>
                    <CardBody>
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold text-slate-900">Parents / Guardians</h3>
                        {isAdmin && (
                          <Button
                            variant="secondary"
                            icon={Plus}
                            onClick={() => { setLinkForm({ parentId: '', relation: 'Father' }); setLinkOpen(true); }}
                          >
                            Link parent
                          </Button>
                        )}
                      </div>
                      <div className="mt-4 space-y-3">
                        {parents.length === 0 ? (
                          <p className="text-sm text-slate-500">No linked parents.</p>
                        ) : parents.map((p) => (
                          <div key={p.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-sm font-medium text-slate-900">{p.fullName}</p>
                              <Badge tone="blue">{p.relation || 'Guardian'}</Badge>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">{p.email || 'No email'}{p.phone ? ` • ${p.phone}` : ''}</p>
                          </div>
                        ))}
                      </div>
                    </CardBody>
                  </Card>
                </div>
              )}

              {profileTab === 'academics' && (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Exam</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Subject</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Marks</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">%</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {academics.length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No academic records.</td></tr>
                      ) : academics.map((a, i) => (
                        <tr key={i}>
                          <td className="px-4 py-3">{a.examName || '—'}</td>
                          <td className="px-4 py-3">{a.subject || '—'}</td>
                          <td className="px-4 py-3">{a.marksObtained ?? '—'} / {a.maxMarks ?? '—'}</td>
                          <td className="px-4 py-3">{a.percentage != null ? pct(a.percentage) : '—'}</td>
                          <td className="px-4 py-3"><GradeBadge grade={a.grade} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {profileTab === 'attendance' && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <SummaryTile label="Attendance" value={attendanceSummary?.percentage != null ? pct(attendanceSummary.percentage) : '—'} />
                  <SummaryTile label="Present" value={attendanceSummary?.present ?? '—'} />
                  <SummaryTile label="Absent" value={attendanceSummary?.absent ?? '—'} />
                  <SummaryTile label="Total Days" value={attendanceSummary?.total ?? '—'} />
                </div>
              )}

              {profileTab === 'homework' && (
                <div className="space-y-3">
                  {homework.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No homework records.</p> : homework.map((h, i) => (
                    <div key={h.id || i} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 p-4">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{h.title}</p>
                        <p className="text-xs text-slate-500">{h.subject || 'Subject'} • Due {formatDate(h.dueDate)}</p>
                      </div>
                      <StatusBadge status={h.statusForViewer || h.status || 'pending'} />
                    </div>
                  ))}
                </div>
              )}

              {profileTab === 'observations' && (
                <div className="space-y-3">
                  {observations.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No observations.</p> : observations.map((o, i) => (
                    <div key={o.id || i} className="rounded-xl border border-slate-100 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{o.subject || 'General observation'}</p>
                          <p className="text-xs text-slate-500">{formatDate(o.observationDate)} {o.teacherName ? `• ${o.teacherName}` : ''}</p>
                        </div>
                        {o.rating && <Badge tone="blue">Rating {o.rating}/5</Badge>}
                      </div>
                      {o.notes && <p className="mt-2 text-sm text-slate-600">{o.notes}</p>}
                    </div>
                  ))}
                </div>
              )}

              {profileTab === 'bus' && (
                <div>
                  {!bus ? <p className="py-8 text-center text-sm text-slate-500">No transport allocation.</p> : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <SummaryTile label="Bus" value={bus.busNo || '—'} />
                      <SummaryTile label="Route" value={bus.routeName || '—'} />
                      <SummaryTile label="Pickup Stop" value={bus.pickupStop || '—'} />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title="Link parent"
        description="Connect an existing parent account to this student."
        footer={<><Button variant="secondary" onClick={() => setLinkOpen(false)}>Cancel</Button><Button onClick={saveLink} loading={linkSaving}>Link parent</Button></>}
      >
        <form onSubmit={saveLink} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Parent" required className="sm:col-span-2">
            <Select required value={linkForm.parentId} onChange={(e) => setLinkForm({ ...linkForm, parentId: e.target.value })}>
              <option value="">Select parent</option>
              {parentOptions.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.email})</option>)}
            </Select>
          </FormField>
          <FormField label="Relation" required>
            <Select value={linkForm.relation} onChange={(e) => setLinkForm({ ...linkForm, relation: e.target.value })}>
              <option value="Father">Father</option>
              <option value="Mother">Mother</option>
              <option value="Guardian">Guardian</option>
              <option value="Other">Other</option>
            </Select>
          </FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget?.active === false ? 'Delete student permanently' : 'Mark student inactive'}
        message={deleteTarget?.active === false
          ? `Permanently delete ${deleteTarget?.fullName || 'this student'}? Their records and login will be removed and cannot be restored.`
          : `Mark ${deleteTarget?.fullName || 'this student'} as inactive? Delete again to remove them permanently.`}
        confirmLabel={deleteTarget?.active === false ? 'Delete permanently' : 'Mark inactive'}
        loading={deleting}
      />
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-medium text-slate-900 break-words">{value || '—'}</p>
      </div>
    </div>
  );
}

function SummaryTile({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
    </div>
  );
}
