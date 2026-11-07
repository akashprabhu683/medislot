# MEDISLOT — DDL Implementation Baseline and Final Technical Decisions

Status: **Engineering defaults selected; core schema, RLS and patient bootstrap migrations authored**
Scope: Week 01 core database only (29 tables/entities listed in document 17).
This document resolves technical implementation choices without changing the approved business decisions.

## 1. Canonical table scope

Document 17 is authoritative for the Week 01 migration set. The core set contains 29 tables:
- Identity: profiles, roles, user_roles, patients, doctors.
- Clinic/catalogue: clinics, clinic_admins, specializations, clinic_specializations, doctor_specializations, doctor_clinics, doctor_clinic_services.
- Scheduling: clinic_operating_sessions, clinic_operating_exceptions, clinic_operating_exception_sessions, doctor_schedules, doctor_schedule_breaks, doctor_schedule_exceptions, doctor_schedule_exception_sessions, doctor_schedule_exception_breaks, doctor_unavailability.
- Booking/integrity: clinic_booking_policies, appointments, appointment_history, appointment_cancellations, slot_reservations, doctor_booking_claims, idempotency_requests, audit_logs.

clinic_contacts and doctor_clinic_service_schedules are deferred. Clinic contact details remain on clinics. A service inherits its doctor-clinic schedule and applies its own duration/interval/buffers; it cannot widen the schedule. This resolves the older, broader table list in document 14.

## 2. Cross-clinic overlap enforcement

**Selected strategy: canonical transaction-scoped PostgreSQL advisory lock plus deterministic overlap query.**

- Every trusted database command that creates, replaces, releases or otherwise changes a doctor booking claim must acquire the same transaction-scoped lock derived from the doctor UUID and a fixed MEDISLOT lock namespace.
- The lock is doctor-wide, never clinic-specific. A hash collision can serialize unrelated doctors but cannot permit a conflicting booking.
- For operations involving multiple doctors, acquire locks in ascending doctor UUID order to avoid deadlocks.
- After acquiring the lock, the command expires stale pending appointments and their reservations, releases their claims, then checks the requested buffered interval against all remaining active claims for that doctor.
- The claim interval is half-open: [appointment_start - buffer_before, appointment_end + buffer_after). Touching boundaries do not overlap.
- The command inserts/updates the appointment, claim, optional reservation, idempotency result, history and audit rows in one transaction.
- Browser roles receive no direct INSERT/UPDATE/DELETE on claims, reservations or appointment lifecycle columns. All writers use the approved database command functions.
- A GiST exclusion constraint is not part of the first migration because the lock protocol already provides a database-enforced serialization point and the required extension/operator-class behavior has not yet been tested on the target Supabase version. It can be added later as a redundant integrity backstop after disposable-environment validation.

This is safe only while every writer follows the same lock protocol. The database command layer is therefore mandatory; application-side check-then-insert is prohibited.

## 3. Idempotency

- Unique scope: (patient_id, operation, idempotency_key).
- Keys: 16–128 printable ASCII characters; reject whitespace-only values.
- request_hash: SHA-256 hex digest of canonical validated input after server-side identity/service resolution.
- Concurrent same-key requests serialize through the unique constraint. Same hash returns the original resource/result; different hash returns HTTP 409.
- Persist resource_type, resource_id and response_status. Do not store bearer tokens, raw secrets or full sensitive response bodies.
- Replay retention: 24 hours. A trusted cleanup command deletes only expired idempotency rows; appointment/history data remains.
- Create-booking and reschedule require idempotency keys. Cancellation may use the same mechanism when retry ambiguity is possible.

## 4. Reservation and claim lifecycle

- Every appointment has exactly one doctor_booking_claims row.
- A pending doctor-approval appointment has exactly one slot_reservations row linked by unique appointment_id.
- Instant-confirmed appointments have no slot_reservations row.
- A claim is active for pending and confirmed appointments. Approval consumes the reservation and leaves the claim active.
- Rejection/expiry releases the claim and transitions the reservation to rejected/expired/released as specified by the command.
- Cancellation releases the claim only after authorization succeeds.
- Completion/no-show retain the claim; the claim represents the scheduled interval, not administrative completion.
- Reschedule creates a replacement appointment with its own claim. Approval-mode reschedule keeps the original claim active until replacement approval. Instant reschedule switches claim states atomically.
- No waitlist foreign key or duplicated patient/service/idempotency fields exist on slot_reservations.

## 5. Bounded numeric defaults

| Field | Default | Allowed range |
|---|---:|---:|
| Service duration | 30 min | 5–240 |
| Slot interval | 30 min | 5–240 |
| Buffer before | 0 min | 0–120 |
| Buffer after | 0 min | 0–120 |
| Patient cancellation cutoff | 120 min | 0–10,080 |
| Pending approval hold | 30 min | Fixed at 30 for Week 01 |
| Policy version | 1 | Positive integer |

All service intervals must be positive. The command validates that the interval/duration/buffer combination is coherent for the selected slot and schedule.

## 6. Profile and patient bootstrap

- Supabase Auth remains the credential authority. profiles.id equals auth.users.id.
- Patient profile creation is an authenticated, idempotent database command that derives the user from auth.uid(); it accepts full_name and phone_e164 but never a profile_id/patient_id.
- The command reads email from auth.users, normalizes it, creates/updates the caller's profile, creates exactly one patients row with required profile_id/full_name/email/phone, and assigns only the patient role.
- The patient cannot invoke the command for another user or assign doctor/clinic_admin.
- Doctor and clinic-admin records/roles/clinic assignments are provisioned through trusted administrative workflows; self-service role escalation is impossible.
- If the profile bootstrap command fails, no partial patient row is committed. The caller can safely retry after correcting input.

This avoids a signup trigger that could fail the Supabase Auth signup transaction and avoids accepting a client-supplied owner ID.

## 7. Schedule mutation behavior

- Existing appointment UTC instants and clinic timezone snapshots are immutable.
- A schedule change affects future availability and new bookings only.
- Before saving a schedule change, the trusted command returns a conflict report for future confirmed/pending appointments now outside the proposed schedule.
- The administrator must explicitly resolve conflicts through allowed appointment workflows; schedule changes do not silently cancel, move or rewrite bookings.
- Schedule rows use inclusive effective_from/effective_to local dates. Overnight windows are split into same-day rows. Breaks must be contained in parent sessions.
- Timezone names are validated against pg_timezone_names in a trigger/command, not a CHECK constraint that relies on a non-immutable catalog lookup.
- Ambiguous/nonexistent daylight-saving local times are resolved/rejected in the server command using the clinic IANA timezone; persisted appointment instants are unambiguous.

## 8. Naming, FK and integrity conventions

- Use singular semantic table names already established in the ERDs/docs (plural table names as currently specified).
- All application-owned IDs are uuid with gen_random_uuid(); profiles.id is the Auth UUID.
- FKs to profiles/auth users, patients, doctors, clinics and appointment lineage use RESTRICT/NO ACTION unless the row is a purely dependent schedule detail that can be transactionally replaced.
- Pure child session/break rows may cascade only from their owning schedule/exception row.
- Cross-parent consistency uses composite FKs where feasible; otherwise trusted command functions validate it under the same transaction.
- Active doctor-clinic affiliation is unique per doctor+clinic in Week 01. A later reactivation updates the same row; historical affiliation versioning is deferred.
- One service per affiliation+specialization is unique. Multiple named variants for the same specialization are deferred until the business model needs them.
- Audit/history rows are append-only. No application role receives UPDATE/DELETE.

## 9. Migration and test execution defaults

- Supabase CLI migration layout: `supabase/config.toml`, ordered timestamped SQL in `supabase/migrations/`, synthetic seed data in `supabase/seed.sql`.
- Use Supabase local development stack (Docker) for validation, not the connected project. CI starts a disposable local Supabase/Postgres instance and runs `supabase db reset`.
- Include schema assertions, RLS negative tests, lifecycle tests and parallel booking tests. No real patient data.
- If the local Supabase CLI/Docker runtime is unavailable in the current environment, SQL remains committed but is explicitly marked unexecuted; do not claim database tests passed.
- Live Supabase migration requires a separate explicit user approval.

## 10. Resolved gate status

| Gate | Result |
|---|---|
| Core/deferred table scope | Resolved by document 17; this document confirms 29 core tables |
| Reservation/claim ownership | Resolved |
| Doctor-wide overlap strategy | Resolved: transaction advisory lock + deterministic overlap query |
| Idempotency retention/scope | Resolved: patient+operation+key, 24 hours |
| Profile/patient bootstrap | Resolved: auth.uid()-derived trusted command |
| Schedule mutation semantics | Resolved |
| Bounds and defaults | Resolved |
| Disposable DB harness | Supabase CLI + Docker; execution still required |
| RLS/grants/privileged function implementation | Implement in migration authoring and verify with negative tests |
| Live database changes | Not authorized; remain prohibited |

