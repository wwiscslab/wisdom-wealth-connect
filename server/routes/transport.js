import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { asyncHandler, ok, fail } from '../utils.js';

const router = Router();

async function getBusDetail(busId) {
  const bus = await query('SELECT * FROM buses WHERE id = $1', [busId]);
  if (bus.rowCount === 0) return null;
  const [stops, allocs] = await Promise.all([
    query('SELECT * FROM bus_stops WHERE bus_id = $1 ORDER BY sequence', [busId]),
    query(
      `SELECT ba.*, s.first_name || ' ' || s.last_name AS student_name, s.admission_no,
              ps.stop_name AS pickup_stop_name, ds.stop_name AS drop_stop_name
       FROM bus_allocations ba
       JOIN students s ON s.id = ba.student_id
       LEFT JOIN bus_stops ps ON ps.id = ba.pickup_stop_id
       LEFT JOIN bus_stops ds ON ds.id = ba.drop_stop_id
       WHERE ba.bus_id = $1
       ORDER BY ba.active DESC, student_name`,
      [busId]
    ),
  ]);
  const b = bus.rows[0];
  return {
    id: b.id,
    busNo: b.bus_no,
    driverName: b.driver_name,
    driverPhone: b.driver_phone,
    capacity: b.capacity,
    routeName: b.route_name,
    startTime: b.start_time,
    returnTime: b.return_time,
    active: b.active,
    stops: stops.rows.map((s) => ({
      id: s.id, busId: s.bus_id, stopName: s.stop_name, sequence: s.sequence,
      pickupTime: s.pickup_time, dropTime: s.drop_time,
    })),
    allocations: allocs.rows.map((a) => ({
      id: a.id, busId: a.bus_id, studentId: a.student_id, studentName: a.student_name,
      admissionNo: a.admission_no, pickupStopId: a.pickup_stop_id, pickupStopName: a.pickup_stop_name,
      dropStopId: a.drop_stop_id, dropStopName: a.drop_stop_name,
      startDate: a.start_date, endDate: a.end_date, active: a.active,
    })),
  };
}

router.get('/buses', requireAuth, asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT id FROM buses ORDER BY bus_no');
  const items = [];
  for (const r of rows) items.push(await getBusDetail(r.id));
  return ok(res, { items, total: items.length, page: 1, pageSize: items.length || 1 });
}));

router.get('/buses/:id', requireAuth, asyncHandler(async (req, res) => {
  const bus = await getBusDetail(req.params.id);
  if (!bus) return fail(res, 404, 'NOT_FOUND', 'Bus not found.');
  return ok(res, bus);
}));

const busSchema = z.object({
  busNo: z.string().min(1),
  driverName: z.string().min(1),
  driverPhone: z.string().optional().nullable(),
  capacity: z.number().int().positive(),
  routeName: z.string().min(1),
  startTime: z.string().optional().nullable(),
  returnTime: z.string().optional().nullable(),
  active: z.boolean().optional(),
});

router.post('/buses', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const parsed = busSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid bus payload.', parsed.error.flatten());
  const d = parsed.data;
  const { rows } = await query(
    `INSERT INTO buses (bus_no, driver_name, driver_phone, capacity, route_name, start_time, return_time, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [d.busNo, d.driverName, d.driverPhone || null, d.capacity, d.routeName, d.startTime || null, d.returnTime || null, d.active ?? true]
  );
  return ok(res, await getBusDetail(rows[0].id), 'Bus created.', 201);
}));

router.patch('/buses/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = busSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid bus payload.', parsed.error.flatten());
  const existing = await query('SELECT id FROM buses WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Bus not found.');
  const d = parsed.data;
  await query(
    `UPDATE buses SET
       bus_no = COALESCE($1, bus_no),
       driver_name = COALESCE($2, driver_name),
       driver_phone = CASE WHEN $3::boolean THEN $4 ELSE driver_phone END,
       capacity = COALESCE($5, capacity),
       route_name = COALESCE($6, route_name),
       start_time = CASE WHEN $7::boolean THEN $8 ELSE start_time END,
       return_time = CASE WHEN $9::boolean THEN $10 ELSE return_time END,
       active = COALESCE($11, active)
     WHERE id = $12`,
    [d.busNo ?? null, d.driverName ?? null, d.driverPhone !== undefined, d.driverPhone ?? null,
     d.capacity ?? null, d.routeName ?? null, d.startTime !== undefined, d.startTime ?? null,
     d.returnTime !== undefined, d.returnTime ?? null, d.active ?? null, id]
  );
  return ok(res, await getBusDetail(id), 'Bus updated.');
}));

router.delete('/buses/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM buses WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Bus not found.');
  await query('DELETE FROM buses WHERE id = $1', [id]);
  return ok(res, { id }, 'Bus deleted.');
}));

const stopSchema = z.object({
  stopName: z.string().min(1),
  sequence: z.number().int().positive(),
  pickupTime: z.string().optional().nullable(),
  dropTime: z.string().optional().nullable(),
});

router.post('/buses/:id/stops', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = stopSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid stop payload.', parsed.error.flatten());
  const bus = await query('SELECT id FROM buses WHERE id = $1', [id]);
  if (bus.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Bus not found.');
  const d = parsed.data;
  const { rows } = await query(
    `INSERT INTO bus_stops (bus_id, stop_name, sequence, pickup_time, drop_time)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [id, d.stopName, d.sequence, d.pickupTime || null, d.dropTime || null]
  );
  const s = rows[0];
  return ok(res, { id: s.id, busId: s.bus_id, stopName: s.stop_name, sequence: s.sequence, pickupTime: s.pickup_time, dropTime: s.drop_time }, 'Stop added.', 201);
}));

router.patch('/bus-stops/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = stopSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid stop payload.', parsed.error.flatten());
  const existing = await query('SELECT * FROM bus_stops WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Stop not found.');
  const d = parsed.data;
  const { rows } = await query(
    `UPDATE bus_stops SET
       stop_name = COALESCE($1, stop_name),
       sequence = COALESCE($2, sequence),
       pickup_time = CASE WHEN $3::boolean THEN $4 ELSE pickup_time END,
       drop_time = CASE WHEN $5::boolean THEN $6 ELSE drop_time END
     WHERE id = $7 RETURNING *`,
    [d.stopName ?? null, d.sequence ?? null, d.pickupTime !== undefined, d.pickupTime ?? null, d.dropTime !== undefined, d.dropTime ?? null, id]
  );
  const s = rows[0];
  return ok(res, { id: s.id, busId: s.bus_id, stopName: s.stop_name, sequence: s.sequence, pickupTime: s.pickup_time, dropTime: s.drop_time }, 'Stop updated.');
}));

router.delete('/bus-stops/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM bus_stops WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Stop not found.');
  await query('DELETE FROM bus_stops WHERE id = $1', [id]);
  return ok(res, { id }, 'Stop deleted.');
}));

const allocationSchema = z.object({
  studentId: z.string().uuid(),
  pickupStopId: z.string().uuid().optional().nullable(),
  dropStopId: z.string().uuid().optional().nullable(),
  startDate: z.string().min(1),
  endDate: z.string().optional().nullable(),
});

router.post('/buses/:id/allocations', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = allocationSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid allocation payload.', parsed.error.flatten());
  const bus = await query('SELECT id FROM buses WHERE id = $1', [id]);
  if (bus.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Bus not found.');
  const d = parsed.data;
  // Deactivate existing active allocation for student
  await query('UPDATE bus_allocations SET active = FALSE, end_date = COALESCE(end_date, CURRENT_DATE) WHERE student_id = $1 AND active = TRUE', [d.studentId]);
  const { rows } = await query(
    `INSERT INTO bus_allocations (bus_id, student_id, pickup_stop_id, drop_stop_id, start_date, end_date, active)
     VALUES ($1,$2,$3,$4,$5,$6,TRUE) RETURNING *`,
    [id, d.studentId, d.pickupStopId || null, d.dropStopId || null, d.startDate, d.endDate || null]
  );
  const a = rows[0];
  return ok(res, { id: a.id, busId: a.bus_id, studentId: a.student_id, pickupStopId: a.pickup_stop_id, dropStopId: a.drop_stop_id, startDate: a.start_date, endDate: a.end_date, active: a.active }, 'Allocation created.', 201);
}));

router.delete('/bus-allocations/:id', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const existing = await query('SELECT id FROM bus_allocations WHERE id = $1', [id]);
  if (existing.rowCount === 0) return fail(res, 404, 'NOT_FOUND', 'Allocation not found.');
  await query('UPDATE bus_allocations SET active = FALSE, end_date = COALESCE(end_date, CURRENT_DATE) WHERE id = $1', [id]);
  return ok(res, { id, active: false }, 'Allocation removed.');
}));

export default router;
