import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { getConfig } from './env.js';
import { cookieParserMiddleware, csrfProtection } from './auth.js';
import { ensureUploadDir } from './upload.js';
import { fail, mapPgError } from './utils.js';

import authRoutes from './routes/auth.js';
import metaRoutes from './routes/meta.js';
import dashboardRoutes from './routes/dashboard.js';
import studentsRoutes from './routes/students.js';
import teachersRoutes from './routes/teachers.js';
import parentsRoutes from './routes/parents.js';
import usersRoutes from './routes/users.js';
import homeworkRoutes from './routes/homework.js';
import observationsRoutes from './routes/observations.js';
import marksRoutes from './routes/marks.js';
import examsRoutes from './routes/exams.js';
import reportCardRoutes from './routes/reportCard.js';
import attendanceRoutes from './routes/attendance.js';
import transportRoutes from './routes/transport.js';
import analyticsRoutes from './routes/analytics.js';
import reportsRoutes from './routes/reports.js';
import configRoutes from './routes/config.js';
import assignmentRoutes from './routes/assignments.js';
import parentTeacherRoutes from './routes/parentTeacher.js';

export function createApp() {
  const app = express();
  const cfg = getConfig();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  // In development, reflect the requesting origin so the app works from
  // localhost, a LAN IP, or a tunnel URL. Production stays locked to CLIENT_ORIGIN.
  app.use(cors({
    origin: cfg.isProd ? cfg.clientOrigin : true,
    credentials: true,
  }));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParserMiddleware);

  // Rate limit auth endpoints
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later.' } },
  });
  app.use('/api/auth/login', authLimiter);

  // Static uploads
  const uploadDir = ensureUploadDir();
  app.use('/uploads', express.static(uploadDir));

  // Health (no auth, no CSRF)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // CSRF applies once a session exists. Without a session cookie, let requireAuth
  // return 401 for protected routes instead of masking it as a CSRF failure.
  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/login' || req.path === '/health') return next();
    if (!req.cookies?.school_token) return next();
    return csrfProtection(req, res, next);
  });

  // Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/students', studentsRoutes);
  app.use('/api/teachers', teachersRoutes);
  app.use('/api/parents', parentsRoutes);
  app.use('/api/assignments', assignmentRoutes);
  app.use('/api/parent-teachers', parentTeacherRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/homework', homeworkRoutes);
  app.use('/api/observations', observationsRoutes);
  app.use('/api/marks', marksRoutes);
  app.use('/api/exams', examsRoutes);
  app.use('/api/report-card', reportCardRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api', transportRoutes); // mounts /buses, /bus-stops, /bus-allocations
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api', configRoutes); // mounts /classes, /subjects, /academic-years, /audit-logs

  // 404 for API
  app.use('/api', (req, res) => {
    return fail(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`);
  });

  // Central error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    // Multer errors
    if (err && (err.code === 'LIMIT_FILE_SIZE' || err.code === 'LIMIT_UNEXPECTED_FILE')) {
      return fail(res, 400, 'VALIDATION_ERROR', err.message);
    }
    if (err && err.message && err.message.startsWith('Unsupported file type')) {
      return fail(res, 400, 'VALIDATION_ERROR', err.message);
    }
    // Zod errors (should be handled in routes, but just in case)
    if (err && err.name === 'ZodError') {
      return fail(res, 400, 'VALIDATION_ERROR', 'Validation failed.', err.flatten ? err.flatten() : err.errors);
    }
    const pgMapped = mapPgError(err);
    if (pgMapped) {
      return fail(res, pgMapped.status, pgMapped.code, pgMapped.message);
    }
    const status = err.status || err.statusCode || 500;
    const code = err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST');
    const message = status >= 500 ? 'An unexpected error occurred.' : (err.message || 'Request failed.');
    if (status >= 500) {
      console.error('[api] error', err);
    }
    return fail(res, status, code, message);
  });

  return app;
}

export default createApp;
