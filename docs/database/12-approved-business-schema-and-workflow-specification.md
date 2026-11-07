# MEDISLOT — Approved Business Schema and Workflow Specification

Status: **Approved business rules; physical column proposals for review; not executable DDL**
Authority: `FULLSTACK_TASK1.pdf` plus approved decisions 01–16 in `11-business-decision-register.md`
Database: Supabase PostgreSQL
Tenant model: Multiple clinics; optional organization grouping remains an architectural extension.
Scope: Reconcile the assignment-critical business rules with the existing 44-table ERD without changing the live database.

## 1. Design boundaries

- The three user-facing roles are patient, doctor and clinic administrator.
- Clinic-specific booking policy is authoritative for new booking operations.
- The clinic timezone is the authority for interpreting clinic hours, cancellation cutoffs and local schedule recurrence. Store instants in `timestamptz`; store recurring wall-clock times as `time` plus weekday/effective-date and IANA timezone context.
- All status transitions, slot claims, cancellation, rescheduling, completion and no-show operations go through trusted transactional server/database operations.
- Appointment history and essential audit records are append-oriented.
- The attributes below are approved business requirements or recommended physical representations. They are not ERD-confirmed columns and must be reviewed for exact naming/types before DDL.
- No SQL is included or authorized by this document.

## 2. Canonical appointment lifecycle

### 2.1 Status catalogue

Use the following canonical appointment statuses:

| Status | Meaning | Blocks availability? | Terminal? |
|---|---|---:|---:|
| `pending` | Awaiting doctor/clinic approval | Yes, until 30-minute hold expires | No |
| `confirmed` | Booking accepted | Yes | No |
| `cancelled` | Cancelled by patient or authorized staff | No | Yes |
| `rejected` | Approval request declined | No | Yes |
| `expired` | Pending request hold expired | No | Yes |
| `rescheduled` | Original appointment replaced by a linked appointment | No after replacement is secured/approved | Yes |
| `completed` | Consultation completed | No | Yes |
| `no_show` | Patient did not attend | No | Yes |

The status catalogue is constrained. Arbitrary client-provided status strings are never accepted.

### 2.2 Permitted transitions

| Current state | Command / actor | Next state | Conditions |
|---|---|---|---|
| New booking | Patient booking operation | `confirmed` | Clinic mode is `instant`; slot transaction succeeds |
| New booking | Patient booking operation | `pending` | Clinic mode is `doctor_approval`; 30-minute hold is acquired |
| `pending` | Assigned doctor or authorized clinic administrator approves | `confirmed` | Request has not expired; hold remains valid |
| `pending` | Assigned doctor or authorized clinic administrator rejects | `rejected` | Record optional reason; release hold |
| `pending` | Expiry worker / trusted server | `expired` | 30 minutes elapsed without approval; release hold |
| `pending` or `confirmed` | Patient cancellation | `cancelled` | Patient owns appointment and cutoff permits cancellation |
| `pending` or `confirmed` | Authorized clinic administrator cancellation | `cancelled` | Reason required; cutoff may be overridden |
| `confirmed` | Assigned doctor marks consultation complete | `completed` | Appointment is eligible for completion |
| `confirmed` | Assigned doctor or clinic administrator marks no-show | `no_show` | At least 15 minutes after scheduled start |
| `confirmed` | Instant-mode reschedule | `rescheduled` | Replacement slot secured; both records transition atomically |
| `confirmed` | Approval-mode reschedule request | Remains `confirmed` while replacement is `pending` | Original slot remains protected until replacement approval |
| Original `confirmed` + replacement `pending` | Authorized approval | Original `rescheduled`; replacement `confirmed` | Atomic slot switch; replacement hold valid |
| Replacement `pending` | Rejection or expiry | Replacement `rejected` / `expired`; original remains `confirmed` | Original appointment is not lost |

Terminal statuses cannot be reopened through ordinary application APIs. Any exceptional correction requires a separately authorized administrative workflow and an audit event.

### 2.3 Rescheduling relationship and transaction

- Add a nullable self-reference on `appointments`, proposed as `rescheduled_from_appointment_id`, pointing to `appointments.id`.
- A replacement appointment points to the original. Enforce at most one successful replacement per original appointment; failed/rejected/expired replacement attempts may remain as historical records if the chosen model supports multiple attempts. If multiple attempts are allowed, the uniqueness rule applies to active replacement attempts, not all historical rows.
- The replacement inherits the patient and is booked against a selected doctor-clinic service and slot.
- In instant mode, create/confirm the replacement and mark the original `rescheduled` in one transaction.
- In doctor-approval mode, keep the original confirmed and blocking its original slot while the replacement request is pending and holds the requested new slot for 30 minutes. Approval atomically confirms the replacement, marks the original rescheduled and releases the original slot. Rejection/expiry releases only the replacement hold; the original remains confirmed.
- The transaction must validate ownership, clinic/service scope, cutoff policy, availability and idempotency.
- Prevent cycles and chains that make the original/replacement lineage ambiguous; a replacement may itself later be rescheduled, forming a one-directional lineage.

## 3. Clinic booking policy — required business attributes

One policy row per clinic (existing `clinic_booking_policies` relationship):

| Proposed attribute | Meaning | Approved value / rule |
|---|---|---|
| `confirmation_mode` | How new bookings are confirmed | `instant` or `doctor_approval`; clinic-configurable |
| `patient_cancellation_cutoff_minutes` | Minimum time before start at which patient cancellation is permitted | Default 120 minutes; clinic configurable |
| `pending_hold_minutes` | Pending request slot hold | Default 30 minutes |
| `policy_version` | Monotonic version for policy changes | Increment on relevant policy change |
| `updated_at`, `updated_by_profile_id` | Policy change audit metadata | Trusted server context |

Policy behavior:
- Policy values are read transactionally at booking start.
- Snapshot the confirmation mode and relevant policy version on each appointment/request so later policy edits do not retroactively rewrite existing requests.
- A clinic mode change applies only to newly created bookings.
- A pending request keeps its original mode and hold deadline. It does not become confirmed or switch mode because a clinic policy changed.
- Clinic administrators can configure policy only for clinics to which they are assigned.
- Enforce sane bounds for configurable cutoff/hold values in the final DDL; exact min/max values remain an implementation validation choice.

## 4. Appointment and history attributes

Existing ERD-confirmed columns remain unchanged. The following additional business attributes are required/proposed:

### appointments
- `booking_reference`: unique, human-readable reference generated server-side.
- `scheduled_start_at`, `scheduled_end_at`: absolute instants (`timestamptz`); end must be after start.
- `clinic_timezone`: IANA timezone snapshot used to interpret/display the appointment.
- `status`: constrained canonical status from Section 2.
- `confirmation_mode_snapshot`, `booking_policy_version`: booking-time policy snapshot.
- `pending_expires_at`: nullable; required for pending bookings and set to creation time + 30 minutes.
- `rescheduled_from_appointment_id`: nullable self-FK for replacement appointment.
- `completed_at`, `no_show_at`, `cancelled_at`: nullable lifecycle timestamps as applicable.
- `created_at`, `updated_at`: UTC instants.
- Do not duplicate doctor_id/clinic_id as independently writable values; derive them through `doctor_clinic_service_id → doctor_clinics`.

### appointment_history
- `from_status`, `to_status`, `event_type`, `reason`, `metadata`, `created_at`.
- `actor_profile_id` is set from trusted authentication context; nullable only for system/expiry events.
- Append one event in the same transaction as every state-changing operation.
- Do not permit ordinary users to update/delete history rows.

### appointment_cancellations
- `cancelled_by_profile_id`, `actor_role`, `reason`, `cancellation_source`, `cancelled_at`, and policy/cutoff snapshot.
- A patient cancellation requires ownership and the 120-minute default/configured cutoff.
- Staff cancellation requires an authorized clinic administrator and a non-empty reason; staff may override the cutoff.
- Keep the cancellation record and appointment transition atomic.

## 5. Reservation and idempotency contract

### slot_reservations
Proposed attributes: `slot_start_at`, `slot_end_at`, `expires_at`, `status`, `idempotency_key`, `created_at`, `consumed_at`, and optional appointment link if needed by final FK design.

Rules:
- A pending approval request holds its slot for 30 minutes.
- Reservation expiry is enforced by trusted server/database logic; expired rows stop blocking availability even if a cleanup worker is delayed.
- Reservation and appointment creation are atomic. Approval consumes/extends the relevant claim only if it is still valid.
- A reservation is bound to its patient, service and exact slot. A different patient or service cannot consume it.
- Use a client-generated idempotency key scoped to the authenticated patient and operation. Repeating the same request with the same key returns the original result; reusing a key with a different payload is rejected.
- Enforce database-level overlap protection across active reservations and active appointments, including buffers and doctor-wide conflicts across clinics.
- Use a canonical doctor/time lock key or a PostgreSQL range/exclusion strategy. A plain read-then-insert is insufficient.
- Booking and rescheduling transactions re-check clinic hours, doctor schedule, breaks, exceptions, unavailability, service rules, cancellation/reservation state and overlap immediately before commit.

## 6. Scheduling model — approved semantics

### 6.1 Time and recurrence
- Every clinic stores an IANA timezone identifier (for example, `Asia/Kolkata`); do not hard-code a single timezone for all clinics.
- Recurring clinic and doctor schedules are weekly, represented by weekday plus local start/end times and effective-from/effective-to dates.
- Store actual appointments and dated exceptions as absolute instants/date-scoped records.
- Convert recurring local wall-clock windows into instants using the clinic timezone at slot-generation time.
- For DST transitions, reject nonexistent local start times and require an explicit deterministic offset/fold choice for ambiguous local times. Persist the resolved UTC instants and timezone snapshot on appointments.
- Effective date ranges are inclusive local calendar dates; end date must not precede start date.
- Overnight sessions must be represented explicitly and split/normalized during slot generation rather than inferred ambiguously.

### 6.2 Session durations, intervals and buffers
- Each doctor/service offering may configure consultation duration, slot interval and buffer independently.
- Initial defaults: 30-minute consultation, 30-minute slot interval, zero-minute buffer.
- Service-specific values override general doctor-clinic defaults for that service.
- Slot interval controls candidate start times; consultation duration controls appointment end; buffer is included in conflict detection on the configured side(s) of the appointment.
- Values must be positive where applicable; buffer may be zero. Exact allowed bounds are implementation validation constraints.
- If a service-specific schedule exists, it narrows the doctor-clinic schedule; it never expands availability outside clinic and doctor working windows.

### 6.3 Availability precedence
Availability is the intersection of all applicable constraints, never their union:
1. Clinic operating session for the date.
2. Clinic exception for that date; closure overrides regular hours, altered-hours exception replaces the regular clinic sessions for that date.
3. Doctor-clinic recurring schedule.
4. Doctor schedule exception; a date-specific exception replaces the recurring doctor sessions for that date.
5. Schedule breaks and exception-session breaks are subtracted.
6. Doctor-wide unavailability and affiliation-scoped unavailability are subtracted.
7. Service-specific schedule narrows the remaining doctor window.
8. Candidate slots must fit entirely within the resulting clinic/doctor/service window and satisfy duration, interval and buffer rules.
9. Revalidate all constraints inside the booking transaction.

A clinic closure always wins. A doctor exception overrides the doctor's recurring schedule but cannot open a clinic that is closed. Clinic and doctor exceptions do not override one another; both must permit the slot.

## 7. Cross-clinic doctor availability

- A doctor may have overlapping published working schedules at multiple clinics (approved choice B).
- A doctor may not hold overlapping active appointments across clinics. Conflict detection is doctor-wide, not limited to one clinic/service.
- Include configured buffers in the conflict range.
- Patients may book across clinics, but the same doctor cannot be double-booked at the same instant through different clinic affiliations.
- Cross-clinic schedule overlap is therefore allowed as declared availability, while actual appointment claims are globally exclusive for that doctor.

## 8. No-show and completion policy

- A doctor assigned to the appointment or an authorized administrator of that appointment's clinic may mark no-show.
- No-show may be recorded only once at least 15 minutes after the scheduled start.
- Record actor, role, timestamp and appointment state transition in history/audit.
- A doctor marks completion through the authorized doctor workflow; completion timestamp and actor are recorded.
- A no-show or completed appointment is terminal for ordinary workflows.

## 9. Minimum Week 01 profile specification

These are minimum application fields, not a request to collect clinical/medical data.

| Entity | Required for demo | Notes |
|---|---|---|
| Patient | Full name, email, phone | Email tied to Supabase Auth where registered; phone stored normalized where possible |
| Doctor | Full name, email, phone, at least one specialization, clinic affiliation | No medical history or patient clinical data |
| Clinic | Clinic name, address, contact phone, contact email, IANA timezone | Address should support street/locality, city, state, postal code and country |

Do not collect patient symptoms, diagnosis, prescriptions, medical history, government identity numbers or real patient records for this educational prototype. Use synthetic demo data only.

### Patient account ownership (approved Decision 16)

- Patient booking requires an authenticated Supabase Auth account; guest booking is not supported in Week 01.
- Each patient row has a required, unique `profile_id` linked to the authenticated profile.
- Patient row creation/linking occurs through trusted registration/bootstrap logic. The client cannot supply or modify the ownership link to claim another patient record.
- All patient appointment operations derive ownership from the verified auth identity and trusted patient mapping.

## 10. Doctor verification — Week 01 scope

- Include basic administrator approval only; no credential-document verification workflow is required for the Week 01 demo.
- Proposed doctor verification states: `pending`, `approved`, `rejected`, `suspended`.
- Clinic administrator approval applies only to doctors affiliated with that administrator's clinic.
- A doctor is discoverable/bookable only when the required clinic affiliation is active and its verification state satisfies the clinic's booking policy; default demo policy should expose only approved seeded doctors.
- Defer document upload, credential storage, external registry checks and complex verification appeals.
- Keep the existing doctor_documents and verification-request tables as optional future architecture; they are not core Week 01 dependencies.

## 11. Week 01 feature scope and deferrals

### Core
- Three roles and clinic-scoped authorization.
- Patient/doctor/clinic minimum profiles.
- Clinic/doctor discovery and service catalogue.
- Weekly schedules, exceptions, breaks and unavailability.
- Real availability and concurrency-safe booking.
- Clinic-configurable instant/doctor approval.
- Patient cancellation cutoff (default 120 minutes), staff override with reason.
- Linked rescheduling.
- Doctor completion and doctor/admin no-show after 15 minutes.
- Appointment history and basic audit trail.
- Admin appointment management and basic analytics.
- Essential in-app status feedback; email integration remains optional.

### Deferred
- Waitlist and waitlist offers.
- Doctor/clinic reviews and ratings.
- Organization-level admin UI and registration workflows.
- Credential-document verification and appeals.
- Advanced notification preferences, reminder schedules and multi-provider delivery.
- Complex facility/catalogue management beyond discovery needs.

Existing tables for deferred modules may remain in the 44-table model, but should not block core migrations or the Week 01 demo.

## 12. Physical integrity and migration gates

Before DDL:
- Finalize exact column names, PostgreSQL types, nullability, defaults, enum/check definitions and FK delete actions.
- Add a unique booking reference.
- Add a self-FK for replacement appointment lineage and prevent cycles.
- Add indexes for clinic/service/date/status, patient/date, doctor/date, pending expiry, reservation expiry and idempotency scope.
- Add uniqueness for one clinic booking-policy row per clinic.
- Enforce patient/doctor/clinic ownership and tenant consistency.
- Enforce no overlapping active appointment/hold ranges for a doctor across clinics, including buffers. Select and test a database-native exclusion/locking strategy.
- Ensure expired pending holds cease blocking slots even without scheduled cleanup.
- Ensure policy snapshot and expiry are immutable for an existing pending request.
- Define RLS so patients see only their own records, doctors only their authorized affiliation appointments, and clinic administrators only assigned clinic data.
- Use privileged server/database functions for booking, approval, cancellation, rescheduling, completion, no-show and expiry.
- Test concurrency with parallel transactions and test rollback at each multi-row lifecycle boundary.
- Run the project's mandatory pre-launch security toolkit before deployment.

## 13. Explicitly unresolved technical details

The business rules above are approved. The following are engineering choices that still require implementation design/review, not new product decisions:
- Exact SQL types and names for every non-key column.
- Whether to use PostgreSQL enums or text plus CHECK constraints.
- Exact range/exclusion constraint versus advisory-lock implementation and buffer representation.
- Idempotency-key retention period and request-payload hash representation.
- Exact numeric bounds for configurable cutoff, hold, duration, interval and buffer.
- Exact DST ambiguous-time UI/validation behavior.
- FK delete actions, retention/anonymization and audit retention.
- Final RLS expressions and function security-definer/search_path hardening.
- Schedule versioning strategy when recurring schedules change after future appointments have been booked.

No SQL was generated. No Supabase schema, data, policies, or configuration was modified.
