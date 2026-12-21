import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Eye } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import DataTable from '../components/DataTable.jsx';
import { PageHeader, Button, Modal, ConfirmDialog, FormField, Input, Select, Textarea, Badge } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { formatDate, todayISO } from '../lib/utils.js';

const emptyForm = {
  studentId: '', subjectId: '', observationDate: todayISO(),
  academicPerformance: '', behaviour: '', discipline: '', participation: '',
  strengths: '', improvementAreas: '', notes: '', rating: '3',
};

export default function ObservationsPage() {
  const { isAdmin, isTeacher } = useAuth();
  const toast = useToast();
  const canManage = isAdmin || isTeacher;

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ studentId: '', subjectId: '', from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState({ subjects: [], classes: [] });
  const [students, setStudents] = useState([]);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState('create');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadMeta = async () => {
    try {
      const m = await api.get('/meta');
      setMeta(m || {});
    } catch { /* ignore */ }
  };
  const loadStudents = async () => {
    try {
      const data = await api.get('/students?page=1&pageSize=200');
      setStudents(asList(data?.items || data));
    } catch { /* ignore */ }
  };

  const load = async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (filters.studentId) params.set('studentId', filters.studentId);
      if (filters.subjectId) params.set('subjectId', filters.subjectId);
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      const data = await api.get(`/observations?${params.toString()}`);
      setRows(asList(data?.items || data));
      setTotal(data?.total ?? asList(data?.items || data).length);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { loadMeta(); loadStudents(); }, []);
  useEffect(() => { load(); }, [page, filters.studentId, filters.subjectId, filters.from, filters.to]); // eslint-disable-line
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(); }, 350); return () => clearTimeout(t); }, [search]); // eslint-disable-line

  const openCreate = () => { setFormMode('create'); setEditing(null); setForm(emptyForm); setFormOpen(true); };
  const openEdit = (row) => {
    setFormMode('edit'); setEditing(row);
    setForm({
      studentId: row.studentId || '',
      subjectId: row.subjectId || '',
      observationDate: row.observationDate ? String(row.observationDate).slice(0, 10) : todayISO(),
      academicPerformance: row.academicPerformance || '',
      behaviour: row.behaviour || '',
      discipline: row.discipline || '',
      participation: row.participation || '',
      strengths: row.strengths || '',
      improvementAreas: row.improvementAreas || '',
      notes: row.notes || '',
      rating: row.rating != null ? String(row.rating) : '3',
    });
    setFormOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.studentId) {
      toast.error('Select a student before saving the observation.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        subjectId: form.subjectId || null,
        rating: form.rating === '' ? null : Number(form.rating),
        academicPerformance: form.academicPerformance.trim() || null,
        behaviour: form.behaviour.trim() || null,
        discipline: form.discipline.trim() || null,
        participation: form.participation.trim() || null,
        strengths: form.strengths.trim() || null,
        improvementAreas: form.improvementAreas.trim() || null,
        notes: form.notes.trim() || null,
      };
      if (formMode === 'create') {
        await api.post('/observations', payload);
        toast.success('Observation recorded.');
      } else {
        await api.patch(`/observations/${editing.id}`, payload);
        toast.success('Observation updated.');
      }
      setFormOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const openDetail = async (row) => {
    try {
      const data = await api.get(`/observations/${row.id}`);
      setDetail(data?.observation || data || row);
      setDetailOpen(true);
    } catch {
      setDetail(row);
      setDetailOpen(true);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try { await api.delete(`/observations/${deleteTarget.id}`); toast.success('Observation deleted.'); setDeleteTarget(null); load(); }
    catch (err) { toast.error(err.message); }
    finally { setDeleting(false); }
  };

  const columns = [
    { header: 'Student', key: 'studentName', render: (r) => <span className="font-medium text-slate-900">{r.studentName || '—'}</span> },
    { header: 'Subject', key: 'subject', render: (r) => r.subject || 'General' },
    { header: 'Date', key: 'observationDate', render: (r) => formatDate(r.observationDate) },
    { header: 'Teacher', key: 'teacherName', render: (r) => r.teacherName || '—' },
    { header: 'Rating', key: 'rating', render: (r) => r.rating ? <Badge tone={Number(r.rating) >= 4 ? 'green' : Number(r.rating) >= 3 ? 'blue' : 'amber'}>{r.rating} / 5</Badge> : '—' },
    { header: 'Summary', key: 'notes', render: (r) => <span className="block max-w-xs truncate text-slate-600">{r.notes || r.academicPerformance || '—'}</span>, sortable: false },
    {
      header: 'Actions', key: 'actions', sortable: false,
      render: (row) => (
        <div className="flex items-center gap-1">
          <button onClick={() => openDetail(row)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="View"><Eye className="h-4 w-4" /></button>
          {canManage && <>
            <button onClick={() => openEdit(row)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700" title="Edit"><Pencil className="h-4 w-4" /></button>
            <button onClick={() => setDeleteTarget(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700" title="Delete"><Trash2 className="h-4 w-4" /></button>
          </>}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader title="Teacher Observations" description="Record and review qualitative observations about student progress." action={canManage ? <Button icon={Plus} onClick={openCreate}>Add observation</Button> : null} />

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search observations..."
        filters={
          <div className="flex flex-wrap gap-3">
            <select value={filters.studentId} onChange={(e) => { setFilters(f => ({ ...f, studentId: e.target.value })); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20">
              <option value="">All students</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()}</option>)}
            </select>
            <select value={filters.subjectId} onChange={(e) => { setFilters(f => ({ ...f, subjectId: e.target.value })); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20">
              <option value="">All subjects</option>
              {asList(meta.subjects).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Input type="date" value={filters.from} onChange={(e) => { setFilters(f => ({ ...f, from: e.target.value })); setPage(1); }} className="w-auto" />
            <Input type="date" value={filters.to} onChange={(e) => { setFilters(f => ({ ...f, to: e.target.value })); setPage(1); }} className="w-auto" />
          </div>
        }
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        emptyTitle="No observations found"
        emptyMessage="Observations recorded by teachers will appear here."
      />

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={formMode === 'create' ? 'Add observation' : 'Edit observation'} description="Capture academic and behavioural observations for a student." wide
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button><Button onClick={save} loading={saving}>{formMode === 'create' ? 'Save observation' : 'Update observation'}</Button></>}>
        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Student" required>
            <Select required value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })}>
              <option value="">Select student</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()} {s.className ? `(${s.className})` : ''}</option>)}
            </Select>
          </FormField>
          <FormField label="Subject">
            <Select value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              <option value="">General / Not specific</option>
              {asList(meta.subjects).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </FormField>
          <FormField label="Observation date" required>
            <Input type="date" required value={form.observationDate} onChange={(e) => setForm({ ...form, observationDate: e.target.value })} />
          </FormField>
          <FormField label="Rating (1-5)" required>
            <Select value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })}>
              {[5,4,3,2,1].map((n) => <option key={n} value={n}>{n} - {n === 5 ? 'Excellent' : n === 4 ? 'Good' : n === 3 ? 'Satisfactory' : n === 2 ? 'Needs support' : 'Concern'}</option>)}
            </Select>
          </FormField>
          <FormField label="Academic performance"><Textarea rows={3} value={form.academicPerformance} onChange={(e) => setForm({ ...form, academicPerformance: e.target.value })} /></FormField>
          <FormField label="Behaviour"><Textarea rows={3} value={form.behaviour} onChange={(e) => setForm({ ...form, behaviour: e.target.value })} /></FormField>
          <FormField label="Discipline"><Textarea rows={3} value={form.discipline} onChange={(e) => setForm({ ...form, discipline: e.target.value })} /></FormField>
          <FormField label="Participation"><Textarea rows={3} value={form.participation} onChange={(e) => setForm({ ...form, participation: e.target.value })} /></FormField>
          <FormField label="Strengths"><Textarea rows={3} value={form.strengths} onChange={(e) => setForm({ ...form, strengths: e.target.value })} /></FormField>
          <FormField label="Areas for improvement"><Textarea rows={3} value={form.improvementAreas} onChange={(e) => setForm({ ...form, improvementAreas: e.target.value })} /></FormField>
          <FormField label="Notes" className="sm:col-span-2"><Textarea rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Additional notes..." /></FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title="Observation details" description={detail ? `${detail.studentName || 'Student'} • ${formatDate(detail.observationDate)}` : ''}>
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {detail.subject && <Badge tone="blue">{detail.subject}</Badge>}
              {detail.rating && <Badge tone="green">Rating {detail.rating}/5</Badge>}
              {detail.teacherName && <Badge tone="slate">{detail.teacherName}</Badge>}
            </div>
            <DetailBlock label="Academic performance" value={detail.academicPerformance} />
            <DetailBlock label="Behaviour" value={detail.behaviour} />
            <DetailBlock label="Discipline" value={detail.discipline} />
            <DetailBlock label="Participation" value={detail.participation} />
            <DetailBlock label="Strengths" value={detail.strengths} />
            <DetailBlock label="Areas for improvement" value={detail.improvementAreas} />
            <DetailBlock label="Notes" value={detail.notes} />
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={confirmDelete} title="Delete observation" message="Delete this observation record?" confirmLabel="Delete" loading={deleting} />
    </div>
  );
}

function DetailBlock({ label, value }) {
  if (!value) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{value}</p>
    </div>
  );
}
