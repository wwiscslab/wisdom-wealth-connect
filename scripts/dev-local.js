import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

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

function loadEnv() {
  const merged = { ...parseEnvFile(path.join(root, '.env')), ...parseEnvFile(path.join(root, '.env.local')) };
  for (const [k, v] of Object.entries(merged)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(1000, () => { socket.destroy(); resolve(false); });
  });
}

async function waitForPort(port, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for Postgres on port ${port}`);
}

function runNode(script, args = [], env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: root,
      stdio: 'inherit',
      env,
      shell: false,
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(script)} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

async function main() {
  loadEnv();
  const port = Number(process.env.EMBEDDED_DB_PORT || 55432);

  const alreadyRunning = await isPortOpen(port);
  if (!alreadyRunning) {
    console.log('[dev-local] Starting embedded Postgres...');
    await runNode(path.join(root, 'scripts', 'local-db.js'), ['start']);
  } else {
    console.log(`[dev-local] Postgres already listening on port ${port}.`);
    // Still ensure .env.local has DATABASE_URL
    await runNode(path.join(root, 'scripts', 'local-db.js'), ['start']);
  }

  await waitForPort(port, 30000);
  console.log('[dev-local] Postgres is reachable.');

  // Reload env after local-db.js wrote .env.local
  const merged = { ...parseEnvFile(path.join(root, '.env')), ...parseEnvFile(path.join(root, '.env.local')) };
  for (const [k, v] of Object.entries(merged)) process.env[k] = v;

  console.log('[dev-local] Applying schema and preparing clean install...');
  await runNode(path.join(root, 'scripts', 'init-clean.js'));

  console.log('[dev-local] Starting dev servers (npm run dev)...');
  const dev = spawn('npm run dev', {
    cwd: root,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env },
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n[dev-local] Shutting down...');
    try {
      if (!dev.killed) {
        // On Windows, sending SIGINT to shell-spawned process can be flaky; use taskkill
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(dev.pid), '/T', '/F'], { stdio: 'ignore', shell: true });
        } else {
          dev.kill('SIGINT');
        }
      }
    } catch {}
    // Stop embedded DB only if we started it? Simpler to stop it always for dev-local.
    try {
      await runNode(path.join(root, 'scripts', 'local-db.js'), ['stop']);
    } catch (err) {
      console.error('[dev-local] Failed to stop DB:', err.message);
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  dev.on('exit', async (code) => {
    if (shuttingDown) return;
    console.log(`[dev-local] dev process exited with code ${code}`);
    try {
      await runNode(path.join(root, 'scripts', 'local-db.js'), ['stop']);
    } catch (err) {
      console.error('[dev-local] Failed to stop DB:', err.message);
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[dev-local] Failed:', err.message);
  process.exit(1);
});
