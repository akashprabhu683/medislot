# MEDISLOT — Test Cases and Execution Results

This document presents the complete catalog of verified test cases, automated test suites, hosted database assertions, and browser integration scenarios for the MEDISLOT healthcare scheduling platform. All test scenarios are derived directly from executable tests in `server/test/`, database verification scripts, and live environment checks.

---

## 1. Executive Summary & Test Statistics

- **Total Backend Automated Tests (`node --test`)**: 161
- **Backend Test Suites**: 18
- **Backend Pass Rate**: **100% (161 / 161 Passed, 0 Failed, 0 Skipped)**
- **Frontend ESLint Status**: **PASSED (0 errors, 0 warnings)**
- **Frontend Production Build (`vite build`)**: **PASSED (built in 27.78s)**
- **Database Schema Verification (`scripts/db/validate_gap1_pg.js`)**: **PASSED (all 22 migrations applied in sequence on PostgreSQL 17)**
- **Git Diff Hygiene (`git diff --check`)**: **PASSED (0 whitespace errors)**

### Test Execution Summary by Suite

| Suite File | Tests | Status | Domain Verified |
| :--- | :---: | :---: | :--- |
| `api.test.js` | 31 | **PASS** | HTTP foundation, Helmet headers, CORS allowlist, rate limiting, and route error mapping |
| `auth-profile-invariants.test.js` | 3 | **PASS** | Caller token identity, profile-user invariants, and role assignment isolation |
| `clinic-admin-appointment-reassignment.test.js` | 6 | **PASS** | Reassignment RPC, doctor eligibility, specialization matching, and audit trail logging |
| `clinic-admin-comprehensive-analytics.test.js` | 4 | **PASS** | Date range aggregation (max 93 days), doctor performance metrics, sorting, and pagination |
| `clinic-admin-doctor-management.test.js` | 6 | **PASS** | Doctor roster listing, active status toggle, and service fee/duration updates |
| `clinic-admin-patient-directory.test.js` | 17 | **PASS** | Clinic-scoped patient directory, cross-clinic isolation, and patient appointment history |
| `clinic-admin-specialization-management.test.js` | 9 | **PASS** | Clinic specialization associations, public discovery sync, and active service deletion guard |
| `clinic-admin-workflow.test.js` | 6 | **PASS** | Affiliation review approval/rejection, operating hours, and booking confirmation policy |
| `clinic-analytics.test.js` | 3 | **PASS** | Baseline appointment metrics, clinic admin role check, and date validation |
| `doctor-workflow.test.js` | 4 | **PASS** | Doctor profile, multi-clinic affiliations, appointment approvals, and early no-show rejection |
| `email-service.test.js` | 25 | **PASS** | Brevo SMTP transporter, multi-role templates (booking, cancel, reschedule, decision), error fail-safe |
| `integrated-lifecycle.test.js` | 6 | **PASS** | End-to-end appointment lifecycle states, cutoff enforcement, and atomic linked reschedule |
| `local-checks-e2e.test.js` | 3 | **PASS** | End-to-end local discovery, slot availability, and booking claims |
| `notifications.test.js` | 7 | **PASS** | In-app notification creation, multi-role dispatch, deduplication, unread filtering, and read state |
| `patient-booking-authorization.test.js` | 10 | **PASS** | Patient token enforcement, booking claim idempotency, slot conflicts, and auto-bootstrap |
| `patient-profile.test.js` | 6 | **PASS** | Patient profile GET/PUT, role guard, E.164 phone validation, database-level email immutability |
| `patient-workflow-integration.test.js` | 3 | **PASS** | Mocked discovery & booking + hosted Supabase Phase 2 catalog integration |
| `schedule-management.test.js` | 12 | **PASS** | Clinic hours, doctor shifts, shift breaks, date unavailabilities, and timezone parsing |
| **Total** | **161** | **100% PASS** | **18 Suites** |

---

## 2. Verification Types Defined

1. **Automated (Unit / Route Integration)**: Executed via the Node.js native test runner (`node --test`) with in-memory Express instances and mocked RPC interfaces to assert status codes, headers, and payload structures.
2. **Database (Hosted Read-Only & Local PG Cluster)**:
   - Local validation via `scripts/db/validate_gap1_pg.js` executes against a temporary PostgreSQL 17 cluster, applying all 22 migrations in order.
   - Hosted queries verify Phase 2 clinics, specializations, and doctor affiliations.
3. **Frontend Production Checks**: Static code quality verified via ESLint (`npm run lint`) and production asset bundling via Vite (`npm run build`).

---

## 3. Detailed Test Module Breakdown

### 3.1 Authentication, Security & Health (TC-AUTH)
- **TC-AUTH-01**: `GET /api/v1/health` returns HTTP 200 without exposing secrets.
- **TC-AUTH-02**: Unknown routes return structured HTTP 404 with code `NOT_FOUND`.
- **TC-AUTH-03**: Protected endpoints reject missing Bearer token with HTTP 401 `AUTH_REQUIRED`.
- **TC-AUTH-04**: Protected endpoints reject malformed or expired Bearer token with HTTP 401.
- **TC-AUTH-05**: Token verification returns verified `userId` and `email` without trusting client-supplied user ID.
- **TC-AUTH-06**: Unapproved browser origins are blocked by CORS (no `Access-Control-Allow-Origin`).
- **TC-AUTH-07**: Configured browser origins (`CLIENT_URL`, `CORS_ORIGINS`) receive CORS headers and preflight approval.
- **TC-AUTH-08**: Health check and OPTIONS preflight requests are exempted from IP rate limiting.
- **TC-AUTH-09**: Non-admin callers receive HTTP 403 `CLINIC_ADMIN_REQUIRED` on admin routes.
- **TC-AUTH-10**: Non-doctor callers receive HTTP 200 with `isDoctor: false` and empty affiliations on doctor profile endpoint.

### 3.2 Patient Profile Management (TC-PROFILE)
- **TC-PROFILE-01**: `GET /api/v1/patient/profile` rejects unauthenticated requests with HTTP 401 `AUTH_REQUIRED`.
- **TC-PROFILE-02**: `GET /api/v1/patient/profile` returns patient profile attributes (`full_name`, `email`, `phone_number`) for caller derived from `auth.uid()`.
- **TC-PROFILE-03**: `PUT /api/v1/patient/profile` rejects non-patient callers with HTTP 403 `FORBIDDEN`.
- **TC-PROFILE-04**: `PUT /api/v1/patient/profile` validates full name (2–100 chars) and E.164 phone formatting (`^\+[1-9]\d{7,14}$`), rejecting invalid formats with HTTP 400.
- **TC-PROFILE-05**: `PUT /api/v1/patient/profile` synchronizes `public.profiles` and `public.patients` atomically via `bootstrap_patient_profile` RPC.
- **TC-PROFILE-06**: `PUT /api/v1/patient/profile` enforces email immutability; email is pulled directly from `auth.users` and cannot be altered via this endpoint.

### 3.3 Persistent In-App Notifications (TC-NOTIF)
- **TC-NOTIF-01**: `GET /api/v1/notifications` returns persistent notifications filtered strictly to the caller's `profile_id` via Row-Level Security.
- **TC-NOTIF-02**: `GET /api/v1/notifications` supports `unreadOnly=true` filtering and `limit` pagination, returning accurate `unread_count`.
- **TC-NOTIF-03**: `PATCH /api/v1/notifications/:id` updates `is_read` to `true` and records `read_at = now()`.
- **TC-NOTIF-04**: `PATCH /api/v1/notifications/:id` returns HTTP 404 when notification ID is missing or belongs to another user.
- **TC-NOTIF-05**: Column-level update permissions (`GRANT UPDATE (is_read, read_at)`) prevent users from tampering with title, message, type, role, or references.
- **TC-NOTIF-06**: `POST /api/v1/notifications/read-all` marks all unread notifications for caller as read in a single atomic operation.
- **TC-NOTIF-07**: Multi-role dispatch records in-app notifications independently of email transporter status (fail-safe decoupling).

### 3.4 Multi-Role Email Service (TC-EMAIL)
- **TC-EMAIL-01**: Nodemailer transporter initializes cleanly with Brevo SMTP configuration (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`).
- **TC-EMAIL-02**: When SMTP is unconfigured, email delivery logs a diagnostic notice and returns safely without throwing.
- **TC-EMAIL-03**: New booking dispatches confirmation to patient, pending alert to doctor, and notification to clinic administrators.
- **TC-EMAIL-04**: Appointment cancellation dispatches notification with reason to patient, doctor, and clinic administrators.
- **TC-EMAIL-05**: Rescheduling dispatches new slot details and confirmation to patient, doctor, and clinic administrators.
- **TC-EMAIL-06**: Doctor approval and rejection dispatch corresponding decision notifications with reason tracking.
- **TC-EMAIL-07**: Deduplication logic prevents sending duplicate emails to the same recipient address for a single event.
- **TC-EMAIL-08**: Actor duplicate suppression prevents an acting doctor or admin from receiving redundant self-notifications.
- **TC-EMAIL-09**: SMTP network or authentication failures are caught and logged; failures never abort appointment database transactions.

### 3.5 Public Discovery & Availability (TC-DISC & TC-AVAIL)
- **TC-DISC-01**: Public discovery returns only clinics with active, approved doctor services.
- **TC-DISC-02**: Filters clinics by medical specialization (case-insensitive substring match).
- **TC-DISC-03**: Filters clinics by city name (e.g. `Bengaluru`, `Chennai`).
- **TC-DISC-04**: Hosted Supabase integration returns Phase 2 clinics (Metro Health Center, Sunrise Specialty Clinic) and doctors (Dr. Anita Sharma, Dr. Rajesh Patel).
- **TC-AVAIL-01**: `GET /api/v1/availability` calculates bookable slots using clinic IANA timezone, doctor shifts, breaks, unavailable dates, and existing claims.
- **TC-AVAIL-02**: Rejects queries with missing `serviceId` or invalid date with HTTP 400 `INVALID_QUERY`.

### 3.6 Patient Booking & Lifecycle (TC-APPT)
- **TC-APPT-01**: Patient creates appointment with idempotency key; returns HTTP 201 with booking reference and status `confirmed` (instant) or `pending` (doctor approval).
- **TC-APPT-02**: Concurrent booking attempts for the same slot serialize safely via `SELECT FOR UPDATE` row locks; winner receives HTTP 201, loser receives HTTP 409 `SLOT_UNAVAILABLE`.
- **TC-APPT-03**: Duplicate idempotency key with conflicting payload returns HTTP 409 `IDEMPOTENCY_KEY_REUSED`.
- **TC-APPT-04**: Booking timestamps without explicit timezone offsets are rejected with HTTP 400.
- **TC-APPT-05**: Doctor approves pending appointment; status transitions to `confirmed`.
- **TC-APPT-06**: Doctor rejects pending appointment with mandatory reason; status transitions to `rejected`.
- **TC-APPT-07**: Patient cancels appointment before cancellation cutoff; slot is atomically released.
- **TC-APPT-08**: Cancellation after clinic-configured cutoff threshold returns HTTP 409 `CANCELLATION_CUTOFF_PASSED`.
- **TC-APPT-09**: Rescheduling atomically cancels original appointment and claims new slot, preserving policy snapshot.
- **TC-APPT-10**: Assigned doctor marks appointment as completed; non-doctor callers receive HTTP 403 / 42501.
- **TC-APPT-11**: Doctor or clinic admin marks appointment as no-show after 15-minute grace window has elapsed.
- **TC-APPT-12**: No-show recorded within 15 minutes of scheduled start is rejected with HTTP 409 `NO_SHOW_NOT_YET_ELIGIBLE`.

### 3.7 Schedule & Operating Policy Management (TC-SCHED)
- **TC-SCHED-01**: Clinic operating hours replaced via `PUT /api/v1/schedules/clinics/:id/operating-hours` with conflict checking.
- **TC-SCHED-02**: Clinic booking policy (`instant` vs `doctor_approval`) and cancellation cutoff updated via `PUT /api/v1/schedules/clinics/:id/booking-policy`.
- **TC-SCHED-03**: Doctor weekly shifts configured with start/end times and recurring break intervals (e.g. lunch breaks).
- **TC-SCHED-04**: Break intervals outside working shift hours or with inverted times are rejected with HTTP 400 `INVALID_SCHEDULE`.
- **TC-SCHED-05**: Date-specific doctor unavailability added with operational reason (`POST /api/v1/schedules/.../unavailable-dates`).
- **TC-SCHED-06**: Date-specific unavailability removed via `DELETE /api/v1/schedules/.../unavailable-dates/:date`.

### 3.8 Clinic Administration, Roster & Reassignment (TC-ADMIN)
- **TC-ADMIN-01**: Clinic admin views doctor roster with verification status, active toggle, and services.
- **TC-ADMIN-02**: Clinic admin deactivates/reactivates doctor affiliation without affecting global Auth account.
- **TC-ADMIN-03**: Clinic admin updates service consultation fees, durations, and slot intervals with validation bounds.
- **TC-ADMIN-04**: Clinic admin approves/rejects pending doctor affiliation application; self-approval strictly blocked.
- **TC-ADMIN-05**: Clinic admin reassigns appointment to another eligible doctor offering the same specialization; old claim released, new claim established atomically with audit trail.
- **TC-ADMIN-06**: Reassignment rejects specialty mismatch, inactive affiliations, or slot conflicts with HTTP 400/409.
- **TC-ADMIN-07**: Comprehensive analytics endpoint aggregates metrics, completion rates, daily/weekly trends, and doctor performance across custom date ranges (up to 93 days).
- **TC-ADMIN-08**: Patient directory endpoint returns clinic-scoped patient list with appointment history, enforcing cross-clinic isolation.

---

## 4. Test Execution Commands

```powershell
# Run the complete backend test suite (161 tests across 18 suites)
cd server
npm test

# Run individual test suites
node --test test/patient-profile.test.js
node --test test/notifications.test.js
node --test test/email-service.test.js
node --test test/patient-workflow-integration.test.js
node --test test/clinic-admin-comprehensive-analytics.test.js
node --test test/schedule-management.test.js

# Frontend linting (ESLint)
cd ../client
npm run lint

# Frontend production build
npm run build
```
