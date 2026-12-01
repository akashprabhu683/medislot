# MEDISLOT — Database Schema & Entity-Relationship Specification

This document provides the architectural schema specification and Entity-Relationship Diagrams (ERD) for the MEDISLOT healthcare scheduling platform. All definitions reflect the PostgreSQL 17 relational schema implemented across the 25 version-controlled migrations in `supabase/migrations/`.

---

## 1. Visual Entity-Relationship Diagrams

The database architecture is mapped across modular Mermaid ERD sources and static visual exports:

- **Modular Mermaid ERD Sources** (aligned with current migrations):
  - [01 — Identity, Profiles, Roles, Clinics & Services](erd/01-identity-and-clinics.mmd)
  - [02 — Clinic Operating Hours, Doctor Schedules, Breaks & Unavailability](erd/02-scheduling.mmd)
  - [03 — Appointments, Booking Claims, Notifications & Audit Logs](erd/03-appointments-and-workflows.mmd)
- **Vector ERD Diagram (SVG)**: [`DATABASE-ERD.svg`](DATABASE-ERD.svg)
- **High-Resolution ERD Image (PNG)**: [`DATABASE-ERD.png`](DATABASE-ERD.png)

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
    DOCTOR_CLINIC_SERVICES ||--o{ APPOINTMENTS : "service"
    APPOINTMENTS o|--o{ APPOINTMENTS : "rescheduled from"
    APPOINTMENTS ||--o| DOCTOR_BOOKING_CLAIMS : "locks doctor slot"
    DOCTORS ||--o{ DOCTOR_BOOKING_CLAIMS : "claimed by"
    CLINICS ||--o{ DOCTOR_BOOKING_CLAIMS : "scopes"
    APPOINTMENTS ||--o| SLOT_RESERVATIONS : "held by"
    APPOINTMENTS ||--o{ APPOINTMENT_HISTORY : "transitions"
    APPOINTMENTS ||--o| APPOINTMENT_CANCELLATIONS : "cancellation audit"
    PATIENTS ||--o{ IDEMPOTENCY_REQUESTS : "deduplicates"

    %% Cluster 6: Notifications & Audit
    PROFILES ||--o{ NOTIFICATIONS : "receives"
    APPOINTMENTS o|--o{ NOTIFICATIONS : "triggers"
    PROFILES o|--o{ AUDIT_LOGS : "acted by"
    CLINICS o|--o{ AUDIT_LOGS : "scoped to"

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
        uuid doctor_clinic_service_id FK
        uuid rescheduled_from_appointment_id FK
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
| `doctor_clinics` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `clinic_id` &rarr; `clinics`, `approved_by_profile_id` &rarr; `profiles` | UNIQUE(`doctor_id`, `clinic_id`), UNIQUE(`id`, `doctor_id`), `verification_status` |
| `doctor_clinic_services` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics`, `specialization_id` &rarr; `specializations` | UNIQUE(`doctor_clinic_id`, `specialization_id`), fee &ge; 0 |
| `clinic_operating_sessions` | `id` (UUID) | `clinic_id` &rarr; `clinics` | CHECK(`starts_at_local < ends_at_local`), CHECK(`weekday BETWEEN 1 AND 7`) |
| `clinic_operating_exceptions` | `id` (UUID) | `clinic_id` &rarr; `clinics`, `created_by_profile_id` &rarr; `profiles` | UNIQUE(`clinic_id`, `exception_date`) |
| `clinic_operating_exception_sessions` | `id` (UUID) | `exception_id` &rarr; `clinic_operating_exceptions` | CHECK(`starts_at_local < ends_at_local`) |
| `doctor_schedules` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics` | CHECK(`starts_at_local < ends_at_local`), CHECK(`weekday BETWEEN 1 AND 7`) |
| `doctor_schedule_breaks` | `id` (UUID) | `doctor_schedule_id` &rarr; `doctor_schedules` | CHECK(`starts_at_local < ends_at_local`) |
| `doctor_schedule_exceptions` | `id` (UUID) | `doctor_clinic_id` &rarr; `doctor_clinics`, `created_by_profile_id` &rarr; `profiles` | UNIQUE(`doctor_clinic_id`, `exception_date`) |
| `doctor_schedule_exception_sessions` | `id` (UUID) | `exception_id` &rarr; `doctor_schedule_exceptions` | CHECK(`starts_at_local < ends_at_local`) |
| `doctor_schedule_exception_breaks` | `id` (UUID) | `exception_session_id` &rarr; `doctor_schedule_exception_sessions` | CHECK(`starts_at_local < ends_at_local`) |
| `doctor_unavailability` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `doctor_clinic_id` &rarr; `doctor_clinics` | CHECK(`starts_at < ends_at`) |
| `clinic_booking_policies` | `id` (UUID) | `clinic_id` &rarr; `clinics`, `updated_by_profile_id` &rarr; `profiles` | UNIQUE(`clinic_id`), `patient_cancellation_cutoff_minutes` 0–10080 |
| `appointments` | `id` (UUID) | `patient_id` &rarr; `patients`, `doctor_clinic_service_id` &rarr; `doctor_clinic_services`, `rescheduled_from_appointment_id` &rarr; `appointments` | UNIQUE(`booking_reference`), `appointments_patient_start_idx`, `appointments_service_start_idx` |
| `appointment_history` | `id` (UUID) | `appointment_id` &rarr; `appointments`, `actor_profile_id` &rarr; `profiles` | Append-only, `appointment_history_appointment_created_idx` |
| `appointment_cancellations` | `id` (UUID) | `appointment_id` &rarr; `appointments`, `cancelled_by_profile_id` &rarr; `profiles` | UNIQUE(`appointment_id`) |
| `slot_reservations` | `id` (UUID) | `appointment_id` &rarr; `appointments` | UNIQUE(`appointment_id`) |
| `doctor_booking_claims` | `id` (UUID) | `doctor_id` &rarr; `doctors`, `clinic_id` &rarr; `clinics`, `appointment_id` &rarr; `appointments` | UNIQUE(`appointment_id`), `doctor_booking_claims_active_doctor_idx` |
| `idempotency_requests` | `id` (UUID) | `patient_id` &rarr; `patients` | UNIQUE(`patient_id`, `operation`, `idempotency_key`), `idempotency_requests_expiry_idx` |
| `audit_logs` | `id` (UUID) | `actor_profile_id` &rarr; `profiles`, `clinic_id` &rarr; `clinics` | `audit_logs_clinic_created_idx`, `audit_logs_actor_created_idx` |
| `notifications` | `id` (UUID) | `profile_id` &rarr; `profiles`, `appointment_id` &rarr; `appointments` | `notifications_profile_read_created_idx`, `notifications_appointment_idx` |

---

## 6. Core Profile, Clinical, Appointment & Audit Table Details

### How Profiles Relate to Authenticated Supabase Users
- Supabase Auth stores credentials in `auth.users`.
- `public.profiles.id` references `auth.users(id)` (`ON DELETE RESTRICT`) in a strict **1:1** relationship.
- Application roles are stored in `public.roles` (`patient`, `doctor`, `clinic_admin`) and assigned via `public.user_roles (profile_id, role_id)`.
- Role-specific entity tables link back to `public.profiles(id)`:
  - `public.patients` (`profile_id` unique FK) — patient contact record synchronized with `public.profiles` via `bootstrap_patient_profile()`.
  - `public.doctors` (`profile_id` unique FK) — clinical practitioner record (`professional_title`, `bio`, `is_active`).
  - `public.clinic_admins` (`profile_id` FK, `clinic_id` FK) — many-to-many active administrative assignments (`clinic_admins_active_membership_uq`).

### Database-Level vs. Application-Level Update Controls
- **Database level**: `GRANT UPDATE (full_name, phone_e164, avatar_path) ON public.profiles TO authenticated` paired with RLS policy `profiles_update_own` (`id = auth.uid()`) ensures an authenticated user can update only their own `full_name`, `phone_e164`, and `avatar_path`. Direct `UPDATE` on `patients`, `doctors`, `clinic_admins`, `user_roles`, `appointments`, and `audit_logs` is revoked from `anon` and `authenticated`.
- **Application level**: `PUT /api/v1/doctor/profile` and `PUT /api/v1/clinic-admin/profile` accept only `{ fullName, phoneE164 }` and explicitly reject restricted fields (such as `email`, `role`, `roles`, `permissions`, `professionalTitle`, `specializations`, `affiliations`, `clinics`, `isActive`, `doctorId`, `clinicId`) with HTTP 403 `UNAUTHORIZED_FIELD_EDIT`. `PUT /api/v1/patient/profile` delegates to `bootstrap_patient_profile(p_full_name, p_phone_e164)`, keeping `email` bound to `auth.users`.

### How Patient and Doctor Appointment Histories Are Obtained
- `GET /api/v1/appointments/mine` uses the caller's scoped Supabase JWT client.
- **Patients (`isPatient && !isDoctor && !isClinicAdmin`)**: Filters `.eq("patient_id", current_patient_id())` and relies on `appointments_select_authorized` (`can_access_appointment(id)`).
- **Doctors (`isDoctor`)**: Relies on `can_access_appointment(id)` RLS, which grants `SELECT` when `current_user_has_role('doctor') AND dc.doctor_id = current_doctor_id()`.
- **Public View Enrichment**: Because RLS on `doctor_clinics` and `doctors` restricts direct joins for patients, `enrichAppointmentServices()` supplements missing service/clinic/doctor display fields from `public_doctor_services`, `public_clinics`, and `public_doctor_clinics` without using a service-role client.

### How Clinic-Admin Activity Is Restricted to Authorized Clinics
- `public.clinic_admins` is readable only for the caller's own rows (`clinic_admins_select_own`: `profile_id = auth.uid()`).
- `public.audit_logs` is readable by `authenticated` only through `audit_logs_select_clinic_admin`: `clinic_id IS NOT NULL AND public.is_clinic_admin_for(clinic_id)`.
- `GET /api/v1/clinic-admin/profile` additionally filters `audit_logs` against the caller's active `clinic_admins` memberships (`authorizedClinicIds`) as defense-in-depth.

### Detailed Reference for Key Entities

| Table | Purpose | Key Columns & Constraints | Indexes & RLS Policies |
| :--- | :--- | :--- | :--- |
| `public.profiles` | Core user identity synced 1:1 with `auth.users` | PK `id` (FK &rarr; `auth.users`), `full_name` (1–120 chars), `email` (`lower(trim(email))`), `phone_e164`, `avatar_path`, `is_active`, `created_at`, `updated_at` | `profiles_email_lower_uq`; RLS: `profiles_select_own`, `profiles_update_own`; `GRANT SELECT`, `GRANT UPDATE (full_name, phone_e164, avatar_path)` to `authenticated` |
| `public.patients` | Patient account profile for booking & history | PK `id`, FK `profile_id` (UNIQUE &rarr; `profiles`), `full_name`, `email`, `phone_e164` (`^\+[1-9][0-9]{7,14}$`), `is_active` | RLS: `patients_select_authorized` (`can_access_patient(id)`); mutations via `bootstrap_patient_profile()` RPC |
| `public.doctors` | Practitioner credentials & active flag | PK `id`, FK `profile_id` (UNIQUE &rarr; `profiles`), `professional_title`, `bio` (&le; 4000 chars), `is_active` | RLS: `doctors_select_authorized` (`profile_id = auth.uid()` or clinic admin of affiliated clinic); mutations via onboarding RPC |
| `public.clinic_admins` | Maps admin profiles to authorized clinics | PK `id`, FK `profile_id` (&rarr; `profiles`), FK `clinic_id` (&rarr; `clinics`), `is_active`, `created_at` | `clinic_admins_active_membership_uq` (`(profile_id, clinic_id) WHERE is_active`); RLS: `clinic_admins_select_own` (`profile_id = auth.uid()`) |
| `public.clinics` | Healthcare facility directory & timezone | PK `id`, `name` (2–180 chars), `address_line1`, `city`, `state`, `country_code`, `contact_phone`, `contact_email`, `timezone`, `is_active` | RLS: `clinics_select_assigned` (admin or doctor for clinic); public discovery via `public_clinics` view (`security_barrier = true`) |
| `public.doctor_clinics` | Doctor-clinic affiliation & verification status | PK `id`, FK `doctor_id`, FK `clinic_id`, FK `approved_by_profile_id`, `verification_status` (`pending`/`approved`/`rejected`/`suspended`), `is_active`, default scheduling columns | UNIQUE(`doctor_id`, `clinic_id`), UNIQUE(`id`, `doctor_id`); RLS: `doctor_clinics_select_authorized` (owning doctor or clinic admin) |
| `public.doctor_clinic_services` | Bookable services per affiliation | PK `id`, FK `doctor_clinic_id`, FK `specialization_id`, `display_name`, `consultation_fee` (&ge; 0), `duration_minutes` (5–240), `slot_interval_minutes` (5–240), buffers, `is_active` | UNIQUE(`doctor_clinic_id`, `specialization_id`); RLS: `doctor_clinic_services_select_authorized`; public read via `public_doctor_services` view |
| `public.appointments` | Core booking records & policy snapshots | PK `id`, FK `patient_id`, FK `doctor_clinic_service_id`, FK `rescheduled_from_appointment_id`, `booking_reference` (UNIQUE), `scheduled_start_at`, `scheduled_end_at`, `clinic_timezone`, `status`, `confirmation_mode_snapshot`, `booking_policy_version`, `pending_expires_at`, `completed_at`, `no_show_at`, `cancelled_at` | `appointments_patient_start_idx`, `appointments_service_start_idx`, `appointments_pending_expiry_idx`, `appointments_rescheduled_from_idx`; RLS: `appointments_select_authorized` (`can_access_appointment(id)`) |
| `public.audit_logs` | Compliance & admin operational audit trail | PK `id`, FK `actor_profile_id` (&rarr; `profiles`), FK `clinic_id` (&rarr; `clinics`), `action`, `entity_type`, `entity_id`, `outcome` (`success`/`denied`/`failure`), `reason`, `metadata` (jsonb), `request_id`, `created_at` | `audit_logs_clinic_created_idx`, `audit_logs_actor_created_idx`; RLS: `audit_logs_select_clinic_admin` (`clinic_id IS NOT NULL AND is_clinic_admin_for(clinic_id)`) |
| `public.notifications` | Persistent in-app notifications | PK `id`, FK `profile_id` (&rarr; `profiles`), FK `appointment_id` (&rarr; `appointments`), `role` (`patient`/`doctor`/`clinic_admin`), `type`, `title`, `message`, `booking_reference`, `is_read`, `read_at`, `created_at` | `notifications_profile_read_created_idx`, `notifications_appointment_idx`; RLS: `profile_id = auth.uid()`; `GRANT UPDATE (is_read, read_at)` to `authenticated` |

---

## 7. Migration Chronology (`supabase/migrations/`)

1. `20261107170000_week01_core_schema.sql`: Core 29 tables, relations, and check constraints.
2. `20261107173000_week01_rls_and_public_discovery.sql`: RLS baseline, profile update column grant, and discovery views (`public_clinics`, `public_doctor_clinics`, `public_doctor_services`).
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
23. `20261130155306_clinic_admin_comprehensive_analytics.sql`: Comprehensive analytics RPC — 3-parameter `get_clinic_admin_analytics` with doctor metrics, daily/weekly stats, and optional clinic filter.
24. `20261130155318_persistent_notifications.sql`: Persistent `notifications` table, RLS policies, `mark_all_notifications_read()` RPC, and column-level update security.
25. `20261130155507_restrict_anon_execution_on_new_admin_rpcs.sql`: Revokes `anon` execute privilege on `get_clinic_admin_analytics` and `mark_all_notifications_read`.
