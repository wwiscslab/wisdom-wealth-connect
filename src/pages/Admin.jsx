import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RotateCcw, Save } from 'lucide-react';
import api from '../lib/api.js';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Card, CardBody, CardHeader, Tabs, Button, Modal, FormField, Input, Select, ConfirmDialog, LoadingState, ErrorState, EmptyState, Badge } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { formatDate, formatDateTime } from '../lib/utils.js';

const TABS = [
  { value: 'users', label: 'Users' },
  { value: 'teachers', label: 'Teachers' },
  { value: 'parents', label: 'Parents' },
  { value: 'assignments', label: 'Teacher Assignments' },
  { value: 'parentTeachers', label: 'Parent–Teacher Links' },
  { value: 'classes', label: 'Classes' },
  { value: 'subjects', label: 'Subjects' },
  { value: 'exams', label: 'Exams' },
  { value: 'years', label: 'Academic Years' },
  { value: 'audit', label: 'Audit Logs' },
];

export default function AdminPage() {
  const toast = useToast();
  const [tab, setTab] = useState('users');

  return (
    <div>
      <PageHeader title="Admin Console" description="Manage users, school configuration, and audit logs." />
      <Card>
        <CardHeader className="pb-0">
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
        </CardHeader>
        <CardBody>
          {tab === 'users' && <UsersManager toast={toast} />}
          {tab === 'teachers' && <TeachersManager toast={toast} />}
          {tab === 'parents' && <ParentsManager toast={toast} />}
          {tab === 'assignments' && <AssignmentsManager toast={toast} />}
          {tab === 'parentTeachers' && <ParentTeachersManager toast={toast} />}
          {tab === 'classes' && <ClassesManager toast={toast} />}
          {tab === 'subjects' && <SubjectsManager toast={toast} />}
          {tab === 'exams' && <ExamsManager toast={toast} />}
          {tab === 'years' && <AcademicYearsManager toast={toast} />}
          {tab === 'audit' && <AuditLogs />}
        </CardBody>
      </Card>
    </div>
  );
}

function useResource(endpoint, { pageSize = 50 } = {}) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [extra, setExtra] = useState({});

  const load = async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      if (search.trim()) params.set('search', search.trim());
      Object.entries(extra).forEach(([k, v]) => { if (v) params.set(k, v); });
      const data = await api.get(`${endpoint}?${params.toString()}`);
      setItems(asList(data?.items || data));
      setTotal(data?.total ?? asList(data?.items || data).length);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [page, endpoint]); // eslint-disable-line
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(); }, 350); return () => clearTimeout(t); }, [search]); // eslint-disable-line
  useEffect(() => { setPage(1); load(); }, [JSON.stringify(extra)]); // eslint-disable-line

  return { items, total, loading, error, page, setPage, search, setSearch, extra, setExtra, reload: load, pageSize };
}

function SimpleTable({ columns, rows, loading, error, onRetry, empty }) {
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!rows.length) return <EmptyState title={empty || 'No records found'} />;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>{columns.map((c) => <th key={c.header} className="px-4 py-3 text-left font-semibold text-slate-600">{c.header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {rows.map((row, idx) => (
            <tr key={row.id || idx} className="hover:bg-slate-50/70">
              {columns.map((c) => <td key={c.header} className="px-4 py-3 text-slate-700 whitespace-nowrap">{c.render ? c.render(row) : row[c.key] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UsersManager({ toast }) {
  const r = useResource('/users');
  const [modal, setModal] = useState(false);
  const [mode, setMode] = useState('create');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ fullName: '', email: '', password: '', role: 'teacher', phone: '' });
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => { setMode('create'); setEditing(null); setForm({ fullName: '', email: '', password: '', role: 'teacher', phone: '' }); setModal(true); };
  const openEdit = (row) => { setMode('edit'); setEditing(row); setForm({ fullName: row.fullName || '', email: row.email || '', password: '', role: row.role || 'teacher', phone: row.phone || '' }); setModal(true); };

  const reactivate = async (row) => {
    try { await api.patch(`/users/${row.id}`, { active: true }); toast.success('User reactivated.'); r.reload(); }
    catch (err) { toast.error(err.message); }
  };

  const save = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const payload = { fullName: form.fullName, email: form.email, role: form.role, phone: form.phone || null };
      if (mode === 'create') { payload.password = form.password; await api.post('/users', payload); toast.success('User created.'); }
      else { if (form.password) payload.password = form.password; await api.patch(`/users/${editing.id}`, payload); toast.success('User updated.'); }
      setModal(false); r.reload();
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const doDelete = async () => {
    if (!del) return; setDeleting(true);
    try {
      const result = await api.delete(`/users/${del.id}`);
      if (result?.deleted) toast.success('User deleted permanently.');
      else toast.success('User marked inactive. Delete again to remove permanently.');
      setDel(null); r.reload();
    }
    catch (err) { toast.error(err.message); } finally { setDeleting(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 gap-3">
          <input value={r.search} onChange={(e) => r.setSearch(e.target.value)} placeholder="Search users..." className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20" />
          <select value={r.extra.role || ''} onChange={(e) => r.setExtra({ ...r.extra, role: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="">All roles</option>
            <option value="admin">Admin</option>
            <option value="teacher">Teacher</option>
            <option value="student">Student</option>
            <option value="parent">Parent</option>
          </select>
        </div>
        <Button icon={Plus} onClick={openCreate}>Add user</Button>
      </div>
      <SimpleTable
        loading={r.loading} error={r.error} onRetry={r.reload} rows={r.items} empty="No users found."
        columns={[
          { header: 'Name', render: (row) => <div><p className="font-medium text-slate-900">{row.fullName}</p><p className="text-xs text-slate-500">{row.email}</p></div> },
          { header: 'Role', render: (row) => <span className="capitalize">{row.role}</span> },
          { header: 'Phone', key: 'phone' },
          { header: 'Status', render: (row) => <Badge tone={row.active === false ? 'slate' : 'green'}>{row.active === false ? 'Inactive' : 'Active'}</Badge> },
          { header: 'Actions', render: (row) => (
            <div className="flex gap-1">
              <button onClick={() => openEdit(row)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700"><Pencil className="h-4 w-4" /></button>
              {row.active === false && (
                <button onClick={() => reactivate(row)} className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700" title="Reactivate"><RotateCcw className="h-4 w-4" /></button>
              )}
              <button onClick={() => setDel(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-4 w-4" /></button>
            </div>
          )},
        ]}
      />
      <Modal open={modal} onClose={() => setModal(false)} title={mode === 'create' ? 'Add user' : 'Edit user'} footer={<><Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button><Button onClick={save} loading={saving}>{mode === 'create' ? 'Create user' : 'Save changes'}</Button></>}>
        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Full name" required><Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></FormField>
          <FormField label="Email" required><Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormField>
          <FormField label="Role" required>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="admin">Admin</option><option value="teacher">Teacher</option><option value="student">Student</option><option value="parent">Parent</option>
            </Select>
          </FormField>
          <FormField label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></FormField>
          <FormField label={mode === 'create' ? 'Password' : 'New password (optional)'} required={mode === 'create'} className="sm:col-span-2">
            <Input type="password" required={mode === 'create'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={mode === 'edit' ? 'Leave blank to keep current password' : ''} />
          </FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>
      <ConfirmDialog
        open={!!del} onClose={() => setDel(null)} onConfirm={doDelete}
        title={del?.active === false ? 'Delete user permanently' : 'Mark user inactive'}
        message={del?.active === false
          ? `Permanently delete ${del?.fullName || 'this user'}? This cannot be undone.`
          : `Mark ${del?.fullName || 'this user'} as inactive? Delete again to remove permanently.`}
        confirmLabel={del?.active === false ? 'Delete permanently' : 'Mark inactive'}
        loading={deleting}
      />
    </div>
  );
}

function TeachersManager({ toast }) {
  return (
    <SimpleCrud
      title="Teacher" endpoint="/teachers" toast={toast}
      columns={[
        { header: 'Name', key: 'fullName' },
        { header: 'Email', key: 'email' },
        { header: 'Employee No', key: 'employeeNo' },
        { header: 'Qualification', key: 'qualification' },
        { header: 'Status', render: (r) => <Badge tone={r.active === false ? 'slate' : 'green'}>{r.active === false ? 'Inactive' : 'Active'}</Badge> },
      ]}
      emptyForm={{ fullName: '', email: '', password: '', phone: '', employeeNo: '', qualification: '', specialization: '', joiningDate: '' }}
      toPayload={(f) => {
        const p = { ...f };
        if (!p.password) delete p.password;
        if (!p.phone) p.phone = null;
        if (!p.qualification) p.qualification = null;
        if (!p.specialization) p.specialization = null;
        if (!p.joiningDate) p.joiningDate = null;
        return p;
      }}
      mapRowToForm={(r) => ({
        fullName: r.fullName || '', email: r.email || '', password: '', phone: r.phone || '',
        employeeNo: r.employeeNo || '', qualification: r.qualification || '',
        specialization: r.specialization || '', joiningDate: r.joiningDate ? String(r.joiningDate).slice(0, 10) : '',
      })}
      fields={(form, setForm, mode) => (
        <>
          <FormField label="Full name" required><Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></FormField>
          <FormField label="Email" required><Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormField>
          <FormField label="Employee no" required><Input required value={form.employeeNo} onChange={(e) => setForm({ ...form, employeeNo: e.target.value })} /></FormField>
          <FormField label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></FormField>
          <FormField label="Qualification"><Input value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} /></FormField>
          <FormField label="Specialization"><Input value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} /></FormField>
          <FormField label="Joining date"><Input type="date" value={form.joiningDate || ''} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} /></FormField>
          <FormField label={mode === 'create' ? 'Password' : 'New password (optional)'} hint={mode === 'create' ? 'Leave blank to use teacher123' : 'Leave blank to keep current password'}>
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </FormField>
        </>
      )}
    />
  );
}

function ParentsManager({ toast }) {
  return (
    <SimpleCrud
      title="Parent" endpoint="/parents" toast={toast}
      columns={[
        { header: 'Name', key: 'fullName' },
        { header: 'Email', key: 'email' },
        { header: 'Phone', key: 'phone' },
        { header: 'Occupation', key: 'occupation' },
        { header: 'Status', render: (r) => <Badge tone={r.active === false ? 'slate' : 'green'}>{r.active === false ? 'Inactive' : 'Active'}</Badge> },
      ]}
      emptyForm={{ fullName: '', email: '', password: '', phone: '', occupation: '', address: '' }}
      toPayload={(f) => {
        const p = { ...f };
        if (!p.password) delete p.password;
        if (!p.phone) p.phone = null;
        if (!p.occupation) p.occupation = null;
        if (!p.address) p.address = null;
        return p;
      }}
      mapRowToForm={(r) => ({
        fullName: r.fullName || '', email: r.email || '', password: '', phone: r.phone || '',
        occupation: r.occupation || '', address: r.address || '',
      })}
      fields={(form, setForm, mode) => (
        <>
          <FormField label="Full name" required><Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></FormField>
          <FormField label="Email" required><Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormField>
          <FormField label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></FormField>
          <FormField label="Occupation"><Input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} /></FormField>
          <FormField label="Address" className="sm:col-span-2"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></FormField>
          <FormField label={mode === 'create' ? 'Password' : 'New password (optional)'} hint={mode === 'create' ? 'Leave blank to use parent123' : 'Leave blank to keep current password'}>
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </FormField>
        </>
      )}
    />
  );
}

function AssignmentsManager({ toast }) {
  const [meta, setMeta] = useState({ teachers: [], classes: [], subjects: [], academicYears: [] });
  useEffect(() => {
    api.get('/meta')
      .then((d) => setMeta({
        teachers: d?.teachers || [], classes: d?.classes || [],
        subjects: d?.subjects || [], academicYears: d?.academicYears || [],
      }))
      .catch(() => {});
  }, []);
  const currentYearId = meta.academicYears.find((y) => y.isCurrent)?.id || '';

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        Assign each teacher to the classes and subjects they are allowed to teach. Teachers can only mark attendance,
        homework and marks for their assigned classes.
      </p>
      <SimpleCrud
        title="Assignment" endpoint="/assignments" toast={toast}
        columns={[
          { header: 'Teacher', key: 'teacherName' },
          { header: 'Class', key: 'className' },
          { header: 'Subject', key: 'subjectName' },
          { header: 'Year', key: 'academicYearName' },
        ]}
        emptyForm={{ teacherId: '', classId: '', subjectId: '', academicYearId: '' }}
        mapRowToForm={(r) => ({
          teacherId: r.teacherId || '', classId: r.classId || '',
          subjectId: r.subjectId || '', academicYearId: r.academicYearId || '',
        })}
        toPayload={(f) => ({ ...f, academicYearId: f.academicYearId || currentYearId })}
        fields={(form, setForm) => (
          <>
            <FormField label="Teacher" required>
              <Select required value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })}>
                <option value="">Select teacher</option>
                {meta.teachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
              </Select>
            </FormField>
            <FormField label="Class" required>
              <Select required value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
                <option value="">Select class</option>
                {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Subject" required>
              <Select required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
                <option value="">Select subject</option>
                {meta.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Academic year" required>
              <Select value={form.academicYearId} onChange={(e) => setForm({ ...form, academicYearId: e.target.value })}>
                <option value="">Current academic year (auto)</option>
                {meta.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}{y.isCurrent ? ' — current' : ''}</option>)}
              </Select>
            </FormField>
          </>
        )}
      />
    </div>
  );
}

function ParentTeachersManager({ toast }) {
  const [meta, setMeta] = useState({ parents: [], teachers: [] });
  useEffect(() => {
    api.get('/meta')
      .then((d) => setMeta({ parents: d?.parents || [], teachers: d?.teachers || [] }))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        Link a parent with the teacher responsible for their child. The link appears in the list below and can be removed anytime.
      </p>
      <SimpleCrud
        title="Parent-Teacher Link" endpoint="/parent-teachers" toast={toast}
        columns={[
          { header: 'Parent', key: 'parentName' },
          { header: 'Parent Email', key: 'parentEmail' },
          { header: 'Teacher', key: 'teacherName' },
          { header: 'Teacher Email', key: 'teacherEmail' },
        ]}
        emptyForm={{ parentId: '', teacherId: '' }}
        fields={(form, setForm) => (
          <>
            <FormField label="Parent" required className="sm:col-span-2">
              <Select required value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
                <option value="">Select parent</option>
                {meta.parents.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.email})</option>)}
              </Select>
            </FormField>
            <FormField label="Teacher" required className="sm:col-span-2">
              <Select required value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })}>
                <option value="">Select teacher</option>
                {meta.teachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
              </Select>
            </FormField>
          </>
        )}
      />
    </div>
  );
}

function ClassesManager({ toast }) {
  return (
    <SimpleCrud
      title="Class" endpoint="/classes" toast={toast}
      columns={[
        { header: 'Name', key: 'name' },
        { header: 'Grade', key: 'gradeLevel' },
        { header: 'Section', key: 'section' },
      ]}
      emptyForm={{ name: '', gradeLevel: '', section: '', academicYearId: '' }}
      toPayload={(f) => ({ ...f, gradeLevel: f.gradeLevel === '' ? null : Number(f.gradeLevel), academicYearId: f.academicYearId || undefined })}
      mapRowToForm={(r) => ({ name: r.name || '', gradeLevel: r.gradeLevel ?? '', section: r.section || '', academicYearId: r.academicYearId || '' })}
      fields={(form, setForm) => (
        <>
          <FormField label="Name" required><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Class IX A" /></FormField>
          <FormField label="Grade level"><Input type="number" min="1" value={form.gradeLevel} onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })} /></FormField>
          <FormField label="Section"><Input value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} placeholder="A" /></FormField>
          <FormField label="Academic Year ID"><Input value={form.academicYearId} onChange={(e) => setForm({ ...form, academicYearId: e.target.value })} placeholder="Optional UUID" /></FormField>
        </>
      )}
    />
  );
}

function SubjectsManager({ toast }) {
  return (
    <SimpleCrud
      title="Subject" endpoint="/subjects" toast={toast}
      columns={[
        { header: 'Name', key: 'name' },
        { header: 'Code', key: 'code' },
        { header: 'Type', key: 'type' },
      ]}
      emptyForm={{ name: '', code: '', type: 'Theory' }}
      mapRowToForm={(r) => ({ name: r.name || '', code: r.code || '', type: r.type || 'Theory' })}
      fields={(form, setForm) => (
        <>
          <FormField label="Name" required><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormField>
          <FormField label="Code"><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></FormField>
          <FormField label="Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="Theory">Theory</option>
              <option value="Practical">Practical</option>
              <option value="Lab">Lab</option>
            </Select>
          </FormField>
        </>
      )}
    />
  );
}

function ExamsManager({ toast }) {
  return (
    <SimpleCrud
      title="Exam" endpoint="/exams" toast={toast}
      columns={[
        { header: 'Name', key: 'name' },
        { header: 'Type', key: 'examType' },
        { header: 'Published', render: (r) => <Badge tone={r.isPublished ? 'green' : 'slate'}>{r.isPublished ? 'Published' : 'Draft'}</Badge> },
      ]}
      emptyForm={{ name: '', examType: 'Unit Test', isPublished: false }}
      toPayload={(f) => ({ ...f, isPublished: !!f.isPublished })}
      mapRowToForm={(r) => ({ name: r.name || '', examType: r.examType || 'Unit Test', isPublished: !!r.isPublished })}
      fields={(form, setForm) => (
        <>
          <FormField label="Name" required><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormField>
          <FormField label="Exam type">
            <Select value={form.examType} onChange={(e) => setForm({ ...form, examType: e.target.value })}>
              <option value="Unit Test">Unit Test</option>
              <option value="Mid Term">Mid Term</option>
              <option value="Half Yearly">Half Yearly</option>
              <option value="Final">Final</option>
            </Select>
          </FormField>
          <FormField label="Published">
            <Select value={form.isPublished ? 'true' : 'false'} onChange={(e) => setForm({ ...form, isPublished: e.target.value === 'true' })}>
              <option value="false">Draft</option>
              <option value="true">Published</option>
            </Select>
          </FormField>
        </>
      )}
    />
  );
}

function AcademicYearsManager({ toast }) {
  return (
    <SimpleCrud
      title="Academic Year" endpoint="/academic-years" toast={toast}
      columns={[
        { header: 'Name', key: 'name' },
        { header: 'Current', render: (r) => <Badge tone={r.isCurrent ? 'green' : 'slate'}>{r.isCurrent ? 'Current' : '—'}</Badge> },
      ]}
      emptyForm={{ name: '', isCurrent: false, startDate: '', endDate: '' }}
      toPayload={(f) => ({ ...f, isCurrent: !!f.isCurrent })}
      mapRowToForm={(r) => ({ name: r.name || '', isCurrent: !!r.isCurrent, startDate: r.startDate ? String(r.startDate).slice(0, 10) : '', endDate: r.endDate ? String(r.endDate).slice(0, 10) : '' })}
      fields={(form, setForm) => (
        <>
          <FormField label="Name" required><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="2026-27" /></FormField>
          <FormField label="Start date" hint="Optional — defaults to April 1 of the year in the name">
            <Input type="date" value={form.startDate || ''} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </FormField>
          <FormField label="End date" hint="Optional — defaults to March 31 of the following year">
            <Input type="date" value={form.endDate || ''} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </FormField>
          <FormField label="Current year">
            <Select value={form.isCurrent ? 'true' : 'false'} onChange={(e) => setForm({ ...form, isCurrent: e.target.value === 'true' })}>
              <option value="false">No</option>
              <option value="true">Yes</option>
            </Select>
          </FormField>
        </>
      )}
    />
  );
}

function SimpleCrud({ title, endpoint, columns, emptyForm, fields, toast, toPayload, mapRowToForm }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(false);
  const [mode, setMode] = useState('create');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const data = await api.get(`${endpoint}?page=1&pageSize=200`);
      setItems(asList(data?.items || data));
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [endpoint]); // eslint-disable-line

  const openCreate = () => { setMode('create'); setEditing(null); setForm(emptyForm); setModal(true); };
  const openEdit = (row) => { setMode('edit'); setEditing(row); setForm(mapRowToForm ? mapRowToForm(row) : { ...emptyForm, ...row }); setModal(true); };

  const reactivate = async (row) => {
    try { await api.patch(`${endpoint}/${row.id}`, { active: true }); toast.success(`${title} reactivated.`); load(); }
    catch (err) { toast.error(err.message); }
  };

  const save = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const payload = toPayload ? toPayload(form) : form;
      if (mode === 'create') { await api.post(endpoint, payload); toast.success(`${title} created.`); }
      else { await api.patch(`${endpoint}/${editing.id}`, payload); toast.success(`${title} updated.`); }
      setModal(false); load();
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const doDelete = async () => {
    if (!del) return; setDeleting(true);
    try {
      const result = await api.delete(`${endpoint}/${del.id}`);
      if (del.active === true) toast.success(`${title} marked inactive. Delete again to remove permanently.`);
      else if (result?.deleted) toast.success(`${title} deleted permanently.`);
      else toast.success(`${title} deleted.`);
      setDel(null); load();
    }
    catch (err) { toast.error(err.message); } finally { setDeleting(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button icon={Plus} onClick={openCreate}>Add {title.toLowerCase()}</Button>
      </div>
      <SimpleTable
        loading={loading} error={error} onRetry={load} rows={items} empty={`No ${title.toLowerCase()}s found.`}
        columns={[
          ...columns,
          { header: 'Actions', render: (row) => (
            <div className="flex gap-1">
              <button onClick={() => openEdit(row)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700"><Pencil className="h-4 w-4" /></button>
              {row.active === false && (
                <button onClick={() => reactivate(row)} className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700" title="Reactivate"><RotateCcw className="h-4 w-4" /></button>
              )}
              <button onClick={() => setDel(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-4 w-4" /></button>
            </div>
          )},
        ]}
      />
      <Modal open={modal} onClose={() => setModal(false)} title={mode === 'create' ? `Add ${title.toLowerCase()}` : `Edit ${title.toLowerCase()}`}
        footer={<><Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button><Button onClick={save} loading={saving}>{mode === 'create' ? 'Create' : 'Save changes'}</Button></>}>
        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields(form, setForm, mode)}
          <button type="submit" className="hidden" />
        </form>
      </Modal>
      <ConfirmDialog
        open={!!del} onClose={() => setDel(null)} onConfirm={doDelete}
        title={del?.active === false ? `Delete ${title.toLowerCase()} permanently` : del?.active === true ? `Mark ${title.toLowerCase()} inactive` : `Delete ${title.toLowerCase()}`}
        message={del?.active === false
          ? `Permanently delete this ${title.toLowerCase()}? This cannot be undone.`
          : del?.active === true
            ? `Mark this ${title.toLowerCase()} as inactive? Delete again to remove it permanently.`
            : `Delete this ${title.toLowerCase()}?`}
        confirmLabel={del?.active === false ? 'Delete permanently' : del?.active === true ? 'Mark inactive' : 'Delete'}
        loading={deleting}
      />
    </div>
  );
}

function AuditLogs() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const data = await api.get('/audit-logs?page=1&limit=100');
      setItems(asList(data?.items || data));
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button variant="secondary" onClick={load}>Refresh</Button></div>
      <SimpleTable
        loading={loading} error={error} onRetry={load} rows={items} empty="No audit logs found."
        columns={[
          { header: 'Time', render: (r) => formatDateTime(r.createdAt || r.timestamp || r.time) },
          { header: 'User', render: (r) => r.userName || r.userEmail || r.userId || '—' },
          { header: 'Action', render: (r) => <span className="font-medium text-slate-900">{r.action || '—'}</span> },
          { header: 'Entity', render: (r) => r.entity || r.resource || '—' },
          { header: 'Details', render: (r) => <span className="block max-w-md truncate text-slate-500">{r.details || r.message || (r.meta ? JSON.stringify(r.meta) : '—')}</span> },
        ]}
      />
    </div>
  );
}
