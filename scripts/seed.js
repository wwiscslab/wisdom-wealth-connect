import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../server/env.js';
import { closePool } from '../server/db.js';
import { seedDatabase } from '../db/seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function main() {
  loadEnv(root);
  await seedDatabase();
  await closePool();
}

main().catch(async (err) => {
  console.error('[seed] Failed:', err.message);
  try { await closePool(); } catch {}
  process.exit(1);
});
