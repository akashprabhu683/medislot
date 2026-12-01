# MEDISLOT — Test Cases and Execution Results

This document presents the complete catalog of verified test cases, automated test suites, hosted database assertions, and browser integration scenarios for the MEDISLOT healthcare scheduling platform. All test scenarios are derived directly from executable tests in `server/test/`, database verification scripts, and live environment checks.

---

## 1. Executive Summary & Test Statistics

- **Total Backend Automated Tests (`npm --prefix server test`)**: 169
- **Backend Test Files**: 19
- **Backend Pass Rate**: **100% (169 / 169 Passed, 0 Failed, 0 Skipped)**
- **Client Profile Helper Unit Tests (`node --test client/src/lib/*.test.js`)**: 6 across 2 files (**6 / 6 Passed, 0 Failed, 0 Skipped**)
- **Frontend ESLint Status (`npm --prefix client run lint`)**: **PASSED (0 errors)**
- **Frontend Production Build (`npm --prefix client run build`)**: **PASSED (built in 8.39s)**
- **Database Migration Replay (CI)**: **PASSED (all 25 migrations applied in sequence on PostgreSQL 17)**
- **Git Diff Hygiene (`git diff --check`)**: **PASSED (0 whitespace errors)**

### Test Execution Summary by Suite

| Suite File | Tests | Status | Domain Verified |
| :--- | :---: | :---: | :--- |
| `api.test.js` | 32 | **PASS** | HTTP foundation, Helmet headers, CORS allowlist, rate limiting, `/appointments/mine` enrichment fallback, and error mapping |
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
| `patient-profile.test.js` | 7 | **PASS** | Patient profile GET/PUT, `Cache-Control: private, no-store`, E.164 phone validation, unchanged-payload save, and email immutability |
| `patient-workflow-integration.test.js` | 3 | **PASS** | Mocked discovery & booking + hosted Supabase Phase 2 catalog integration |
| `role-profiles.test.js` | 4 | **PASS** | Doctor & Clinic Admin GET/PUT, role checks (`403`), clinic/audit-log isolation, and restricted-field rejection (`403 UNAUTHORIZED_FIELD_EDIT`) |
| `schedule-management.test.js` | 12 | **PASS** | Clinic hours, doctor shifts, shift breaks, date unavailabilities, and timezone parsing |
| `client/src/lib/patientProfileApi.test.js` | 3 | **PASS** | Role-specific endpoint routing (`patient`, `doctor`, `clinic_admin`) and unwrapped `apiRequest` handling |
| `client/src/lib/profileHelpers.test.js` | 3 | **PASS** | Role resolution, `#/profile/*` route authorization, input validation, and appointment status categorization |
| **Total** | **175** | **100% PASS** | **169 Backend + 6 Client Unit Tests** |

---

## 2. Verification Types & Scope Boundaries

1. **Automated Tests (Unit & Route Integration)**:
   - Executed via `node --test` (`npm --prefix server test` and `node --test client/src/lib/*.test.js`) using in-memory Express instances and mocked Supabase RPC/query clients (plus 1 hosted Supabase read-only discovery check in `patient-workflow-integration.test.js`).
2. **Database & Static Checks**:
   - GitHub Actions CI (`ci.yml` and `database-migrations.yml`) validates all 25 migrations on a fresh PostgreSQL 17 container.
   - Frontend code quality verified via ESLint (`npm --prefix client run lint`) and Vite production build (`npm --prefix client run build`).
3. **Local Manual Verification vs. Production Browser Testing**:
   - Component states in `RoleProfilePage.jsx` and `PatientProfilePanel.jsx` (read-only default mode, Edit/Save/Cancel transitions, loading/empty/error states) are verified by source inspection and helper unit tests (`patientProfileApi.test.js`, `profileHelpers.test.js`).
   - **Production Browser Testing**: Not executed as an automated browser suite in this verification pass; production deployment on Vercel/Render is not claimed as end-to-end browser-tested here.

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

### 3.2 Role-Based Profile Management & Isolation (TC-PROFILE)
- **TC-PROFILE-01**: `GET /api/v1/patient/profile` rejects unauthenticated requests with HTTP 401 `AUTH_REQUIRED` and sets `Cache-Control: private, no-store` on success.
- **TC-PROFILE-02**: `GET /api/v1/patient/profile` returns caller profile and patient details (`id`, `email`, `fullName`, `phoneE164`, `patientId`, `hasPatientRecord`) derived from `auth.uid()`.
- **TC-PROFILE-03**: `PUT /api/v1/patient/profile` validates `fullName` (1–120 chars trimmed) and `phoneE164` (`^\+[1-9][0-9]{7,14}$`), returning HTTP 400 `VALIDATION_FAILED` on invalid input and succeeding even when submitted values match existing profile values.
- **TC-PROFILE-04**: `PUT /api/v1/patient/profile` synchronizes `public.profiles` and `public.patients` atomically via `bootstrap_patient_profile` RPC while keeping `email` bound to `auth.users`.
- **TC-PROFILE-05**: `GET /api/v1/doctor/profile` rejects unauthenticated (`401`) and non-doctor (`403 DOCTOR_ROLE_REQUIRED`) callers; returns doctor credentials, specializations, clinic affiliations, services, and active schedules for authorized doctors.
- **TC-PROFILE-06**: `PUT /api/v1/doctor/profile` updates `full_name` and `phone_e164` on `public.profiles` and rejects restricted professional/role fields (`email`, `role`, `professionalTitle`, `specializations`, `affiliations`, `clinics`, `isActive`, `doctorId`) with HTTP 403 `UNAUTHORIZED_FIELD_EDIT`.
- **TC-PROFILE-07**: `GET /api/v1/clinic-admin/profile` rejects non-admin callers (`403 CLINIC_ADMIN_REQUIRED`), returns only active assigned clinics (`clinic_admins.is_active = true`), and filters `audit_logs` to authorized clinic IDs.
- **TC-PROFILE-08**: `PUT /api/v1/clinic-admin/profile` updates `full_name` and `phone_e164` on `public.profiles` and rejects restricted administrative/role fields (`email`, `role`, `roles`, `permissions`, `clinicId`, `clinics`, `isActive`) with HTTP 403 `UNAUTHORIZED_FIELD_EDIT`.
- **TC-PROFILE-09 (Frontend Helpers & UI)**: `parseProfileRoute()` blocks unauthenticated access and cross-role profile routes (`#/profile/doctor` for patient, `#/profile/clinic-admin` for doctor, `#/profile/patient` for admin); `RoleProfilePage.jsx` defaults to read-only mode with explicit **Edit Profile**, **Save**, and **Cancel** transitions plus loading, empty, and error states; `categorizeAppointments()` groups upcoming, completed, cancelled, rejected/expired, and no-show history from `/api/v1/appointments/mine`.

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
# Run the complete backend test suite (169 tests across 19 files)
npm --prefix server test

# Run client profile API and helper unit tests (6 tests across 2 files)
node --test client/src/lib/patientProfileApi.test.js client/src/lib/profileHelpers.test.js

# Run individual backend test suites
node --test server/test/patient-profile.test.js
node --test server/test/role-profiles.test.js
node --test server/test/notifications.test.js
node --test server/test/email-service.test.js
node --test server/test/patient-workflow-integration.test.js
node --test server/test/clinic-admin-comprehensive-analytics.test.js
node --test server/test/schedule-management.test.js

# Frontend linting (ESLint)
npm --prefix client run lint

# Frontend production build
npm --prefix client run build
```
