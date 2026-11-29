> **Historical test catalogue.** The totals below describe an earlier test inventory and must not be quoted as the current test count after later analytics, patient-history and email changes. The authoritative current automated result available during this reconciliation is GitHub Actions run [#353](https://github.com/akashprabhu683/medislot/actions/runs/46262748734), where the server test job and all other three CI jobs passed at commit `0b9a8333f84eacaf9cf90705d91f699dd98259e6`. Run `npm test` in `server/` to obtain the exact current local test count. Historical hosted/browser scenarios below are dated evidence, not current hosted-state assertions.

---

# MEDISLOT — Test Cases and Execution Results

This document presents the complete catalog of verified test cases, automated test suites, hosted database assertions, and browser integration scenarios for the MEDISLOT healthcare scheduling platform. All test scenarios are derived directly from executable tests in `server/test/`, database verification scripts, and live environment checks.

---

## 1. Executive Summary & Test Statistics

- **Total Test Cases Documented**: 68
- **Automated Backend Tests (`node --test`)**: 67
- **Hosted Database Verification Queries**: 5
- **Browser / Live E2E Scenarios**: 2 (1 Passed, 1 Blocked by Environmental Preconditions)
- **Overall Status**:
  - **PASS**: 67
  - **BLOCKED**: 1 (Live Browser E2E Reassignment Workflow)
  - **FAIL**: 0

| Test Module / Feature Domain | Total Cases | Passed | Blocked | Failed | Primary Verification Type |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Authentication & RBAC** | 10 | 10 | 0 | 0 | Automated / Route Integration |
| **Clinic & Service Discovery** | 5 | 5 | 0 | 0 | Automated & Hosted Database |
| **Availability & Scheduling Engine** | 12 | 12 | 0 | 0 | Automated / Security Definer RPC |
| **Patient Booking & Lifecycle** | 12 | 12 | 0 | 0 | Automated / Concurrency Tests |
| **Doctor Workspace & Break Management** | 8 | 8 | 0 | 0 | Automated / Schedule RPC |
| **Clinic-Admin Doctor & Service Roster** | 9 | 9 | 0 | 0 | Automated / RLS & RPC |
| **Appointment Reassignment Engine** | 6 | 6 | 0 | 0 | Automated / RPC Integration |
| **Live Hosted & Browser E2E Workflows** | 6 | 5 | 1 | 0 | Live Browser & Hosted Supabase |
| **Total** | **68** | **67** | **1** | **0** | |

---

## 2. Verification Types Defined

1. **Automated (Unit / Route Integration)**: Executed via the Node.js native test runner (`node --test`) with in-memory Express instances and mocked RPC interfaces to assert status codes, headers, and payload structures.
2. **Database (Hosted Read-Only)**: Queries executed directly against the live hosted Supabase PostgreSQL 17 instance to assert schema integrity, seed rows, and RPC behavior.
3. **Browser (E2E)**: Actions performed via the React frontend UI or GoTrue Auth Admin API to verify end-to-end multi-role workflows.

---

## 3. Detailed Test Cases & Execution Results

### 3.1 Authentication, Security & Role-Based Access Control (RBAC)

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-AUTH-01** | System Health | `GET /api/v1/health` status check | Server running | HTTP 200; returns service name, timestamp, and config boolean without exposing secrets | HTTP 200; `supabaseAuthConfigured: true` returned cleanly | **PASS** | Automated (Route) |
| **TC-AUTH-02** | HTTP Routing | Unknown route error handling | Server running | HTTP 404 with structured JSON error (`NOT_FOUND`) | HTTP 404 returned with code `NOT_FOUND` | **PASS** | Automated (Route) |
| **TC-AUTH-03** | Auth Middleware | Request missing Bearer token on protected route | Protected endpoint (`/api/v1/auth/me`) | HTTP 401 with code `AUTH_REQUIRED` | HTTP 401 returned; missing token rejected | **PASS** | Automated (Route) |
| **TC-AUTH-04** | Auth Middleware | Request with malformed or invalid Bearer token | Protected endpoint | HTTP 401 with code `AUTH_REQUIRED` | HTTP 401 returned; invalid token rejected | **PASS** | Automated (Route) |
| **TC-AUTH-05** | Identity | Return caller identity from verified access token | Valid patient/doctor JWT token | HTTP 200; returns exact `userId` and `email` | HTTP 200; caller identity matches token payload | **PASS** | Automated (Route) |
| **TC-AUTH-06** | CORS Security | Reject unapproved browser origin | Origin header set to `https://untrusted.example` | No CORS headers returned; request blocked | Origin blocked; Access-Control headers omitted | **PASS** | Automated (Security) |
| **TC-AUTH-07** | CORS Security | Allow configured browser origin | Origin header set to `CLIENT_URL` / `http://localhost:5173` | HTTP 204 preflight with `PUT, PATCH, DELETE` allowed | Allowed origin accepted with standard CORS headers | **PASS** | Automated (Security) |
| **TC-AUTH-07b** | CORS Security | Production origin CORS & preflight | Origin header `https://medislot-lake.vercel.app` on `/api/v1/appointments/mine` | HTTP 204 preflight with Access-Control-Allow-Origin | Preflight succeeds with 204 and CORS headers | **PASS** | Automated (Security) |
| **TC-AUTH-07c** | Rate Limiting | Health check rate-limiting exemption | 8+ consecutive requests to `/api/v1/health` exceeding threshold | Health check never rate-limited; returns HTTP 200 | Health check returns 200; exempted from rate limiter | **PASS** | Automated (Reliability) |
| **TC-AUTH-08** | RBAC Enforcement | Non-clinic-admin accessing admin endpoints | Authenticated patient or non-admin doctor token | HTTP 403 with code `CLINIC_ADMIN_REQUIRED` | HTTP 403 returned across all admin routes | **PASS** | Automated (RBAC) |
| **TC-AUTH-09** | RBAC Enforcement | Non-doctor accessing doctor-specific routes | Authenticated patient token | HTTP 200 with `isDoctor: false` and empty affiliations | HTTP 200; doctor attributes empty for non-doctor | **PASS** | Automated (RBAC) |
| **TC-AUTH-10** | Admin Credential | Metro Clinic Admin password reset & sign-in | Service-role key available locally; User ID `ba0d1a21...` | Password updated via Auth Admin; anon sign-in succeeds | Sign-in verified; authenticated as `admin.metro@...` | **PASS** | Browser / GoTrue Admin |

---

### 3.2 Clinic & Doctor Discovery

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-DISC-01** | Discovery | Filter discovery results by active doctor services | Clinics exist in database | Only clinics with approved, active doctor services are returned | Clinics without active doctors omitted | **PASS** | Automated (Mocked DB) |
| **TC-DISC-02** | Discovery | Map specializations to clinics and filter by specialty | Multiple clinics with varied specializations | Returns matched clinics and specializations; filters correctly | Specialty filtering matches clinic catalog | **PASS** | Automated (Mocked DB) |
| **TC-DISC-03** | Discovery | Search clinics with specialty and contact enrichment | Client query to `GET /api/v1/discovery` | HTTP 200 with clinic address, phone, and doctor list | HTTP 200; full catalog structure returned | **PASS** | Automated (Route) |
| **TC-DISC-04** | Discovery (Live) | Hosted Supabase discovery integration | Connected to hosted Supabase database | HTTP 200; loads Metro Health and Sunrise Specialty | HTTP 200; retrieved live hosted clinics & doctors | **PASS** | Hosted Database |
| **TC-DISC-05** | Discovery | Invalid query parameters handling | Query with numbers/symbols in specialty name | HTTP 400 with code `INVALID_QUERY` | HTTP 400 returned with validation message | **PASS** | Automated (Route) |

---

### 3.3 Availability & Scheduling Engine

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-SCHED-01** | Public Availability | Query available slots without authentication token | Valid `serviceId` and clinic-local date | HTTP 200 with array of start/end time slots | HTTP 200; public slot list returned | **PASS** | Automated (Route) |
| **TC-SCHED-02** | Availability | Reject query missing date or service ID | Query missing `serviceId` | HTTP 400 with code `INVALID_QUERY` | HTTP 400 returned; schema failure caught | **PASS** | Automated (Validation) |
| **TC-SCHED-03** | Schedule Targets | Authenticated caller queries schedule targets | Doctor or Admin bearer token | HTTP 200 with authorized clinics and doctor affiliations | HTTP 200; caller-scoped targets returned | **PASS** | Automated (RPC) |
| **TC-SCHED-04** | Clinic Hours | Update clinic operating hours | Admin token; valid weekday sessions array | HTTP 200; replaces weekly sessions via trusted RPC | HTTP 200; sessions updated in atomic transaction | **PASS** | Automated (RPC) |
| **TC-SCHED-05** | Doctor Schedule | Update doctor weekly working shifts | Doctor token; valid sessions array | HTTP 200; replaces doctor working shifts | HTTP 200; shifts recorded with weekday & times | **PASS** | Automated (RPC) |
| **TC-SCHED-06** | Break Intervals | Configure break intervals within working hours | Valid shift (e.g. 09:00-17:00) with break (13:00-14:00) | HTTP 200; break intervals forwarded to RPC | HTTP 200; break intervals saved | **PASS** | Automated (RPC) |
| **TC-SCHED-07** | Break Validation | Reject break intervals falling outside working shift | Shift 09:00-17:00; break 18:00-19:00 | HTTP 400 with code `INVALID_SCHEDULE` | HTTP 400 returned; out-of-bounds break rejected | **PASS** | Automated (Validation) |
| **TC-SCHED-08** | Break Validation | Reject inverted break times (start >= end) | Shift 09:00-17:00; break 14:00-13:00 | HTTP 400 with code `INVALID_SCHEDULE` | HTTP 400 returned; inverted times caught | **PASS** | Automated (Validation) |
| **TC-SCHED-09** | Unavailable Dates | Add doctor unavailable date with reason | Valid affiliation ID and date `2026-12-25` | HTTP 201; date recorded in `doctor_unavailable_dates` | HTTP 201; date registered successfully | **PASS** | Automated (RPC) |
| **TC-SCHED-10** | Unavailable Dates | Remove doctor unavailable date | Existing unavailable date entry | HTTP 200 with `{ "removed": true }` | HTTP 200; date removed from database | **PASS** | Automated (RPC) |
| **TC-SCHED-11** | Booking Policy | Update confirmation mode and cancellation cutoff | Valid clinic admin token; mode `doctor_approval` | HTTP 200; updates policy via `update_clinic_booking_policy` | HTTP 200; policy updated without affecting past bookings | **PASS** | Automated (RPC) |
| **TC-SCHED-12** | Booking Policy | Reject invalid confirmation mode or negative cutoff | Cutoff set to `-10` minutes | HTTP 400 with code `INVALID_BOOKING_POLICY` | HTTP 400 returned; negative cutoff rejected | **PASS** | Automated (Validation) |

---

### 3.4 Patient Booking & Appointment Lifecycle

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-APPT-01** | Booking | Patient creates booking with valid idempotency key | Patient token; valid slot; idempotency key | HTTP 201; booking reference generated; status `confirmed` | HTTP 201; appointment created atomically | **PASS** | Automated (RPC) |
| **TC-APPT-02** | Booking | Reject duplicate booking for unavailable slot | Slot already claimed by another patient | HTTP 409 with code `SLOT_UNAVAILABLE` | HTTP 409 returned; double-booking prevented | **PASS** | Automated (RPC) |
| **TC-APPT-03** | Booking | Idempotency key reuse with different parameters | Reused key with altered service ID | HTTP 409 with code `IDEMPOTENCY_KEY_REUSED` | HTTP 409 returned; duplicate request blocked | **PASS** | Automated (RPC) |
| **TC-APPT-04** | Booking | Reject booking timestamps without explicit offset | ISO timestamp `2026-11-30T10:00:00` (missing timezone) | HTTP 400 with code `INVALID_BODY` | HTTP 400 returned; timezone offset enforced | **PASS** | Automated (Validation) |
| **TC-APPT-05** | Lifecycle | Doctor approves pending appointment | Appointment status is `pending`; assigned doctor | HTTP 200; status transitions to `confirmed` | HTTP 200; appointment approved | **PASS** | Automated (RPC) |
| **TC-APPT-06** | Lifecycle | Doctor rejects pending appointment with reason | Appointment status is `pending`; reason provided | HTTP 200; status transitions to `rejected` | HTTP 200; rejection recorded with reason | **PASS** | Automated (RPC) |
| **TC-APPT-07** | Lifecycle | Patient cancels appointment before cutoff | Confirmed appointment; before cancellation threshold | HTTP 200; status transitions to `cancelled` | HTTP 200; appointment cancelled and slot released | **PASS** | Automated (RPC) |
| **TC-APPT-08** | Lifecycle | Patient cancellation rejected after cutoff has passed | Cancellation attempted within cutoff window | HTTP 409 with code `CANCELLATION_CUTOFF_PASSED` | HTTP 409 returned; policy enforced | **PASS** | Automated (RPC) |
| **TC-APPT-09** | Lifecycle | Reschedule appointment with original policy snapshot | Confirmed appointment; valid new slot | HTTP 201; links old and new appointment; atomic slot switch | HTTP 201; original cancelled, new confirmed | **PASS** | Automated (RPC) |
| **TC-APPT-10** | Lifecycle | Doctor completes consultation | Confirmed appointment; assigned doctor | HTTP 200; status transitions to `completed` | HTTP 200; completed state saved | **PASS** | Automated (RPC) |
| **TC-APPT-11** | Lifecycle | Mark appointment as no-show after 15 min grace | Confirmed appointment; >= 15 min after start | HTTP 200; status transitions to `no_show` | HTTP 200; no-show recorded | **PASS** | Automated (RPC) |
| **TC-APPT-12** | Lifecycle | Early no-show recording rejected | Recorded < 15 min after scheduled start | HTTP 409 with code `NO_SHOW_NOT_YET_ELIGIBLE` | HTTP 409 returned; early no-show rejected | **PASS** | Automated (RPC) |

---

### 3.5 Doctor Workspace & Onboarding

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-DOC-01** | Onboarding | Doctor submits registration and initial clinic affiliation | Authenticated user; valid license & title | HTTP 201; doctor profile created; affiliation `pending` | HTTP 201; returned `affiliation_status: "pending"` | **PASS** | Automated (RPC) |
| **TC-DOC-02** | Onboarding | Reject onboarding with invalid E.164 phone number | Phone formatted as `9876543210` (no `+` prefix) | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; phone validation enforced | **PASS** | Automated (Validation) |
| **TC-DOC-03** | Onboarding | Handle non-existent clinic or specialization | Clinic ID does not exist in database | HTTP 404 with code `CLINIC_OR_SPECIALTY_NOT_FOUND` | HTTP 404 returned; foreign key constraint caught | **PASS** | Automated (RPC) |
| **TC-DOC-04** | Onboarding | Reject duplicate doctor onboarding application | Doctor profile already created for user | HTTP 409 with code `CONFLICT` | HTTP 409 returned; duplicate profile rejected | **PASS** | Automated (RPC) |
| **TC-DOC-05** | Affiliations | Query doctor profile and multi-clinic affiliations | Authenticated doctor token | HTTP 200 with doctor details, clinics, and service fees | HTTP 200; full doctor profile and clinics returned | **PASS** | Automated (RLS) |
| **TC-DOC-06** | Affiliations | Non-doctor queries doctor profile | Authenticated patient token | HTTP 200 with `isDoctor: false` and empty array | HTTP 200; safe fallback without error | **PASS** | Automated (RLS) |
| **TC-DOC-07** | Decisions | Assigned doctor approves appointment | Appointment assigned to calling doctor | HTTP 200; calls `approve_appointment` RPC | HTTP 200; approved successfully | **PASS** | Automated (RPC) |
| **TC-DOC-08** | Decisions | Assigned doctor rejects appointment with reason | Reason provided (e.g. "Doctor on leave") | HTTP 200; calls `reject_appointment` RPC | HTTP 200; rejected with reason | **PASS** | Automated (RPC) |

---

### 3.6 Clinic-Admin Doctor & Service Management

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-ADMIN-01** | Doctor Roster | View doctor roster for administered clinics | Authenticated clinic admin token | HTTP 200 with doctor names, emails, phones, and services | HTTP 200; roster populated with affiliated doctors | **PASS** | Automated (RPC) |
| **TC-ADMIN-02** | Doctor Roster | Non-admin attempts to view doctor roster | Authenticated patient or doctor token | HTTP 403 with code `CLINIC_ADMIN_REQUIRED` | HTTP 403 returned; unauthorized read rejected | **PASS** | Automated (RBAC) |
| **TC-ADMIN-03** | Status | Deactivate approved doctor affiliation | Clinic admin token; active affiliation ID | HTTP 200 with `is_active: false`; preserves global Auth | HTTP 200; affiliation deactivated | **PASS** | Automated (RPC) |
| **TC-ADMIN-04** | Status | Reactivate deactivated doctor affiliation | Clinic admin token; inactive affiliation ID | HTTP 200 with `is_active: true` | HTTP 200; affiliation reactivated | **PASS** | Automated (RPC) |
| **TC-ADMIN-05** | Status Validation | Reject malformed affiliation ID or missing status | Missing boolean `isActive` in body | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; payload validated | **PASS** | Automated (Validation) |
| **TC-ADMIN-06** | Service Editor | Update consultation fee, duration, and slot interval | Admin administers clinic; valid service ID | HTTP 200; fee updated, duration and interval modified | HTTP 200; service attributes updated | **PASS** | Automated (RPC) |
| **TC-ADMIN-07** | Service Editor | Reject negative consultation fee or duration > 240m | `consultationFee: -50` or `durationMinutes: 300` | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; boundary checks enforced | **PASS** | Automated (Validation) |
| **TC-ADMIN-08** | Affiliation Review | Approve pending doctor affiliation request | Admin administers clinic; pending affiliation | HTTP 200; status becomes `approved`; doctor active | HTTP 200; doctor approved at clinic | **PASS** | Automated (RPC) |
| **TC-ADMIN-09** | Affiliation Review | Prevent clinic admin self-approval | Admin is also the applying doctor | HTTP 403 with code `FORBIDDEN` | HTTP 403 returned; self-approval prohibited | **PASS** | Automated (RPC) |

---

### 3.7 Appointment Reassignment Engine

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-REASSIGN-01** | Reassignment | Reassign appointment to eligible doctor with matching specialization | Confirmed appointment; target doctor has approved affiliation and matching service | HTTP 200; atomic release of old claim; new doctor assigned | HTTP 200; reassignment completed successfully | **PASS** | Automated (RPC) |
| **TC-REASSIGN-02** | Reassignment | Reject reassignment by unauthorized administrator | Caller does not administer the appointment's clinic | HTTP 403 with code `FORBIDDEN` | HTTP 403 returned; cross-clinic breach blocked | **PASS** | Automated (RPC) |
| **TC-REASSIGN-03** | Reassignment | Reject reassignment to inactive doctor affiliation | Target doctor's clinic affiliation is deactivated | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; inactive affiliation rejected | **PASS** | Automated (RPC) |
| **TC-REASSIGN-04** | Reassignment | Reject reassignment when specializations mismatch | Target doctor does not offer appointment's specialty | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; specialty mismatch rejected | **PASS** | Automated (RPC) |
| **TC-REASSIGN-05** | Reassignment | Reject reassignment when target doctor slot is conflicting | Target doctor is busy or has conflicting claim | HTTP 409 with code `SLOT_UNAVAILABLE` | HTTP 409 returned; schedule conflict prevented | **PASS** | Automated (RPC) |
| **TC-REASSIGN-06** | Reassignment | Validate required parameters (UUIDs and reason text) | Missing `targetDoctorId` or empty `reason` | HTTP 400 with code `INVALID_REQUEST` | HTTP 400 returned; missing fields caught | **PASS** | Automated (Validation) |

---

### 3.8 Live Hosted Database & End-to-End Browser Workflows

| Test ID | Module | Scenario & Purpose | Preconditions | Expected Result | Actual Result | Status | Verification Type |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-E2E-01** | Metro Admin Access | Restore Metro Clinic Admin credentials and authenticate | Target User ID `ba0d1a21...`; GoTrue Admin client | `updateUserById` succeeds; anon sign-in succeeds | Sign-in verified as `admin.metro@...` without secrets logged | **PASS** | Hosted Supabase / Script |
| **TC-E2E-02** | Reassignment E2E | Live end-to-end browser appointment reassignment | Seeded patient appointment and compatible doctors at Metro Health | Metro admin reassigns appointment in UI; DB updated | **BLOCKED:** Zero appointments in live DB; no overlapping specialties between Dr. Sharma & Dr. Patel | **BLOCKED** | Browser (E2E) |
| **TC-E2E-03** | Catalog Baseline | Verify hosted clinic records | Hosted PostgreSQL 17 | Metro Health Center and Sunrise Specialty Clinic active | Exactly 2 active clinics confirmed in hosted DB | **PASS** | Hosted Database |
| **TC-E2E-04** | Catalog Baseline | Verify hosted doctor affiliations | Hosted PostgreSQL 17 | Exactly 3 approved affiliations provisioned across clinics | Exactly 3 affiliations confirmed | **PASS** | Hosted Database |
| **TC-E2E-05** | Catalog Baseline | Verify hosted doctor consultation services | Hosted PostgreSQL 17 | 4 active services provisioned with matching specialties | Exactly 4 services confirmed | **PASS** | Hosted Database |
| **TC-E2E-06** | Database RPC | Verify `reassign_appointment` RPC deployed | Hosted PostgreSQL 17 | Function exists in `public` schema; enforces authentication | RPC returned error `28000: Authentication is required` | **PASS** | Hosted Database |

---

## 4. Blocker Analysis for Live Browser E2E Reassignment (TC-E2E-02)

While the appointment reassignment engine (`reassign_appointment`) is fully implemented, error-handled, and passing 100% of automated tests (TC-REASSIGN-01 through 06), live browser execution against the hosted Supabase database is **BLOCKED** by two environmental preconditions:

1. **Zero Existing Appointment Records in Live Database**:
   - Querying `public.appointments` on the hosted database yields `count: 0`.
   - Without an existing appointment in `pending` or `confirmed` status, there is no appointment row for the clinic admin to select and reassign in the UI.
   - Creating an appointment requires patient authentication as `patient.demo@example.medislot.test`, whose password was supplied via a transient operator environment variable and not persisted locally.

2. **Absence of Overlapping Doctor Specializations at Metro Health Center**:
   - The database RPC `reassign_appointment` enforces that the target doctor must offer an active service for the original appointment's specialization (`s.specialization_id = v_specialization_id`).
   - In the hosted demonstration database:
     - **Dr. Anita Sharma**: General Medicine (`e111...0001`) and Cardiology (`e111...0003`).
     - **Dr. Vikram Patel**: Pediatrics (`e111...0002`).
   - Neither doctor offers the other's specialization at Metro Health Center. Attempting reassignment between them triggers database exception `22023: The target doctor does not offer an active service for specialization... at this clinic`.

---

## 5. Test Suite Verification Command Reference

The historical 67-test set can be reproduced locally using the Node.js native test runner:

```powershell
# Run the complete test suite (all 67 tests)
cd server
npm test

# Run individual test modules
node --test test/api.test.js
node --test test/clinic-admin-appointment-reassignment.test.js
node --test test/clinic-admin-doctor-management.test.js
node --test test/clinic-admin-workflow.test.js
node --test test/clinic-analytics.test.js
node --test test/doctor-workflow.test.js
node --test test/integrated-lifecycle.test.js
node --test test/patient-workflow-integration.test.js
node --test test/schedule-management.test.js
```
