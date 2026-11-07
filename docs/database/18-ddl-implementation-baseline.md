# MEDISLOT — Technical Implementation Decisions and Verified Status

Status: **Engineering decision record plus 16 authored SQL migrations. PostgreSQL CI is configured but the latest run failed in its Supabase Auth fixture; end-to-end validation remains pending.**
Last repository/database audit: 2026-11-07.
Authority: approved business decisions 01–16 and design documents 12–17.
Target: Supabase PostgreSQL.

> This document records selected engineering approaches. It is not evidence that those approaches have been implemented or tested. Committed SQL/source files and reproducible test output are the evidence of implementation.

## 1. Planned Week 01 scope
The intended core set contains 29 tables:
- Identity: profiles, roles, user_roles, patients, doctors.
- Clinic/catalogue: clinics, clinic_admins, specializations, clinic_specializations, doctor_specializations, doctor_clinics, doctor_clinic_services.
- Scheduling: clinic_operating_sessions, clinic_operating_exceptions, clinic_operating_exception_sessions, doctor_schedules, doctor_schedule_breaks, doctor_schedule_exceptions, doctor_schedule_exception_sessions, doctor_schedule_exception_breaks, doctor_unavailability.
- Booking/integrity: clinic_booking_policies, appointments, appointment_history, appointment_cancellations, slot_reservations, doctor_booking_claims, idempotency_requests, audit_logs.

This is planned scope, not a count of existing database tables. Deferred entities are listed in document 17.

## 2. Doctor-wide overlap design — implemented in booking and rescheduling SQL; concurrency validation pending
Use a transaction-scoped PostgreSQL advisory lock derived from doctor UUID and a fixed MEDISLOT namespace.
- Every trusted claim writer acquires the same lock.
- Multi-doctor operations lock UUIDs in ascending order.
- Under the lock, expire stale pending holds and release their reservations/claims, then query active claims using half-open buffered ranges.
- Buffered range: [appointment_start - buffer_before, appointment_end + buffer_after).
- Appointment, claim, optional pending reservation, idempotency result, history and audit rows are written atomically.
- Browser roles receive no direct lifecycle/claim/reservation/idempotency/audit writes.
- This is safe only if every writer uses the same trusted database command boundary. Concurrent PostgreSQL tests are required before booking is enabled.
A GiST exclusion constraint is deferred until target PostgreSQL extension/operator-class behavior is validated.

## 3. Idempotency design — implemented in booking and rescheduling SQL; edge-case validation pending
- Unique scope: patient_id + operation + idempotency_key.
- Key length 16–128 printable ASCII characters; reject whitespace-only keys.
- request_hash is SHA-256 hex of canonical validated input after server-side identity/service resolution.
- Same key/hash replays the original result; same key/different hash is a conflict.
- Store resource type/id and response status, not bearer tokens or sensitive response bodies.
- Retention target: 24 hours; trusted cleanup must not delete appointment/history data.
- Create-booking and reschedule require idempotency keys.

## 4. Identity and onboarding design — implemented in SQL; authorization validation pending
- profiles.id equals auth.users.id.
- Patient bootstrap derives identity from auth.uid(); the caller supplies only validated profile fields.
- Database reads email from auth.users, creates/updates the profile and one patient row, and assigns only patient role.
- Doctor onboarding is caller-bound; it creates a doctor identity and pending inactive clinic affiliation. It never self-approves or grants clinic-admin.
- Clinic-admin provisioning is trusted server-only. Browser roles cannot grant clinic-admin.
- Bootstrap failures roll back completely and can be retried.

## 5. Availability and booking design — implemented in SQL; schedule/DST edge-case validation pending
- Availability is a read-only projection for active clinics and approved active doctor affiliations.
- Apply clinic sessions/exceptions, doctor schedules/exceptions, breaks, unavailability, service duration/interval/buffers and active doctor-wide claims.
- Pending approval holds block only until 30-minute expiry. Booking commands expire stale holds and recheck overlap transactionally.
- Availability is advisory; booking command is the correctness boundary.
- Reject DST gaps; ambiguous local times require explicit offset/fold before conversion to an unambiguous instant.

## 6. Lifecycle design — command functions authored in SQL; end-to-end validation pending
Planned command layer: booking, approval/rejection, expiry, cancellation, linked rescheduling, completion, no-show, schedule mutation, clinic policy updates, affiliation review and clinic-admin analytics.

Atomic effects:
- Booking: appointment + claim + optional pending reservation + history + idempotency + audit.
- Approval/rejection/expiry: appointment + reservation + claim + history + audit.
- Cancellation: appointment + claim release + cancellation row + history + audit + idempotency.
- Rescheduling: linked replacement and atomic claim/state switch; approval-mode preserves original until replacement approval.
- Completion/no-show: authorized state transition + history + audit.

SQL command functions for booking, approval/rejection, cancellation, rescheduling, completion/no-show, expiry, schedule management, policy updates, affiliation review and clinic-admin analytics are present in the migration directory. Their existence is not proof of correctness: the PostgreSQL migration workflow must complete, and additional concurrency/tenant-negative tests remain required.

## 7. Numeric and time defaults
| Field | Default | Rule |
|---|---:|---|
| Service duration | 30 min | 5–240 |
| Slot interval | 30 min | 5–240 |
| Buffer before | 0 min | 0–120 |
| Buffer after | 0 min | 0–120 |
| Patient cancellation cutoff | 120 min | 0–10,080 |
| Pending approval hold | 30 min | Fixed for Week 01 |
| Policy version | 1 | Positive integer |
| Recurring weekday | — | ISO 1–7 |
| Schedule effective range | — | Inclusive local dates |
| Recurring session | — | Same-day start before end; overnight split |

## 8. Security implementation — SQL authored; full security validation pending
- auth.uid() is authenticated identity; roles and clinic membership derive from persisted relationships.
- RLS covers every PostgREST-exposed core table. Revoke broad grants and explicitly grant minimum privileges.
- Public discovery uses safe projections and never exposes patient data, private contact data, claims, reservations or audit metadata.
- Lifecycle, ownership, role assignment, claims, reservations and idempotency are trusted-command-only.
- SECURITY DEFINER functions require fixed search_path, schema-qualified references, narrow EXECUTE grants and internal auth/tenant checks.
- Negative tests cover patient/doctor/admin tenant boundaries, role self-grant, direct PostgREST writes, anonymous invocation and mutation rollback.

## 9. Migration and test status
1. Ordered SQL migrations are committed under supabase/migrations/.
2. The migration chain is checked against documents 12–16 and the API contract in document 19; remaining contract mismatches must be corrected before enabling workflows.
3. PostgreSQL 17 CI uses a disposable database. The latest run failed while compiling the RLS migration because the workflow fixture lacked auth.uid(); the fixture has been corrected, but the rerun result is not yet known.
4. Schema, RLS, grants, RPC execution privileges and synthetic workflow assertions are included in scripts/db/verify-core-schema.sh. The separate migration workflow currently performs a migration-chain smoke test and core table/RLS assertions.
5. Parallel booking/concurrency, comprehensive tenant-negative, rollback/recovery and full DST edge-case tests are not yet established as passing.
6. Record the exact successful workflow run and commit before describing the chain as validated.
7. Obtain separate explicit approval before applying anything to the connected/live Supabase project.

## 10. Verified status — 2026-11-07

| Area | Status |
|---|---|
| Business decisions/workflows | Documented and approved |
| ERDs/physical schema proposal | Present as documentation |
| Supabase CLI installation/link | Configured locally by user |
| SQL migrations | 16 migration files committed after duplicate removal |
| Core schema | 29-table DDL authored; disposable PostgreSQL run pending |
| RLS/grants/public discovery | SQL authored; end-to-end validation pending |
| Patient/doctor onboarding | SQL functions authored; integration validation pending |
| Availability and appointment lifecycle | SQL functions authored; integration validation pending |
| Schedule/policy/clinic analytics | SQL functions authored; integration validation pending |
| PostgreSQL migration CI | Workflow present; previous run failed because auth.uid() was missing from its fixture; fixture corrected and rerun pending |
| Parallel booking/concurrency tests | Not yet evidenced as passing |
| Connected Supabase application tables | None found in public during the earlier audit |
| Live migration | Not performed; separate approval required |

## 11. Evidence rule
Never label a feature implemented, CI-passed or tested based only on this decision record or a design document. Require committed SQL/source files and reproducible test output. Update this status only when that evidence exists.
