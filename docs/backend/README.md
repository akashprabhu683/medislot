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

Patient self-service profile management. `GET` returns `profiles` and `patients` attributes for `req.auth.user.id` (`Cache-Control: private, no-store`). `PUT` validates `fullName` (1–120 chars) and `phoneE164` (`^\+[1-9][0-9]{7,14}$`) and atomically synchronizes `public.profiles`, `public.patients`, and `public.user_roles` via `bootstrap_patient_profile`. Email is immutable and derived from `auth.users`.

### `GET /api/v1/doctor/profile` and `PUT /api/v1/doctor/profile`

Doctor profile management (requires `doctor` role via `current_user_has_role('doctor')` and `current_doctor_id()`). `GET` returns personal contact details, `professionalTitle`, `bio`, specializations, clinic affiliations, services, and active weekly schedules. `PUT` updates only `full_name` and `phone_e164` on `public.profiles` and rejects restricted professional/role fields (`email`, `role`, `professionalTitle`, `specializations`, `affiliations`, `clinics`, `isActive`, `doctorId`) with HTTP 403 `UNAUTHORIZED_FIELD_EDIT`.

### `GET /api/v1/clinic-admin/profile` and `PUT /api/v1/clinic-admin/profile`

Clinic administrator profile management (requires `clinic_admin` role). `GET` returns personal contact details, active clinic memberships (`public.clinic_admins` + `public.clinics`), and RLS-scoped audit activity (`public.audit_logs`, up to 30 recent entries filtered to authorized clinics). `PUT` updates only `full_name` and `phone_e164` on `public.profiles` and rejects restricted role/clinic fields with HTTP 403 `UNAUTHORIZED_FIELD_EDIT`.

### `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `POST /api/v1/notifications/mark-all-read`

Persistent in-app notifications. Read access is constrained to the authenticated caller's profile via RLS (`profile_id = auth.uid()`). Updates are restricted by column-level grants (`is_read`, `read_at`), preventing tampering with notification content. Supports `limit` and `offset` pagination, single-item read marking (`PATCH .../read` with no request body), and bulk mark-all-read (`POST .../mark-all-read` via `mark_all_notifications_read()`).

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

Authenticated appointment history reused by both Patient and Doctor profile pages (`RoleProfilePage.jsx`) and dashboards. Patient-only callers are explicitly filtered by `current_patient_id()`; doctor and clinic-admin visibility is enforced by the `appointments_select_authorized` RLS policy (`can_access_appointment(id)`). When nested service/clinic/doctor relations are masked by RLS, `enrichAppointmentServices()` supplements display metadata from `public_doctor_services`, `public_clinics`, and `public_doctor_clinics` without bypassing RLS.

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

## Architecture & Role-Based Profile Flow

MEDISLOT runs as a decoupled stack:
- **Frontend (Vercel)**: React 19 + Vite 8 SPA (`https://medislot-lake.vercel.app`) authenticating users with Supabase Auth (GoTrue JWT) and calling the Express API with `Authorization: Bearer <token>`.
- **Backend (Render)**: Express 5 REST API validating bearer JWTs, enforcing role/field checks, and forwarding the caller's token to PostgreSQL via per-request Supabase clients so RLS always evaluates with `auth.uid()`.
- **Database (Supabase PostgreSQL 17)**: Row-Level Security (RLS), column-level grants (`GRANT UPDATE (full_name, phone_e164, avatar_path) ON public.profiles TO authenticated`), and `SECURITY DEFINER` RPCs (`search_path = ''`).

```mermaid
sequenceDiagram
    participant U as React/Vite Client (Vercel)
    participant A as Supabase Auth (GoTrue)
    participant E as Express 5 API (Render)
    participant DB as PostgreSQL 17 (RLS + RPC)

    U->>A: Sign in (email/password) -> JWT
    U->>E: GET /api/v1/{patient|doctor|clinic-admin}/profile (Bearer JWT)
    E->>A: Verify JWT -> auth.uid()
    E->>DB: Scoped query / role RPC (with user JWT)
    DB-->>E: RLS-filtered profile + role data
    E-->>U: JSON profile (Cache-Control: private, no-store)

    U->>E: GET /api/v1/appointments/mine (Patient / Doctor history)
    E->>DB: Query appointments (RLS + public view enrichment)
    DB-->>E: Scoped appointments
    E-->>U: JSON appointments + actor flags

    U->>E: PUT /api/v1/{role}/profile { fullName, phoneE164 }
    E->>E: Reject restricted fields (403) + Zod validate (400)
    E->>DB: bootstrap_patient_profile RPC or UPDATE public.profiles
    DB-->>E: Updated row
    E-->>U: 200 OK
```

## Automated tests and CI

The server test suite uses Node's built-in test runner across 19 test files (**169 / 169 automated backend tests passing**), alongside **6 / 6 client profile helper unit tests** (`node --test client/src/lib/patientProfileApi.test.js client/src/lib/profileHelpers.test.js`). It covers health response shape, 404 behavior, missing and invalid bearer tokens, verified identity response, approved and rejected CORS origins, availability RPC, booking, cancellation, rescheduling, completion, no-show, doctor onboarding, affiliation reviews, schedule management, role-based profile management (`patient`, `doctor`, `clinic_admin`), in-app notifications, Brevo SMTP transactional email delivery, comprehensive analytics, and lifecycle scenario behaviors.

GitHub Actions runs server tests, frontend ESLint, client production build, and PostgreSQL 17 migration replay checks for pushes and pull requests targeting `main`.

## Database and lifecycle security

The database command layer implements authenticated patient booking, idempotency, doctor-wide advisory locking, 30-minute approval holds, approval/rejection, patient/admin cancellation, linked rescheduling, doctor completion, 15-minute gated doctor/admin no-show, comprehensive clinic analytics, persistent in-app notifications, and a service-role-only pending expiry worker across 25 version-controlled linear migrations. Browser roles cannot directly mutate appointment lifecycle tables.

The expiry worker can be run as a Render Cron Job (or another trusted scheduler) every minute with command `cd server && npm ci && npm run expire:pending`. Configure `SUPABASE_SERVICE_ROLE_KEY` only in the cron/server secret environment. The job is safe to retry; booking and approval commands also enforce expiry inline, so the worker is cleanup rather than the booking correctness boundary.
