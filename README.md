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
- `GET /api/v1/discovery` and `GET /api/v1/availability` — public clinic/doctor/service search and real schedule-based slot lookup.
- `POST /api/v1/appointments/*` — authenticated booking, approval/rejection, cancellation, rescheduling, completion and no-show commands.
- Zod environment validation, Helmet, explicit CORS allowlist, JSON body limit, rate limiting and consistent errors.
- Node built-in HTTP tests for the API foundation.
- GitHub Actions checks for server tests and client production build.

See [backend documentation](docs/backend/README.md) and the [Supabase authentication setup guide](docs/authentication.md).

## Database documentation

Start with [the database documentation index](docs/database/README.md). The approved ERDs are in `docs/erd/`.

The canonical database inventory and implementation baseline are documented in docs/database/. The Week 01 migrations create 29 core tables, apply least-privilege RLS and safe public discovery views, and add authenticated patient bootstrap, caller-bound doctor onboarding with pending clinic approval, service-role-only clinic-admin provisioning, a schedule-aware availability RPC, atomic booking and lifecycle commands, a service-role-only pending expiry worker, authenticated clinic-hours/doctor-schedule replacement commands, clinic booking-policy management, and caller-scoped schedule editor context. Schedule updates serialize with booking writers and return future appointment conflicts without changing existing bookings. Full local Supabase validation and concurrency stress tests remain.

## Implementation status

- [x] React/Vite project setup and patient-facing landing page.
- [x] Express API foundation and Supabase Auth token verification.
- [x] Authenticated client API helper.
- [x] Email/password sign-up, sign-in, sign-out and password recovery UI.
- [x] API tests and CI workflow.
- [x] Multi-clinic database relationship design and review documentation.
- [x] Week 01 core schema migration checked by PostgreSQL 17 CI.
- [x] Least-privilege RLS baseline and public discovery views checked by CI.
- [x] Authenticated patient bootstrap function checked with a synthetic Auth identity.
- [x] Trusted doctor onboarding and service-role-only clinic-admin provisioning functions migration/permission checks passed.
- [x] Clinic-admin doctor affiliation review, clinic-scoped pending-request listing, audit trail and self-approval prevention.
- [x] Clinic-admin UI to approve/reject pending doctor affiliation requests.
- [x] Authenticated doctor onboarding application; new clinic affiliations remain hidden until clinic-admin approval.
- [x] Database-backed schedule availability and atomic idempotent booking commands; synthetic behavior tests passed.
- [x] Assigned-doctor/clinic-admin approval and rejection commands; synthetic behavior tests passed.
- [x] Express API routes for public availability, authenticated booking, approval/rejection, cancellation, rescheduling, completion and no-show.
- [x] Targeted concurrent double-booking test: two simultaneous patients competing for one doctor slot result in exactly one successful booking.\n- [ ] Broader authorization-negative matrix and high-volume concurrency stress tests.
- [x] Live clinic/doctor/service discovery backed by safe Supabase views.
- [x] Patient-facing search, availability lookup and booking UI connected to the API.
- [x] Database-backed service availability function authored with schedule precedence, breaks, unavailability, buffers and cross-clinic claim checks.
- [x] Patient cancellation with clinic cutoff/admin override and idempotency.
- [x] Assigned-doctor completion and doctor/clinic-admin no-show workflows.
- [x] Linked rescheduling in instant and doctor-approval modes, with replacement approval/rejection semantics.
- [x] Role-aware appointment actions for doctors (approve/reject/complete/no-show) and clinic admins (approve/reject/no-show), enforced again by database authorization.
- [x] Trusted clinic operating-hours and doctor weekly-schedule mutation RPCs, authenticated API routes, conflict reports and audit events.
- [ ] Full clinic management dashboards for service configuration and advanced analytics.
- [x] Service-role-only pending expiry worker and server cron command.
- [ ] Full concurrency stress tests.
- [x] Frontend weekly schedule editor for clinic administrators and doctors, with clinic-local times and appointment conflict feedback.
- [x] Clinic-admin booking policy controls for instant/doctor approval and cancellation cutoff; existing appointments retain their policy snapshots.
- [x] Clinic-scoped appointment analytics with date filters and status aggregates.
- [ ] Expanded patient and clinic dashboards for profile and analytics.
- [ ] Storage, verification, notification, review and audit workflows.

The landing-page search now queries live Supabase discovery views, displays only approved doctor services, retrieves real availability, and submits bookings through the trusted API. It shows an empty state when no clinic records are configured; it does not fabricate clinics or doctors.


## Local database development

The Supabase CLI configuration is in `supabase/config.toml`. Install the Supabase CLI and Docker Desktop, then use:

```powershell
supabase start
supabase db reset
```

The core schema migration starts fail-closed; scoped reads and safe public discovery views keep direct lifecycle writes denied. Patient and doctor bootstrap functions are available to authenticated users; doctor clinic affiliation remains pending until clinic approval. Clinic-admin provisioning is service_role-only. The availability RPC applies approved schedule precedence and claim checks. Atomic patient booking, doctor/admin approval/rejection, patient/admin cancellation, doctor completion and scoped no-show use trusted database RPCs through Express. Rescheduling is implemented for the same service/doctor. A trusted expiry runner is available as `npm run expire:pending` and should be scheduled every minute with `SUPABASE_SERVICE_ROLE_KEY` configured only in the server/cron environment. Do not link or push migrations to the connected project until the disposable local validation and explicit live-database approval are complete.

GitHub Actions also runs a PostgreSQL 17 schema verification job against a disposable CI database.
