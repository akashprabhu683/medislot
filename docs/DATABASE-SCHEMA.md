# MEDISLOT — Database Schema & Entity-Relationship Specification

This document provides the definitive architectural schema specification and Entity-Relationship Diagram (ERD) for the MEDISLOT healthcare scheduling platform. All definitions reflect the PostgreSQL 17 relational schema implemented across the 22 version-controlled migrations in `supabase/migrations/`.

---

## 1. Visual Entity-Relationship Diagrams

The database architecture is visually mapped in two high-fidelity deliverables:

- **Vector ERD Diagram (SVG)**: [`docs/DATABASE-ERD.svg`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/DATABASE-ERD.svg)
- **High-Resolution ERD Image (PNG)**: [`docs/DATABASE-ERD.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/DATABASE-ERD.png)

![MEDISLOT Database Entity Relationship Diagram](DATABASE-ERD.png)

---

## 2. Interactive Schema Overview (Mermaid ERD)

```mermaid
erDiagram
    %% Cluster 1: Identity & Profiles
    AUTH_USERS ||--|| PROFILES : "authenticates (id)"
    PROFILES ||--o{ USER_ROLES : "assigned"
    ROLES ||--o{ USER_ROLES : "grants"
    PROFILES ||--|| PATIENTS : "identifies (1:1)"
    PROFILES ||--|| DOCTORS : "identifies (1:1)"
    PROFILES ||--o{ CLINIC_ADMINS : "administers"

    %% Cluster 2: Clinics & Facilities
    CLINICS ||--o{ CLINIC_ADMINS : "administered by"
    CLINICS ||--|| CLINIC_BOOKING_POLICIES : "governed by"
    CLINICS ||--o{ CLINIC_SPECIALIZATIONS : "offers"
    CLINICS ||--o{ CLINIC_OPERATING_SESSIONS : "operates"
    CLINICS ||--o{ CLINIC_OPERATING_EXCEPTIONS : "exceptions"
    CLINIC_OPERATING_EXCEPTIONS ||--o{ CLINIC_OPERATING_EXCEPTION_SESSIONS : "windows"

    %% Cluster 3: Specializations & Doctor Affiliations
    SPECIALIZATIONS ||--o{ CLINIC_SPECIALIZATIONS : "categorizes"
    SPECIALIZATIONS ||--o{ DOCTOR_SPECIALIZATIONS : "qualifies"
    DOCTORS ||--o{ DOCTOR_SPECIALIZATIONS : "holds"
    DOCTORS ||--o{ DOCTOR_CLINICS : "affiliates"
    CLINICS ||--o{ DOCTOR_CLINICS : "hosts"
    DOCTOR_CLINICS ||--o{ DOCTOR_CLINIC_SERVICES : "provides"
    SPECIALIZATIONS ||--o{ DOCTOR_CLINIC_SERVICES : "maps"
    DOCTORS ||--o{ DOCTOR_UNAVAILABILITY : "unavailable on"

    %% Cluster 4: Doctor Schedules & Breaks
    DOCTOR_CLINICS ||--o{ DOCTOR_SCHEDULES : "working shifts"
    DOCTOR_SCHEDULES ||--o{ DOCTOR_SCHEDULE_BREAKS : "breaks"
    DOCTOR_CLINICS ||--o{ DOCTOR_SCHEDULE_EXCEPTIONS : "date exceptions"
    DOCTOR_SCHEDULE_EXCEPTIONS ||--o{ DOCTOR_SCHEDULE_EXCEPTION_SESSIONS : "exception shifts"
    DOCTOR_SCHEDULE_EXCEPTION_SESSIONS ||--o{ DOCTOR_SCHEDULE_EXCEPTION_BREAKS : "exception breaks"

    %% Cluster 5: Appointments, Claims & Concurrency
    PATIENTS ||--o{ APPOINTMENTS : "books"
    CLINICS ||--o{ APPOINTMENTS : "location"
    DOCTOR_CLINIC_SERVICES ||--o{ APPOINTMENTS : "service"
    APPOINTMENTS ||--o| APPOINTMENTS : "rescheduled from"
    APPOINTMENTS ||--|| DOCTOR_BOOKING_CLAIMS : "locks doctor slot"
    DOCTORS ||--o{ DOCTOR_BOOKING_CLAIMS : "claimed by"
    APPOINTMENTS ||--o| SLOT_RESERVATIONS : "held by"
    APPOINTMENTS ||--o{ APPOINTMENT_HISTORY : "transitions"
    APPOINTMENTS ||--o| APPOINTMENT_CANCELLATIONS : "cancellation audit"
    PATIENTS ||--o{ IDEMPOTENCY_REQUESTS : "deduplicates"

    %% Cluster 6: Notifications & Audit
    PROFILES ||--o{ NOTIFICATIONS : "receives"
    APPOINTMENTS ||--o{ NOTIFICATIONS : "triggers"
    PROFILES ||--o{ AUDIT_LOGS : "acted by"
    CLINICS ||--o{ AUDIT_LOGS : "scoped to"

    %% Entity Details
    PROFILES {
        uuid id PK
        text full_name
        text email UK
        text phone_e164
        boolean is_active
        timestamptz created_at
    }
    CLINICS {
        uuid id PK
        text name
        text city
        text timezone
        boolean is_active
    }
    DOCTORS {
        uuid id PK
        uuid profile_id FK
        text professional_title
        boolean is_active
    }
    APPOINTMENTS {
        uuid id PK
        text booking_reference UK
        uuid patient_id FK
        uuid clinic_id FK
        uuid doctor_clinic_service_id FK
        timestamptz scheduled_start_at
        timestamptz scheduled_end_at
        text status
    }
    NOTIFICATIONS {
        uuid id PK
        uuid profile_id FK
        text role
        text type
        text title
        boolean is_read
        timestamptz created_at
    }
```

---

## 3. Database Architecture & Design Principles

The MEDISLOT schema is designed around six core architectural pillars:

1. **Transactional Database-Centric Scheduling**: All appointment availability, break exclusions, and slot claims are executed inside PostgreSQL Security Definer RPCs rather than vulnerable application-level locks.
2. **Double-Booking Elimination**: Concurrency-safe slot reservation is enforced using `SELECT FOR UPDATE` row locks on the `doctor_booking_claims` table, completely preventing overlapping bookings across all clinics affiliated with a doctor.
3. **Decoupled Identity & Tenant Isolation**: `auth.users` handles secure credential verification and JWT generation. Application profiles in `public.profiles` reference `auth.users(id)` with `ON DELETE RESTRICT`. Role-Based Access Control (RBAC) is enforced through Row-Level Security (RLS) policies and helper functions (`current_user_has_role()`, `current_patient_id()`, `current_doctor_id()`, `is_clinic_admin_for()`).
4. **Immutable Snapshots**: Appointments capture policy snapshots (`confirmation_mode_snapshot`, `cancellation_cutoff_snapshot_minutes`) at booking time, ensuring subsequent clinic policy changes do not retroactively invalidate existing commitments.
5. **Fail-Closed Security Model**: All tables have Row-Level Security enabled (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`). Direct table mutations by unprivileged browser roles are blocked; mutations occur exclusively via audited database RPCs.
6. **Persistent User Notifications**: Notifications are stored in `public.notifications` with user isolation via RLS and column-level update grants (`GRANT UPDATE (is_read, read_at)`), preventing users from modifying notification content or roles.

---

## 4. Logical Domain Clusters & Table Inventory

The schema comprises **30 relational tables** in the `public` schema, plus the external `auth.users` authentication identity table:

### Cluster 1: Identity, Authentication & Roles
- **`auth.users`** (Supabase Auth): Authoritative user credentials, email confirmation, and encrypted passwords.
- **`public.profiles`**: Core user entity linked 1:1 with `auth.users(id)`. Contains name, normalized email, phone, and active status.
- **`public.roles`**: System role catalog (`patient`, `doctor`, `clinic_admin`).
- **`public.user_roles`**: Many-to-many junction mapping user profiles to assigned application roles.
- **`public.patients`**: Patient account records linked 1:1 to `public.profiles`.
- **`public.doctors`**: Healthcare practitioner records linked 1:1 to `public.profiles`, with title and bio.

### Cluster 2: Clinics, Healthcare Facilities & Operating Sessions
- **`public.clinics`**: Healthcare facilities with physical addresses, contact channels, and IANA timezones.
- **`public.clinic_admins`**: Administrative memberships associating user profiles with specific clinics.
- **`public.clinic_booking_policies`**: Clinic operational rules (`instant` vs `doctor_approval` mode, cancellation cutoff threshold).
- **`public.clinic_specializations`**: Medical specializations formally offered by each clinic facility.
- **`public.clinic_operating_sessions`**: Facility-wide weekly operating shifts per ISO weekday (1–7).
- **`public.clinic_operating_exceptions`**: Clinic-level altered hours or closures for specific dates.
- **`public.clinic_operating_exception_sessions`**: Working shifts applicable during altered clinic hours.

### Cluster 3: Doctor Specializations, Affiliations & Clinical Services
- **`public.specializations`**: Medical disciplines (e.g., General Medicine, Pediatrics, Cardiology, Dermatology).
- **`public.doctor_specializations`**: Doctor medical qualifications mapping doctors to specializations.
- **`public.doctor_clinics`**: Multi-clinic doctor affiliations with verification status (`pending`, `approved`, `rejected`), active status, default slot durations, intervals, and buffer times.
- **`public.doctor_clinic_services`**: Bookable consultation services configured per affiliation, with consultation fees, duration, and interval overrides.
- **`public.doctor_unavailability`**: Date-specific doctor leave or out-of-office blocks with operational reasons.

### Cluster 4: Doctor Schedules, Break Intervals & Date Exceptions
- **`public.doctor_schedules`**: Doctor weekly recurring shifts per weekday with clinic-local start/end times.
- **`public.doctor_schedule_breaks`**: Recurring break intervals (e.g., lunch breaks) within doctor shifts, automatically excluded from bookable slots.
- **`public.doctor_schedule_exceptions`**: Doctor-specific single-date schedule overrides.
- **`public.doctor_schedule_exception_sessions`**: Shift sessions applicable during doctor schedule exceptions.
- **`public.doctor_schedule_exception_breaks`**: Break intervals applicable during doctor schedule exceptions.

### Cluster 5: Appointments, Lifecycle Audit & Concurrency Claims
- **`public.appointments`**: Core appointment records with booking references (`MED-XXXXXX`), timestamps, lifecycle statuses (`pending`, `confirmed`, `completed`, `cancelled`, `rejected`, `no_show`), and policy snapshots.
- **`public.doctor_booking_claims`**: Authoritative concurrency locking table preventing double-booking across all clinics affiliated with a doctor.
- **`public.slot_reservations`**: Temporary hold records for appointments pending doctor approval.
- **`public.appointment_history`**: Append-only audit trail recording every appointment state transition with actor ID and reason.
- **`public.appointment_cancellations`**: Detailed cancellation records capturing cancellation actor and operational reason.
- **`public.idempotency_requests`**: Idempotency key tracking table eliminating duplicate booking submissions during network retries.

### Cluster 6: Notifications & System Audit Trail
- **`public.notifications`**: Persistent in-app notifications for patients, doctors, and clinic administrators with unread tracking and column-level update protection.
- **`public.audit_logs`**: Global compliance and operational audit log recording administrative actions across the platform.

---

## 5. Complete Table Schema Reference

| Table Name | Primary Key | Foreign Keys | Key Constraints & Indexes |
|:---|:---|:---|:---|
| `profiles` | `id` (UUID) | `id` &rarr; `auth.users(id)` | UNIQUE(`lower(email)`), `is_active` |
| `roles` | `id` (UUID) | None | UNIQUE(`name`), CHECK(`name IN ('patient','doctor','clinic_admin')`) |
| `user_roles` | `id` (UUID) | `profile_id` &rarr; `profiles`, `role_id` &rarr; `roles` | UNIQUE(`profile_id`, `role_id`) |
| `patients` | `id` (UUID) | `profile_id` &rarr; `profiles(id)` | UNIQUE(`profile_id`), CHECK(`phone_e164 ~ '^\+[1-9]'`) |
| `doctors` | `id` (UUID) | `profile_id` &rarr; `profiles(id)` | UNIQUE(`profile_id`), `is_active` |
| `clinics` | `id` (UUID) | None | `name`, `city`, `timezone`, `is_active` |
| `clinic_admins` | `id` (UUID) | `profile_id` &rarr; `profiles`, `clinic_id` &rarr; `clinics` | UNIQUE(`profile_id`, `clinic_id`) WHERE `is_active` |
| `specializations` | `id` (UUID) | None | UNIQUE(`name`) |
| `clinic_specializations` | `id` (UUID) | `clinic_id` &rarr; `clinics`, `specialization_id` &rarr; `specializations` | UNIQUE(`clinic_id`, `specialization_id`) |
| `doctor_specializations` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `specialization_id` &rarr; `specializations` | UNIQUE(`doctor_id`, `specialization_id`) |
| `doctor_clinics` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `clinic_id` &rarr; `clinics`, `approved_by` &rarr; `profiles` | UNIQUE(`doctor_id`, `clinic_id`), `verification_status` |
| `doctor_clinic_services` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics`, `specialization_id` &rarr; `specializations` | UNIQUE(`doctor_clinic_id`, `specialization_id`), fee &ge; 0 |
| `clinic_operating_sessions` | `id` (UUID) | `clinic_id` &rarr; `clinics` | CHECK(`starts < ends`), CHECK(`weekday BETWEEN 1 AND 7`) |
| `clinic_operating_exceptions` | `id` (UUID) | `clinic_id` &rarr; `clinics`, `created_by` &rarr; `profiles` | UNIQUE(`clinic_id`, `exception_date`) |
| `clinic_operating_exception_sessions` | `id` (UUID) | `exception_id` &rarr; `clinic_operating_exceptions` | CHECK(`starts < ends`) |
| `doctor_schedules` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics` | CHECK(`starts < ends`), CHECK(`weekday BETWEEN 1 AND 7`) |
| `doctor_schedule_breaks` | `id` (UUID) | `doctor_schedule_id` &rarr; `doctor_schedules` | CHECK(`starts < ends`) |
| `doctor_schedule_exceptions` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics`, `created_by` &rarr; `profiles` | UNIQUE(`doctor_clinic_id`, `exception_date`) |
| `doctor_schedule_exception_sessions` | `id` (UUID) | `exception_id` &rarr; `doctor_schedule_exceptions` | CHECK(`starts < ends`) |
| `doctor_schedule_exception_breaks` | `id` (UUID) | `exception_session_id` &rarr; `doctor_schedule_exception_sessions` | CHECK(`starts < ends`) |
| `doctor_unavailability` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `doctor_clinic_id` &rarr; `doctor_clinics` | CHECK(`starts_at < ends_at`) |
| `clinic_booking_policies` | `id` (UUID) | `clinic_id` &rarr; `clinics`, `updated_by` &rarr; `profiles` | UNIQUE(`clinic_id`), `cutoff >= 0` |
| `appointments` | `id` (UUID) | `patient_id` &rarr; `patients`, `clinic_id` &rarr; `clinics`, `service_id` &rarr; `doctor_clinic_services` | UNIQUE(`booking_reference`), `status` |
| `appointment_history` | `id` (UUID) | `appointment_id` &rarr; `appointments`, `actor_profile_id` &rarr; `profiles` | Append-only, indexed on `(appointment_id, created_at)` |
| `appointment_cancellations` | `id` (UUID) | `appointment_id` &rarr; `appointments`, `cancelled_by` &rarr; `profiles` | UNIQUE(`appointment_id`) |
| `slot_reservations` | `id` (UUID) | `appointment_id` &rarr; `appointments`, `service_id` &rarr; `doctor_clinic_services` | UNIQUE(`appointment_id`) |
| `doctor_booking_claims` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `clinic_id` &rarr; `clinics`, `appointment_id` &rarr; `appointments` | UNIQUE(`appointment_id`), exclusion lock index |
| `idempotency_requests` | `id` (UUID) | `patient_id` &rarr; `patients` | UNIQUE(`patient_id`, `idempotency_key`), `expires_at` |
| `audit_logs` | `id` (UUID) | `actor_profile_id` &rarr; `profiles`, `clinic_id` &rarr; `clinics` | Append-only, indexed on `created_at` |
| `notifications` | `id` (UUID) | `profile_id` &rarr; `profiles`, `appointment_id` &rarr; `appointments` | Indexed on `(profile_id, is_read, created_at DESC)` |

---

## 6. Migration Chronology (`supabase/migrations/`)

1. `20261107170000_week01_core_schema.sql`: Core 29 tables, relations, and check constraints.
2. `20261107173000_week01_rls_and_public_discovery.sql`: RLS baseline and discovery views (`public_clinics`, `public_doctor_clinics`, `public_doctor_services`).
3. `20261107180000_patient_bootstrap.sql`: Caller-bound patient profile bootstrapping (`bootstrap_patient_profile`).
4. `20261107190000_doctor_and_admin_onboarding.sql`: Doctor onboarding and clinic admin provisioning.
5. `20261107200000_service_availability.sql`: Dynamic slot availability calculation (`get_service_availability`).
6. `20261107210000_create_appointment_command.sql`: Atomic booking with idempotency and row locks (`create_appointment`).
7. `20261107220000_appointment_approval_and_rejection.sql`: Doctor approval and rejection RPCs.
8. `20261107230000_appointment_cancellation.sql`: Patient and admin cancellation with policy cutoff check.
9. `20261108000000_appointment_completion_and_no_show.sql`: Completion and 15-minute gated no-show RPCs.
10. `20261108010000_appointment_rescheduling.sql`: Linked atomic rescheduling (`reschedule_appointment`).
11. `20261108020000_pending_appointment_expiry_worker.sql`: Background worker for stale pending requests (`expire_pending_appointments`).
12. `20261108030000_doctor_affiliation_review.sql`: Clinic admin affiliation review (`review_doctor_affiliation`).
13. `20261108040000_schedule_management_commands.sql`: Clinic operating hours and doctor shift commands.
14. `20261108050000_schedule_management_context.sql`: Schedule target context resolution.
15. `20261108060000_clinic_booking_policy_management.sql`: Clinic booking policy and cancellation threshold configuration.
16. `20261108070000_clinic_admin_analytics.sql`: Baseline clinic appointment analytics.
17. `20261108080000_doctor_clinic_scheduling_defaults.sql`: Affiliation defaults and duration inheritance.
18. `20261115144718_harden_anonymous_rpc_execution.sql`: Revoke anonymous/public access to admin RPCs; retain slot lookup access.
19. `20261115144749_secure_public_discovery_view_barriers.sql`: Enable `security_barrier` on all public discovery views.
20. `20261127075001_doctor_breaks_and_unavailability.sql`: Doctor break intervals and date unavailability RPCs.
21. `20261127103541_clinic_admin_doctor_management.sql`: Doctor roster listing, active toggle, and service management.
22. `20261128073959_clinic_admin_appointment_assignment.sql`: Administrative appointment reassignment (`reassign_appointment`).
23. `20261130160000_clinic_admin_comprehensive_analytics.sql`: Comprehensive analytics RPC — 3-parameter `get_clinic_admin_analytics` with doctor metrics, daily/weekly stats, and optional clinic filter. *(Pending)*
24. `20261130170000_persistent_notifications.sql`: Persistent `notifications` table, RLS policies, and column-level update security. *(Pending)*
