import { useEffect, useState } from 'react';
import { Bus as BusIcon, Plus, Pencil, Trash2, MapPin, Users, Clock } from 'lucide-react';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Button, Card, CardBody, CardHeader, Modal, FormField, Input, Select, ConfirmDialog, LoadingState, ErrorState, EmptyState, Badge } from '../components/ui.jsx';
import { asList } from '../lib/list.js';

const emptyBus = { busNo: '', driverName: '', driverPhone: '', capacity: '', routeName: '', startTime: '', returnTime: '', active: true };
const emptyStop = { stopName: '', sequence: '', pickupTime: '', dropTime: '' };
const emptyAlloc = { studentId: '', pickupStopId: '', dropStopId: '', startDate: '', endDate: '' };

export default function TransportPage() {
  const { isAdmin, isStudent, isParent } = useAuth();
  const toast = useToast();
  const canManage = isAdmin;

  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [busModal, setBusModal] = useState(false);
  const [busMode, setBusMode] = useState('create');
  const [busForm, setBusForm] = useState(emptyBus);
  const [editingBus, setEditingBus] = useState(null);
  const [savingBus, setSavingBus] = useState(false);

  const [stopModal, setStopModal] = useState(null); // bus
  const [stopForm, setStopForm] = useState(emptyStop);
  const [savingStop, setSavingStop] = useState(false);

  const [allocModal, setAllocModal] = useState(null); // bus
  const [allocForm, setAllocForm] = useState(emptyAlloc);
  const [students, setStudents] = useState([]);
  const [savingAlloc, setSavingAlloc] = useState(false);

  const [deleteBus, setDeleteBus] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const data = await api.get('/buses');
      setBuses(asList(data?.items || data));
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  const loadStudents = async () => {
    try {
      const data = await api.get('/students?page=1&pageSize=200');
      setStudents(asList(data?.items || data));
    } catch { /* ignore */ }
  };

  useEffect(() => { load(); if (canManage) loadStudents(); }, []); // eslint-disable-line

  const openCreateBus = () => { setBusMode('create'); setEditingBus(null); setBusForm(emptyBus); setBusModal(true); };
  const openEditBus = (bus) => {
    setBusMode('edit'); setEditingBus(bus);
    setBusForm({
      busNo: bus.busNo || '', driverName: bus.driverName || '', driverPhone: bus.driverPhone || '',
      capacity: bus.capacity ?? '', routeName: bus.routeName || '', startTime: bus.startTime || '', returnTime: bus.returnTime || '',
      active: bus.active !== false,
    });
    setBusModal(true);
  };

  const saveBus = async (e) => {
    e.preventDefault();
    setSavingBus(true);
    try {
      const payload = { ...busForm, capacity: busForm.capacity === '' ? null : Number(busForm.capacity), active: !!busForm.active };
      if (busMode === 'create') { await api.post('/buses', payload); toast.success('Bus created.'); }
      else { await api.patch(`/buses/${editingBus.id}`, payload); toast.success('Bus updated.'); }
      setBusModal(false);
      load();
    } catch (err) { toast.error(err.message); }
    finally { setSavingBus(false); }
  };

  const confirmDeleteBus = async () => {
    if (!deleteBus) return;
    setDeleting(true);
    try { await api.delete(`/buses/${deleteBus.id}`); toast.success('Bus deleted.'); setDeleteBus(null); load(); }
    catch (err) { toast.error(err.message); }
    finally { setDeleting(false); }
  };

  const saveStop = async (e) => {
    e.preventDefault();
    if (!stopModal) return;
    setSavingStop(true);
    try {
      await api.post(`/buses/${stopModal.id}/stops`, {
        stopName: stopForm.stopName,
        sequence: stopForm.sequence === '' ? 0 : Number(stopForm.sequence),
        pickupTime: stopForm.pickupTime || null,
        dropTime: stopForm.dropTime || null,
      });
      toast.success('Stop added.');
      setStopForm(emptyStop);
      setStopModal(null);
      load();
    } catch (err) { toast.error(err.message); }
    finally { setSavingStop(false); }
  };

  const deleteStop = async (stopId) => {
    try { await api.delete(`/bus-stops/${stopId}`); toast.success('Stop removed.'); load(); }
    catch (err) { toast.error(err.message); }
  };

  const saveAlloc = async (e) => {
    e.preventDefault();
    if (!allocModal) return;
    setSavingAlloc(true);
    try {
      const payload = { ...allocForm };
      if (!payload.endDate) delete payload.endDate;
      if (!payload.dropStopId) delete payload.dropStopId;
      if (!payload.pickupStopId) delete payload.pickupStopId;
      await api.post(`/buses/${allocModal.id}/allocations`, payload);
      toast.success('Student allocated.');
      setAllocForm(emptyAlloc);
      setAllocModal(null);
      load();
    } catch (err) { toast.error(err.message); }
    finally { setSavingAlloc(false); }
  };

  const removeAlloc = async (allocId) => {
    try { await api.delete(`/bus-allocations/${allocId}`); toast.success('Allocation removed.'); load(); }
    catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <PageHeader
        title="Transport"
        description={canManage ? 'Manage buses, routes, stops, and student allocations.' : 'View your bus route and pickup details.'}
        action={canManage ? <Button icon={Plus} onClick={openCreateBus}>Add bus</Button> : null}
      />

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : buses.length === 0 ? (
        <Card><CardBody><EmptyState icon={BusIcon} title="No transport information" message={canManage ? 'Add a bus to start managing transport.' : 'No bus allocation has been assigned yet.'} /></CardBody></Card>
      ) : (
        <div className="space-y-6">
          {buses.map((bus) => {
            const stops = asList(bus.stops);
            const allocations = asList(bus.allocations);
            return (
              <Card key={bus.id}>
                <CardHeader>
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex items-start gap-4">
                      <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-[#0b1f4d]/10 text-[#0b1f4d]">
                        <BusIcon className="h-6 w-6" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-semibold text-slate-900">{bus.busNo || 'Bus'}</h2>
                          <Badge tone={bus.active === false ? 'slate' : 'green'}>{bus.active === false ? 'Inactive' : 'Active'}</Badge>
                        </div>
                        <p className="mt-1 text-sm text-slate-500">{bus.routeName || 'Route not set'}</p>
                        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
                          <span className="inline-flex items-center gap-1.5"><Users className="h-4 w-4 text-slate-400" />Driver: {bus.driverName || '—'}{bus.driverPhone ? ` (${bus.driverPhone})` : ''}</span>
                          <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4 text-slate-400" />{bus.startTime || '—'} - {bus.returnTime || '—'}</span>
                          <span>Capacity: {bus.capacity ?? '—'}</span>
                        </div>
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" icon={MapPin} onClick={() => { setAllocModal(bus); setAllocForm(emptyAlloc); }}>Add stop/alloc</Button>
                        <Button variant="secondary" size="sm" onClick={() => { setStopModal(bus); setStopForm(emptyStop); }}>Add stop</Button>
                        <Button variant="secondary" size="sm" icon={Pencil} onClick={() => openEditBus(bus)}>Edit</Button>
                        <Button variant="danger" size="sm" icon={Trash2} onClick={() => setDeleteBus(bus)}>Delete</Button>
                      </div>
                    )}
                  </div>
                </CardHeader>
                <CardBody>
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Stops</h3>
                      <div className="mt-3 space-y-2">
                        {stops.length === 0 ? <p className="text-sm text-slate-500">No stops configured.</p> : stops.map((stop) => (
                          <div key={stop.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
                            <div className="flex items-start gap-3">
                              <span className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-600 ring-1 ring-slate-200">{stop.sequence ?? '-'}</span>
                              <div>
                                <p className="text-sm font-medium text-slate-900">{stop.stopName}</p>
                                <p className="text-xs text-slate-500">Pickup {stop.pickupTime || '—'} • Drop {stop.dropTime || '—'}</p>
                              </div>
                            </div>
                            {canManage && (
                              <button onClick={() => deleteStop(stop.id)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove stop">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Allocated students</h3>
                      <div className="mt-3 space-y-2">
                        {allocations.length === 0 ? <p className="text-sm text-slate-500">No student allocations.</p> : allocations.map((a) => (
                          <div key={a.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
                            <div>
                              <p className="text-sm font-medium text-slate-900">{a.studentName || a.fullName || 'Student'}</p>
                              <p className="text-xs text-slate-500">
                                Pickup: {a.pickupStopName || a.pickupStop || '—'}
                                {a.dropStopName || a.dropStop ? ` • Drop: ${a.dropStopName || a.dropStop}` : ''}
                              </p>
                            </div>
                            {canManage && (
                              <button onClick={() => removeAlloc(a.id)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove allocation">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {canManage && (
                        <Button variant="secondary" size="sm" className="mt-4" onClick={() => { setAllocModal(bus); setAllocForm(emptyAlloc); }}>Allocate student</Button>
                      )}
                    </div>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      {/* Bus modal */}
      <Modal open={busModal} onClose={() => setBusModal(false)} title={busMode === 'create' ? 'Add bus' : 'Edit bus'} description="Enter bus and route details."
        footer={<><Button variant="secondary" onClick={() => setBusModal(false)}>Cancel</Button><Button onClick={saveBus} loading={savingBus}>{busMode === 'create' ? 'Create bus' : 'Save changes'}</Button></>}>
        <form onSubmit={saveBus} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Bus number" required><Input required value={busForm.busNo} onChange={(e) => setBusForm({ ...busForm, busNo: e.target.value })} /></FormField>
          <FormField label="Route name" required><Input required value={busForm.routeName} onChange={(e) => setBusForm({ ...busForm, routeName: e.target.value })} /></FormField>
          <FormField label="Driver name"><Input value={busForm.driverName} onChange={(e) => setBusForm({ ...busForm, driverName: e.target.value })} /></FormField>
          <FormField label="Driver phone"><Input value={busForm.driverPhone} onChange={(e) => setBusForm({ ...busForm, driverPhone: e.target.value })} /></FormField>
          <FormField label="Capacity"><Input type="number" min="1" value={busForm.capacity} onChange={(e) => setBusForm({ ...busForm, capacity: e.target.value })} /></FormField>
          <FormField label="Active">
            <Select value={busForm.active ? 'true' : 'false'} onChange={(e) => setBusForm({ ...busForm, active: e.target.value === 'true' })}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </FormField>
          <FormField label="Start time"><Input type="time" value={busForm.startTime} onChange={(e) => setBusForm({ ...busForm, startTime: e.target.value })} /></FormField>
          <FormField label="Return time"><Input type="time" value={busForm.returnTime} onChange={(e) => setBusForm({ ...busForm, returnTime: e.target.value })} /></FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      {/* Stop modal */}
      <Modal open={!!stopModal} onClose={() => setStopModal(null)} title="Add stop" description={stopModal ? `Add a stop to ${stopModal.busNo}.` : ''}
        footer={<><Button variant="secondary" onClick={() => setStopModal(null)}>Cancel</Button><Button onClick={saveStop} loading={savingStop}>Add stop</Button></>}>
        <form onSubmit={saveStop} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Stop name" required className="sm:col-span-2"><Input required value={stopForm.stopName} onChange={(e) => setStopForm({ ...stopForm, stopName: e.target.value })} /></FormField>
          <FormField label="Sequence"><Input type="number" min="1" value={stopForm.sequence} onChange={(e) => setStopForm({ ...stopForm, sequence: e.target.value })} /></FormField>
          <div />
          <FormField label="Pickup time"><Input type="time" value={stopForm.pickupTime} onChange={(e) => setStopForm({ ...stopForm, pickupTime: e.target.value })} /></FormField>
          <FormField label="Drop time"><Input type="time" value={stopForm.dropTime} onChange={(e) => setStopForm({ ...stopForm, dropTime: e.target.value })} /></FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      {/* Allocation modal */}
      <Modal open={!!allocModal} onClose={() => setAllocModal(null)} title="Allocate student" description={allocModal ? `Assign a student to ${allocModal.busNo}.` : ''}
        footer={<><Button variant="secondary" onClick={() => setAllocModal(null)}>Cancel</Button><Button onClick={saveAlloc} loading={savingAlloc}>Allocate</Button></>}>
        <form onSubmit={saveAlloc} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Student" required className="sm:col-span-2">
            <Select required value={allocForm.studentId} onChange={(e) => setAllocForm({ ...allocForm, studentId: e.target.value })}>
              <option value="">Select student</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.fullName || `${s.firstName || ''} ${s.lastName || ''}`.trim()} {s.className ? `(${s.className})` : ''}</option>)}
            </Select>
          </FormField>
          <FormField label="Pickup stop">
            <Select value={allocForm.pickupStopId} onChange={(e) => setAllocForm({ ...allocForm, pickupStopId: e.target.value })}>
              <option value="">Select stop</option>
              {asList(allocModal?.stops).map((s) => <option key={s.id} value={s.id}>{s.stopName}</option>)}
            </Select>
          </FormField>
          <FormField label="Drop stop">
            <Select value={allocForm.dropStopId} onChange={(e) => setAllocForm({ ...allocForm, dropStopId: e.target.value })}>
              <option value="">Select stop</option>
              {asList(allocModal?.stops).map((s) => <option key={s.id} value={s.id}>{s.stopName}</option>)}
            </Select>
          </FormField>
          <FormField label="Start date" required><Input type="date" required value={allocForm.startDate} onChange={(e) => setAllocForm({ ...allocForm, startDate: e.target.value })} /></FormField>
          <FormField label="End date"><Input type="date" value={allocForm.endDate} onChange={(e) => setAllocForm({ ...allocForm, endDate: e.target.value })} /></FormField>
          <button type="submit" className="hidden" />
        </form>
      </Modal>

      <ConfirmDialog open={!!deleteBus} onClose={() => setDeleteBus(null)} onConfirm={confirmDeleteBus} title="Delete bus" message={`Delete ${deleteBus?.busNo || 'this bus'}? This will remove its route configuration.`} confirmLabel="Delete" loading={deleting} />
    </div>
  );
}
