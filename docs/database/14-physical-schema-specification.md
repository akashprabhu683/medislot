# MEDISLOT — Physical Schema Specification (Week 01)

Status: **Approved Week 01 physical baseline; executable migrations are authored separately**
Target: Supabase PostgreSQL
Authority: approved decisions in document 11, business/workflow specification 12, authorization matrix 13, and the three source ERDs.
Scope: Week 01 patient, doctor, clinic, scheduling, booking and audit workflows.

> This document proposes PostgreSQL types, nullability, defaults, constraints, indexes, delete behavior and security boundaries. It contains no SQL and does not authorize applying changes to Supabase.

## 1. Physical conventions

- UUID primary keys generated with gen_random_uuid() for application-owned rows. profiles.id is the Supabase Auth user UUID and is never independently generated.
- Use timestamptz for instants, date for local effective dates/exceptions, and time without time zone for recurring clinic-local wall-clock times.
- Use text plus named CHECK constraints for small status catalogues. Do not accept arbitrary client-supplied states.
- Use numeric(10,2) for optional service fees, never floating point. Durations, intervals, buffers and cutoffs are integer minutes.
- Use jsonb only for non-authoritative event metadata or canonical payload metadata; do not hide relational/queryable fields in JSON.
- Every mutable business row has created_at and updated_at timestamptz NOT NULL DEFAULT now(), unless append-only. updated_at is maintained by trusted code.
- Normalize emails to lowercase and phone values to E.164 where possible. Enforce input length/format at API and database boundaries where material.
- Do not store passwords, auth tokens or service-role credentials in application tables.
- Deactivate/soft-delete identity and tenant records. Do not cascade-delete appointments, history, cancellation, reservation or audit records.
- Clinic ownership must resolve through a direct clinic FK or a validated affiliation/service relationship.

## 2. Week 01 table scope

### Required core tables

| Area | Tables |
|---|---|
| Identity and roles | profiles, roles, user_roles, patients, doctors |
| Clinics and catalogue | clinics, clinic_admins, specializations, clinic_specializations, doctor_specializations, doctor_clinics, doctor_clinic_services |
| Scheduling | clinic_operating_sessions, clinic_operating_exceptions, clinic_operating_exception_sessions, doctor_schedules, doctor_schedule_breaks, doctor_schedule_exceptions, doctor_schedule_exception_sessions, doctor_schedule_exception_breaks, doctor_unavailability |
| Booking and audit | clinic_booking_policies, appointments, appointment_history, appointment_cancellations, slot_reservations, doctor_booking_claims, idempotency_requests, audit_logs |

### Deferred / optional

Organizations and organization administration/registration, clinic registration requests, clinic_contacts, clinic facilities, document-based doctor verification, doctor_clinic_service_schedules, notifications and delivery logs, reminder settings, waitlists/offers, and doctor/clinic reviews are deferred from the Week 01 migration. Organization membership grants no Week 01 application permission. Do not create permissive placeholder RLS policies for deferred tables.

## 3. Proposed column-level specification

All tables below use UUID id primary keys unless noted. NN means NOT NULL; FK means foreign key; UQ means unique. Standard mutable-table timestamps follow Section 1.

### 3.1 Identity and roles

| Table | Proposed columns |
|---|---|
| profiles | id uuid PK (Auth user ID); full_name text NN; email text NN; phone_e164 text NULL; avatar_path text NULL; is_active boolean NN DEFAULT true; created_at, updated_at timestamptz NN. |
| roles | id uuid PK; name text NN UQ; description text NULL; created_at timestamptz NN. Seed patient, doctor, clinic_admin only. |
| user_roles | id uuid PK; profile_id uuid NN FK profiles; role_id uuid NN FK roles; created_at timestamptz NN. Unique profile_id + role_id. |
| patients | id uuid PK; profile_id uuid NN UQ FK profiles; full_name text NN; email text NN; phone_e164 text NN; is_active boolean NN DEFAULT true; timestamps. Every patient is linked to exactly one authenticated profile; patient creation/linking is trusted-only. |
| doctors | id uuid PK; profile_id uuid NN UQ FK profiles; professional_title text NULL; bio text NULL; is_active boolean NN DEFAULT true; timestamps. Profile is the source of truth for email/phone. |

### 3.2 Clinics, specializations and affiliations

| Table | Proposed columns |
|---|---|
| clinics | id uuid PK; name text NN; description text NULL; address_line1 text NN; address_line2 text NULL; locality text NULL; city text NN; state text NN; postal_code text NULL; country_code char(2) NN; contact_phone text NN; contact_email text NN; timezone text NN (validated IANA zone); is_active boolean NN DEFAULT true; timestamps. Optional organization_id is deferred and nullable if retained. |
| clinic_admins | id uuid PK; profile_id uuid NN FK profiles; clinic_id uuid NN FK clinics; is_active boolean NN DEFAULT true; created_at timestamptz NN. Unique active profile_id + clinic_id; retain inactive history. |
| specializations | id uuid PK; name text NN UQ; description text NULL; is_active boolean NN DEFAULT true; timestamps. |
| clinic_specializations | id uuid PK; clinic_id uuid NN FK clinics; specialization_id uuid NN FK specializations; is_active boolean NN DEFAULT true; created_at timestamptz NN. Unique clinic_id + specialization_id. |
| doctor_specializations | id uuid PK; doctor_id uuid NN FK doctors; specialization_id uuid NN FK specializations; created_at timestamptz NN. Unique doctor_id + specialization_id. |
| doctor_clinics | id uuid PK; doctor_id uuid NN FK doctors; clinic_id uuid NN FK clinics; verification_status text NN DEFAULT 'pending'; is_active boolean NN DEFAULT false; approved_by_profile_id uuid NULL FK profiles; approved_at timestamptz NULL; timestamps. Status: pending/approved/rejected/suspended. Public booking requires active + approved affiliation. Unique doctor_id + clinic_id for the Week 01 single-engagement model. |
| doctor_clinic_services | id uuid PK; doctor_clinic_id uuid NN FK doctor_clinics; specialization_id uuid NN FK specializations; display_name text NN; description text NULL; consultation_fee numeric(10,2) NULL; duration_minutes integer NN DEFAULT 30; slot_interval_minutes integer NN DEFAULT 30; buffer_before_minutes integer NN DEFAULT 0; buffer_after_minutes integer NN DEFAULT 0; is_active boolean NN DEFAULT true; timestamps. Fee non-negative; duration/interval positive; buffers non-negative. Unique affiliation + specialization if one service per specialization is retained. |

### 3.3 Clinic hours and exceptions

| Table | Proposed columns |
|---|---|
| clinic_operating_sessions | id uuid PK; clinic_id uuid NN FK clinics; weekday smallint NN (ISO 1–7); starts_at_local time NN; ends_at_local time NN; effective_from date NN; effective_to date NULL; is_active boolean NN DEFAULT true; timestamps. Require start before end; represent overnight hours as explicit split sessions. |
| clinic_operating_exceptions | id uuid PK; clinic_id uuid NN FK clinics; exception_date date NN; exception_type text NN (closed/altered_hours); reason text NULL; created_by_profile_id uuid NN FK profiles; timestamps. Unique clinic_id + exception_date. |
| clinic_operating_exception_sessions | id uuid PK; exception_id uuid NN FK clinic_operating_exceptions; starts_at_local time NN; ends_at_local time NN; created_at timestamptz NN. Only altered_hours exceptions may contain sessions; closure has none. |

### 3.4 Doctor schedules and unavailability

| Table | Proposed columns |
|---|---|
| doctor_schedules | id uuid PK; doctor_clinic_id uuid NN FK doctor_clinics; weekday smallint NN; starts_at_local time NN; ends_at_local time NN; effective_from date NN; effective_to date NULL; is_active boolean NN DEFAULT true; timestamps. |
| doctor_schedule_breaks | id uuid PK; doctor_schedule_id uuid NN FK doctor_schedules; starts_at_local time NN; ends_at_local time NN; label text NULL; created_at timestamptz NN. Break must be inside parent session. |
| doctor_schedule_exceptions | id uuid PK; doctor_clinic_id uuid NN FK doctor_clinics; exception_date date NN; exception_type text NN (unavailable/altered_hours); reason text NULL; created_by_profile_id uuid NN FK profiles; timestamps. Unique affiliation + exception_date. |
| doctor_schedule_exception_sessions | id uuid PK; exception_id uuid NN FK doctor_schedule_exceptions; starts_at_local time NN; ends_at_local time NN; created_at timestamptz NN. Required only for altered-hours exceptions. |
| doctor_schedule_exception_breaks | id uuid PK; exception_session_id uuid NN FK doctor_schedule_exception_sessions; starts_at_local time NN; ends_at_local time NN; label text NULL; created_at timestamptz NN. Break must be inside parent session. |
| doctor_unavailability | id uuid PK; doctor_id uuid NN FK doctors; doctor_clinic_id uuid NULL FK doctor_clinics; starts_at, ends_at timestamptz NN; reason text NULL; timestamps. Null affiliation means doctor-wide; non-null affiliation must belong to the same doctor. End must follow start. |

For recurring schedule rows, weekday is 1–7; effective_to is null or on/after effective_from; start/end form a positive same-day interval. Overnight windows are split into explicit rows. Reject overlapping active rows for the same owner/weekday/effective period unless a deliberate priority rule is introduced.

### 3.5 Booking, appointments and audit

| Table | Proposed columns |
|---|---|
| clinic_booking_policies | id uuid PK; clinic_id uuid NN UQ FK clinics; confirmation_mode text NN DEFAULT 'instant' (instant/doctor_approval); patient_cancellation_cutoff_minutes integer NN DEFAULT 120; pending_hold_minutes integer NN DEFAULT 30; policy_version integer NN DEFAULT 1; updated_by_profile_id uuid NULL FK profiles; timestamps. Cutoff non-negative and bounded; hold and version positive. |
| appointments | id uuid PK; patient_id uuid NN FK patients; doctor_clinic_service_id uuid NN FK doctor_clinic_services; rescheduled_from_appointment_id uuid NULL FK appointments; booking_reference text NN UQ; scheduled_start_at, scheduled_end_at timestamptz NN; clinic_timezone text NN; status text NN; confirmation_mode_snapshot text NN; booking_policy_version integer NN; pending_expires_at timestamptz NULL; completed_at, no_show_at, cancelled_at timestamptz NULL; timestamps. Status: pending/confirmed/cancelled/rejected/expired/rescheduled/completed/no_show. End after start; pending requires expiry; snapshots immutable after creation. |
| appointment_history | id uuid PK; appointment_id uuid NN FK appointments; actor_profile_id uuid NULL FK profiles; actor_role text NULL; event_type text NN; from_status, to_status text NULL; reason text NULL; metadata jsonb NN DEFAULT '{}'; created_at timestamptz NN DEFAULT now(). Append-only; null actor only for trusted system events. |
| appointment_cancellations | id uuid PK; appointment_id uuid NN UQ FK appointments; cancelled_by_profile_id uuid NULL FK profiles; actor_role text NN; reason text NULL; cancellation_source text NN; cutoff_minutes_snapshot integer NN; cancelled_at timestamptz NN DEFAULT now(). Staff override requires a non-empty reason. |
| slot_reservations | id uuid PK; appointment_id uuid NN UQ FK appointments; slot_start_at, slot_end_at, expires_at timestamptz NN; status text NN (active/consumed/released/expired); created_at timestamptz NN; consumed_at timestamptz NULL. One reservation belongs to exactly one pending appointment; patient and service are derived through that appointment. End after start; only pending approval bookings create a reservation. |
| slot_reservations | id uuid PK; appointment_id uuid NN UQ FK appointments; slot_start_at, slot_end_at, expires_at timestamptz NN; status text NN; created_at timestamptz NN; consumed_at timestamptz NULL. Pending approval only; no duplicated patient/service/idempotency fields. |
| doctor_booking_claims | id uuid PK; doctor_id uuid NN FK doctors; clinic_id uuid NN FK clinics; appointment_id uuid NN UQ FK appointments; claim_start_at, claim_end_at timestamptz NN; claim_status text NN; created_at timestamptz NN; released_at timestamptz NULL. One claim per appointment; active claims serialize doctor-wide buffered intervals. |
| idempotency_requests | id uuid PK; patient_id uuid NN FK patients; operation text NN; idempotency_key text NN; request_hash text NN; resource_type text NN; resource_id uuid NULL; response_status integer NULL; created_at, expires_at timestamptz NN. Unique patient + operation + key; 24-hour replay retention. |
| audit_logs | id uuid PK; actor_profile_id uuid NULL FK profiles; clinic_id uuid NULL FK clinics; action text NN; entity_type text NN; entity_id uuid NULL; outcome text NN; reason text NULL; metadata jsonb NN DEFAULT '{}'; request_id text NULL; created_at timestamptz NN DEFAULT now(). Append-only; organization scope deferred. |

Week 01 removes the optional slot_reservations.waitlist_offer_id relationship because waitlist tables are deferred. A slot_reservations row is created only for a pending appointment in doctor-approval mode and has a required unique appointment_id. Patient and service ownership are derived through the appointment; they are not duplicated in the reservation. Instant-confirmed appointments do not create reservation rows. Guest/provisional patient rows are not supported: patients.profile_id is required and unique.

## 4. Constraint and uniqueness catalogue

- profiles: unique normalized email if one profile per email is a product invariant; Auth remains credential authority.
- roles: unique name; seed only supported roles.
- user_roles: unique profile_id + role_id; privileged role assignment is trusted-only.
- patients: profile_id NOT NULL and UNIQUE; one patient record per authenticated profile.
- doctors: unique profile_id.
- clinic_admins: unique active profile_id + clinic_id.
- clinic_specializations and doctor_specializations: unique owner + specialization pairs.
- doctor_clinics: unique doctor_id + clinic_id for the adopted one-row affiliation model.
- doctor_clinic_services: unique affiliation + specialization if one offering per specialization is intended.
- Schedule rows: weekday 1–7, positive same-day interval, valid inclusive effective date range.
- Exceptions: unique owner/date; closure has no sessions; altered-hours has at least one.
- Breaks: ordered and contained in parent session.
- doctor_unavailability: end after start; optional affiliation must belong to same doctor.
- clinic_booking_policies: one row per clinic; allowed mode; non-negative cutoff; positive hold and policy version.
- appointments: unique booking reference; end after start; constrained status/mode; pending expiry consistency; valid self-reference and no self-link.
- appointment_cancellations: one row per appointment; actor/reason requirements enforced by cancellation source.
- slot_reservations: end after start; constrained status; appointment_id is required and unique; reservation must resolve to the same patient/service through its appointment. Reservation lifecycle is independent of request replay metadata. Idempotency uniqueness is enforced only in idempotency_requests.
- audit_logs: constrained outcome; no update/delete by application roles.

Cross-row rules such as matching doctor ownership, break containment, catalogue consistency, valid reschedule lineage and tenant-consistent audit scope need composite FKs where practical or narrow trusted functions/triggers. A simple CHECK or RLS policy is not sufficient for these invariants.

## 5. Foreign-key delete behavior

| Relationship | Proposed action |
|---|---|
| Auth user → profile | RESTRICT/deactivate; never cascade into appointments or history. |
| Profile → patient/doctor/role assignments | RESTRICT or soft-deactivate; preserve operational history. |
| Clinic → admins, schedules, policies, affiliations | RESTRICT; deactivate through audited workflow. |
| Doctor → affiliations/services/schedules | RESTRICT; deactivate rather than cascade. |
| Parent schedule/exception → dependent session/break rows | CASCADE may be acceptable for purely dependent details during an authorized transactional schedule replacement. |
| Patient/service → appointments/reservations | RESTRICT; preserve booking records. |
| Appointment → history/cancellation/reservation/audit | RESTRICT; never cascade-delete history or audit. |
| Appointment self-reference | RESTRICT/NO ACTION; preserve replacement lineage. |
| Role → user_roles | RESTRICT; seeded role catalogue is not deleted in normal operation. |

Hard deletion of clinics, doctors, patients or appointments is not a Week 01 feature. Define retention/anonymization before production.

## 6. Index plan

- profiles: unique lower(email), unless a canonical normalized email column is used.
- patients(profile_id) partial unique; doctors(profile_id) unique.
- user_roles(profile_id, role_id); clinic_admins(clinic_id, profile_id).
- doctor_clinics(clinic_id, is_active, verification_status), plus unique doctor_id + clinic_id.
- doctor_clinic_services(doctor_clinic_id, is_active) and specialization lookup.
- Recurrence indexes on owner + weekday + active/effective date range.
- Unique clinic_operating_exceptions(clinic_id, exception_date) and doctor_schedule_exceptions(doctor_clinic_id, exception_date).
- doctor_unavailability(doctor_id, starts_at, ends_at); add affiliation-scoped index if query plans require it.
- appointments(patient_id, scheduled_start_at DESC); appointments(doctor_clinic_service_id, scheduled_start_at); partial appointments(status, pending_expires_at) for pending rows.
- appointments(rescheduled_from_appointment_id) partial where non-null; active replacement uniqueness must still permit failed historical attempts.
- slot_reservations(appointment_id) unique; partial slot_reservations(expires_at) for active holds. Idempotency lookup/uniqueness belongs only to idempotency_requests.
- appointment_history(appointment_id, created_at); audit_logs(clinic_id, created_at DESC) and audit_logs(actor_profile_id, created_at DESC).

Validate indexes against actual query plans and write overhead; do not index every column by default.

## 7. Booking concurrency and transaction contract

The recommended implementation uses the dedicated doctor-wide claim and idempotency tables specified in document 15. These are two implementation-support tables added to the original 44-table conceptual ERD. A claim always references its appointment; a pending approval appointment additionally has one slot_reservations row. Instant appointments have a claim but no reservation. The claim table enforces buffered overlap across clinics, while idempotency_requests covers instant bookings and reschedules without overloading slot_reservations.

This is release-blocking.

1. Resolve service to doctor, clinic and active affiliation; verify clinic/doctor active and affiliation approved.
2. Authenticate patient and derive patient/profile identity from verified auth context, never a client-supplied actor ID.
3. Read clinic policy transactionally and snapshot confirmation mode, version and cutoff.
4. Normalize local time using clinic IANA timezone. Reject nonexistent DST times; require explicit offset/fold for ambiguous times.
5. Recompute clinic hours/exceptions, doctor schedule/exceptions, breaks, unavailability and service narrowing inside the transaction.
6. Acquire a doctor-wide conflict lock or database-native range claim covering appointment duration and configured buffers. Lock identity must not be clinic-specific.
7. Enforce idempotency: same patient + operation + key + same canonical payload returns original result; same key with different payload is rejected.
8. Instant mode inserts a confirmed appointment + active doctor claim + history atomically, with no slot_reservations row. Approval mode inserts a pending appointment + active doctor claim + one-to-one 30-minute slot_reservations row + history atomically.
9. Approval consumes the reservation while retaining the appointment's active claim. Rejection/expiry/cancellation release the reservation and claim as applicable. Reschedule, completion and no-show verify current state/actor scope and append history/audit in the same transaction.
10. Expired pending holds stop blocking availability based on expiry timestamp even if cleanup is delayed.
11. Approval-mode reschedule preserves original confirmed claim until replacement approval; instant mode switches claims atomically.
12. Test parallel bookings for the same doctor/time across clinics and services. Read-then-insert without a shared lock/constraint is unsafe.

Engineering choice remains open: a PostgreSQL range/exclusion constraint or transaction-scoped advisory lock plus deterministic overlap checks may be used. Buffer expansion and active reservation claims must be included. If advisory locks are selected, every writer must follow the same protocol and concurrency tests must prove it.

## 8. RLS and trusted server boundary

Follow document 13 with these minimum rules:

- Anonymous reads expose only approved public clinic, doctor, specialization and service discovery fields. Never expose patient contacts, profiles, appointments, private notes or audit data through broad table reads.
- Patients read only their linked patient row and own appointments/history/cancellations/reservations. Writes are limited to allowed profile fields and trusted booking commands.
- Doctors read only their own profile, affiliation/schedule and appointments reachable through their active affiliations.
- Clinic administrators are scoped to active clinic_admins assignments. No cross-clinic access; organization membership grants no Week 01 permission.
- Deny direct client updates to appointment status, expiry, policy snapshots, actor identity, appointment history, cancellation audit fields, reservation consumption and audit logs.
- Role and clinic-admin assignment writes use trusted onboarding/admin operations; users cannot grant themselves doctor or clinic-admin roles.
- Lifecycle operations use narrow server/database commands. If SECURITY DEFINER functions are selected, pin safe search_path, schema-qualify objects, revoke default PUBLIC execution, grant only required roles, validate auth.uid()/actor scope and avoid dynamic SQL.
- Supabase service-role credentials remain server-only and must never be logged or exposed in Vite/client bundles.
- Doctor document storage is deferred; do not create a public verification-document bucket for Week 01.

## 9. Required verification

### Schema
- Fresh database build from empty state; required columns, nullability, defaults, checks, unique constraints and FK actions.
- Reject invalid statuses, negative durations/cutoffs, malformed intervals and invalid timezones.
- Verify doctor-affiliation ownership, break containment, service/catalogue consistency and reschedule lineage.

### Tenant security
- Patient A cannot read/update Patient B data.
- Doctor A cannot access Doctor B schedules or appointments.
- Clinic admin A cannot read/update Clinic B data.
- Organization association alone grants no clinic permission.
- Anonymous discovery exposes only approved public fields.
- Client cannot mutate lifecycle state/history/audit or assign privileged roles.

### Workflow and concurrency
- Instant/approval booking, approval, rejection and 30-minute expiry.
- Patient cancellation cutoff and staff override with reason.
- Reschedule success, rejection, expiry and rollback.
- Completion and no-show timing/authority.
- Same idempotency key/same payload replay; same key/different payload rejection.
- Parallel conflicts for one doctor across clinics, including buffers.
- Expired hold no longer blocks when cleanup is delayed.
- Every state mutation and history/audit write rolls back together on failure.

### Operational safety
- Synthetic patient data only; no real medical records.
- Audit events exclude secrets and unnecessary personal data.
- Backup/restore and migration recovery process documented.
- Mandatory pre-launch security toolkit checks 00–27 and bonus B1–B7 completed before deployment.

## 10. Open technical decisions and review gates

These are engineering choices, not unresolved business-policy questions:

1. Confirm canonical naming and whether profile contact details are the single source of truth; avoid duplicate editable values.
2. Decide whether clinic_contacts is required or clinic-level contact fields suffice.
3. Decide whether service-level duration/interval/buffer is sufficient or doctor-clinic defaults are also needed.
4. Verify the finalized one-to-one appointment/reservation and appointment/claim constraints in DDL; idempotency metadata belongs only in idempotency_requests.
5. Define active-replacement uniqueness while retaining failed reschedule attempts.
6. Select and prove the doctor-wide overlap lock/range strategy.
7. Set safe min/max values for duration, interval, buffer, cancellation cutoff and hold.
8. Define schedule versioning when future recurring schedules change after appointments are booked.
9. Define deactivation, anonymization and retention.
10. Confirm deferred tables excluded from first migration set.

**Gate A — physical review:** approve names, types, constraints, indexes and FK actions.
**Gate B — security review:** approve table-by-table RLS, grants and privileged function boundaries.
**Gate C — migration authorization:** only after A and B, generate SQL and test on disposable Supabase.
**Gate D — live database authorization:** separate explicit approval before applying any migration to the user's Supabase project.

## 11. Explicit non-actions

- No SQL or migration files were generated.
- No Supabase schema, data, RLS, functions, storage buckets or project settings were changed.
- No real patient data is required or permitted for this educational prototype.
- This is a proposed engineering specification and must be reviewed before becoming the final DDL contract.


## 12. Final Week 01 implementation baseline

Document 17 defines the authoritative 29-table migration set. Document 18 resolves the remaining DDL engineering defaults. Where this earlier specification conflicts with either document, documents 17 and 18 take precedence.

Key final decisions:
- clinic_contacts and doctor_clinic_service_schedules are deferred; clinics stores contact fields and services inherit doctor-clinic hours.
- doctor_booking_claims and idempotency_requests are required core support tables.
- Doctor-wide overlap uses one canonical transaction-scoped advisory lock per doctor plus deterministic active-claim range checks. Every writer must use trusted database commands. No application-side check-then-insert.
- Each appointment owns one claim. Pending doctor-approval appointments additionally own one reservation; instant appointments do not.
- Idempotency replay records are scoped by patient + operation + key and retained for 24 hours.
- Patient bootstrap derives ownership from auth.uid(); it never accepts a client-supplied profile or patient ID.
- Service duration/interval defaults are 30 minutes, buffers default to zero, and numeric bounds are specified in document 18.
- Schedule changes do not silently modify existing appointments; administrators receive a conflict report and resolve affected appointments explicitly.

See [18 — DDL Implementation Baseline](18-ddl-implementation-baseline.md) for the full engineering contract.