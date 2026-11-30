# Backend foundation

Status: **Authentication, availability, appointment lifecycle, schedule-management API and trusted expiry runner implemented**

## Runtime architecture

- Express 5 API, versioned under `/api/v1`.
- Zod environment parsing and validation. Supabase URL and publishable key must be supplied together.
- Helmet security headers, explicit CORS allowlist (supporting `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`), JSON body-size limit and global rate limit.
- Supabase Auth access-token verification using the Supabase project URL and publishable/anon key.
- Consistent JSON error responses and a not-found handler with mapped PostgreSQL RPC error codes (`42501` to 403, `P0002`/`23503` to 404, `55000`/`23505` to 409).
- Graceful HTTP server shutdown on SIGINT/SIGTERM.
- Client API helper that obtains the current Supabase access token and attaches it to API requests.
- Browser email/password sign-up, sign-in, session persistence, sign-out and password recovery, including the recovery-session password update screen. See [authentication setup](../authentication.md).

## Available endpoints

### `GET /api/v1/clinic-admin/analytics`

Comprehensive appointment analytics for clinics administered by the authenticated caller. Supports date filtering (max 93 days), clinic scoping, and doctor-level metrics with search, pagination, and sorting.

### `GET /api/v1/clinic-admin/patients`

Clinic-scoped patient directory for administered clinics with appointment counts and last appointment dates.

### `GET /api/v1/patient/profile` and `PUT /api/v1/patient/profile`

Patient self-service profile management. The GET endpoint returns profile attributes for the authenticated patient. The PUT endpoint atomically synchronizes `public.profiles` and `public.patients` with validated full name and E.164 phone number via `bootstrap_patient_profile`. Email is immutable and selected directly from `auth.users`.

### `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id`, `POST /api/v1/notifications/read-all`

Persistent in-app notifications. Read access is constrained to the authenticated caller's profile via RLS (`profile_id = auth.uid()`). Updates are restricted by column-level grants (`is_read`, `read_at`), preventing tampering with notification content. Supports unread filtering, pagination, single-item read marking, and bulk mark-all-read.

### `GET /api/v1/health`

Returns API status, timestamp and whether Supabase Auth configuration is present. It does not return environment values, credentials or database contents. This is a process/configuration health endpoint, not a full database readiness check.

### `GET /api/v1/discovery?specialty=<text>&city=<text>`

Public directory backed by the safe discovery views. Returns active clinics, approved doctor affiliations and active services matching the optional filters. It does not fabricate results.

### `GET /api/v1/availability?serviceId=<uuid>&date=YYYY-MM-DD`

Public database-backed availability. The date is interpreted in the selected clinic's IANA timezone. The RPC applies clinic/doctor schedules, exceptions, breaks, unavailability, service duration/interval/buffers and cross-clinic doctor claims.

### `POST /api/v1/doctors/onboard`

Authenticated doctor onboarding. Requires full name, E.164 phone, clinic, specialization and service name. Creates a doctor profile and a pending clinic affiliation; it never makes the doctor discoverable or bookable by itself.

### Doctor affiliation review

- `GET /api/v1/doctor-affiliations/pending` — clinic-admin-only list of pending doctor affiliations for clinics administered by the caller. Uses a privileged, clinic-scoped RPC so doctor profile details do not need broader profile-table read access.
- `POST /api/v1/doctor-affiliations/:id/review` — approve or reject a pending affiliation. The database checks clinic membership, prevents self-approval, and records an audit event.

### Schedule management

- `GET /api/v1/schedules/targets` — authenticated, caller-scoped list of clinic hours and approved doctor affiliations the user is allowed to manage.
- `PUT /api/v1/schedules/clinics/:clinicId/operating-hours` — clinic-admin-only weekly operating sessions.
- `PUT /api/v1/schedules/clinics/:clinicId/booking-policy` — clinic-admin-only confirmation mode (`instant` or `doctor_approval`) and patient cancellation cutoff (0–10,080 minutes). Changes apply to new bookings only; existing appointment snapshots are immutable.
- `PUT /api/v1/schedules/doctor-affiliations/:affiliationId/weekly-schedule` — assigned-doctor or clinic-admin weekly schedule sessions.

Both write endpoints accept a `sessions` array containing `weekday` (1–7), `starts_at_local`, `ends_at_local`, `effective_from` and optional `effective_to`. Sessions cannot overlap for the same weekday/effective range. The database uses the clinic IANA timezone, checks future confirmed/pending appointments against the proposed weekly schedule, and returns a conflict list. Existing appointments are not cancelled or rewritten. Schedule edits acquire the same doctor advisory locks as booking commands, preventing a booking from racing past a schedule change. Successful edits are audited.

### `POST /api/v1/appointments`

Authenticated patient booking. Requires `serviceId`, ISO `startAt` including an explicit timezone offset, and a 16–128 character `idempotencyKey`. The API forwards the verified user's access token to the database RPC; patient identity is derived from `auth.uid()`.

### `GET /api/v1/appointments/mine`

Authenticated appointment history. Patient records are filtered by the patient row resolved from the verified token; doctor/clinic-admin visibility remains constrained by database RLS.

### Appointment actions

All require a verified Supabase bearer token:

- `POST /api/v1/appointments/:id/approve` — assigned doctor or clinic admin.
- `POST /api/v1/appointments/:id/reject` — assigned doctor or clinic admin; optional reason.
- `POST /api/v1/appointments/:id/cancel` — owning patient with idempotency key, or clinic admin with a reason.
- `POST /api/v1/appointments/:id/reschedule` — owning patient or clinic admin; requires offset-aware `startAt` and idempotency key. Week 01 keeps the same service/doctor.
- `POST /api/v1/appointments/:id/complete` — assigned doctor only.
- `POST /api/v1/appointments/:id/no-show` — assigned doctor or clinic admin, at least 15 minutes after start.

### `GET /api/v1/auth/me`

Requires `Authorization: Bearer <supabase_access_token>`. The API verifies the token with Supabase Auth and returns only the authenticated user's Auth ID and email. It does not trust a user ID supplied in the request body.

## Environment

Copy `server/env.example` to `server/.env` and configure the Supabase URL, publishable key, and optional Brevo SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`). Ordinary API requests use the publishable key plus the verified user's bearer token. `SUPABASE_SERVICE_ROLE_KEY` is optional and must be configured only on the server if you run the trusted expiry job; it must never be exposed through `VITE_*` or sent to browsers.

Copy `client/.env.example` to `client/.env` when configuring browser-side Supabase features. Browser variables must never contain a Supabase service-role key.

Allowed browser origins are taken from `CORS_ORIGINS` (comma-separated) or default to `CLIENT_URL`. Add deployed frontend origins explicitly; do not use a wildcard in production.

## Commands

Server:

```powershell
cd server
npm ci
npm test
npm run dev
```

Client:

```powershell
cd client
npm ci
npm run build
npm run dev
```

The Vite development server proxies `/api` to `http://localhost:5000`.

## Automated tests and CI

The server test suite uses Node's built-in test runner across 18 test suites (**161 / 161 automated backend tests passing, 100% pass rate**). It covers health response shape, 404 behavior, missing and invalid bearer tokens, verified identity response, approved and rejected CORS origins (including preflight `PUT` methods), availability RPC, booking, cancellation, rescheduling, completion, no-show, doctor onboarding, affiliation reviews, schedule management, patient profile management, in-app notifications, Brevo SMTP transactional email delivery, comprehensive analytics, and lifecycle scenario behaviors.

GitHub Actions runs server tests, frontend ESLint and a client production build for pushes and pull requests targeting `main`.

## Database and lifecycle security

The database command layer implements authenticated patient booking, idempotency, doctor-wide advisory locking, 30-minute approval holds, approval/rejection, patient/admin cancellation, linked rescheduling, doctor completion, 15-minute gated doctor/admin no-show, comprehensive clinic analytics, persistent in-app notifications, and a service-role-only pending expiry worker across 24 version-controlled linear migrations (22 applied to hosted Supabase, 2 pending). Browser roles cannot directly mutate appointment lifecycle tables.

The expiry worker can be run as a Render Cron Job (or another trusted scheduler) every minute with command `cd server && npm ci && npm run expire:pending`. Configure `SUPABASE_SERVICE_ROLE_KEY` only in the cron/server secret environment. The job is safe to retry; booking and approval commands also enforce expiry inline, so the worker is cleanup rather than the booking correctness boundary.

The patient-facing client supports live clinic discovery, service availability, booking, appointment history, cancellation, linked rescheduling, self-service profile management, and persistent notifications. Doctors manage appointments, weekly working shifts with recurring break intervals, and unavailable dates. Clinic administrators manage doctor rosters, review affiliation applications, configure booking confirmation and cancellation policies, oversee appointments, perform administrative doctor reassignments, and analyze clinic operational metrics. Pending migrations `20261130160000_clinic_admin_comprehensive_analytics.sql` and `20261130170000_persistent_notifications.sql` are locally validated on PostgreSQL 17 and ready for deployment on the hosted Supabase instance.
