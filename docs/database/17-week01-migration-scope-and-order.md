# MEDISLOT — Week 01 Migration Scope, Dependency Order and Verification Plan

Status: **Design/execution plan plus one unvalidated core-schema migration. Database tests have not been run.**
Authority: FULLSTACK_TASK1.pdf, approved decisions 01–16, documents 08–16 and the three ERDs.
Target: Supabase PostgreSQL with Supabase Auth.
Delivery boundary: Week 01 patient, doctor and clinic-administrator workflows. Multiple clinics remain supported.

## 1. Scope decision
The documented 46-entity model is a product architecture catalogue, not a requirement to create every table before the first working demo. Week 01 migrations should create the smallest complete, secure relational model that supports discovery, schedules, real availability, booking, approval, cancellation, rescheduling, completion, no-show, clinic administration, audit and concurrency.

## 2. Week 01 core migration set
- Identity: profiles, roles, user_roles, patients, doctors.
- Clinic/catalogue: clinics, clinic_admins, specializations, clinic_specializations, doctor_specializations, doctor_clinics, doctor_clinic_services.
- Scheduling: clinic_operating_sessions, clinic_operating_exceptions, clinic_operating_exception_sessions, doctor_schedules, doctor_schedule_breaks, doctor_schedule_exceptions, doctor_schedule_exception_sessions, doctor_schedule_exception_breaks, doctor_unavailability.
- Booking/integrity: clinic_booking_policies, appointments, appointment_history, appointment_cancellations, slot_reservations, doctor_booking_claims, idempotency_requests, audit_logs.

The intended core set contains 29 tables. This is planned scope, not a count of tables already created.

## 3. Deferred tables
Organizations and organization administration/registration, clinic registration requests, clinic_contacts, clinic_facilities, doctor_documents, doctor_verification_requests, doctor_clinic_service_schedules, notifications/delivery logs, reminder settings, waitlists/offers and doctor/clinic reviews are deferred. Deferred means no Week 01 table, FK, policy, storage bucket or UI promise unless a later reviewed migration explicitly adds it.

## 4. Migration dependency order
1. Foundation: required extensions and safe utility conventions.
2. Identity: profiles linked to auth.users; roles; user_roles; patient/doctor profile mapping.
3. Clinic tenant and catalogue: clinics, clinic_admins, specializations, links, doctor affiliations and services.
4. Clinic hours and dated exceptions.
5. Doctor schedules, breaks, exceptions and unavailability.
6. Booking policy and appointment/history/cancellation records.
7. Reservations, doctor-wide claims and idempotency support.
8. Remaining constraints, indexes and append-only protections.
9. RLS, explicit grants and safe public discovery projections.
10. Authenticated patient bootstrap and trusted doctor/clinic-admin provisioning.
11. Availability and appointment lifecycle command functions.
12. Synthetic seed data and disposable-database tests.

The doctor-wide overlap mechanism is designed around a transaction-scoped advisory lock and deterministic buffered-claim overlap query. This is selected design, not an implemented or tested mechanism. All claim writers must use one trusted command boundary. Multi-doctor operations lock doctor UUIDs in ascending order.

## 5. Cross-cutting invariants
- profiles.id = auth.users.id; patients.profile_id is required and unique.
- Clinic is the Week 01 authorization boundary; clinic admins operate only assigned clinics.
- Appointment ownership resolves through service → affiliation → doctor/clinic.
- Availability follows document 12 precedence; frontend filtering is not an integrity boundary.
- Clinic IANA timezone governs recurring local schedules; appointment instants are stored unambiguously with a timezone snapshot.
- Booking revalidates schedules, policy, service, slot and overlap inside the transaction.
- Doctor-wide buffered overlap is protected across clinics, including concurrent requests.
- Pending requests hold slots for 30 minutes; approval/rejection/expiry updates appointment, reservation, claim, history and audit atomically.
- Approval-mode rescheduling preserves the original confirmed appointment until replacement approval.
- Same patient + operation + key + payload replays the original result; key reuse with a different payload is rejected.
- History/audit is append-only and written in the protected transaction.
- Browser uses publishable key only; service-role credentials remain server-only.

## 6. Required verification gates
Fresh database: apply all migrations to an empty disposable database, reset/reapply, inspect schema/constraints/indexes/functions/grants/RLS and verify deferred tables are absent.

Authorization: test at least two synthetic patients, doctors and clinics; deny cross-patient access, cross-doctor private schedule access, cross-clinic admin operations, role self-grant, patient ownership changes, anonymous privileged calls and direct lifecycle writes.

Booking: test concurrent same-doctor bookings across clinics, buffer-edge conflicts, idempotency replay/mismatch, pending expiry races, cancellation, reschedule, schedule exceptions, breaks, timezone/DST and no-show/completion restrictions.

Recovery: use forward corrective migrations after shared application; test failed migration rollback only on disposable databases; capture schema/version and recoverable backup before shared migration.

## 7. Go/no-go
Do not enable application database workflows until exact DDL, RLS/grants, trusted bootstrap/provisioning, availability and lifecycle commands, doctor-lock concurrency, idempotency, reset/reapply and rollback tests pass. Complete security toolkit checks 00–27 and B1–B7 before deployment.

Applying migrations to the connected/live Supabase project requires separate explicit user approval.

## 8. Verified status — 2026-11-07
- Business decisions 01–16: approved and documented.
- Assignment requirements: mapped.
- Core/deferred migration scope and dependency order: documented.
- Physical schema and RLS intent: design only.
- supabase/migrations/: one initial core-schema migration exists on main; it has not been executed or validated.
- Local/remote migration history: no records found.
- RLS policies and trusted database command functions: not implemented. RLS is enabled fail-closed in the initial schema migration, with no client policies/grants yet.
- PostgreSQL migration/CI harness: not present or verified.
- Connected Supabase project: no application tables were found in public during the audit; no migration has been applied.
- No live database changes have been made.

## 9. Sources of truth
Document 12: approved business schema and workflows.
Document 14: proposed physical schema.
Document 15: technical and RLS design.
Document 16: table access and privileged operation matrix.
Document 18: technical decisions and verified implementation status.
