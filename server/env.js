import fs from 'node:fs';
import path from 'node:path';

let loaded = false;

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const out = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function loadEnv(cwd = process.cwd()) {
  if (loaded) return process.env;
  // .env.local takes precedence, then .env
  const local = parseEnvFile(path.join(cwd, '.env.local'));
  const base = parseEnvFile(path.join(cwd, '.env'));
  const merged = { ...base, ...local };
  for (const [k, v] of Object.entries(merged)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
  loaded = true;
  return process.env;
}

export function getConfig() {
  loadEnv();
  const nodeEnv = process.env.NODE_ENV || 'development';
  return {
    nodeEnv,
    isProd: nodeEnv === 'production',
    port: Number(process.env.PORT || 4000),
    databaseUrl: process.env.DATABASE_URL || '',
    jwtSecret: process.env.JWT_SECRET || 'dev-insecure-jwt-secret-change-me',
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    // Serverless filesystems are read-only except /tmp. Vercel gets a writable
    // temp directory automatically; production installs should use object storage.
    uploadDir: process.env.UPLOAD_DIR || (process.env.VERCEL ? '/tmp/uploads' : 'uploads'),
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  };
}

export function requireDatabaseUrl() {
  const cfg = getConfig();
  if (!cfg.databaseUrl) {
    throw new Error('DATABASE_URL is not set. Create .env.local or run `npm run dev:local`.');
  }
  return cfg.databaseUrl;
}
