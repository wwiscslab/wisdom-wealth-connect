import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadEnv, requireDatabaseUrl } from '../server/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function main() {
  loadEnv(root);
  const databaseUrl = requireDatabaseUrl();
  const schemaPath = path.join(root, 'db', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(sql);
    console.log('[setup-db] Schema applied successfully.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[setup-db] Failed:', err.message);
  process.exit(1);
});
