import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadEnv, requireDatabaseUrl } from '../server/env.js';
import { closePool } from '../server/db.js';
import { initCleanDatabase } from './init-clean.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const DROP_SQL = `
DO $$ DECLARE r RECORD;
BEGIN
  -- drop views first
  FOR r IN (SELECT table_name FROM information_schema.views WHERE table_schema = 'public' AND table_name IN ('marks_view')) LOOP
    EXECUTE 'DROP VIEW IF EXISTS ' || quote_ident(r.table_name) || ' CASCADE';
  END LOOP;
END $$;

DROP TABLE IF EXISTS
  audit_logs,
  bus_allocations,
  bus_stops,
  buses,
  attendance,
  observations,
  homework_submissions,
  homework_attachments,
  homework,
  marks,
  exams,
  teacher_assignments,
  student_parents,
  students,
  parents,
  classes,
  teachers,
  subjects,
  academic_years,
  users
CASCADE;

DROP FUNCTION IF EXISTS grade_from_percentage(NUMERIC) CASCADE;
DROP FUNCTION IF EXISTS set_updated_at() CASCADE;
DROP TYPE IF EXISTS submission_status CASCADE;
DROP TYPE IF EXISTS attendance_status CASCADE;
DROP TYPE IF EXISTS user_role CASCADE;
DROP TYPE IF EXISTS gender_type CASCADE;
`;

async function main() {
  loadEnv(root);
  const databaseUrl = requireDatabaseUrl();
  const schemaPath = path.join(root, 'db', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    console.log('[reset-db] Dropping existing objects...');
    await client.query(DROP_SQL);
    console.log('[reset-db] Applying schema...');
    await client.query(schemaSql);
  } finally {
    await client.end();
  }

  console.log('[reset-db] Creating clean install...');
  await initCleanDatabase();
  await closePool();
  console.log('[reset-db] Done. No demo data was added.');
}

main().catch(async (err) => {
  console.error('[reset-db] Failed:', err.message);
  try { await closePool(); } catch {}
  process.exit(1);
});
