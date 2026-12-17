import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Eye, Upload, FileText, Calendar, Clock } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import DataTable from '../components/DataTable.jsx';
import { PageHeader, Button, Modal, ConfirmDialog, FormField, Input, Select, Textarea, StatusBadge, Badge, Card, CardBody, LoadingState, EmptyState } from '../components/ui.jsx';
import { asList } from '../lib/list.js';
import { formatDate, todayISO } from '../lib/utils.js';

const emptyForm = { title: '', description: '', subjectId: '', classId: '', dueDate: '' };

export default function HomeworkPage() {
  const { role, isAdmin, isTeacher, isStudent, user } = useAuth();
  const toast = useToast();
  const canManage = isAdmin || isTeacher;

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ classId: '', subjectId: '', status: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState({ classes: [], subjects: [] });

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState('create');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // submission
  const [subNotes, setSubNotes] = useState('');
  const [subFile, setSubFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const loadMeta = async () => {
    try { setMeta(await api.get('/meta')); } catch { /* ignore */ }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.subjectId) params.set('subjectId', filters.subjectId);
      if (filters.status) params.set('status', filters.status);
      // role scoping: student sees own
      if (isStudent && user?.studentId) params.set('studentId', user.studentId);
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      const data = await api.get(`/homework?${params.toString()}`);
      setRows(asList(data?.items || data));
      setTotal(data?.total ?? asList(data?.items || data).length);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { load(); }, [page, filters.classId, filters.subjectId, filters.status]); // eslint-disable-line
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(); }, 350); return () => clearTimeout(t); }, [search]); // eslint-disable-line

  const openCreate = () => { setFormMode('create'); setEditing(null); setForm(emptyForm); setFiles([]); setFormOpen(true); };
  const openEdit = (row) => {
    setFormMode('edit'); setEditing(row);
    setForm({ title: row.title || '', description: row.description || '', subjectId: row.subjectId || '', classId: row.classId || '', dueDate: row.dueDate ? row.dueDate.slice(0,10) : '' });
    setFiles([]); setFormOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('subjectId', form.subjectId);
      fd.append('classId', form.classId);
      fd.append('dueDate', form.dueDate);
      files.forEach((f) => fd.append('files', f));

      if (formMode === 'create') {
        await api.upload('/homework', fd, 'POST');
        toast.success('Homework assigned.');
      } else {
        // PATCH: allow multipart when files attached, else JSON
        if (files.length > 0) {
          await api.upload(`/homework/${editing.id}`, fd, 'PATCH');
        } else {
          await api.patch(`/homework/${editing.id}`, { ...form });
        }
        toast.success('Homework updated.');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (row) => {
    setDetailOpen(true); setDetailLoading(true); setDetail(null); setSubNotes(''); setSubFile(null);
    try { setDetail(await api.get(`/homework/${row.id}`)); }
    catch (err) { toast.error(err.message); setDetailOpen(false); }
    finally { setDetailLoading(false); }
  };

  const submitHomework = async (e) => {
    e.preventDefault();
    if (!detail?.id) return;
    if (!subFile) { toast.error('Please attach a file to submit.'); return; }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('notes', subNotes);
      fd.append('file', subFile);
      await api.upload(`/homework/${detail.id}/submission`, fd, 'POST');
      toast.success('Submission uploaded.');
      setSubNotes(''); setSubFile(null);
      const refreshed = await api.get(`/homework/${detail.id}`);
      setDetail(refreshed);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const updateSubmission = async (submissionId, status, remarks) => {
    try {
      await api.patch(`/homework/${detail.id}/submission/${submissionId}`, { status, remarks });
      toast.success('Submission updated.');
      const refreshed = await api.get(`/homework/${detail.id}`);
      setDetail(refreshed);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try { await api.delete(`/homework/${deleteTarget.id}`); toast.success('Homework deleted.'); setDeleteTarget(null); load(); }
    catch (err) { toast.error(err.message); }
    finally { setDeleting(false); }
  };

  const columns = [
    {
      header: 'Homework',
      key: 'title',
      render: (row) => (
        <div className="min-w-[220px]">
          <p className="font-medium text-slate-900">{row.title}</p>
          <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{row.description || 'No description'}</p>
        </div>
      ),
    },
    { header: 'Subject', key: 'subject', render: (r) => r.subject || '—' },
    { header: 'Class', key: 'className', render: (r) => r.className || '—' },
    { header: 'Due date', key: 'dueDate', render: (r) => formatDate(r.dueDate) },
    { header: 'Status', key: 'statusForViewer', render: (r) => <StatusBadge status={r.statusForViewer || 'pending'} />, sortable: false },
    {
      header: 'Actions', key: 'actions', sortable: false,
      render: (row) => (
        <div className="flex items-center gap-1">
          <button onClick={() => openDetail(row)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="View"><Eye className="h-4 w-4" /></button>
          {canManage && (
            <>
              <button onClick={() => openEdit(row)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-700" title="Edit"><Pencil className="h-4 w-4" /></button>
              <button onClick={() => setDeleteTarget(row)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700" title="Delete"><Trash2 className="h-4 w-4" /></button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Homework"
        description="Assign, track, and review homework across classes."
        action={canManage ? <Button icon={Plus} onClick={openCreate}>Assign homework</Button> : null}
      />

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search homework..."
        filters={
          <div className="flex flex-wrap gap-3">
            <select value={filters.classId} onChange={(e) => { setFilters(f => ({ ...f, classId: e.target.value })); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20">
              <option value="">All classes</option>
              {asList(meta.classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={filters.subjectId} onChange={(e) => { setFilters(f => ({ ...f, subjectId: e.target.value })); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20">
              <option value="">All subjects</option>
              {asList(meta.subjects).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={filters.status} onChange={(e) => { setFilters(f => ({ ...f, status: e.target.value })); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20">
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="submitted">Submitted</option>
              <option value="late">Late</option>
              <option value="graded">Graded</option>
              <option value="overdue">Overdue</option>
            </select>
          </div>
        }
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        emptyTitle="No homework found"
        emptyMessage={canManage ? 'Create an assignment to get started.' : 'Homework assigned to you will appear here.'}
      />

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={formMode === 'create' ? 'Assign homework' : 'Edit homework'} description="Provide assignment details and attach reference files if needed." wide
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button><Button onClick={save} loading={saving}>{formMode === 'create' ? 'Assign' : 'Save changes'}</Button></>}>
        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Title" required className="sm:col-span-2"><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Quadratic equations worksheet" /></FormField>
          <FormField label="Class" required>
            <Select required value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
              <option value="">Select class</option>
              {asList(meta.classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </FormField>
          <FormField label="Subject" required>
            <Select required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              <option value="">Select subject</option>
              {asList(meta.subjects).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </FormField>
          <FormField label="Due date" required>
            <Input type="date" required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </FormField>
          <FormField label="Attachments">
            <input type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200" />
            {files.length > 0 && <p className="mt-1.5 text-xs text-slate-500">{files.length} file(s) selected</p>}
          </FormField>
          <FormField label="Description" className="sm:col-span-2">
            <Textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Instructions for students..." />
          </FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={detail?.title || 'Homework details'} description={detail ? `${detail.subject || 'Subject'} • ${detail.className || ''}` : ''} wide>
        {detailLoading ? <LoadingState /> : !detail ? <EmptyState title="Not found" /> : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Due date</p>
                <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><Calendar className="h-4 w-4 text-slate-400" />{formatDate(detail.dueDate)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Teacher</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">{detail.teacherName || '—'}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Your status</p>
                <div className="mt-2"><StatusBadge status={detail.statusForViewer || 'pending'} /></div>
              </div>
            </div>

            {detail.description && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Instructions</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{detail.description}</p>
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-slate-900">Attachments</h3>
              <div className="mt-2 space-y-2">
                {asList(detail.attachments).length === 0 ? <p className="text-sm text-slate-500">No attachments.</p> : asList(detail.attachments).map((a) => (
                  <a key={a.id || a.url} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50">
                    <FileText className="h-4 w-4" /> {a.fileName || 'Attachment'}
                  </a>
                ))}
              </div>
            </div>

            {isStudent && (
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="text-sm font-semibold text-slate-900">Submit your work</h3>
                <p className="mt-1 text-xs text-slate-500">Upload your completed assignment file.</p>
                <form onSubmit={submitHomework} className="mt-4 space-y-3">
                  <Textarea rows={3} value={subNotes} onChange={(e) => setSubNotes(e.target.value)} placeholder="Notes for your teacher (optional)" />
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input type="file" onChange={(e) => setSubFile((e.target.files || [])[0] || null)} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#0b1f4d]/5 file:px-3 file:py-2 file:text-sm file:font-medium file:text-[#0b1f4d] hover:file:bg-[#0b1f4d]/10" />
                    <Button type="submit" loading={submitting} icon={Upload} className="sm:flex-shrink-0">Submit</Button>
                  </div>
                </form>
              </div>
            )}

            {canManage && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Submissions</h3>
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Student</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Status</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Submitted</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">File</th>
                        <th className="px-4 py-3 text-left font-semibold text-slate-600">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {asList(detail.submissions).length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No submissions yet.</td></tr>
                      ) : asList(detail.submissions).map((s) => (
                        <SubmissionRow key={s.id} submission={s} onUpdate={updateSubmission} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!canManage && asList(detail.submissions).length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Your submission</h3>
                <div className="mt-2 space-y-2">
                  {asList(detail.submissions).map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{s.studentName || 'Submission'}</p>
                        <p className="text-xs text-slate-500">{s.submittedAt ? `Submitted ${formatDate(s.submittedAt)}` : 'Not submitted'}</p>
                      </div>
                      <StatusBadge status={s.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={confirmDelete} title="Delete homework" message={`Delete "${deleteTarget?.title || 'this homework'}"?`} confirmLabel="Delete" loading={deleting} />
    </div>
  );
}

function SubmissionRow({ submission: s, onUpdate }) {
  const [status, setStatus] = useState(s.status || 'submitted');
  const [remarks, setRemarks] = useState(s.remarks || '');
  const [saving, setSaving] = useState(false);
  return (
    <tr>
      <td className="px-4 py-3 font-medium text-slate-900">{s.studentName || '—'}</td>
      <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
      <td className="px-4 py-3 text-slate-600">{s.submittedAt ? formatDate(s.submittedAt) : '—'}</td>
      <td className="px-4 py-3">
        {s.fileName ? <span className="text-slate-700">{s.fileName}</span> : <span className="text-slate-400">—</span>}
      </td>
      <td className="px-4 py-3">
        <div className="flex min-w-[260px] items-center gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-xs">
            <option value="pending">Pending</option>
            <option value="submitted">Submitted</option>
            <option value="late">Late</option>
            <option value="graded">Graded</option>
          </select>
          <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs" />
          <button
            disabled={saving}
            onClick={async () => { setSaving(true); await onUpdate(s.id, status, remarks); setSaving(false); }}
            className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-60"
          >
            {saving ? '...' : 'Save'}
          </button>
        </div>
      </td>
    </tr>
  );
}
