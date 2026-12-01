# MEDISLOT — Individual Contribution Statement

**Candidate / Engineer:** Akash Prabhu (`akashprabhu0302@gmail.com`)<br/>
**Repository:** `akashprabhu683/medislot`<br/>
**Active Branch:** `main`<br/>
**Assignment Track:** SEAD Internship Week 01 Project<br/>
**Updated Date:** 2026-12-01

---

## 1. Project Context & Attribution Baseline

This repository represents an individual engineering submission for the SEAD Internship healthcare scheduling track. All architectural implementations, backend REST API routes, PostgreSQL schema designs and migrations, frontend components, test suites, and documentation contained in this repository were implemented, verified, and authored individually by the candidate, as documented in the repository's Git commit history (`git log`).

No external commercial codebases or third-party proprietary frameworks were utilized beyond the standard open-source dependencies specified in `package.json` (React, Vite, Express, Supabase JS SDK, Zod, Helmet, Nodemailer, Phosphor Icons).

---

## 2. Technical Contributions by Engineering Domain

### 2.1 Architecture & Technology Decisions
- **Decoupled Architecture**: Designed the architectural separation between the React 19 Single Page Application (SPA), the hardened Express 5.3 REST API backend, and the Supabase (PostgreSQL 17 / GoTrue) identity and data tier.
- **Transactional Database-Centric Scheduling**: Enforced the core architectural principle that schedule availability and appointment slot claims must be computed within PostgreSQL transactional RPCs (using row locking and exclusion checks) rather than volatile application memory, completely eliminating double-booking race conditions.
- **Fail-Closed Security Model**: Implemented strict Row-Level Security (RLS) across all database tables, safe public discovery views for unauthenticated search, and hardened Security Definer RPCs with `search_path = ''` to prevent search path injection attacks.
- **Decoupled Notification Pipeline**: Built a resilient multi-channel notification architecture where in-app notifications and Brevo SMTP transactional emails are dispatched asynchronously without blocking or failing core database appointment transactions.

### 2.2 Frontend Implementation (`client/src/`)
- **Patient Discovery & Search Portal (`App.jsx`)**: Implemented responsive clinic discovery with real-time specialization filtering, city search, doctor listing, and dynamic date-based slot selection.
- **Authentication Lifecycle**: Integrated Supabase Auth modal for user login, patient registration with profile setup, password reset, and session restoration.
- **Unified Role-Based Profile Pages (`RoleProfilePage.jsx`, `lib/patientProfileApi.js`, `lib/profileHelpers.js`)**: Implemented dedicated view-first profile pages (`#/profile/patient`, `#/profile/doctor`, `#/profile/clinic-admin`) with read-only default mode, explicit Edit/Save/Cancel controls, strict cross-role route protection (`parseProfileRoute()`), categorized patient/doctor appointment history, clinic-admin clinic/audit activity history, and loading/empty/error states, wired into desktop/mobile navigation (`AuthenticatedDashboardHeader.jsx`, `App.jsx`).
- **Patient Profile Management Panel (`PatientProfilePanel.jsx`)**: Maintained inline patient self-service profile panel for viewing and updating personal details (`fullName`, `phoneE164`) with E.164 validation and database-level email immutability.
- **Persistent In-App Notifications Dropdown (`NotificationsDropdown.jsx`)**: Developed interactive notifications panel in the header with unread badge count, filter toggle, per-item read marking, and bulk mark-all-as-read.
- **Doctor Workspace (`DoctorDashboardPanel.jsx`)**: Developed doctor appointment decision interface (approve/reject/complete/no-show), schedule management, and clinic affiliation tracking.
- **Schedule Management Panel (`ScheduleManagementPanel.jsx`)**: Built weekly operating sessions editor, recurring break interval manager, and calendar date-specific unavailability interface with localized time parsing.
- **Clinic Administrator Portal (`ClinicAdminDashboardPanel.jsx`)**: Created multi-tab administration workspace featuring:
  - Comprehensive Analytics tab with volume metrics, completion rates, daily/weekly charts, and paginated doctor-wise metrics.
  - Doctor Roster management (listing affiliated doctors, contact details, active toggles, and services).
  - Affiliation status controls (activating/deactivating doctor affiliations at the clinic).
  - Service configuration modal (editing consultation fees, durations, and slot intervals).
  - Operating hours and booking confirmation policy management.
  - Appointment oversight and administrative reassignment interface.
- **Accessibility & Responsive Polish**: Added accessible dialog patterns, focus trapping, Escape key dismissal, body scroll locks, and return-focus restoration across modals.

### 2.3 Backend APIs & Business Logic (`server/src/`)
- **API Server & Middleware Infrastructure (`app.js`, `server.js`)**: Hardened Express application with Helmet headers, strict CORS origin allowlisting (supporting development and production Vercel origins), JSON request size bounding (20kb), and rate limiting (100 req/15 min).
- **Environment & Input Validation (`config/env.js`)**: Configured strict runtime validation using Zod for all environment variables (including Brevo SMTP credentials) and incoming request payloads across routes.
- **Route Modules Implemented (`server/src/routes/`)**:
  - `health.js`: Health check reporting dependency configuration status without leaking credentials.
  - `auth.js`: Token verification returning verified caller identity.
  - `discovery.js`: Clinic and doctor service discovery querying public database views.
  - `availability.js`: Public schedule availability querying `get_service_availability`.
  - `patientProfile.js`: Authenticated patient profile GET and PUT routes with `Cache-Control: private, no-store` and `bootstrap_patient_profile` RPC synchronization.
  - `doctorProfile.js`: Authenticated doctor profile GET and PUT routes returning credentials, specializations, affiliations, services, and schedules, while rejecting restricted professional/role field edits (`403 UNAUTHORIZED_FIELD_EDIT`).
  - `clinicAdminProfile.js`: Authenticated clinic-admin profile GET and PUT routes returning active clinic assignments and RLS-scoped `audit_logs` activity, while rejecting restricted role/clinic field edits (`403 UNAUTHORIZED_FIELD_EDIT`).
  - `notifications.js`: Persistent notification listing, single-item read PATCH, and bulk read-all POST routes.
  - `doctorOnboarding.js`: Doctor profile registration and pending clinic affiliation submission.
  - `doctorAffiliations.js`: Doctor roster listing, pending affiliation review, affiliation active status toggling, and service fee/duration updates.
  - `clinicAnalytics.js`: Comprehensive clinic appointment analytics, patient directory, and specialization mapping routes.
  - `scheduleManagement.js`: Clinic operating hours, doctor weekly shifts with break intervals, and unavailable date management.
  - `appointments.js`: Idempotent appointment booking, approval, rejection, cancellation with cutoff checks, linked rescheduling with policy snapshots, completion, 15-minute gated no-show, and administrative reassignment.

### 2.4 Transactional Email Service (`server/src/services/`)
- **Brevo SMTP Service (`emailService.js`)**: Implemented Nodemailer transporter configured for Brevo SMTP relay with sender verification (`Medislot <akashprabhu0302@gmail.com>`).
- **Notification Matrix Helper (`appointmentNotificationHelper.js`)**: Built multi-role event dispatcher resolving trusted recipient addresses for patients, assigned doctors, and clinic administrators for bookings, cancellations, rescheduling, confirmations, and rejections.
- **Deduplication & Safety**: Built recipient deduplication via `Set()`, actor self-notification suppression, and complete isolation so email failures never interrupt database transactions.
- **Responsive Email Templates (`emailTemplates.js`)**: Authored clean, branded HTML/text templates for all appointment lifecycle events.

### 2.5 Supabase Database Design, Migrations, RLS & RPCs (`supabase/migrations/`)
- Designed and authored 25 version-controlled linear migrations for PostgreSQL 17:
  1. `20261107170000_week01_core_schema.sql`: 29 core tables covering multi-clinic affiliations, services, schedules, breaks, claims, and appointments.
  2. `20261107173000_week01_rls_and_public_discovery.sql`: Row-Level Security baseline and public views.
  3. `20261107180000_patient_bootstrap.sql`: Caller-bound patient profile bootstrapping (`bootstrap_patient_profile`).
  4. `20261107190000_doctor_and_admin_onboarding.sql`: Multi-step doctor application and pending affiliation creation.
  5. `20261107200000_service_availability.sql`: Dynamic slot availability calculation (`get_service_availability`).
  6. `20261107210000_create_appointment_command.sql`: Atomic booking with idempotency and row locks (`create_appointment`).
  7. `20261107220000_appointment_approval_and_rejection.sql`: Doctor approval and rejection RPCs.
  8. `20261107230000_appointment_cancellation.sql`: Patient and admin cancellation with policy cutoff check.
  9. `20261108000000_appointment_completion_and_no_show.sql`: Completion and 15-minute gated no-show RPCs.
  10. `20261108010000_appointment_rescheduling.sql`: Linked atomic rescheduling with claim transition.
  11. `20261108020000_pending_appointment_expiry_worker.sql`: Background worker for stale pending requests.
  12. `20261108030000_doctor_affiliation_review.sql`: Clinic admin affiliation review with self-approval guard.
  13. `20261108040000_schedule_management_commands.sql`: Operating hours and doctor weekly shift commands.
  14. `20261108050000_schedule_management_context.sql`: Schedule target context resolution.
  15. `20261108060000_clinic_booking_policy_management.sql`: Clinic booking policy and cancellation threshold configuration.
  16. `20261108070000_clinic_admin_analytics.sql`: Baseline clinic appointment analytics.
  17. `20261108080000_doctor_clinic_scheduling_defaults.sql`: Affiliation defaults and duration inheritance.
  18. `20261115144718_harden_anonymous_rpc_execution.sql`: Revoke anonymous/public access to admin RPCs; retain slot lookup access.
  19. `20261115144749_secure_public_discovery_view_barriers.sql`: Enable `security_barrier` on all public discovery views.
  20. `20261127075001_doctor_breaks_and_unavailability.sql`: Doctor break intervals and date unavailability RPCs.
  21. `20261127103541_clinic_admin_doctor_management.sql`: Doctor roster listing, active toggle, and service management.
  22. `20261128073959_clinic_admin_appointment_assignment.sql`: Administrative appointment reassignment (`reassign_appointment`).
  23. `20261130155306_clinic_admin_comprehensive_analytics.sql`: Comprehensive analytics RPC (`get_clinic_admin_analytics`) with 3-param signature including optional clinic filter.
  24. `20261130155318_persistent_notifications.sql`: Persistent `notifications` table, RLS policies, `mark_all_notifications_read()` RPC, and column-level update security.
  25. `20261130155507_restrict_anon_execution_on_new_admin_rpcs.sql`: Revokes `anon` execution privilege on `get_clinic_admin_analytics` and `mark_all_notifications_read`.

### 2.6 Testing, Verification & Quality Assurance
- **Automated Backend Test Suites (`server/test/`)**: Authored 19 native Node.js test files containing **169 test cases** with a 100% pass rate:
  - System health, routing, security headers, CORS origins, `/appointments/mine` enrichment fallback, and rate limits (`api.test.js`).
  - Auth invariants, profile bootstrapping, and role isolation (`auth-profile-invariants.test.js`, `patient-booking-authorization.test.js`).
  - Patient discovery, slot booking, and hosted catalog integration (`patient-workflow-integration.test.js`).
  - Patient, Doctor, and Clinic Admin profile endpoints, restricted-field rejection, and clinic/audit isolation (`patient-profile.test.js`, `role-profiles.test.js`).
  - Persistent in-app notifications and RLS isolation (`notifications.test.js`).
  - Multi-role Brevo SMTP email delivery, templating, and fallback resilience (`email-service.test.js`).
  - Operating sessions, break bounds, and unavailable dates (`schedule-management.test.js`).
  - Clinic admin comprehensive analytics, doctor metrics, and patient directory (`clinic-admin-comprehensive-analytics.test.js`, `clinic-admin-patient-directory.test.js`, `clinic-analytics.test.js`).
  - Clinic admin doctor roster and affiliation reviews (`clinic-admin-doctor-management.test.js`, `clinic-admin-workflow.test.js`).
  - Appointment lifecycle states, linked rescheduling, and reassignment (`integrated-lifecycle.test.js`, `clinic-admin-appointment-reassignment.test.js`).
- **Automated Client Profile Helper Tests (`client/src/lib/*.test.js`)**: 6 unit tests across 2 files (`patientProfileApi.test.js`, `profileHelpers.test.js`) verifying role-specific API routing, route authorization, validation, and appointment categorization.
- **Code Quality**:
  - `npm --prefix client run lint`: Passed with 0 errors.
  - `npm --prefix client run build`: Passed production bundle build in 8.39s.
  - `git diff --check`: Passed with 0 whitespace errors.

---

## 3. Honest Limitations & Operational Boundaries

To maintain absolute academic and professional integrity:
- **Persistent In-App Notifications**: The UI implements initial mount loading and manual refresh on bell click; it does not currently use continuous WebSocket subscriptions (Supabase Realtime).
- **Transactional Email Deliverability**: Brevo SMTP integration is implemented and tested. However, delivery to external user inboxes is subject to recipient mail server spam filters and provider domain verification; inbox delivery is not guaranteed for arbitrary email addresses.
- **Accessibility Standards**: Accessible modal dialog patterns, focus trapping, Escape dismissal, and return focus restoration have been implemented for key dialogs, but full WCAG 2.1 AA compliance certification has not been audited.
- **Production Browser Verification**: Automated tests cover backend APIs and client helper modules using Node.js (`node --test`); a live automated production browser E2E suite was not executed in this verification pass.
