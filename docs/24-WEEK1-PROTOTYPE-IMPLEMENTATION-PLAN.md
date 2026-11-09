# MEDISLOT — Week 1 Prototype Implementation Plan

**Document Reference:** `docs/24-WEEK1-PROTOTYPE-IMPLEMENTATION-PLAN.md`  
**Target:** Week 1 Functional Multi-Clinic Prototype  
**Audience:** Internship Evaluators, Engineering Team, Stakeholders  
**Date:** 2026-11-08  
**Working Branch:** `test/database-integration-and-service-defaults`  

---

## 1. Executive Summary & Strategic Shift

### 1.1 Objective
MEDISLOT Week 1 is a **functional multi-clinic prototype**, NOT a full enterprise production-ready healthcare management system.

The primary objective of Week 1 is to deliver a **reliable, responsive, and presentable demonstration** that proves the feasibility of multi-clinic doctor scheduling and appointment booking using the approved modern stack:
- **Frontend:** React + Vite (Tailwind / Vanilla CSS)
- **Backend:** Express 5 on Node.js 22
- **Database & Auth:** Supabase PostgreSQL 17, Supabase Auth, Row Level Security (RLS)

### 1.2 Core Principle: Build the Smallest Reliable Prototype
We will leverage what has already been built without restarting the project or overengineering it. Production-grade enterprise concerns (such as atomic multi-state rescheduling swap engines, distributed doctor transaction advisory locking under high load, automated background expiry cron daemons, deep exception schedules, and SMS/Email gateway integrations) are explicitly classified as **future production upgrades** rather than Week 1 prototype blockers.

Core security, Supabase Auth, and RLS tenant isolation are strictly preserved.

---

## 2. Existing Implementation Inventory

A comprehensive audit of the repository revealed that a substantial portion of the necessary prototype functionality is already implemented in the codebase:

```
MEDISLOT Repository Structure
├── client/                     # React + Vite Single Page Application
│   ├── src/
│   │   ├── App.jsx             # Main dashboard (Auth, Search, Booking, Appointments)
│   │   ├── ScheduleManagementPanel.jsx # Doctor & Clinic hours manager
│   │   ├── ClinicAdminAnalyticsPanel.jsx # Admin analytics view
│   │   ├── lib/api.js          # REST client communicating with Express server
│   │   └── lib/supabase.js     # Supabase browser SDK for authentication
│   └── package.json            # Vite, React 19, Lucide icons
├── server/                     # Express 5 API Gateway
│   ├── src/
│   │   ├── app.js              # Express app setup, CORS, Helmet, Rate Limiter
│   │   ├── server.js           # Server entry point
│   │   ├── middleware/         # Auth token verification & error formatting
│   │   ├── routes/             # 9 modular route handlers
│   │   └── lib/supabase.js     # Scoped PostgREST RPC client
│   └── tests/                  # 29 Node.js test suites
├── supabase/                   # Database Architecture
│   ├── migrations/             # 17 sequential SQL migrations
│   └── seed.sql                # Synthetic demo dataset (Clinics, Doctors, Sessions)
└── docs/                       # Architecture & Database documentation
```

### 2.1 Frontend Inventory
| Component / File | Size | Current Capabilities | Prototype Status |
|---|---|---|---|
| `client/src/App.jsx` | 50.8 KB | Full user flow: Auth modal (Patient/Doctor/Admin), Clinic search & discovery, service selection, slot browsing, booking submission, my appointments table, doctor status actions (approve, reject, complete, no-show), cancellation modal, doctor onboarding form, affiliation review. | **Functional** (Needs visual focus on the 10-step demo flow) |
| `ScheduleManagementPanel.jsx` | 13.7 KB | Weekly operating session & doctor schedule editor. | **Secondary** (Useful for admin demo, but pre-seeded data is preferred) |
| `ClinicAdminAnalyticsPanel.jsx` | 4.3 KB | Metric cards for bookings, completion rates, and lead times. | **Optional** (Deferred from core workflow) |
| `lib/api.js` | 2.1 KB | Fetch wrapper attaching Bearer token, JSON headers, and error normalization. | **Ready** |
| `lib/supabase.js` | 0.8 KB | Browser Supabase client initialization. | **Ready** |

### 2.2 Backend API Inventory
| Router / Endpoint | Method | Underlying Database RPC / View | Prototype Relevance |
|---|---|---|---|
| `/api/v1/health` | `GET` | Health check | KEEP (Sanity check) |
| `/api/v1/auth/me` | `GET` | Token verification & profile lookup | KEEP (Session state) |
| `/api/v1/discovery` | `GET` | `public_clinics`, `public_doctor_services` | **KEEP** (Clinic & Doctor browsing) |
| `/api/v1/availability` | `GET` | `public.get_service_availability` | **KEEP** (Slot calculation) |
| `/api/v1/appointments` | `POST` | `public.create_appointment` | **KEEP** (Booking creation) |
| `/api/v1/appointments/mine` | `GET` | `public.appointments` (RLS filtered) | **KEEP** (Patient / Doctor appointment list) |
| `/api/v1/appointments/:id/approve` | `POST` | `public.approve_appointment` | **KEEP** (Doctor/Admin approval) |
| `/api/v1/appointments/:id/reject` | `POST` | `public.reject_appointment` | **KEEP** (Doctor/Admin rejection) |
| `/api/v1/appointments/:id/cancel` | `POST` | `public.cancel_appointment` | **KEEP** (Patient cancellation) |
| `/api/v1/appointments/:id/complete` | `POST` | `public.complete_appointment` | **KEEP** (Doctor completion) |
| `/api/v1/appointments/:id/no-show` | `POST` | `public.mark_appointment_no_show` | SIMPLIFY (Edge case) |
| `/api/v1/appointments/:id/reschedule`| `POST` | `public.reschedule_appointment` | DEFER (Future upgrade) |
| `/api/v1/doctors/onboard` | `POST` | `public.bootstrap_doctor_profile` | SIMPLIFY (Demo uses pre-seeded accounts) |
| `/api/v1/doctor-affiliations/*` | `GET/POST`| `public.review_doctor_affiliation` | SIMPLIFY (Pre-seeded affiliations) |
| `/api/v1/schedules/*` | `GET/POST`| `replace_doctor_schedules`, etc. | SIMPLIFY (Pre-seeded schedules) |
| `/api/v1/clinic-admin/*` | `GET` | `get_clinic_admin_analytics` | DEFER (Future upgrade) |

---

## 3. The 10-Step Prototype Workflow

The prototype is scoped specifically around a smooth, end-to-end demonstration of the following 10 interactions:

```mermaid
flowchart TD
    Step1["1. Patient Signup / Login\n(Supabase Auth)"] --> Step2["2. View Available Clinics\n(Metro vs Sunrise)"]
    Step2 --> Step3["3. View Doctors in Clinic\n(Dr. Sharma / Dr. Patel)"]
    Step3 --> Step4["4. View Available Slots\n(09:00, 09:30, 10:00...)"]
    Step4 --> Step5["5. Book Appointment\n(Instant or Approval Mode)"]
    Step5 --> Step6{"Clinic Mode?"}
    Step6 -- "Instant" --> Step7["7. Patient Views Confirmed\n(Booking Reference, Status)"]
    Step6 -- "Approval" --> Step6A["6. Doctor/Admin Approves\n(Pending -> Confirmed)"]
    Step6A --> Step7
    Step7 --> Step8["8. Patient Cancels (Optional)\n(Status -> Cancelled)"]
    Step7 --> Step9["9. Doctor Views Appointments\n(Scoped to Dr. Sharma)"]
    Step9 --> Step10["10. Doctor Marks Completed\n(Status -> Completed)"]
```

### Detailed Workflow Mapping

1. **Patient Registration & Login**:
   - User opens web app, clicks "Sign In / Register".
   - Uses Supabase Auth email/password.
   - On signup, `bootstrap_patient_profile` initializes the patient record.
2. **Viewing Available Clinics**:
   - Home page lists active clinics (`Metro Health Clinic` and `Sunrise Family Clinic`).
   - Shows clinic address, city, and phone number.
3. **Viewing Doctors Associated with a Clinic**:
   - Selecting a clinic lists its approved doctors (e.g. Dr. Anita Sharma - Cardiology, Dr. Rajesh Patel - General Practice).
4. **Viewing Basic Doctor Availability**:
   - Patient selects a doctor/service and a date (e.g. next Wednesday).
   - Frontend calls `GET /api/v1/availability?serviceId=...&date=...`.
   - Returns valid, non-overlapping slot intervals (e.g. 30-min slots based on operating hours).
5. **Booking an Appointment**:
   - Patient selects an open slot and confirms.
   - Frontend sends `POST /api/v1/appointments`.
   - Creates appointment in `confirmed` status (for instant clinics) or `pending` status (for approval clinics).
6. **Doctor or Clinic-Admin Approval**:
   - In approval mode (Sunrise Clinic), appointment is created as `pending`.
   - Doctor or Clinic Admin logs in, views pending requests, and clicks "Approve".
   - Status updates to `confirmed`.
7. **Patient Viewing Appointment Status**:
   - Patient navigates to "My Appointments".
   - Displays booked time, clinic, doctor, status badge (`confirmed`, `pending`, `cancelled`), and booking reference.
8. **Basic Cancellation**:
   - Patient clicks "Cancel" on an upcoming appointment.
   - Frontend calls `POST /api/v1/appointments/:id/cancel`.
   - Status transitions to `cancelled`, freeing up the slot.
9. **Doctor Viewing Assigned Appointments**:
   - Doctor logs in (e.g. Dr. Sharma).
   - "My Appointments" view displays only appointments assigned to this doctor across their affiliated clinics.
10. **Doctor Updating Appointment Status to Completed**:
    - For a confirmed appointment that has occurred, doctor clicks "Complete Consultation".
    - Frontend calls `POST /api/v1/appointments/:id/complete`.
    - Status updates to `completed`.

---

## 4. Feature Classification: KEEP / SIMPLIFY / DEFER

To keep the prototype lean and maintainable without deleting working codebase foundations, features are classified as follows:

| Feature Area | Classification | Prototype Scope | Deferred / Simplified Detail |
|---|:---:|---|---|
| **Multi-Clinic Identity & Tenant Isolation** | **KEEP** | Multi-clinic data model, doctor affiliations, clinic admins, strict RLS. | Essential foundation; already verified. |
| **Authentication & Profile Bootstrap** | **KEEP** | Supabase Auth email/password, auto-creation of patient profile. | Social logins and MFA deferred. |
| **Public Clinic & Doctor Discovery** | **KEEP** | Public read-only views for clinics, specializations, and services. | Advanced geo-distance search deferred. |
| **Weekly Operating Hours & Schedules** | **KEEP** | Recurring weekday opening hours (Mon–Fri) and doctor hours. | Complex multi-layer exception hierarchies deferred. |
| **Slot Generation & Duration Resolution** | **KEEP** | 30-min default slots with service duration & buffer overrides. | Dynamic variable buffer algorithms simplified to static rules. |
| **Instant vs Approval Booking Modes** | **KEEP** | Clinic-level booking policy (Metro = Instant, Sunrise = Approval). | Dynamic policy switching dashboard deferred; pre-seeded policies used. |
| **Basic Appointment Cancellation** | **KEEP** | Patient or staff cancellation of active bookings. | Complex multi-tier refund / penalty logic deferred. |
| **Doctor Completion Outcome** | **KEEP** | Doctor marking an appointment as `completed`. | Detailed clinical consultation notes & attachments deferred. |
| **Synthetic Seed Dataset** | **KEEP** | Deterministic seed data with 2 clinics, 2 doctors, 2 patients. | Real personal data prohibited. |
| **Staff Cancellation Cutoff Window** | **SIMPLIFY** | Simple check: cannot cancel past appointments. | Strict 60m/120m sliding cutoff with emergency admin override simplified. |
| **Hold Expiry Background Worker** | **SIMPLIFY** | Stale holds expired on slot lookup / lazy evaluation. | Running background cron daemon process (`pg_cron` / Node worker) deferred. |
| **Schedule Exceptions & Lunch Breaks** | **SIMPLIFY** | Demo uses weekly operating windows (`doctor_schedules`). | UI for managing custom exception sessions and break periods simplified. |
| **Idempotency Hash Verification** | **SIMPLIFY** | Standard client idempotency keys with UI submit disabling. | Cryptographic payload hash collision detection simplified. |
| **Doctor Self-Onboarding Flow** | **SIMPLIFY** | Pre-seeded approved doctors used for demonstration. | Multi-step doctor registration, license upload, and admin review simplified. |
| **Two-Phase Rescheduling Engine** | **DEFER** | Users cancel and re-book for the prototype. | Atomic slot swap, replacement holds, and conditional rollbacks proposed as Week 2+ upgrade. |
| **Doctor-Wide Distributed Advisory Locks** | **DEFER** | Basic exclusion constraints maintain slot uniqueness. | Heavy concurrent race locking proposed for production multi-tenant scale. |
| **No-Show Tracking & Penalty Flags** | **DEFER** | Basic status transitions only. | 15-minute grace period enforcement and patient reliability scoring deferred. |
| **Clinic Admin Analytics Dashboard** | **DEFER** | Core operational tables only. | Daily aggregation, lead times, and throughput charting deferred to Week 2. |
| **External Notifications (SMS/Email/WhatsApp)** | **DEFER** | In-app status badges and feedback banners. | Twilio / SendGrid / WhatsApp webhook infrastructure deferred. |
| **Calendar Sync & ICS Export** | **DEFER** | Web interface appointment view. | Google Calendar / iCal feeds deferred. |
| **EHR / Patient Medical Records** | **DEFER** | Strictly administrative appointment bookings. | Medical records, prescriptions, and HIPAA/GDPR clinical data out of scope. |

---

## 5. Minimum Database Schema Assessment

### 5.1 Existing Schema (29 Tables across 17 Migrations)
The current database contains 29 tables created across 17 migrations. While all 17 migrations have been validated and will be retained, the **prototype strictly relies on only 14 core tables**:

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                     PROTOTYPE ESSENTIAL SCHEMA (14 TABLES)                      │
├──────────────────────────┬──────────────────────────┬───────────────────────────┤
│ Identity & Roles         │ Clinic & Doctor Catalog  │ Scheduling & Appointments │
├──────────────────────────┼──────────────────────────┼───────────────────────────┤
│ 1. profiles              │ 6. clinics               │ 11. clinic_operating_     │
│ 2. roles                 │ 7. clinic_admins         │     sessions              │
│ 3. user_roles            │ 8. specializations       │ 12. doctor_schedules      │
│ 4. patients              │ 9. doctor_clinics        │ 13. clinic_booking_       │
│ 5. doctors               │ 10. doctor_clinic_       │     policies              │
│                          │     services             │ 14. appointments          │
└──────────────────────────┴──────────────────────────┴───────────────────────────┘
```

### 5.2 Tables Retained but Deferred from Active Prototype Flow
The following 15 tables exist in the schema to satisfy migrations, but are **not required** for the core prototype demonstration:
1. `clinic_specializations` (redundant with doctor services)
2. `clinic_operating_exceptions` (holiday overrides)
3. `clinic_operating_exception_sessions` (holiday hours)
4. `doctor_schedule_breaks` (lunch breaks)
5. `doctor_schedule_exceptions` (doctor time-off)
6. `doctor_schedule_exception_sessions` (exception hours)
7. `doctor_schedule_exception_breaks` (exception breaks)
8. `doctor_unavailability` (ad-hoc blocks)
9. `appointment_history` (audit logs)
10. `appointment_cancellations` (detailed cancellation metadata)
11. `slot_reservations` (internal 30m pending hold records)
12. `doctor_booking_claims` (internal gist exclusion claims)
13. `idempotency_requests` (API network replay log)
14. `audit_logs` (admin change history)
15. `doctor_specializations` (secondary lookup)

### 5.3 Essential Database Functions for the Prototype
Out of 22 database functions, only **5 core RPC functions** are essential to execute the 10-step prototype workflow:
1. `bootstrap_patient_profile()` — Links Supabase Auth user to `patients` table.
2. `get_service_availability(p_service_id, p_local_date)` — Computes available slots from operating sessions and schedules.
3. `create_appointment(p_service_id, p_start_at, p_idempotency_key)` — Creates appointment in `confirmed` or `pending` status.
4. `approve_appointment(p_appointment_id)` — Transitions `pending` appointment to `confirmed`.
5. `complete_appointment(p_appointment_id)` — Transitions `confirmed` appointment to `completed`.

*(Cancellation is handled via `cancel_appointment()`, which is also already fully implemented and verified).*

---

## 6. Frontend Implementation & Presentation Tasks

The frontend in `client/src/App.jsx` already possesses the code for nearly all these workflows. To ensure an **exceptional, error-free evaluator presentation**, the following UX refinements will be prioritized:

### Task 1: Demo Persona Quick-Switcher (Header)
- **Goal:** Allow the presenter/evaluator to quickly switch personas without manually logging in/out:
  - **Persona 1: Patient** (`patient.alpha@example.com` / `PatientPass123!`)
  - **Persona 2: Doctor** (`dr.sharma@example.com` / `DoctorPass123!`)
  - **Persona 3: Clinic Admin** (`admin.metro@example.com` / `AdminPass123!`)
- **Action:** Add a clean "Demo Accounts" dropdown or pill buttons in the header that automatically fills credentials into the login modal.

### Task 2: Simplify Main Navigation
- **Goal:** Hide secondary/incomplete tabs from the primary presentation flow.
- **Action:** Focus navigation on two primary views:
  1. **Book Appointment** (Discovery, Doctor selection, Date picker, Slot grid).
  2. **My Appointments** (Role-aware list: Patient sees their bookings; Doctor sees assigned consultations; Admin sees clinic queue).
- Move "Schedule Management" and "Analytics" to a collapsible "Admin Tools" sub-menu.

### Task 3: Visual Polish of Status Badges
- **Goal:** Ensure appointment state changes are instantly recognizable.
- **Action:** Standardize status pill styling:
  - `confirmed` → Green badge (`● Confirmed`)
  - `pending` → Yellow/Amber badge (`⏳ Awaiting Approval`)
  - `cancelled` → Slate/Gray badge (`✕ Cancelled`)
  - `completed` → Blue badge (`✓ Completed`)
  - `rejected` → Red badge (`⊘ Rejected`)

### Task 4: Feedback Messages & Loading Indicators
- Ensure booking confirmations, cancellations, and status changes display immediate toast notifications or banner feedback, confirming successful database mutation.

---

## 7. Backend Implementation Tasks

The Express 5 backend is already complete, secure, and covered by 29 unit tests. The prototype requirements are satisfied without writing new routes.

### Minimal Backend Checklist
- [x] CORS configured for `http://localhost:5173`.
- [x] Helmet security headers and rate limiting enabled.
- [x] JWT verification middleware extracting `auth.uid()`.
- [x] Public endpoints (`/discovery`, `/availability`) working without tokens.
- [x] Authenticated endpoints (`/appointments/*`) forwarding caller identity to Supabase RPC.
- [x] Consistent JSON error responses (`INVALID_REQUEST`, `SLOT_UNAVAILABLE`, `FORBIDDEN`).

No backend modifications are necessary for the core prototype workflow.

---

## 8. Authentication and Authorization Requirements

1. **Authentication:**
   - Handled directly via Supabase Auth (`@supabase/supabase-js`).
   - Passwords must meet basic 8-character requirements.
   - Demo credentials must use RFC 2606 reserved domains (`@example.com`).
2. **Authorization (RLS):**
   - **Patient Role:** Can only view and cancel appointments where `patient_id = current_patient_id()`. Cannot view other patients' medical details.
   - **Doctor Role:** Can view appointments assigned to their `doctor_id`. Can execute `complete_appointment` and `approve_appointment`.
   - **Clinic Admin Role:** Can view all appointments for their assigned `clinic_id`. Can execute `approve_appointment` and `cancel_appointment` (staff override).
3. **Defense-in-Depth:**
   - Anonymous users cannot book appointments or query `/api/v1/appointments/mine`.

---

## 9. Testing & Quality Assurance Requirements

Before demonstrating the prototype, the following verification suite must pass:

1. **Schema & Migration Integrity**:
   - `scripts/db/verify-core-schema.sh` → All 17 migrations apply cleanly to PostgreSQL 17.
2. **Synthetic Seed Data**:
   - `psql -f supabase/seed.sql` → Applies idempotently without unique constraint violations.
3. **Essential Workflow Assertions**:
   - `scripts/db/verify-booking-lifecycle-and-rls.sh` → 21 transactional tests verifying booking, approval, cancellation, completion, and tenant isolation.
4. **Backend Server Tests**:
   - `npm test` in `server/` → 29/29 tests passing.
5. **Frontend Build & Lint**:
   - `npm run lint` in `client/` → 0 errors.
   - `npm run build` in `client/` → Vite compiles clean production assets.

---

## 10. Evaluator Demonstration Walkthrough (5-Minute Script)

To present MEDISLOT Week 1 effectively to evaluators, follow this exact sequence:

```
┌───────────────────────────────────────────────────────────────────────────────┐
│                      5-MINUTE PROTOTYPE DEMO SCRIPT                           │
├──────┬──────────────────────┬─────────────────────────────────────────────────┤
│ Min  │ Role / Action        │ What Evaluator Sees                             │
├──────┼──────────────────────┼─────────────────────────────────────────────────┤
│ 0:00 │ Public Discovery     │ Browse clinics (Metro & Sunrise). View doctors  │
│      │                      │ (Dr. Sharma - Cardiology) and services.         │
│ 1:00 │ Patient Login        │ Sign in as Patient Alpha. Profile loaded via    │
│      │                      │ Supabase Auth.                                  │
│ 1:45 │ Instant Booking      │ Select Metro Clinic (Instant Mode) -> Choose    │
│      │                      │ Wednesday 09:00 slot -> Book. Immediately       │
│      │                      │ receives Confirmed status with Reference ID.    │
│ 2:30 │ Approval Booking     │ Select Sunrise Clinic (Approval Mode) -> Book   │
│      │                      │ Tuesday 10:00 slot. Status is Pending.          │
│ 3:15 │ Doctor Approval      │ Switch to Dr. Sharma -> My Appointments shows   │
│      │                      │ the pending booking -> Clicks "Approve".        │
│      │                      │ Status updates to Confirmed.                    │
│ 4:00 │ Patient Cancellation │ Switch back to Patient -> View active bookings  │
│      │                      │ -> Clicks "Cancel" on Metro booking. Slot freed │
│ 4:30 │ Doctor Completion    │ Switch to Dr. Sharma -> Consultation completed  │
│      │                      │ -> Clicks "Complete Consultation". Status Blue. │
│ 5:00 │ Security / RLS       │ Show that Patient Beta cannot see Alpha's       │
│      │                      │ records, and Dr. Patel cannot see Sharma's.     │
└──────┴──────────────────────┴─────────────────────────────────────────────────┘
```

---

## 11. Future Production Upgrade Roadmap (Post-Week 1)

When presenting the prototype, highlight the following clear roadmap for subsequent development phases:

### Phase 2: Advanced Rescheduling & Hold Management (Week 2)
- Enable the two-phase atomic rescheduling state machine (`reschedule_appointment`).
- Implement automated background cleanup of expired holds via `pg_cron` or serverless workers.
- Add patient reschedule window cutoff enforcement with configurable clinic rules.

### Phase 3: Notifications & Communications (Week 3)
- Integrate Twilio for SMS booking reminders and cancellation alerts.
- Integrate SendGrid / Resend for email confirmations with `.ics` calendar invite attachments.
- WhatsApp Business API integration for interactive appointment confirmations.

### Phase 4: Clinic Admin Intelligence & Schedule Hierarchy (Week 4)
- Activate `ClinicAdminAnalyticsPanel` with operational KPIs (slot utilization rate, no-show rate, peak hour heatmaps).
- Deep exception scheduling: multi-day holiday blocks, custom split-shift hours, and planned doctor vacation leaves.
- Multi-location doctor travel buffer buffers between clinic locations.

### Phase 5: Production Hardening & Compliance
- Full HIPAA/GDPR clinical data encryption for consultation notes and medical history.
- Rate limiting by authenticated user identity and IP fraud prevention.
- Production zero-downtime deployment pipelines on hosted Supabase with read replicas.

---

## 12. Next Immediate Task & Status

- **Current Repository Status:**
  - Branch: `test/database-integration-and-service-defaults`
  - Working tree: Clean
  - Migrations: 17 applied and verified
  - Tests: All 21 DB integration tests, 3 concurrency tests, 29 server unit tests, and client build pass cleanly.
- **Immediate Next Task:**
  - Enhance the frontend presentation in `client/src/App.jsx` by adding the **Demo Persona Quick-Switcher** (Task 1) and polishing the status badges (Task 3) to make the 10-step demonstration workflow effortless to present.
- **Blockers:**
  - None. All required database functions, REST endpoints, and UI views exist and are operational locally.

