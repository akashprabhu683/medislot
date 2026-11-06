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

The 44-table inventory records columns explicitly confirmed by the ERDs. It is not a complete physical schema and must not be treated as executable SQL. Missing business attributes, constraints, lifecycle values and authorization details must not be guessed.

## Implementation status

- [x] React/Vite project setup and patient-facing landing page.
- [x] Express API foundation and Supabase Auth token verification.
- [x] Authenticated client API helper.
- [x] Email/password sign-up, sign-in, sign-out and password recovery UI.
- [x] API tests and CI workflow.
- [x] Multi-clinic database relationship design and review documentation.
- [ ] Complete approved physical column specification and SQL migrations.
- [ ] Authenticated profile bootstrap and approved role catalogue.
- [ ] Tenant-aware RLS policies and authorization tests.
- [ ] Clinic/doctor discovery backed by real database records.
- [ ] Availability calculation and transactional appointment booking.
- [ ] Patient and clinic dashboards.
- [ ] Storage, verification, notification, review and audit workflows.

The current landing-page search is a UI prototype. It does not create bookings or display fabricated clinic results.
