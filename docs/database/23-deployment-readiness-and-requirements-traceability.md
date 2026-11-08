# MEDISLOT — Deployment Readiness and Requirements Traceability

Status: **Ready for Separately Reviewed Hosted Supabase Deployment**  
Authoritative Source: `FULLSTACK_TASK1.pdf` and approved decisions in `11-business-decision-register.md`  
Target: Supabase PostgreSQL 17  
Date: 2026-11-07  

---

## 1. Requirements Traceability Matrix

| Requirement / Decision | Status | Implementation Reference | Verification Evidence |
|---|:---:|---|---|
| **Multi-Clinic Tenancy** | **VERIFIED & TESTED** | `clinics`, `clinic_admins`, `clinic_booking_policies` | Migrations 1, 2, 17; `verify-core-schema.sh`, `verify-booking-lifecycle-and-rls.sh` Test 20 |
| **Authenticated Patient Booking** | **VERIFIED & TESTED** | `patients.profile_id = auth.uid()`, `bootstrap_patient_profile` | Migration 3; `verify-booking-lifecycle-and-rls.sh` Tests 1, 6, 15 |
| **Three User Roles (Patient, Doctor, Clinic Admin)** | **VERIFIED & TESTED** | `roles`, `user_roles`, `current_user_has_role` | Migrations 1, 2; `verify-core-schema.sh` |
| **Instant vs Approval Booking Mode** | **VERIFIED & TESTED** | `clinic_booking_policies.confirmation_mode` | Migration 6, 17; `verify-booking-lifecycle-and-rls.sh` Tests 1, 6, 8 |
| **30-Minute Pending Approval Hold** | **VERIFIED & TESTED** | `appointments.pending_expires_at`, `slot_reservations` | Migrations 6, 11, 17; `verify-booking-lifecycle-and-rls.sh` Tests 6, 16 |
| **Doctor-Wide Cross-Clinic Conflict Prevention** | **VERIFIED & TESTED** | `doctor_booking_claims`, doctor advisory lock `1296387405` | Migrations 5, 6, 10, 17; `verify-concurrency-and-cross-clinic.sh` Test 3 |
| **Doctor-Clinic Scheduling Defaults (30/30/0/0)** | **VERIFIED & TESTED** | `doctor_clinics` default columns, nullable `doctor_clinic_services` | Migration 17; `verify-booking-lifecycle-and-rls.sh` Tests 1, 4 |
| **Service-Level Duration/Buffer Overrides** | **VERIFIED & TESTED** | COALESCE inheritance in views & availability RPC | Migration 17; `verify-booking-lifecycle-and-rls.sh` Test 4 |
| **Client-Scoped Idempotency Contract** | **VERIFIED & TESTED** | `idempotency_requests` (SHA-256 server-hashed payload) | Migrations 6, 10, 17; `verify-booking-lifecycle-and-rls.sh` Tests 2, 3 |
| **Cancellation Cutoff (120m) & Staff Override** | **VERIFIED & TESTED** | `appointment_cancellations`, cutoff validation | Migration 8; `verify-booking-lifecycle-and-rls.sh` Tests 10, 11 |
| **Consultation Completion & No-Show Eligibility** | **VERIFIED & TESTED** | `complete_appointment`, `mark_appointment_no_show` (15m rule) | Migration 9; `verify-booking-lifecycle-and-rls.sh` Tests 12, 13 |
| **Atomic Rescheduling (Instant & Linked Approval)** | **VERIFIED & TESTED** | `reschedule_appointment`, `appointments_finalize_reschedule` | Migrations 10, 17; `verify-booking-lifecycle-and-rls.sh` Tests 14, 17, 18 |
| **Fail-Closed Tenant Isolation & RLS** | **VERIFIED & TESTED** | Row Level Security enabled on 100% of tables | Migrations 2, 17; `verify-booking-lifecycle-and-rls.sh` Tests 15, 20 |
| **Safe Public Discovery Projections** | **VERIFIED & TESTED** | `public_clinics`, `public_doctor_clinics`, `public_doctor_services` | Migrations 2, 17; `verify-core-schema.sh` |
| **Schedule & Exception Precedence** | **VERIFIED & TESTED** | `clinic_operating_sessions`, exceptions, doctor schedules | Migrations 5, 13, 14, 17; `verify-schedule-management.sh` |
| **Clinic-Admin Operational Analytics** | **VERIFIED & TESTED** | `get_clinic_admin_analytics` | Migration 16; `server/test/routes.test.js` Tests 19, 20, 21 |
| **Immutable Append-Only Audit & History** | **VERIFIED & TESTED** | `appointment_history`, `audit_logs` | Migrations 1, 6, 8, 10, 17; `verify-booking-lifecycle-and-rls.sh` |

---

## 2. Explicit Scope Status Classification

To maintain documentation integrity, all features are classified into four explicit categories:

### A. Verified and Tested
- All 17 database migrations (`20261107170000` through `20261108080000`).
- 29 core database tables with Row Level Security.
- Doctor-clinic scheduling defaults (30m duration, 30m interval, 0m pre/post buffer) and service overrides.
- Instant and approval-based appointment booking.
- 30-minute pending approval hold and automated expiration worker.
- Doctor-wide cross-clinic conflict prevention.
- Multi-connection concurrent booking races.
- Idempotency key exact repeat and payload tampering rejection.
- Cancellation cutoffs and administrative overrides.
- Rescheduling in instant mode and linked replacement approval/rejection.
- Doctor completion and 15-minute no-show eligibility threshold.
- Patient, doctor, and clinic admin tenant isolation.
- Express server routes and API contracts (29 automated unit tests).
- React client lint and production build.

### B. Implemented but not Tested (Operational / Production Scenarios)
- **High-volume long-term data retention**: `idempotency_requests` table 24-hour cleanup cron in production.
- **Hosted Supabase PgBouncer connection pooling**: Integration tests run directly via PostgreSQL 17 connection; PgBouncer transaction mode behavior on hosted Supabase remains to be observed during live staging.

### C. Deferred Modules (Approved Decision Register)
As explicitly documented in `14-physical-schema-specification.md` and `17-week01-migration-scope-and-order.md`, the following non-core capabilities are deferred:
- `organizations` and multi-clinic enterprise group administration.
- `doctor_clinic_service_schedules`: Service-specific working windows (currently inherits doctor working schedules).
- Document-based physical verification upload (PDF license storage buckets).
- Patient reviews, ratings, and public feedback.
- Waitlists, waitlist offers, and SMS/push notification dispatch logs.
- Clinic reminder intervals and background notification crons.

### D. Blocked by External Credentials or Production Configuration
- **Live Supabase Production Migration Push**: Execution of `supabase db push` or direct hosted database migration requires separate explicit user authorization and production credentials.
- **Production SMS / Email Provider**: Twilio / SendGrid API keys for real email/SMS delivery.

---

## 3. Hosted Supabase Deployment Readiness Checklist & Staging-First Procedure

When authorized to deploy to the hosted Supabase instance:

### Safe Staging-First Procedure
1. **Link Verification**: Confirm that the target project is linked via `supabase link --project-ref <ref>` and that active environment credentials target the intended environment (staging first, production during maintenance).
2. **Inspection & Dry-Run**:
   ```bash
   # List remote migration history vs local files
   supabase migration list --remote

   # Dry-run pending migration push without applying changes
   supabase db push --dry-run --remote
   ```
3. **Targeted Migration Application**:
   Apply pending migrations using explicit remote targeting:
   ```bash
   supabase migration up --remote
   # or: supabase db push --remote
   ```
   > [!IMPORTANT]
   > Do not run `supabase migration up` or `supabase db push` without `--remote`, as unqualified commands default to local Docker containers. Never execute `supabase db reset` against remote environments.
4. **Post-Deployment Verification**:
   ```bash
   # Confirm migration status is synchronized
   supabase migration list --remote
   ```

### Post-Deployment Checklist
- [ ] Verify that all 29 tables have RLS enabled on the hosted project.
- [ ] Confirm the 4 public discovery views (`public_clinics`, `public_specializations`, `public_doctor_clinics`, `public_doctor_services`) are exposed in PostgREST schema cache.
- [ ] Register production clinic administrator accounts using the trusted onboarding flow.
- [ ] Set up cron trigger or pg_cron job for `expire_pending_appointments(100)` every 2 minutes.
- [ ] Confirm server environment variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are securely stored in the production runtime.
