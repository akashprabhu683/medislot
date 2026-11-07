# MEDISLOT — Week 01 Migration Scope, Dependency Order and Verification Plan

Status: **Core schema, RLS/public discovery and patient bootstrap migrations authored; booking command layer pending**
Authority: FULLSTACK_TASK1.pdf, approved decisions 01–16, documents 08–16 and the three ERDs.
Target: Supabase PostgreSQL with Supabase Auth.
Delivery boundary: Week 01 patient, doctor and clinic-administrator workflows. Multiple clinics remain supported.

## 1. Scope decision

The 46-entity documented model is a product architecture catalogue, not a requirement to create every table before the first working demo. Week 01 migrations should create the smallest complete, secure relational model that supports discovery, schedules, real availability, booking, approval, cancellation, rescheduling, completion, no-show, clinic administration, audit and concurrency.

Include a table only when required by a Week 01 workflow, a required integrity guarantee, or a direct FK dependency of an included table. Deferred entities remain documented and are not deleted. Do not create empty placeholder tables or permissive RLS policies for them.

## 2. Week 01 core migration set

### 2.1 Identity and role foundation

| Table | Why included |
|---|---|
| profiles | Auth-linked identity and minimum safe profile fields. |
| roles | Seed only patient, doctor and clinic_admin. |
| user_roles | Persisted role assignments; no self-grant. |
| patients | Required patient account mapping; profile_id NOT NULL and UNIQUE. |
| doctors | Doctor profile and public/operational attributes. |

Patient bootstrap must be trusted and idempotent. A browser cannot select the profile owner or create a patient row for another user. Doctor and clinic-admin role assignments require trusted provisioning/approval.

### 2.2 Clinic, discovery and service catalogue

| Table | Why included |
|---|---|
| clinics | Independent tenant root; required address, contact and IANA timezone fields. |
| clinic_admins | Clinic-scoped administrator authority. |
| specializations | Shared discovery catalogue. |
| clinic_specializations | Clinic's offered specialization catalogue. |
| doctor_specializations | Doctor's specialization catalogue. |
| doctor_clinics | Doctor-to-clinic affiliation, active/approved state and basic clinic-admin verification. |
| doctor_clinic_services | Bookable offering, fee when supplied, duration, interval and buffers. |

Week 01 doctor verification is a basic approval state on the doctor-clinic affiliation, with approver/time and an audit event. Credential uploads, external registry checks and appeals are deferred. Only approved active affiliations are discoverable/bookable.

Clinic address/contact fields live on clinics for the first release. Separate contact/facility tables are not prerequisites.

### 2.3 Availability and scheduling

| Table | Why included |
|---|---|
| clinic_operating_sessions | Weekly clinic opening windows and effective dates. |
| clinic_operating_exceptions | Date-specific closure/altered-hours precedence. |
| clinic_operating_exception_sessions | Replacement sessions for altered-hours exceptions. |
| doctor_schedules | Weekly schedule per doctor-clinic affiliation. |
| doctor_schedule_breaks | Breaks within recurring doctor sessions. |
| doctor_schedule_exceptions | Date-specific doctor schedule replacement/unavailability. |
| doctor_schedule_exception_sessions | Replacement sessions for altered-hours exceptions. |
| doctor_schedule_exception_breaks | Breaks within replacement sessions. |
| doctor_unavailability | Doctor-wide or affiliation-scoped blocked periods. |

doctor_clinic_service_schedules is deferred from the minimum schema. Until implemented, a service inherits its doctor-clinic schedule and its duration/interval/buffer configuration; it cannot widen that schedule. Add service-specific hours later only through a reviewed forward migration.

### 2.4 Booking, workflow and integrity

| Table | Why included |
|---|---|
| clinic_booking_policies | Per-clinic instant/doctor-approval mode, cancellation cutoff and pending hold policy. |
| appointments | Durable state, reference, time and policy snapshots, replacement lineage. |
| appointment_history | Append-only transition history in the same transaction as state changes. |
| appointment_cancellations | Cancellation actor, reason, cutoff snapshot and timestamp. |
| slot_reservations | Explicit 30-minute pending approval holds and consume/release/expiry lifecycle. |
| doctor_booking_claims | Doctor-wide buffered overlap guard across all clinic affiliations. |
| idempotency_requests | Patient-and-operation scoped replay protection and payload-hash mismatch detection. |
| audit_logs | Append-only record of security-sensitive administration and lifecycle commands. |

slot_reservations and doctor_booking_claims serve different guarantees: the former represents the business hold/reservation lifecycle; the latter is the doctor-wide conflict namespace and database integrity guard. They must be linked/updated atomically with appointment state. A reservation row alone does not prevent cross-clinic overlap.

The ERD and physical specification now omit the deferred waitlist_offer_id relationship and duplicated reservation patient/service/idempotency fields. The reservation-to-appointment and claim-to-appointment ownership contract is aligned across documents 08, 14, 15, 16 and the appointment ERD.

## 3. Deferred tables and capabilities

These entities remain documented but are not required for the minimum Week 01 database:

| Deferred entity/table | Reason / revisit condition |
|---|---|
| organizations, organization_admins | Organization grouping and platform-wide administration are not assignment roles; clinics remain independent tenants. |
| organization_registration_requests, clinic_registration_requests | Self-service tenant onboarding is not required; provision demo clinics/admins through trusted onboarding. |
| clinic_contacts, clinic_facilities | First-release clinic address/contact fields and service catalogue are sufficient. |
| doctor_documents, doctor_verification_requests | Credential uploads, external checks and appeals are deferred; basic affiliation approval is sufficient. |
| doctor_clinic_service_schedules | Service-specific time windows are optional; services inherit doctor-clinic availability initially. |
| notifications, notification_logs | Email is optional and no custom SMTP domain/provider is configured. Essential appointment state/history remains available in-app. Add an outbox only with a real delivery workflow. |
| clinic_reminder_settings, clinic_reminder_intervals | Advanced reminder configuration/scheduling is deferred. |
| appointment_waitlist, waitlist_offers | Waitlist/offer workflows are deferred; no reservation may reference them. |
| doctor_reviews, clinic_reviews | Reviews are outside the minimum assignment workflow. |

Deferred means no table, FK, policy, storage bucket or UI promise in the Week 01 migration set. Later approval requires a forward migration with its own security design.

## 4. Migration dependency order

The following order is authoritative. Files may be split further, but dependency boundaries must remain.

1. Foundation: required PostgreSQL extensions, shared enums/domains, safe utility functions and timestamp conventions. Week 01 uses the advisory-lock protocol in document 18 and does not require a range-exclusion extension.
2. Identity: profiles linked to auth.users; roles; user_roles; trusted profile bootstrap; seed the three allowed role labels.
3. Patient/doctor records: patients and doctors; enforce unique profile mappings and trusted patient bootstrap.
4. Clinic tenant and catalogue: clinics; clinic_admins; specializations; clinic/doctor specialization links; doctor_clinics; doctor_clinic_services. Add composite constraints for valid service affiliation/specialization.
5. Clinic hours: operating sessions, dated exceptions and exception sessions. Validate timezone identifiers and local-time/effective-date rules.
6. Doctor hours: recurring schedules, breaks, exceptions, exception sessions/breaks and unavailability. Enforce parent containment and doctor/affiliation consistency.
7. Booking policy and records: clinic policies; appointments; appointment history; cancellation records. Add state checks, reference uniqueness, reschedule lineage and FK actions.
8. Reservation and concurrency support: slot reservations, doctor booking claims and idempotency requests. Add doctor-wide overlap protection using the canonical advisory-lock plus deterministic-query protocol in document 18. Prove behavior before enabling booking APIs.
9. Integrity completion: remaining unique/check/composite constraints, indexes, immutable history/audit protections and query indexes.
10. Authorization: enable RLS on every exposed core table; revoke broad table/function privileges; add explicit per-command policies/grants and narrowly scoped helper/transaction functions. Public discovery uses safe projections.
11. Audit and operational functions: append-only audit path; booking, approval, rejection, expiry, cancellation, reschedule, completion and no-show commands; policy/schedule admin commands and expiry maintenance.
12. Seed and smoke test: synthetic demo clinics, approved doctors, schedules/services and clinic admins. Never seed real patient/medical data. Verify seeded relationships and public projections.

Do not apply RLS before understanding function execution identity and grants. Do not grant direct browser writes to appointment lifecycle, reservations, claims, idempotency, role assignments, audit/history or patient ownership.

## 5. Cross-cutting implementation invariants

- Identity: profiles.id = auth.users.id; patients.profile_id is required and unique. Role and tenant authority comes from persisted relationships, not user-editable metadata.
- Tenant: clinic is the Week 01 authorization boundary. A doctor can have multiple clinic affiliations; clinic admins can operate only assigned clinics.
- Service ownership: every appointment resolves through service → doctor-clinic affiliation → doctor and clinic. Do not accept independently writable doctor/clinic IDs from the client.
- Availability: apply the approved precedence in document 12. Clinic closure/exception and doctor exception semantics must not be approximated by frontend filtering.
- Timezone: clinic IANA timezone controls recurring local schedule interpretation. Appointment instants are persisted unambiguously with a timezone snapshot.
- Booking: availability is advisory; transaction revalidates schedule, policy, service, slot and conflicts before commit.
- Overlap: enforce doctor-wide buffered overlap across clinics, including concurrent requests. An unprotected check-then-insert is prohibited.
- Approval: pending booking holds the slot for 30 minutes. Approval/rejection/expiry updates appointment, reservation, claim, history and audit consistently.
- Reschedule: in approval mode, the original confirmed appointment retains its slot until replacement approval. Switch claims and appointment states atomically.
- Idempotency: same patient + operation + key + payload returns the original result; same key with a different payload is rejected.
- History/audit: append-only and written in the same transaction as the protected state change.
- Secrets: browser uses publishable key only. Service-role credentials remain server-only and never enter Vite variables or Git.

## 6. Required test and verification gates

### Fresh-database and migration checks
- Apply the full migration chain to an empty disposable Supabase-compatible PostgreSQL project.
- Reset/reapply from zero and verify deterministic results.
- Assert only approved core tables are created; deferred tables are absent.
- Inspect columns, defaults, nullability, FK actions, constraints, indexes, functions, triggers, grants and RLS against documents 14–16.
- Verify no migration depends on a deferred waitlist, organization, notification or document table.

### Authorization negative tests
Use separate authenticated identities for at least two patients, two doctors and two clinics:
- Patient A cannot read/update Patient B's profile, patient row, appointment, history or cancellation.
- Doctor A cannot read Doctor B's private schedule/appointments or unrelated clinic data.
- Clinic Admin A cannot manage Clinic B or approve/reject appointments outside assigned clinics.
- No user can assign themselves a doctor/clinic-admin role or change patient ownership.
- Anonymous users cannot read private rows or call privileged lifecycle functions.
- Public discovery exposes only approved clinic/doctor/service/availability fields.
- Direct PostgREST writes cannot bypass appointment command validation.

### Booking correctness and concurrency tests
- Two simultaneous patients attempt the same doctor/time: at most one active claim/booking succeeds.
- Two bookings at different clinics for the same doctor with overlapping buffered ranges: at most one succeeds.
- Same idempotency key and payload returns the same result; same key with different payload fails.
- Pending approval expires at 30 minutes and releases hold/claim exactly once.
- Approval/rejection races with expiry safely; only one valid transition wins.
- Cancellation releases claim and writes cancellation/history/audit atomically.
- Instant reschedule switches claims and states atomically; approval-mode reschedule preserves original until approval.
- Schedule/clinic exceptions, breaks, timezone conversion, DST ambiguous/nonexistent times and service duration are covered.
- Completion and no-show actor/time/state restrictions are enforced server-side.

### Rollback and recovery
- Never edit a migration after it has been applied to a shared environment; use a forward corrective migration.
- For disposable testing, reset and reapply the full chain from zero.
- Before any shared migration, capture schema/version state and a recoverable backup/snapshot where available.
- Additive migrations normally roll forward; avoid destructive DROP rollback. Destructive rollback is permitted only for disposable databases or after explicit data-loss review.
- Test a failed migration on a disposable copy; document transaction rollback and any non-transactional extension/side effects.
- Keep application deployment compatible with pre- and post-migration states when rolling deployment is used.
- Record migration version, database version, test results and commit SHA in CI artifacts.

## 7. Go/no-go criteria before enabling application workflows

The core schema, least-privilege RLS/public discovery and authenticated patient-bootstrap migrations are authored and have passed PostgreSQL 17 CI validation against a disposable PostgreSQL 17 database. The following gates must pass before enabling patient/doctor/admin application workflows:
1. Exact DDL for included tables, optional fields and FK delete actions.
2. Verify command DDL implements the resolved ownership lifecycle: each claim has one required unique appointment_id; a pending approval appointment has one required unique slot_reservations row; instant appointments have no reservation; idempotency metadata exists only in idempotency_requests.
3. Implement and concurrency-test the doctor-scoped advisory lock and deterministic buffered-overlap query.
4. Idempotency retention, unique scope, payload canonicalization and response replay shape.
5. RLS/grant/function execution model, including safe SECURITY DEFINER ownership, search_path and EXECUTE grants.
6. Auth profile/patient bootstrap behavior and failure recovery.
7. Schedule mutation/versioning behavior for already-booked appointments.
8. Complete disposable-database tests for RLS, lifecycle commands, booking concurrency, migration reset and recovery.

Continue authoring ordered SQL migrations and test each against a disposable database. Applying migrations to the connected/live Supabase project requires separate explicit authorization.

## 8. Current status

- Business decisions 01–16: approved and recorded.
- Assignment requirements: mapped.
- Core/deferred migration scope: defined.
- Dependency order and verification/rollback gates: defined.
- DDL engineering defaults: finalized in document 18.
- Core schema migration: supabase/migrations/20261107170000_week01_core_schema.sql — CI passed.
- RLS/public discovery migration: supabase/migrations/20261107173000_week01_rls_and_public_discovery.sql — CI passed.
- Patient bootstrap migration: supabase/migrations/20261107180000_patient_bootstrap.sql — CI passed with synthetic Auth identity.
- Booking lifecycle command functions, tenant-negative tests and concurrency tests: pending.
- Supabase database: **not modified**.
- Supabase database: **not modified**.


## 9. Final engineering baseline

Document [18 — DDL Implementation Baseline](18-ddl-implementation-baseline.md) resolves the remaining engineering choices: doctor-scoped advisory-lock concurrency, deterministic overlap checks, 24-hour idempotency retention, auth.uid()-derived patient bootstrap, numeric bounds, schedule conflict reporting and Supabase CLI/Docker validation. It supersedes earlier open questions in documents 14 and 15.