# MEDISLOT — DDL Implementation Baseline and Final Technical Decisions

Status: **Core schema, RLS, onboarding, availability, appointment lifecycle and trusted schedule-management migrations authored; PostgreSQL 17 CI checks pass**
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
- Doctor onboarding is authenticated and caller-bound: the command creates/updates the caller profile and doctor, assigns only the doctor role, and creates a pending inactive clinic affiliation plus its service. Clinic and specialization must already be active, and the specialization must be offered by that clinic. The clinic must approve the affiliation before discovery or booking.
- Clinic-admin provisioning is a separate SECURITY DEFINER command executable only by `service_role`; the target must be an existing active profile and the clinic must be active. Browser roles cannot grant clinic_admin or create clinic-admin memberships.
- Doctor onboarding never approves an affiliation, and a doctor cannot self-assign clinic-admin.
- If the profile bootstrap command fails, no partial patient row is committed. The caller can safely retry after correcting input.

This avoids a signup trigger that could fail the Supabase Auth signup transaction and avoids accepting a client-supplied owner ID.

## 7. Availability query implementation

- `public.get_service_availability(service_id, clinic_local_date)` is a read-only SECURITY DEFINER RPC executable by anon/authenticated callers. It returns only slot start/end instants for an active, approved service affiliation.
- The query enforces clinic-local date bounds (today through 90 days), clinic weekly hours or altered-hours/closed exception precedence, doctor weekly hours or altered-hours/unavailable exception precedence, recurring and exception breaks, global/affiliation doctor unavailability, service duration/interval/buffers, and active doctor-wide claims across clinics.
- Pending claims are considered occupied only while their 30-minute approval hold remains valid. Booking commands must still expire stale holds and repeat the overlap check under the doctor advisory lock; availability is advisory, never the booking integrity boundary.
- PostgreSQL resolves local wall-clock timestamps using its timezone rules. The booking command/API must explicitly validate DST gaps and ambiguous local times and require an explicit offset/fold where needed; this is not yet implemented in the booking layer.

## 8. Linked rescheduling

- `reschedule_appointment(original_appointment_id, requested_start_at, idempotency_key, reason)` supports the owning patient or an administrator of the original appointment's clinic. Administrator-initiated reschedules require an audit reason.
- Week 01 rescheduling retains the original service and doctor; the replacement slot must be available for that same service. Patient requests obey the clinic cancellation cutoff; clinic administrators may perform operational reschedules with a reason.
- A partial unique index permits at most one active pending/confirmed replacement per original appointment. Rejected/expired replacement attempts remain historical and do not block another attempt.
- Instant mode creates a confirmed replacement and marks the original rescheduled while releasing the original claim in the same transaction.
- Doctor-approval mode creates a pending replacement with a 30-minute hold while the original remains confirmed and keeps its original claim. Approving the replacement atomically marks the original rescheduled and releases its claim; rejecting/expiring the replacement leaves the original confirmed.
- The approval trigger verifies original status and patient identity. Both paths share the doctor advisory lock and idempotency table.

## 9. Cancellation, completion and no-show commands

- `cancel_appointment(appointment_id, idempotency_key, reason)` supports the owning patient subject to the clinic's cancellation cutoff (default 120 minutes) and an assigned clinic administrator with a mandatory reason and cutoff override.
- Cancellation idempotency is scoped to the appointment's patient and operation for 24 hours. Same-key/same-payload retries return the original appointment; same-key/different-payload requests are rejected.
- Cancellation, claim release, pending reservation release, cancellation record, history, audit and idempotency result are one transaction. Confirmed consumed reservations remain as historical consumed records.
- `complete_appointment` is assigned-doctor-only and cannot run before the scheduled start. `mark_appointment_no_show` is available to the assigned doctor or clinic administrator only from 15 minutes after the scheduled start.
- Completed/no-show appointments retain their doctor claim as historical occupancy. These terminal outcomes cannot be changed through ordinary lifecycle commands.

## 10. Schedule mutation behavior

- Existing appointment UTC instants and clinic timezone snapshots are immutable.
- A schedule change affects future availability and new bookings only.
- Before saving a schedule change, the trusted command returns a conflict report for future confirmed/pending appointments now outside the proposed schedule.
- The administrator must explicitly resolve conflicts through allowed appointment workflows; schedule changes do not silently cancel, move or rewrite bookings.
- Schedule rows use inclusive effective_from/effective_to local dates. Overnight windows are split into same-day rows. Breaks must be contained in parent sessions.
- Timezone names are validated against pg_timezone_names in a trigger/command, not a CHECK constraint that relies on a non-immutable catalog lookup.
- Ambiguous/nonexistent daylight-saving local times are resolved/rejected in the server command using the clinic IANA timezone; persisted appointment instants are unambiguous.

### 10.1 Implemented schedule mutation commands

- `replace_clinic_operating_sessions` is restricted to an active clinic administrator membership for the target clinic.
- `replace_doctor_schedules` is restricted to the assigned doctor or an active administrator of that clinic; only active, approved affiliations can be edited.
- Both accept up to 70 weekly sessions, require valid weekday/local times and effective dates beginning no earlier than the clinic-local current date, and reject overlapping sessions for intersecting effective ranges.
- Future schedule rows are deactivated while historical rows are retained; new rows are inserted as a complete replacement for future recurring availability.
- Before mutation, commands acquire the same transaction-scoped doctor advisory lock used by booking writers. Clinic-wide edits lock every affiliated doctor in stable UUID order; doctor edits lock that doctor. This prevents schedule changes from racing with new bookings.
- Commands return future pending/confirmed appointments that fall outside the proposed weekly sessions and write an audit event. Exceptions continue to take precedence over weekly schedules. Existing appointments and their UTC instants are never changed automatically.
- `list_my_schedule_targets` returns only clinic and approved doctor-affiliation schedules the authenticated caller is authorized to manage.
- Week 01 schedule editor supports recurring weekly sessions. Exception-date editing, recurring break editing, and service-specific hours remain available in the schema/availability engine but are not exposed in the editor UI yet.

### 10.2 Implemented clinic booking policy command

- `update_clinic_booking_policy` is restricted to an active clinic administrator membership for the target clinic.
- Confirmation mode is `instant` or `doctor_approval`; patient cancellation cutoff is bounded from 0 to 10,080 minutes. Pending approval hold remains fixed at 30 minutes.
- Every policy update increments `policy_version`, stores the updating profile and appends an audit event. New appointments snapshot the mode and policy version; existing appointments are never rewritten.
- The caller-scoped schedule context returns the current clinic policy, defaulting to instant confirmation, 120-minute patient cancellation cutoff and policy version 1 when no explicit row exists.

### 10.3 Implemented clinic-admin analytics

- `get_clinic_admin_analytics(from_local_date, to_local_date)` is authenticated-only and requires at least one active clinic-admin membership.
- Aggregates are scoped to the caller's active clinics, use each clinic's IANA local calendar date, and expose appointment status counts only (no patient-level details).
- The inclusive date range is limited to 93 days. Pending approvals exclude expired holds.

## 11. Naming, FK and integrity conventions

- Use singular semantic table names already established in the ERDs/docs (plural table names as currently specified).
- All application-owned IDs are uuid with gen_random_uuid(); profiles.id is the Auth UUID.
- FKs to profiles/auth users, patients, doctors, clinics and appointment lineage use RESTRICT/NO ACTION unless the row is a purely dependent schedule detail that can be transactionally replaced.
- Pure child session/break rows may cascade only from their owning schedule/exception row.
- Cross-parent consistency uses composite FKs where feasible; otherwise trusted command functions validate it under the same transaction.
- Active doctor-clinic affiliation is unique per doctor+clinic in Week 01. A later reactivation updates the same row; historical affiliation versioning is deferred.
- One service per affiliation+specialization is unique. Multiple named variants for the same specialization are deferred until the business model needs them.
- Audit/history rows are append-only. No application role receives UPDATE/DELETE.

## 12. Migration and test execution defaults

- Supabase CLI migration layout: `supabase/config.toml`, ordered timestamped SQL in `supabase/migrations/`, synthetic seed data in `supabase/seed.sql`.
- GitHub Actions currently starts disposable PostgreSQL 17, creates a minimal synthetic `auth.users`/`auth.uid()` fixture and applies every migration with `psql`. This verifies SQL syntax, schema, grants, policies and selected synthetic workflows; it is not a full local Supabase stack test. Full Supabase CLI + Docker validation remains required before any live migration.
- Include schema assertions, RLS negative tests, lifecycle tests and parallel booking tests. No real patient data.
- If the local Supabase CLI/Docker runtime is unavailable in the current environment, SQL remains committed but is explicitly marked unexecuted; do not claim database tests passed.
- Live Supabase migration requires a separate explicit user approval.

## 13. Resolved gate status

| Gate | Result |
|---|---|
| Core/deferred table scope | Resolved by document 17; this document confirms 29 core tables |
| Reservation/claim ownership | Resolved |
| Doctor-wide overlap strategy | Resolved: transaction advisory lock + deterministic overlap query |
| Idempotency retention/scope | Resolved: patient+operation+key, 24 hours |
| Profile/patient bootstrap | Implemented and synthetic identity test passed |
| Doctor onboarding | Implemented; migration CI passed, behavioral onboarding tests pending |
| Doctor affiliation review | Implemented; clinic-scoped listing, clinic-admin approval, patient-denial and audit behavior tests passed in PostgreSQL CI; self-approval guard is implemented |
| Clinic-admin provisioning | Implemented; service_role-only permission assertion passed in CI |
| Availability query | Implemented; PostgreSQL 17 migration and schedule/claim behavior tests passed |
| Atomic booking | Implemented; migration, idempotency replay/mismatch and stale-hold tests passed in CI |
| Approval/rejection | Implemented; doctor approval and clinic-admin rejection behavior tests passed in CI |
| Cancellation | Implemented; patient cancellation and idempotent retry tests passed in CI |
| Completion/no-show | Implemented; assigned-doctor completion and clinic-admin no-show tests passed in CI |
| Rescheduling | Implemented; instant and approval-mode linked replacement workflows tested in CI |
| Pending expiry | Service-role-only batch worker implemented; CI verifies privilege boundary and expiry behavior |
| Rescheduling | Implemented; instant and approval-mode preserve/reject/retry/atomic-switch tests passed in CI |
| API availability/booking/review routes | Implemented; server route tests passed in CI |
| Schedule mutation semantics | Implemented; PostgreSQL 17 CI verifies role grants, caller-scoped targets, doctor self-management, clinic-admin management and conflict reporting |
| Bounds and defaults | Resolved |
| Disposable DB harness | PostgreSQL 17 CI applies migrations and passes targeted two-client double-booking race test; full local Supabase/Docker validation still required |
| RLS/grants/privileged function implementation | Base RLS and function grants verified; full tenant-negative tests remain |
| Live database changes | Not authorized; remain prohibited |

