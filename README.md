# Wisdom Wealth Connect — School Management System

A full-stack school management application for ICSE/ISC schools. It includes role-based login, dashboards, homework, teacher observations, marks and report cards, attendance, bus routes, student profiles, performance analytics and downloadable PDF/Excel reports.

## What is included

| Module | Capabilities |
|---|---|
| Dashboard | Role-aware totals, attendance summaries, homework status, academic averages, charts and alerts |
| Homework | Subject-wise assignments, deadlines, file attachments, student submissions, teacher grading |
| Observations | Academic, behaviour, discipline, participation, strengths, improvement areas and 1–5 rating |
| Marks | Exam-wise subject marks, automatic totals/averages/grades/percentages, ranks and report cards |
| Attendance | Daily bulk marking, absentee tracking, monthly and annual percentage calculations |
| Transport | Bus numbers, drivers, routes, stops, timings and student allocations |
| Student profiles | Contacts, parents, academics, attendance, homework, observations and bus allocation |
| Analytics | Toppers, improvement watchlist, subject averages, class comparison and grade distribution |
| Reports | PDF and Excel exports for marks, attendance, homework, observations and performance |
| Login | Separate Admin, Teacher, Student and Parent accounts with server-side permissions |

## Architecture

- **Frontend:** React 18, Vite, Tailwind CSS, React Router, Recharts, Lucide icons.
- **Backend:** Express 5, PostgreSQL (`pg`), JWT in httpOnly cookies, CSRF tokens, bcrypt password hashing, Zod validation, Multer uploads.
- **Database:** PostgreSQL 14+. Works with a local server, Docker Compose, or a hosted/Supabase PostgreSQL connection string.
- **Reports:** PDFKit and ExcelJS, generated server-side with the same role scoping as the UI.

See [API_CONTRACT.md](./API_CONTRACT.md) for every endpoint and payload.

## Quick start

### Option A — Local PostgreSQL (no Docker)

This option starts a project-local PostgreSQL cluster under `.data/postgres` and starts everything for you. It prefers an installed/portable PostgreSQL binary (set `POSTGRES_BIN_DIR` to override detection) and falls back to the bundled embedded cluster.

```powershell
npm install
npm run dev:local
```

Open <http://localhost:5173>. The script creates `.env.local`, applies the schema, creates a single administrator account and starts the API plus Vite. No students, teachers, parents or sample records are created. Press `Ctrl+C` to stop; the database process is shut down too. To manage the database separately: `npm run db:local:start`, `npm run db:local:stop`.

### Sharing the app with other computers

The dev servers bind to all network interfaces. Vite prints a **Network** URL such as `http://192.168.1.125:5173/`. Share that link with anyone on the same Wi-Fi/LAN — they can open it in their browser and sign in. Your computer must stay on and connected while the app is running.

- Make sure your PC is on the same network as the other computers.
- If a device cannot open the link, allow inbound TCP port **5173** in Windows Firewall (an allow rule for `node.exe` is created automatically the first time you run the app).
- The link uses HTTP, not HTTPS — use it on a trusted local network only. For access from outside your network, put the app behind a reverse proxy/tunnel (e.g. Cloudflare Tunnel or ngrok) and set a strong `JWT_SECRET` and a `CLIENT_ORIGIN` matching the public URL before exposing it.

### Option B — Docker Compose

```powershell
docker compose up -d
copy .env.example .env
npm install
npm run db:setup
npm run dev
```

Open <http://localhost:5173>.

### Option C — Existing PostgreSQL / Supabase

Create a database, set `DATABASE_URL` in `.env`, then:

```powershell
copy .env.example .env
# edit .env: DATABASE_URL, JWT_SECRET, CLIENT_ORIGIN
npm install
npm run db:setup
npm run dev
```

For Supabase, use the direct or pooled connection string from **Project Settings → Database**. The API uses `pg`, so transaction pooler URLs work. File uploads currently use the local `UPLOAD_DIR`; for production on a serverless host, replace that adapter with Supabase Storage or S3.

> Generate a strong `JWT_SECRET` before real use:
> `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## Fresh install and first sign-in

A clean install contains **no demo students and no sample data**. It creates exactly one administrator account:

| Email | Temporary password |
|---|---|
| `admin@wisdomwealthconnect.com` | `Admin@12345` |

The account is flagged **“change password on first login.”** Sign in, open **Profile → Change password**, and set a strong password before adding users.

### Adding accounts (recommended order)

1. **Academic Years** — Admin Console → *Academic Years* → add `2026-27` and mark it current.
2. **Classes** — Admin Console → *Classes* → add your classes (e.g. `Class IX A`).
3. **Subjects** — Admin Console → *Subjects* → add subjects (English, Mathematics, etc.).
4. **Exams** — Admin Console → *Exams* → add exam names.
5. **Teachers** — Admin Console → *Teachers* → **Add teacher**. This creates both the teacher profile and a login account. Enter a password; if left blank it defaults to `teacher123`.
6. **Parents** — Admin Console → *Parents* → **Add parent**. This creates the parent profile and a login account. Default password `parent123` if left blank.
7. **Teacher Assignments** — Admin Console → *Teacher Assignments* → assign each teacher to the classes/subjects they teach. Without this, teachers cannot mark attendance, homework or marks.
8. **Students** — go to **Students → Add student**. Fill first name and admission number; enter an email to create a login account (set its password in the form, otherwise it defaults to `student123`). To link a parent to a student, open the student's profile and use the parent linking action.

> The generic **Admin Console → Users** tab creates only a login account. Use the *Teachers*, *Parents* and *Students* screens above so the account is properly linked to a profile.

> All default passwords should be changed by the user from **Profile → Change password** after first login.

To return to this clean state at any time (this deletes all data):

```powershell
npm run db:reset
```

## Common scripts

```powershell
npm run dev          # API (watch) + Vite
npm run build        # production frontend build into dist/
npm start            # production API; serve dist/ behind nginx/IIS/Cloudflare/etc.
npm run db:setup     # apply schema + create admin if none exists
npm run db:reset     # drop everything, recreate clean install (deletes all data)
npm run test         # self-contained API integration tests (create their own fixtures)
npm run dev:local    # local DB + schema + admin + dev servers
```

## Project structure

```text
db/
  schema.sql          PostgreSQL schema, constraints and indexes
  seed.js             Legacy demo generator (not used by clean installs)
scripts/
  init-clean.js       Apply schema + create the single administrator
  setup-db.js         Apply schema only
  reset-db.js         Drop/recreate clean install
  local-db.js         Local/portable Postgres start/stop
  dev-local.js        One-command local environment
tests/
  fixtures.js         Isolated records created and removed by the test suite
server/
  app.js              Express middleware and route mounting
  index.js            Server entrypoint
  auth.js             JWT cookie auth, CSRF, password change
  access.js           Role-scoped student access helpers
  db.js               Connection pool
  routes/             One route module per domain
  reports.js          PDF/Excel generation
  upload.js           Validated file uploads
src/
  components/         Reusable UI primitives
  context/            Auth context
  lib/api.js          Typed API client
  pages/              Dashboard and module pages
```

## Deploy to Vercel (GitHub → Vercel)

The repo includes `vercel.json` and `api/index.js`, so Vercel builds the React app and runs the Express API as a serverless function on the same domain.

1. **Create a hosted PostgreSQL database** (free tier is fine): [Supabase](https://supabase.com) or [Neon](https://neon.tech). Copy its connection string.
2. **Push this folder to a GitHub repository**, then in Vercel choose **Add New → Project → Import** that repository.
3. Set these **Environment Variables** in Vercel:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Hosted Postgres connection string (must not be `127.0.0.1`) |
   | `JWT_SECRET` | A long random secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
   | `CLIENT_ORIGIN` | Your Vercel URL, e.g. `https://your-app.vercel.app` |
   | `NODE_ENV` | `production` (Vercel usually sets this automatically) |

4. Deploy. Vercel uses `npm run build` and serves `dist/`.
5. **Initialise the database once** from your computer with the same `DATABASE_URL`:

   ```powershell
   $env:DATABASE_URL='postgres://...your hosted URL...'
   npm run db:setup
   ```

   This applies the schema and creates the admin account `admin@wisdomwealthconnect.com` / `Admin@12345`. Change the password at first login.

> **Uploads:** Vercel functions can only write to `/tmp`, which is not durable between requests. File attachments work temporarily but will disappear. For real use, replace `server/upload.js` with object storage (Vercel Blob, S3 or Supabase Storage).

> **Database connections:** use the *pooled* connection string from your provider so serverless functions don't exhaust connections.

## Security notes

- Passwords are hashed with bcrypt; the API never returns password hashes.
- JWTs are stored in httpOnly, SameSite cookies; all write requests require a CSRF token header.
- Every list and detail query is scoped on the server by role, class assignment or parent link.
- Auth routes are rate-limited; Helmet sets baseline security headers.
- Uploads are size-limited, extension-checked and stored outside the frontend build.
- Audit logs record significant admin actions.

Before production deployment: set a strong JWT secret, enable HTTPS, restrict `CLIENT_ORIGIN`, change the temporary administrator password, configure nightly PostgreSQL backups, restrict upload MIME types further if required, and review retention/privacy policies for student records.

## ICSE/ISC grading

The default grade bands are `A+ ≥ 90`, `A ≥ 80`, `B+ ≥ 70`, `B ≥ 60`, `C ≥ 50`, `D ≥ 35`, `F < 35`. Exam names, subjects, classes and maximum marks are configurable from the Admin page, so schools can adapt the scheme to their own assessment pattern.
