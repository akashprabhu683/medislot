# MEDISLOT — Hosted Catalog Seed Review & Verification Guide

**Document Reference:** `docs/29-HOSTED-CATALOG-SEED-REVIEW.md`  
**Target Environment:** Hosted Supabase PostgreSQL 17 (`medislot` / `wscobdchavyfrwqmagso`)  
**Associated Artifacts:**
- `supabase/hosted-catalog-seed-phase1.sql` (Phase 1 Independent Facility & Catalog Script)
- `supabase/hosted-catalog-seed-phase2.sql` (Phase 2 Doctor Affiliations & Scheduling Script)
- `supabase/hosted-catalog-seed.sql` (Combined Script with Independent Transactions)  
**Working Branch:** `test/database-integration-and-service-defaults`  
**Classification:** Controlled Educational Demonstration Seed (NOT labeled production-ready)  
**Date:** 2026-11-08  
**Status:** Pre-Execution Verification Completed — Phase 1 Ready; Phase 2 Blocked on Auth/Doctor Account Provisioning  

---

## 1. Executive Summary & Purpose

Following the deployment of all 17 SQL schema migrations to hosted Supabase PostgreSQL (`wscobdchavyfrwqmagso`), base catalog and scheduling data must be populated to support clinic discovery, doctor search, and slot generation for the Week 1 demonstration.

In local development and CI testing, `supabase/seed.sql` historically performed raw inserts into `auth.users`. On hosted Supabase, **direct SQL inserts into `auth.users` break GoTrue authentication**, because PostgreSQL inserts do not generate bcrypt password hashes, salt metadata, or email verification tokens required by Supabase Auth.

To eliminate this failure mode, the catalog seed is isolated into pure application table operations:
1. **Zero direct inserts into `auth.users`**: All user identities must be provisioned through Supabase Auth APIs.
2. **Modular Two-Phase Execution**: Split into independently executable Phase 1 and Phase 2 scripts, each encapsulated in its own explicit transaction (`begin; ... commit;`).
3. **Deterministic Effective Dates**: Replaced moving dates (`current_date - interval '30 days'`) with a fixed date (`'2025-01-01'::date`), preserving existing effective dates on conflict via `coalesce()`.
4. **Natural Conflict Targets**: Aligned conflict targets to natural unique constraints (`(doctor_id, clinic_id)` and `(doctor_clinic_id, specialization_id)`) to prevent duplicate logical records.
5. **Exact Record Verification**: Verification queries target the deterministic demonstration IDs rather than global table counts, preventing false failures if unrelated records exist in the database.

> [!WARNING]
> **Execution Readiness Status:**
> - **Phase 1** is verified and ready for execution (zero external dependencies).
> - **Phase 2** is **NOT** ready for execution until the two demonstration doctor identities (`d1111111-0000-4000-8000-000000000001` and `d2222222-0000-4000-8000-000000000002`) are provisioned in `auth.users`, `public.profiles`, and `public.doctors`.

---

## 2. Row-Level Security (RLS) State Verification

Verification against the 17 applied schema migrations (`20261107170000_week01_core_schema.sql` through `20261108080000_doctor_clinic_scheduling_defaults.sql`) confirms the hosted security configuration:

- **RLS Enabled:** Exactly **29 tables** in `public` have Row-Level Security enabled via `ALTER TABLE public.<name> ENABLE ROW LEVEL SECURITY;`.
- **Forced RLS Enabled:** **0 tables** have `FORCE ROW LEVEL SECURITY;` enabled.

### Role & Execution Semantics:
1. Under PostgreSQL semantics, `ENABLE ROW LEVEL SECURITY` enforces RLS policies exclusively on non-owner roles (`anon`, `authenticated`).
2. Table owners and roles with bypass privileges (such as `service_role` and `postgres`) bypass RLS when `FORCE ROW LEVEL SECURITY` is disabled.
3. This matches Supabase's standard multi-tenant operational pattern: service-role maintenance scripts and backend administrative tasks can manage tenant catalog data directly, while browser requests through PostgREST are strictly bound by the RLS policies defined in Migration 02 (`20261107173000_week01_rls_and_public_discovery.sql`).

---

## 3. Seed Catalog Inventory & Conflict Resolution Breakdown

The catalog seed populates **46 rows across 9 database tables**, partitioned into two independent phases:

| Phase | Table Name | Rows | Primary Key / Conflict Target | Conflict Strategy | Justification & Column Handling |
|:---:|---|:---:|---|:---:|---|
| **1** | `public.specializations` | **4** | `(id)` | `DO UPDATE` | Updates `name`, `description`, `is_active`. |
| **1** | `public.clinics` | **2** | `(id)` | `DO UPDATE` | Updates all metadata including `country_code`, `address_line2`, `locality`, `city`, `state`, `postal_code`, `contact_phone`, `contact_email`, `timezone`, `is_active`. |
| **1** | `public.clinic_booking_policies` | **2** | `(clinic_id)` | `DO UPDATE` | Natural key is `(clinic_id)`. Updates `confirmation_mode`, `patient_cancellation_cutoff_minutes`, `pending_hold_minutes`, `policy_version`. |
| **1** | `public.clinic_specializations` | **5** | `(clinic_id, specialization_id)` | `DO UPDATE` | Natural key is `(clinic_id, specialization_id)`. Updates `is_active = excluded.is_active` to re-enable offerings on re-run. |
| **1** | `public.clinic_operating_sessions` | **12** | `(id)` | `DO UPDATE` | Uses fixed `'2025-01-01'::date`. Preserves existing `effective_from` via `coalesce(table.effective_from, excluded.effective_from)`. |
| **Subtotal Phase 1** | **5 Tables** | **25** | — | — | **Zero external dependencies** |
| **2** | `public.doctor_specializations` | **3** | `(doctor_id, specialization_id)` | `DO NOTHING` | Pure junction table (`id`, `doctor_id`, `specialization_id`, `created_at`). No payload columns exist; `DO NOTHING` is canonical. |
| **2** | `public.doctor_clinics` | **3** | `(doctor_id, clinic_id)` | `DO UPDATE` | Natural unique constraint is `(doctor_id, clinic_id)`. Prevents duplicate affiliations; updates scheduling defaults and verification status. |
| **2** | `public.doctor_clinic_services` | **4** | `(doctor_clinic_id, specialization_id)` | `DO UPDATE` | Natural unique constraint is `(doctor_clinic_id, specialization_id)`. Prevents duplicate services per discipline; updates fee, duration, interval, buffers. |
| **2** | `public.doctor_schedules` | **11** | `(id)` | `DO UPDATE` | Uses fixed `'2025-01-01'::date`. Preserves existing `effective_from` via `coalesce(table.effective_from, excluded.effective_from)`. |
| **Subtotal Phase 2** | **4 Tables** | **21** | — | — | **Requires Doctor Records** |
| **TOTAL** | **9 Tables** | **46** | — | — | — |

---

## 4. Entity Relationship Mapping: Identity & Role Architecture

Understanding the structural boundaries between Supabase Auth, application profiles, roles, and doctors is essential for Phase 2:

```
[auth.users] (Supabase GoTrue Auth)
  │
  │ id (UUID generated by GoTrue)
  ▼
[public.profiles]
  │  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT
  │  full_name, email, phone_e164, is_active
  │
  ├────────────────────────────────────────┬────────────────────────────────────────┐
  │                                        │                                        │
  ▼ profile_id                             ▼ profile_id                             ▼ profile_id
[public.user_roles]                      [public.doctors]                         [public.patients]
  id uuid PRIMARY KEY                      id uuid PRIMARY KEY                      id uuid PRIMARY KEY
  profile_id REFERENCES profiles(id)       profile_id REFERENCES profiles(id)       profile_id REFERENCES profiles(id)
  role_id REFERENCES roles(id)             professional_title, bio, is_active        phone_e164, is_active
  UNIQUE(profile_id, role_id)              UNIQUE(profile_id)                       UNIQUE(profile_id)
                                           │
                                           │ Phase 2 Foreign Key Target:
                                           ├─ doctor_specializations(doctor_id)
                                           └─ doctor_clinics(doctor_id)
```

### Relational Invariants:
1. **`auth.users.id` == `public.profiles.id`**: Profiles share the primary key of the Auth user (1-to-1 strict relationship).
2. **`public.doctors.id` is distinct from `public.doctors.profile_id`**: In schema Migration 01, `public.doctors` has its own primary key `id` (`default gen_random_uuid()`) and a unique foreign key `profile_id references public.profiles(id)`.
3. **Phase 2 tables reference `public.doctors.id`**:
   - `public.doctor_specializations.doctor_id` references `public.doctors(id)`.
   - `public.doctor_clinics.doctor_id` references `public.doctors(id)`.
4. **Synthetic Testing Convention**: In local testing (`seed.sql`), `doctors.id` was set identically to `profile_id` (`'d1111111-0000-4000-8000-000000000001'`). On hosted Supabase, when the doctor account is provisioned, the row in `public.doctors` must explicitly be given `id = 'd1111111-0000-4000-8000-000000000001'` (or Phase 2 must reference the generated doctor ID) and `profile_id = profiles.id`.

---

## 5. Public Discovery Views & Security Barrier Status

Inspection of the actual migrations reveals a critical distinction in view options:

- **Migration 02 (`20261107173000_week01_rls_and_public_discovery.sql`)** created all 5 views with `with (security_barrier = true)`.
- **Migration 17 (`20261108080000_doctor_clinic_scheduling_defaults.sql:50`)** redefined `public.public_doctor_services` to add scheduling default inheritance via `coalesce`, but **omitted** the `with (security_barrier = true)` clause.
- **Hosted State Reality**:
  - `public.public_clinics`: `security_barrier = true`
  - `public.public_specializations`: `security_barrier = true`
  - `public.public_clinic_specializations`: `security_barrier = true`
  - `public.public_doctor_clinics`: `security_barrier = true`
  - `public.public_doctor_services`: **`security_barrier` is NULL / default** (options are NULL in `pg_class.reloptions`).

### Detailed View Definitions:

1. **`public.public_clinics`** (`security_barrier = true`)
   - Projected columns: `id`, `name`, `description`, `address_line1`, `address_line2`, `locality`, `city`, `state`, `postal_code`, `country_code`, `contact_phone`, `contact_email`, `timezone`
   - Filter: `where c.is_active`
2. **`public.public_specializations`** (`security_barrier = true`)
   - Projected columns: `id`, `name`, `description`
   - Filter: `where s.is_active`
3. **`public.public_clinic_specializations`** (`security_barrier = true`)
   - Projected columns: `id`, `clinic_id`, `specialization_id`
   - Join/Filter: Active clinic-specialization junction, active clinic, active specialization
4. **`public.public_doctor_clinics`** (`security_barrier = true`)
   - Projected columns: `doctor_clinic_id`, `doctor_id`, `clinic_id`, `full_name`, `professional_title`, `bio`
   - Join/Filter: `doctor_clinics` joined to `doctors`, `profiles`, `clinics` where `verification_status = 'approved'` and all entities are active
5. **`public.public_doctor_services`** (Options: NULL / standard view)
   - Projected columns: `id`, `doctor_clinic_id`, `doctor_id`, `clinic_id`, `specialization_id`, `display_name`, `description`, `consultation_fee`, `duration_minutes` (`coalesce`), `slot_interval_minutes` (`coalesce`), `buffer_before_minutes` (`coalesce`), `buffer_after_minutes` (`coalesce`)
   - Join/Filter: `doctor_clinic_services` joined to active approved `doctor_clinics`, active `doctors`, and active `clinics`

---

## 6. Exact Record Verification Queries (Deterministic Matching)

To prevent false verification failures caused by pre-existing or unrelated records in the hosted database, these queries verify the presence and attributes of the **exact demonstration records**:

### Phase 1 Verification Queries
```sql
-- 1. Verify Phase 1 Deterministic Specializations (Expected: 4)
select count(*) as matched_specializations, 4 as expected
from public.specializations
where id in (
  'e1111111-0000-4000-8000-000000000001',
  'e1111111-0000-4000-8000-000000000002',
  'e1111111-0000-4000-8000-000000000003',
  'e1111111-0000-4000-8000-000000000004'
);

-- 2. Verify Phase 1 Deterministic Demonstration Clinics (Expected: 2)
select count(*) as matched_clinics, 2 as expected
from public.clinics
where id in (
  'c1111111-0000-4000-8000-000000000001',
  'c2222222-0000-4000-8000-000000000002'
);

-- 3. Verify Phase 1 Clinic Booking Policies (Expected: 2)
select 
  c.name as clinic_name,
  p.confirmation_mode,
  p.patient_cancellation_cutoff_minutes,
  p.pending_hold_minutes
from public.clinics c
join public.clinic_booking_policies p on p.clinic_id = c.id
where c.id in (
  'c1111111-0000-4000-8000-000000000001',
  'c2222222-0000-4000-8000-000000000002'
)
order by c.name;

-- 4. Verify Phase 1 Clinic Specialization Mappings (Expected: 5)
select count(*) as matched_clinic_specializations, 5 as expected
from public.clinic_specializations
where clinic_id in ('c1111111-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002')
  and specialization_id in (
    'e1111111-0000-4000-8000-000000000001',
    'e1111111-0000-4000-8000-000000000002',
    'e1111111-0000-4000-8000-000000000003',
    'e1111111-0000-4000-8000-000000000004'
  );

-- 5. Verify Phase 1 Operating Sessions with Fixed Dates (Expected: 12)
select count(*) as matched_operating_sessions, 12 as expected
from public.clinic_operating_sessions
where (id between 'c1010000-0000-4000-8000-000000000001' and 'c1010000-0000-4000-8000-000000000006'
    or id between 'c2020000-0000-4000-8000-000000000001' and 'c2020000-0000-4000-8000-000000000006')
  and effective_from = '2025-01-01'::date;

-- 6. Verify Phase 1 Public Discovery Views for Demonstration Records
select count(*) as demo_public_clinics, 2 as expected
from public.public_clinics
where id in ('c1111111-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002');
```

### Phase 2 Verification Queries (Post-Doctor Account Provisioning)
```sql
-- 1. Verify Phase 2 Doctor Specializations (Expected: 3)
select count(*) as matched_doctor_specializations, 3 as expected
from public.doctor_specializations
where doctor_id in (
  'd1111111-0000-4000-8000-000000000001',
  'd2222222-0000-4000-8000-000000000002'
);

-- 2. Verify Phase 2 Doctor-Clinic Affiliations (Expected: 3)
select 
  dc.id,
  c.name as clinic_name,
  dc.verification_status,
  dc.default_duration_minutes,
  dc.default_slot_interval_minutes,
  dc.default_buffer_before_minutes,
  dc.default_buffer_after_minutes
from public.doctor_clinics dc
join public.clinics c on c.id = dc.clinic_id
where dc.id in (
  'a1111111-0000-4000-8000-000000000001',
  'a1111111-0000-4000-8000-000000000002',
  'a2222222-0000-4000-8000-000000000001'
)
order by dc.id;

-- 3. Verify Phase 2 Doctor Consultation Services (Expected: 4)
select 
  s.id,
  s.display_name,
  s.consultation_fee,
  s.duration_minutes as override_duration,
  dc.default_duration_minutes as inherited_duration
from public.doctor_clinic_services s
join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
where s.id in (
  'f1111111-0000-4000-8000-000000000001',
  'f1111111-0000-4000-8000-000000000002',
  'f1111111-0000-4000-8000-000000000003',
  'f2222222-0000-4000-8000-000000000001'
)
order by s.id;

-- 4. Verify Phase 2 Doctor Working Schedules (Expected: 11)
select count(*) as matched_doctor_schedules, 11 as expected
from public.doctor_schedules
where (id between 'b1111111-0000-4000-8000-000000000001' and 'b1111111-0000-4000-8000-000000000006'
    or id between 'b2222222-0000-4000-8000-000000000001' and 'b2222222-0000-4000-8000-000000000005')
  and effective_from = '2025-01-01'::date;

-- 5. Verify Public Doctor Discovery Projections
select 
  display_name,
  consultation_fee,
  duration_minutes,
  slot_interval_minutes,
  buffer_before_minutes,
  buffer_after_minutes
from public.public_doctor_services
where id in (
  'f1111111-0000-4000-8000-000000000001',
  'f1111111-0000-4000-8000-000000000002',
  'f1111111-0000-4000-8000-000000000003',
  'f2222222-0000-4000-8000-000000000001'
)
order by id;
```

---

## 7. Execution Readiness Assessment & Remaining Assumptions

### Final Phase 1 Readiness Assessment:
- **Status:** **READY FOR CONTROLLED STAGED EXECUTION**.
- **Rationale:** Phase 1 (`supabase/hosted-catalog-seed-phase1.sql`) executes in an isolated transaction, writes only to 5 catalog and facility tables, requires zero authentication or profile records, uses fixed deterministic effective dates, and has 100% idempotent `ON CONFLICT DO UPDATE` coverage.

### Final Phase 2 Prerequisites:
- **Status:** **BLOCKED UNTIL DEMO DOCTOR ACCOUNTS ARE PROVISIONED**.
- **Prerequisites:**
  1. Creation of Auth user for Dr. Anita Sharma (`dr.sharma@example.medislot.test`) via Supabase Auth API (`auth.signUp` or admin endpoint).
  2. Creation of Auth user for Dr. Rajesh Patel (`dr.patel@example.medislot.test`) via Supabase Auth API.
  3. Population of `public.profiles` for both accounts.
  4. Assignment of role `'doctor'` in `public.user_roles`.
  5. Insertion of `public.doctors` records with deterministic IDs:
     - `id: 'd1111111-0000-4000-8000-000000000001'`, `profile_id: <sharma_profile_id>`
     - `id: 'd2222222-0000-4000-8000-000000000002'`, `profile_id: <patel_profile_id>`

### Unresolved Schema Assumptions:
1. **Doctor UUID Alignment:** When doctors register via GoTrue, GoTrue generates a random UUID for `auth.users.id`. The onboarding workflow must explicitly set `doctors.id = 'd1111111-0000-4000-8000-000000000001'` and `'d2222222-0000-4000-8000-000000000002'`, OR Phase 2 script variables must be dynamically populated with the generated doctor IDs.
2. **`public_doctor_services` Security Barrier:** In a future migration (beyond Week 1 scope), `public.public_doctor_services` can be updated with `with (security_barrier = true)` if strict barrier protection is required; for the Week 1 prototype demonstration, its standard view projection operates without issue.
