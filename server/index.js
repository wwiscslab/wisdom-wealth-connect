import os from 'node:os';
import { loadEnv, getConfig } from './env.js';
import { createApp } from './app.js';
import { getPool, closePool } from './db.js';

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    const found = list?.find((i) => i.family === 'IPv4' && !i.internal);
    if (found) return found.address;
  }
  return null;
}

loadEnv();
const cfg = getConfig();
const app = createApp();

async function start() {
  // Verify DB connectivity early for clearer errors
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    console.log('[server] database connected');
  } catch (err) {
    console.error('[server] database connection failed:', err.message);
    console.error('[server] Check DATABASE_URL or run `npm run dev:local` for a local embedded database.');
    process.exit(1);
  }

  const server = app.listen(cfg.port, '0.0.0.0', () => {
    const ip = lanAddress();
    console.log(`[server] listening on http://0.0.0.0:${cfg.port}`);
    if (ip) console.log(`[server] LAN URL: http://${ip}:${cfg.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} received, shutting down...`);
    server.close(async () => {
      await closePool().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] fatal', err);
  process.exit(1);
});
