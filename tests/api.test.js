import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { loadEnv, getConfig } from '../server/env.js';
import { createApp } from '../server/app.js';
import { getPool, closePool } from '../server/db.js';
import { createFixtures, removeFixtures, FIXTURE_PASSWORD } from './fixtures.js';

loadEnv();
const hasDb = !!getConfig().databaseUrl;

let dbAvailable = false;
let app;
let f;

async function canConnect() {
  if (!hasDb) return false;
  try {
    await getPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

function agentWithCookies() {
  return request.agent(app);
}

async function login(agent, email, password = FIXTURE_PASSWORD) {
  // Login is CSRF-exempt and returns the token in the response body.
  const res = await agent.post('/api/auth/login').send({ email, password });
  agent._csrfToken = res.body?.data?.csrfToken || null;
  return res;
}

function getCsrf(agent) {
  const cookies = agent.jar.getCookies({ domain: '127.0.0.1', path: '/' });
  const csrf = cookies.find((c) => c.key === 'csrf_token');
  return csrf ? csrf.value : (agent._csrfToken || null);
}

function withCsrf(agent, req) {
  const token = getCsrf(agent);
  if (token) req.set('x-csrf-token', token);
  return req;
}

const describeIf = hasDb ? describe : describe.skip;

describeIf('Wisdom Wealth Connect API (requires a reachable database)', () => {
  beforeAll(async () => {
    dbAvailable = await canConnect();
    if (!dbAvailable) {
      console.warn('[tests] DATABASE_URL not reachable; skipping API integration tests.');
      return;
    }
    app = createApp();
    f = await createFixtures();
  });

  afterAll(async () => {
    if (f) await removeFixtures(f);
    await closePool();
  });

  const ready = () => dbAvailable && !!f;

  it('health endpoint returns ok', async () => {
    if (!ready()) return;
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('login succeeds with valid credentials and returns user + csrfToken', async () => {
    if (!ready()) return;
    const agent = agentWithCookies();
    const res = await login(agent, f.adminEmail);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(f.adminEmail);
    expect(res.body.data.user.role).toBe('admin');
    expect(typeof res.body.data.csrfToken).toBe('string');
    const cookies = res.headers['set-cookie'] || [];
    expect(cookies.some((c) => c.startsWith('school_token='))).toBe(true);
    expect(cookies.some((c) => c.startsWith('csrf_token='))).toBe(true);
  });

  it('login fails with wrong password', async () => {
    if (!ready()) return;
    const res = await request(app).post('/api/auth/login').send({ email: f.adminEmail, password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('me requires auth', async () => {
    if (!ready()) return;
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('me returns current user when authenticated', async () => {
    if (!ready()) return;
    const agent = agentWithCookies();
    await login(agent, f.adminEmail);
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('admin');
  });

  it('lists students for admin', async () => {
    if (!ready()) return;
    const agent = agentWithCookies();
    await login(agent, f.adminEmail);
    const res = await agent.get('/api/students?page=1&pageSize=10');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.items)).toBe(true);
    expect(res.body.data.total).toBeGreaterThan(0);
  });

  it('role isolation: student cannot list all students (only sees self)', async () => {
    if (!ready()) return;
    const agent = agentWithCookies();
    await login(agent, f.student1Email);
    const res = await agent.get('/api/students');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.items.length).toBe(1);
    expect(res.body.data.items[0].email).toBe(f.student1Email);
  });

  it('student cannot access another student profile', async () => {
    if (!ready()) return;
    const student = agentWithCookies();
    await login(student, f.student1Email);
    const res = await student.get(`/api/students/${f.studentId2}`);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('creates and lists homework (teacher)', async () => {
    if (!ready()) return;
    const teacher = agentWithCookies();
    await login(teacher, f.teacherEmail);
    const meta = await teacher.get('/api/meta');
    const classId = meta.body.data.classes[0]?.id || f.classId;
    const subjectId = meta.body.data.subjects[0]?.id || f.subjectId;

    const createRes = await withCsrf(teacher, teacher.post('/api/homework'))
      .field('title', 'Integration Test Homework')
      .field('description', 'Created by test')
      .field('subjectId', subjectId)
      .field('classId', classId)
      .field('dueDate', '2026-12-31');
    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.title).toBe('Integration Test Homework');

    const listRes = await teacher.get('/api/homework?pageSize=50');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items.some((h) => h.title === 'Integration Test Homework')).toBe(true);
  });

  it('creates observation (teacher)', async () => {
    if (!ready()) return;
    const teacher = agentWithCookies();
    await login(teacher, f.teacherEmail);
    const res = await withCsrf(teacher, teacher.post('/api/observations')).send({
      studentId: f.studentId1,
      subjectId: f.subjectId,
      observationDate: '2026-12-15',
      academicPerformance: 'Good',
      behaviour: 'Calm',
      notes: 'Integration test observation',
      rating: 4,
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.studentId).toBe(f.studentId1);
  });

  it('bulk attendance upsert works (admin)', async () => {
    if (!ready()) return;
    const admin = agentWithCookies();
    await login(admin, f.adminEmail);
    const records = [f.studentId1, f.studentId2].map((studentId) => ({ studentId, status: 'present' }));
    const res = await withCsrf(admin, admin.post('/api/attendance/bulk')).send({
      date: '2026-12-15',
      classId: f.classId,
      records,
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.count).toBe(records.length);
  });

  it('bulk marks upsert works (admin) and computes percentage/grade on read', async () => {
    if (!ready()) return;
    const admin = agentWithCookies();
    await login(admin, f.adminEmail);
    const marks = [f.studentId1, f.studentId2].map((studentId, i) => ({
      studentId,
      subjectId: f.subjectId,
      marksObtained: 90 - i * 10,
      maxMarks: 100,
    }));
    const res = await withCsrf(admin, admin.post('/api/marks/bulk')).send({ examId: f.examId, marks });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.items[0].percentage).toBeDefined();
    expect(res.body.data.items[0].grade).toBeDefined();
  });

  it('report-card returns computed payload', async () => {
    if (!ready()) return;
    const admin = agentWithCookies();
    await login(admin, f.adminEmail);
    const res = await admin.get(`/api/report-card/${f.studentId1}?examId=${f.examId}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const d = res.body.data;
    expect(d.student.id).toBe(f.studentId1);
    expect(d.exam.id).toBe(f.examId);
    expect(Array.isArray(d.subjects)).toBe(true);
    expect(typeof d.percentage).toBe('number');
    expect(typeof d.grade).toBe('string');
  });

  it('analytics performance endpoint returns role-scoped data', async () => {
    if (!ready()) return;
    const admin = agentWithCookies();
    await login(admin, f.adminEmail);
    const res = await admin.get('/api/analytics/performance');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.toppers)).toBe(true);
    expect(Array.isArray(res.body.data.subjectAverages)).toBe(true);
  });

  it('dashboard returns stats and charts', async () => {
    if (!ready()) return;
    const admin = agentWithCookies();
    await login(admin, f.adminEmail);
    const res = await admin.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.stats).toBeTruthy();
    expect(res.body.data.charts).toBeTruthy();
  });
});
