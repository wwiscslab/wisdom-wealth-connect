import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { getConfig } from './env.js';
import { safeFileName } from './utils.js';

const ALLOWED_EXT = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.txt']);
const ALLOWED_MIME_PREFIXES = ['image/', 'text/'];
const ALLOWED_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'image/png',
  'image/jpeg',
]);

export function ensureUploadDir() {
  const cfg = getConfig();
  const dir = path.resolve(process.cwd(), cfg.uploadDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function makeStorage() {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, ensureUploadDir());
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const base = safeFileName(path.basename(file.originalname || 'file', ext));
      const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      cb(null, `${base}-${unique}${ext}`);
    },
  });
}

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();
  const mimeOk = ALLOWED_MIME.has(mime) || ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p));
  if (!ALLOWED_EXT.has(ext) || !mimeOk) {
    return cb(new Error('Unsupported file type. Allowed: pdf, doc, docx, xls, xlsx, png, jpg, jpeg, txt.'));
  }
  cb(null, true);
}

export function createUploader() {
  const cfg = getConfig();
  return multer({
    storage: makeStorage(),
    fileFilter,
    limits: { fileSize: cfg.maxUploadMb * 1024 * 1024, files: 10 },
  });
}

export function publicUploadUrl(storedName) {
  return `/uploads/${encodeURIComponent(storedName)}`;
}

export function diskPathForStored(storedName) {
  return path.join(ensureUploadDir(), storedName);
}
