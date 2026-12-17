import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, '.data', 'postgres');
const logDir = path.join(root, '.data');
const pidFile = path.join(logDir, 'embedded-postgres.json');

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

function loadDotEnv() {
  const merged = { ...parseEnvFile(path.join(root, '.env')), ...parseEnvFile(path.join(root, '.env.local')) };
  for (const [k, v] of Object.entries(merged)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

function upsertEnvFile(filePath, updates) {
  let lines = [];
  if (fs.existsSync(filePath)) {
    lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  }
  const seen = new Set();
  const out = lines.map((line) => {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) return line;
    const key = m[1];
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      seen.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) {
    if (!seen.has(k)) out.push(`${k}=${v}`);
  }
  const content = out.filter((l, i, arr) => !(i === arr.length - 1 && l === '')).join('\n') + '\n';
  fs.writeFileSync(filePath, content, 'utf8');
}

function getSettings() {
  loadDotEnv();
  const port = Number(process.env.EMBEDDED_DB_PORT || 55432);
  const dbName = process.env.EMBEDDED_DB_NAME || 'campusone';
  const user = process.env.EMBEDDED_DB_USER || 'postgres';
  const password = process.env.EMBEDDED_DB_PASSWORD || 'postgres';
  return { port, dbName, user, password };
}

function makePg() {
  const { port, user, password } = getSettings();
  fs.mkdirSync(dataDir, { recursive: true });
  return new EmbeddedPostgres({
    databaseDir: dataDir,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: (msg) => {
      const text = String(msg || '').trim();
      if (text) console.log(`[embedded-pg] ${text}`);
    },
  });
}

function findPortableBinDir() {
  const candidates = [
    process.env.POSTGRES_BIN_DIR,
    path.join(root, '.toolchain', 'pgsql', 'bin'),
    'C:\\Program Files\\PostgreSQL\\16\\bin',
    'C:\\Program Files\\PostgreSQL\\15\\bin',
    '/usr/lib/postgresql/16/bin',
  ].filter(Boolean);
  return candidates.find((dir) => {
    const exe = process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl';
    return fs.existsSync(path.join(dir, exe));
  }) || null;
}

function runPostgresCommand(binDir, command, args, { ignoreErrors = false } = {}) {
  const exe = path.join(binDir, process.platform === 'win32' ? `${command}.exe` : command);
  const result = spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, stdio: 'inherit' });
  if (result.status !== 0 && !ignoreErrors) {
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
    throw new Error(`${command} failed${output ? `: ${output}` : ` (code ${result.status})`}`);
  }
  return result;
}

async function waitForPort(port, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    if (await isPortOpen(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function startPortable(settings, binDir) {
  const { port, dbName, user } = settings;
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) {
    console.log(`[local-db] Initializing portable Postgres in ${dataDir}...`);
    runPostgresCommand(binDir, 'initdb', ['-D', dataDir, '-U', user, '-A', 'trust', '--encoding=UTF8', '--locale=C']);
  }
  if (!(await isPortOpen(port))) {
    const logFile = path.join(logDir, 'postgres.log');
    console.log(`[local-db] Starting portable Postgres on port ${port}...`);
    runPostgresCommand(binDir, 'pg_ctl', ['-D', dataDir, '-l', logFile, '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start']);
  }
  if (!(await waitForPort(port))) throw new Error('Portable Postgres did not become ready.');
  runPostgresCommand(binDir, 'createdb', ['-h', '127.0.0.1', '-p', String(port), '-U', user, dbName], { ignoreErrors: true });
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ port, dbName, startedAt: new Date().toISOString(), mode: 'portable' }, null, 2));
  writeEnvLocal(settings);
  console.log('[local-db] Ready. DATABASE_URL written to .env.local');
}

function stopPortable(settings, binDir) {
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) return false;
  runPostgresCommand(binDir, 'pg_ctl', ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { ignoreErrors: true });
  try { fs.unlinkSync(pidFile); } catch {}
  return true;
}

async function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(1000, () => { socket.destroy(); resolve(false); });
  });
}

async function start() {
  const settings = getSettings();
  const { port, dbName, user, password } = settings;

  if (await isPortOpen(port)) {
    console.log(`[local-db] Port ${port} is already in use; assuming Postgres is running.`);
    writeEnvLocal(settings);
    return;
  }

  const portableBinDir = findPortableBinDir();
  if (portableBinDir) {
    await startPortable(settings, portableBinDir);
    return;
  }

  const pg = makePg();
  console.log(`[local-db] Initializing embedded Postgres in ${dataDir} (port ${port})...`);
  try {
    await pg.initialise();
  } catch (err) {
    // initialise throws if already initialized; that's fine
    const msg = String(err?.message || err);
    if (!msg.toLowerCase().includes('already initialized') && !msg.toLowerCase().includes('already exists')) {
      // Sometimes it says "The data directory has already been initialized" - ignore
      if (!msg.toLowerCase().includes('initialized')) throw err;
    }
  }

  console.log('[local-db] Starting embedded Postgres...');
  await pg.start();

  // Ensure database exists
  const client = pg.getPgClient();
  await client.connect();
  try {
    const res = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (res.rowCount === 0) {
      console.log(`[local-db] Creating database "${dbName}"...`);
      await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    } else {
      console.log(`[local-db] Database "${dbName}" already exists.`);
    }
  } finally {
    await client.end();
  }

  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ port, dbName, startedAt: new Date().toISOString() }, null, 2));

  writeEnvLocal(settings);
  console.log(`[local-db] Ready. DATABASE_URL written to .env.local`);
}

function writeEnvLocal({ port, dbName, user, password }) {
  const databaseUrl = `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${port}/${encodeURIComponent(dbName)}`;
  const envLocalPath = path.join(root, '.env.local');
  const updates = { DATABASE_URL: databaseUrl };
  // Preserve or generate JWT_SECRET
  const existing = parseEnvFile(envLocalPath);
  if (!existing.JWT_SECRET && !process.env.JWT_SECRET) {
    updates.JWT_SECRET = `dev-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
  if (!existing.CLIENT_ORIGIN && !process.env.CLIENT_ORIGIN) {
    updates.CLIENT_ORIGIN = 'http://localhost:5173';
  }
  upsertEnvFile(envLocalPath, updates);
}

async function stop() {
  const settings = getSettings();
  const port = settings.port;
  if (!(await isPortOpen(port))) {
    console.log('[local-db] Postgres is not running.');
    return;
  }
  const portableBinDir = findPortableBinDir();
  if (portableBinDir && stopPortable(settings, portableBinDir)) {
    console.log('[local-db] Stopped portable Postgres.');
    return;
  }
  const pg = makePg();
  console.log('[local-db] Stopping embedded Postgres...');
  await pg.stop();
  try { fs.unlinkSync(pidFile); } catch {}
  console.log('[local-db] Stopped.');
}

const command = process.argv[2];
if (command === 'start') {
  start().catch((err) => { console.error('[local-db] start failed:', err.message); process.exit(1); });
} else if (command === 'stop') {
  stop().catch((err) => { console.error('[local-db] stop failed:', err.message); process.exit(1); });
} else {
  console.log('Usage: node scripts/local-db.js <start|stop>');
  process.exit(1);
}
