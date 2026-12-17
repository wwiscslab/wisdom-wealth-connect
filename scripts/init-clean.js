import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { loadEnv, requireDatabaseUrl } from '../server/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(__dirname, '..');

// A clean install ships with exactly one account. Change this password at
// first sign-in (the account is flagged with must_change_password).
export const ADMIN_EMAIL = 'admin@wisdomwealthconnect.com';
export const ADMIN_PASSWORD = 'Admin@12345';

export async function initCleanDatabase() {
  loadEnv(root);
  const databaseUrl = requireDatabaseUrl();
  const schemaSql = fs.readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8');

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(schemaSql);

    const existing = await client.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    if (existing.rowCount > 0) {
      console.log('[init-clean] Schema applied. Existing administrator left unchanged.');
      return;
    }

    const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await client.query(
      `INSERT INTO users (email, password_hash, full_name, role, active, must_change_password)
       VALUES ($1, $2, 'School Administrator', 'admin', TRUE, TRUE)`,
      [ADMIN_EMAIL, hash]
    );
    console.log('[init-clean] Clean install ready.');
  } finally {
    await client.end();
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  initCleanDatabase()
    .then(() => console.log(`[init-clean] Administrator: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`))
    .catch((err) => {
      console.error('[init-clean] Failed:', err.message);
      process.exit(1);
    });
}
