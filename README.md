# MEDISLOT

MEDISLOT is a multi-clinic healthcare discovery and appointment-booking application. The project uses a React/Vite client, an Express API and Supabase (PostgreSQL, Auth and Storage).

## Repository layout

```text
client/                 React + Vite application
server/                 Express API
docs/
  backend/              API architecture and setup
  database/             Approved schema reviews and migration planning
  erd/                  Approved Mermaid relationship diagrams
.github/workflows/      Continuous integration
```

## Prerequisites

- Node.js 22 or later
- npm
- A Supabase project for backend integration

## Local development

Terminal 1 — client:

```powershell
cd client
npm ci
npm run dev
```

Terminal 2 — API:

```powershell
cd server
npm ci
npm run dev
```

The Vite development server proxies `/api/*` to `http://localhost:5000`.

API health endpoint: `GET http://localhost:5000/api/v1/health`.

## Environment configuration

Copy `server/env.example` to `server/.env`. Configure both `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to enable Auth token verification.

Copy `client/.env.example` to `client/.env` when configuring browser-side Supabase features.

**Never expose a Supabase service-role key through a `VITE_*` variable or commit secrets to Git.** Browser code must use only the publishable/anon key. The server Auth verifier also uses the publishable/anon key and validates user tokens through Supabase Auth.

## Implemented API foundation

- `GET /api/v1/health` — API status and non-secret configuration status.
- `GET /api/v1/auth/me` — verifies a Supabase bearer token and returns the authenticated Auth user ID and email.
- Zod environment validation, Helmet, explicit CORS allowlist, JSON body limit, rate limiting and consistent errors.
- Node built-in HTTP tests for the API foundation.
- GitHub Actions checks for server tests and client production build.

See [backend documentation](docs/backend/README.md) and the [Supabase authentication setup guide](docs/authentication.md).

## Database documentation

Start with [the database documentation index](docs/database/README.md). The approved ERDs are in `docs/erd/`.

The canonical database inventory and implementation baseline are documented in docs/database/. The first Week 01 migration creates 29 core tables with RLS enabled and browser table privileges revoked by default. The migration is not ready for application workflows until trusted commands and least-privilege RLS policies are added and verified.

## Implementation status

- [x] React/Vite project setup and patient-facing landing page.
- [x] Express API foundation and Supabase Auth token verification.
- [x] Authenticated client API helper.
- [x] Email/password sign-up, sign-in, sign-out and password recovery UI.
- [x] API tests and CI workflow.
- [x] Multi-clinic database relationship design and review documentation.
- [x] Week 01 core physical schema migration authored and checked by PostgreSQL 17 CI (fail-closed).
- [ ] Least-privilege RLS policies and trusted database commands.
- [ ] Authenticated patient bootstrap and trusted doctor/clinic-admin provisioning.
- [ ] Authorization and booking-concurrency tests.
- [ ] Clinic/doctor discovery backed by real database records.
- [ ] Availability calculation and transactional appointment booking.
- [ ] Patient and clinic dashboards.
- [ ] Storage, verification, notification, review and audit workflows.

The current landing-page search is a UI prototype. It does not create bookings or display fabricated clinic results.


## Local database development

The Supabase CLI configuration is in `supabase/config.toml`. Install the Supabase CLI and Docker Desktop, then use:

```powershell
supabase start
supabase db reset
```

The current first migration creates the Week 01 core relational schema in a fail-closed state. It deliberately grants no direct browser table access. RLS policies and trusted booking/profile commands are the next database implementation layer. Do not link or push migrations to the connected project until the disposable local validation and explicit live-database approval are complete.

GitHub Actions also runs a PostgreSQL 17 schema verification job against a disposable CI database.
