# MEDISLOT — Individual Contribution Statement

**Candidate / Engineer:** Akash Prabhu (`akashprabhu0302@gmail.com`)  
**Repository:** `akashprabhu683/medislot`  
**Repository baseline:** `main` at `0b9a8333f84eacaf9cf90705d91f699dd98259e6`  
**Assignment Track:** SEAD Internship Week 01 Project  
**Last reconciled:** 2026-11-29

---

## 1. Project Context & Attribution Baseline

This repository represents an individual engineering submission for the SEAD Internship healthcare scheduling track. All architectural implementations, backend REST API routes, PostgreSQL schema designs and migrations, frontend components, test suites, and documentation contained in this repository were implemented, verified, and authored individually by the candidate, as documented in the repository's Git commit history (`git log`).

No external commercial codebases or third-party proprietary frameworks were utilized beyond the standard open-source dependencies specified in `package.json` (React, Express, Supabase JS SDK, Zod, Helmet, Phosphor Icons).

---

## 2. Technical Contributions by Engineering Domain

### 2.1 Architecture & Technology Decisions
- **Decoupled Three-Tier Architecture**: Designed the architectural separation between the React 19 Single Page Application (SPA), the hardened Express 5.3 REST API backend, and the Supabase (PostgreSQL 17 / GoTrue) identity and data tier.
- **Transactional Database-Centric Scheduling**: Enforced the core architectural principle that schedule availability and appointment slot claims must be computed within PostgreSQL transactional RPCs (using row locking and exclusion checks) rather than volatile application memory, completely eliminating double-booking race conditions.
- **Fail-Closed Security Model**: Implemented strict Row-Level Security (RLS) across all 29 database tables, safe public discovery views for unauthenticated search, and hardened Security Definer RPCs with `search_path = ''` to prevent search path injection attacks.

### 2.2 Frontend Implementation (`client/src/`)
- **Patient Discovery & Search Portal (`client/src/App.jsx`)**: Implemented responsive clinic discovery with real-time specialization filtering, city search, doctor listing, and dynamic date-based slot selection.
- **Authentication Lifecycle**: Integrated Supabase Auth modal for user login, patient registration with profile setup, and session management.
- **Doctor Workspace Components (`client/src/DoctorDashboardPanel.jsx`)**: Developed doctor appointment decision interface (approve/reject/complete/no-show) and clinic affiliation tracking.
- **Schedule Management Panel (`client/src/ScheduleManagementPanel.jsx`)**: Built weekly operating sessions editor, recurring break interval manager, and calendar date-specific unavailability interface with localized time parsing.
- **Clinic Administrator Portal (`client/src/ClinicAdminDashboardPanel.jsx`)**: Created multi-tab administration workspace featuring:
  - Doctor Roster management (listing affiliated doctors, contact details, active toggles, and services).
  - Affiliation status controls (activating/deactivating doctor affiliations at the clinic).
  - Service configuration modal (editing consultation fees, durations, and slot intervals).
  - Operating hours and booking confirmation policy management.
  - Appointment oversight and reassignment interface.

### 2.3 Backend APIs & Business Logic (`server/src/`)
- **API Server & Middleware Infrastructure (`server/src/app.js`, `server/src/server.js`)**: Hardened Express application with Helmet headers, strict CORS origin filtering, JSON request size bounding (20kb), and rate limiting (100 req/15 min).
- **Environment & Input Validation (`server/src/config/env.js`)**: Configured strict runtime validation using Zod for all environment variables and incoming request payloads across routes.
- **Route Modules Implemented (`server/src/routes/`)**:
  - `health.js`: Health check reporting dependency configuration status without leaking credentials.
  - `auth.js`: Token verification returning verified caller identity.
  - `discovery.js`: Clinic and doctor service discovery querying public database views.
  - `availability.js`: Public schedule availability querying `get_service_availability`.
  - `doctorOnboarding.js`: Doctor profile registration and pending clinic affiliation submission.
  - `doctorAffiliations.js`: Doctor roster listing, pending affiliation review, affiliation active status toggling, and service fee/duration updates.
  - `clinicAnalytics.js`: Administered clinic listing and aggregate appointment analytics.
  - `scheduleManagement.js`: Clinic operating hours, doctor weekly shifts with break intervals, and unavailable date management.
  - `appointments.js`: Idempotent appointment booking, approval, rejection, cancellation with cutoff checks, linked rescheduling with policy snapshots, completion, 15-minute gated no-show, and administrative reassignment.

### 2.4 Supabase Database Design, Migrations, RLS & RPCs (`supabase/migrations/`)
- **Schema & Migrations**: Designed and authored relational schema migrations for PostgreSQL 17:
  - `20261101000000_core_schema.sql`: 29 relational tables covering multi-clinic affiliations, services, schedules, breaks, claims, and appointments.
  - `20261102000000_rls_and_discovery_views.sql`: Row-Level Security baseline and public views (`public_clinics`, `public_doctor_clinics`, `public_doctor_services`).
  - `20261103000000_patient_bootstrap.sql`: Caller-bound patient profile bootstrapping.
  - `20261104000000_doctor_onboarding.sql`: Multi-step doctor application and pending affiliation creation.
  - `20261105000000_clinic_admin_affiliation_review.sql`: `review_doctor_affiliation` with self-approval prevention.
  - `20261106000000_availability_and_booking.sql`: `get_service_availability` and atomic `create_appointment`.
  - `20261107000000_appointment_lifecycle.sql`: Comprehensive appointment lifecycle commands and linked rescheduling.
  - `20261108000000_operating_hours_and_policies.sql`: Clinic operating hours replacement and policy management.
  - `20261108090000_doctor_breaks_and_unavailability.sql`: Doctor break intervals within working shifts and unavailable date management.
  - `20261108100000_clinic_admin_doctor_management.sql`: `list_clinic_doctor_roster`, `set_doctor_affiliation_active_status`, and `manage_doctor_clinic_service`.
  - `20261108110000_clinic_admin_appointment_assignment.sql`: `reassign_appointment` with specialization matching, atomic claim release, and audit trail logging.

### 2.5 Scheduling Engine & Appointment Lifecycle
- **Concurrency & Claim Protection**: Implemented atomic slot reservation using `booking_claims` and PostgreSQL row-level locks (`FOR UPDATE`) to guarantee that concurrent booking attempts for the same slot result in exactly one winner while the loser receives a clean `409 SLOT_UNAVAILABLE` response.
- **Schedule Precedence Hierarchy**: Structured slot calculation to respect:
  1. Facility operating hours.
  2. Doctor weekly working shifts.
  3. Doctor recurring break intervals (e.g., lunch breaks).
  4. Date-specific calendar unavailabilities.
  5. Service-specific durations and buffer intervals.
  6. Existing active bookings across all clinics affiliated with the doctor.
- **Policy Snapshots**: Preserved immutable booking policy snapshots on appointments (`confirmation_mode_snapshot`, cancellation cutoffs) so administrative policy changes do not retroactively invalidate existing patient commitments.

### 2.6 Clinic Administration & Doctor Governance
- **Doctor Affiliation Review & Roster**: Provided clinic administrators with tools to evaluate pending doctor credential applications, approve/reject affiliations, view comprehensive doctor rosters, and deactivate affiliations without altering global Supabase Auth accounts.
- **Clinic-Specific Service Tuning**: Implemented database RPCs and UI controls allowing clinic administrators to customize doctor consultation fees, durations, and slot intervals on a per-clinic basis.
- **Administrative Appointment Reassignment**: Authored the reassignment RPC and backend API route, validating clinic ownership, target doctor active status, same-specialization constraints, and slot availability, while appending an audit record with mandatory reason tracking.

### 2.7 Testing, Verification & Quality Assurance
- **Automated Test Suite Authoring (`server/test/`)**: Developed native Node.js tests (`node --test`) covering:
  - HTTP foundation, CORS origins, and security headers (`api.test.js`).
  - Patient discovery, slot booking, and idempotency (`patient-workflow-integration.test.js`).
  - Schedule sessions, break bounds, and unavailable dates (`schedule-management.test.js`).
  - Clinic admin affiliation reviews and doctor roster management (`clinic-admin-doctor-management.test.js`, `clinic-admin-workflow.test.js`).
  - Appointment lifecycle states and linked rescheduling (`integrated-lifecycle.test.js`).
  - Appointment reassignment engine edge cases (`clinic-admin-appointment-reassignment.test.js`).
- **Test Result**: The latest recorded CI run (#353) passed the server test job. Consult the run and current `npm test` output for the current test count; the historical 67-case count is not asserted as current.
- **Frontend Production Verification**: Verified production bundling via `vite build` (`client/dist`).

### 2.8 Hosted Database Integration & Recovery Operations
- **Hosted Supabase Baseline Inspection**: Conducted read-only inspections against the live hosted PostgreSQL instance to verify foundational clinics, catalog seeds, and RPC availability.
- **Secure Password Restoration**: Authored and executed `scripts/restore_metro_admin.js` to restore Metro Clinic Admin access via the Supabase Auth Admin API with masked stdin prompts, preserving account IDs, profiles, and roles without logging credentials or storing secrets on disk.
- **Honest Environmental Boundary Reporting**: Identified and formally reported the exact environmental blockers preventing live E2E browser reassignment against the hosted database (lack of existing patient appointments and non-overlapping specializations between Dr. Sharma and Dr. Patel in the seed catalog).

### 2.9 Submission Documentation
- Authored the comprehensive [README.md](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/README.md) project guide.
- Authored the complete REST API specification in [docs/API-DOCUMENTATION.md](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/API-DOCUMENTATION.md).
- Authored the complete test case matrix in [docs/TEST-CASES-AND-RESULTS.md](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/TEST-CASES-AND-RESULTS.md).
- Authored visual evidence catalog and wireframes in [docs/UI-EVIDENCE.md](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/UI-EVIDENCE.md).
- Authored the evaluator demonstration script in [docs/DEMO-VIDEO-SCRIPT.md](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/DEMO-VIDEO-SCRIPT.md).

---

## 3. Acknowledgements & Non-Implemented Features

To maintain absolute academic and professional integrity:
- **Transactional Email**: Implemented Nodemailer SMTP delivery with branded HTML/text templates and role-based appointment event recipients (patient, assigned doctor and active clinic administrators). End-to-end inbox delivery remains to be verified after deployment.
- **Payment Gateways**: Consultation fees can be configured and tracked by clinic admins, but payment gateway integration (Stripe/Razorpay) was simulated.
- **Live Browser Reassignment**: The reassignment backend RPC and API route are 100% verified via automated integration tests; live browser execution against the hosted database remains blocked by the seed catalog's lack of overlapping doctor specializations.


## 4. Additional work completed after the original contribution snapshot

- Clinic-admin operational analytics, including clinic-scoped date-range reporting.
- Clinic-admin patient appointment-history endpoint and dashboard dialog.
- Multi-role transactional email dispatch for booking, reschedule, cancellation, approval and rejection events, with recipient resolution and failure isolation.
- Role-specific UI notices explaining email as a registered notification channel without promising delivery.
- CI database verification correction for the current analytics RPC signature and clinic-scope assertion.
- Documentation reconciliation across the README, API, test, demo and deployment notes.

The contribution statement describes the candidate's work based on the repository history; it does not claim that hosted deployment, live email delivery or the recorded demo video has been completed.
