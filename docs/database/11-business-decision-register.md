# MEDISLOT — Business Decision Register

Status: **All Week 01 business decisions approved; implementation specification committed**
Source requirements: `FULLSTACK_TASK1.pdf` (Week 01 MEDISLOT assignment)
Database target: Supabase PostgreSQL
Tenant model: multiple clinics; clinics may optionally belong to organizations.

## Decision 01 — Clinic appointment confirmation mode

**Status: APPROVED**

**Decision:** Each clinic configures its own appointment confirmation mode.

Allowed modes:

1. `instant` — when a patient successfully books a valid available slot, the appointment is confirmed immediately.
2. `doctor_approval` — a successful booking request is created as pending and requires approval by the assigned doctor or an authorized administrator of that clinic.

**Scope:** This is a clinic-level setting, not a global application setting. The booking operation must read the setting for the selected clinic and apply it consistently.

**Required behavior:**

- The selected clinic's mode is applied when a booking is created.
- Instant mode must not create a pending appointment that waits for manual approval.
- Doctor-approval mode must not present a booking request as confirmed before approval.
- The assigned doctor or a clinic administrator assigned to that clinic may approve or reject the request; the administrator has override authority.
- Approval/rejection must be transactional, recorded in appointment history, and reflected consistently in patient, doctor and clinic dashboards.
- A pending request protects its slot for 30 minutes. Expiry releases the slot automatically through trusted server/database logic.
- Changing a clinic's mode must affect new booking requests. It must not silently rewrite the state of existing appointments.

**Database impact:** The clinic booking policy needs a required confirmation-mode attribute with a constrained value. The exact column name/type/default will be included in the final physical schema. Existing appointment state and history design must support pending and confirmed transitions.

## Decision 02 — Rescheduling model

**Status: APPROVED**

**Decision:** Rescheduling creates a new linked appointment. The original appointment is retained and marked as rescheduled; it is not overwritten or deleted.

**Required behavior:**

- The replacement appointment must reference the original appointment, and the original must be traceable to its replacement.
- The new slot must be validated and secured before the reschedule operation is committed.
- In instant mode, creating the replacement and transitioning the original appointment to its rescheduled state must happen atomically. In approval mode, creating the pending replacement must leave the original unchanged; the original transitions only when the replacement is approved. If the new slot cannot be secured or any part of the relevant transaction fails, the original appointment must remain unchanged.
- The original appointment's patient, clinic, doctor, previous slot, status transitions and audit/history records must remain available.
- The replacement appointment follows the clinic's configured confirmation mode. In instant mode, the replacement is confirmed and the original becomes rescheduled atomically. In doctor-approval mode, the original remains confirmed and keeps its original slot while the replacement is pending; approval atomically confirms the replacement and marks the original rescheduled. Rejection/expiry releases only the replacement hold and leaves the original unchanged.
- The operation must prevent duplicate active replacements for the same reschedule request and preserve slot-overlap protection.
- Patient and authorized clinic/doctor views must clearly distinguish the original rescheduled appointment from its replacement.

**Database impact:** The appointment model needs a nullable self-reference or equivalent explicit relationship identifying the appointment being replaced. The appointment state model must include a terminal rescheduled outcome (or an equivalent formally defined state), and history must record the relationship and transition. Exact column names, constraints and indexes will be finalized in the canonical schema.

## Decision 03 — Cancellation policy

**Status: APPROVED**

**Decision:** Each clinic configures its own patient cancellation cutoff. A patient may cancel an appointment only before that clinic's configured deadline relative to the appointment start.

**Required behavior:**

- The cutoff is clinic-specific, defaults to 120 minutes before appointment start, and must be evaluated against the appointment instant using the clinic's IANA timezone.
- The clinic's configured cutoff is applied to patient-initiated cancellations. The approved initial default is 120 minutes; each clinic may configure its own cutoff.
- Authorized clinic staff may cancel outside the patient cutoff when operationally necessary; staff cancellation must capture an actor and reason.
- Cancellation must atomically update appointment state, release the reserved slot when appropriate, and append an immutable history/audit event.
- Cancellation rules must not permit a patient to cancel another patient's appointment.
- Rescheduled appointments are separate linked records; cancellation of one record must not silently erase or rewrite the other record's history.

**Database impact:** Clinic booking/cancellation policy requires a configurable cutoff value and unit/representation. Cancellation history must retain actor, actor role, reason, timestamp and relevant prior state. Exact columns, constraints and defaults will be finalized in the canonical schema.

## Decision 04 — No-show authority and timing

**Status: APPROVED**

The assigned doctor or an authorized administrator of the appointment's clinic may mark no-show, but only from 15 minutes after the scheduled start. The transition is terminal for ordinary workflows and must append actor, timestamp and status history atomically.

## Decision 05 — Consultation duration, slot interval and buffer

**Status: APPROVED**

Each doctor/service offering may configure consultation duration, slot interval and buffer independently. Initial defaults are 30-minute consultation duration, 30-minute slot interval and zero-minute buffer. Service-specific values override doctor-clinic defaults. Slot interval determines candidate start times; duration determines appointment end; buffer participates in conflict detection.

## Decision 06 — Timezone, recurrence and effective dates

**Status: APPROVED**

Each clinic stores an IANA timezone. Clinic and doctor recurring schedules are weekly, with local start/end times and effective-from/effective-to dates. Appointment instants are stored in UTC-capable timestamp fields with the clinic timezone snapshot. Nonexistent DST local times are rejected; ambiguous local times require an explicit deterministic offset/fold choice. Effective date ranges are inclusive local calendar dates.

## Decision 07 — Clinic and doctor availability precedence

**Status: APPROVED**

Availability is the intersection of clinic and doctor constraints. Clinic closure overrides regular clinic hours; altered-hours exceptions replace regular sessions for that date. Doctor exceptions replace that affiliation's recurring doctor sessions for that date. Breaks and unavailability are subtracted. Service-specific schedules narrow, never expand, the remaining doctor window. No doctor schedule can make a closed clinic bookable.

## Decision 08 — Pending request expiry and policy changes

**Status: APPROVED**

A pending booking holds its slot for 30 minutes. On expiry it becomes `expired` and releases the slot. Expiry must be enforced during booking/availability checks as well as by cleanup processing, so a delayed worker cannot leave stale holds blocking slots. The confirmation mode and policy version are snapshotted when the request is created. Clinic policy changes affect new bookings only.

## Decision 09 — Doctor schedules across clinics

**Status: APPROVED**

A doctor may publish overlapping working schedules at multiple clinics. However, active appointments and reservation claims must not overlap for the same doctor across any clinics. Conflict checks are doctor-wide and include configured buffers.

## Decision 10 — Minimum Week 01 profile fields

**Status: APPROVED**

- Patient: full name, email and phone.
- Doctor: full name, email, phone, at least one specialization and clinic affiliation.
- Clinic: clinic name, address, contact phone, contact email and IANA timezone.

Collect no clinical/medical data or government identity numbers. Use synthetic patient data only.

## Decision 11 — Doctor verification scope

**Status: APPROVED**

Week 01 includes basic clinic-administrator approval only. Credential-document uploads, external registry checks, verification appeals and complex document workflows are deferred. Only approved demo doctors should be discoverable/bookable by default.

## Decision 12 — Advanced feature deferrals

**Status: APPROVED**

Defer waitlist, waitlist offers, doctor/clinic reviews, organization-level administration UI and registration workflows, credential-document verification, advanced notification preferences/reminder scheduling and multi-provider notification delivery. Keep essential in-app appointment status feedback and the basic audit/history required for core workflows. Email remains optional.

## Decision 13 — Approval authority

**Status: APPROVED**

The assigned doctor or an administrator assigned to the appointment's clinic may approve/reject a pending request. The clinic administrator has override authority. Cross-clinic approval is prohibited.

## Decision 14 — Rejection outcome

**Status: APPROVED**

Rejection is a terminal appointment status `rejected`, not a separate booking-request entity for Week 01. An optional rejection reason is retained in appointment history. Rejection releases the pending slot hold atomically.

## Decision 15 — Booking idempotency and overlap protection

**Status: APPROVED**

Use both an idempotency key and database-level overlap protection. The idempotency key is scoped to the authenticated patient and booking operation; retries with the same key and same payload return the original result, while key reuse with a different payload is rejected. Enforce active appointment/reservation conflicts for the doctor across clinics, including configured buffers, inside a database transaction with a PostgreSQL-native constraint or a rigorously tested lock strategy.

## Decision 16 — Patient booking identity

**Status: APPROVED**

**Decision:** Week 01 supports authenticated patient accounts only. A patient must register/sign in before creating an appointment; guest booking is not supported.

**Required behavior:**
- Every patient record is linked to exactly one authenticated profile. The patient-to-profile link is required and unique.
- Patient identity is derived from the verified Supabase Auth user and trusted profile-to-patient mapping. Never accept a patient_id or profile_id from the client as proof of ownership.
- Patient registration/profile bootstrap creates or links the patient record through trusted server-side logic. Users cannot change the ownership link themselves.
- Booking, appointment history, cancellation and rescheduling are scoped to the authenticated patient's own patient record.
- Guest appointment creation, guest verification and appointment-claim/recovery workflows are out of Week 01 scope.

**Database impact:** Make patients.profile_id NOT NULL and UNIQUE. Remove provisional/guest patient semantics from the Week 01 physical schema and RLS design. Seeded/demo patient records must still be linked to authenticated test accounts.

## Canonical implementation artifacts

All approved decisions are reconciled in:

- [12 — Approved business schema and workflow specification](12-approved-business-schema-and-workflow-specification.md)
- [13 — Role, tenant authorization and workflow matrix](13-role-tenant-authorization-matrix.md)
- [08 — Canonical ERD-confirmed column inventory](08-canonical-schema-column-inventory.md)
- [10 — Assignment requirements traceability](10-assignment-requirements-traceability.md)

**Remaining work is technical specification and implementation, not unresolved business policy.** Exact PostgreSQL types, bounds, index definitions, FK delete actions, range/locking mechanism, RLS expressions, retention rules and schedule versioning still require engineering review.

No SQL was generated. No Supabase schema, data, policies or configuration was modified.