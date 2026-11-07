# Physical Database Design Review — 05: Patient Booking and Appointment Integrity

Status: **Review specification — not SQL**
Scope: patient booking records, appointments, appointment history, cancellations, temporary slot reservations, and clinic booking policies.

This review follows `docs/erd/03-appointments-and-workflows.mmd`. The ERD explicitly identifies the primary-key and foreign-key columns below. It does not show appointment timestamps, status values, pricing snapshots, reservation expiry, or the complete lifecycle attributes. Those are not treated as approved columns in this document.

## 1. Patient booking identity

The approved identity design contains:
- `patients.id` as the patient primary key.
- `patients.profile_id` as an optional link to `profiles.id`.

A patient record may therefore exist without a registered login profile. Appointment ownership must reference `patients.id`, not assume every patient has a profile. This supports provisional/walk-in patient records and avoids making authentication identity the patient identity.

**Integrity requirements**
- Preserve the partial uniqueness rule proposed for non-null `patients.profile_id`: one profile must not map to multiple patient records unless an explicitly approved account-linking model requires it.
- Never accept a patient_id from the client as proof of ownership. Resolve the authenticated profile to its permitted patient record on the trusted server.
- Patient profile linking, duplicate resolution, and merging require a controlled workflow that preserves appointment history.

## 2. Table specifications

### appointments

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| patient_id | uuid | No | FK → `patients.id` | ERD |
| doctor_clinic_service_id | uuid | No | FK → `doctor_clinic_services.id` | ERD |

An appointment is attached to a patient and one doctor-clinic service. Clinic and doctor context should be derived through the service's doctor-clinic affiliation, rather than accepting independent, potentially inconsistent doctor_id and clinic_id values from the client.

**Deferred:** scheduled start/end, timezone snapshot, status, booking reference, reason/notes, price and currency snapshot, service/doctor/clinic display snapshots, creation channel, confirmation data, and rescheduling linkage.

**Proposed integrity**
- Index `patient_id` and `doctor_clinic_service_id`.
- Validate that the selected service is active and bookable, and that its doctor affiliation and clinic are active.
- Preserve appointment-relevant snapshots or immutable references so later changes to service pricing, names, or schedules do not rewrite historical appointment facts.
- Do not assume that an appointment is unique by patient/service/time; multiple legitimate appointments may exist over time and exact overlap rules depend on lifecycle state.

### appointment_history

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| appointment_id | uuid | No | FK → `appointments.id` | ERD |
| actor_profile_id | uuid | Yes | FK → `profiles.id` | ERD |

Records lifecycle events for an appointment. The optional actor permits system-generated events as well as profile-initiated events.

**Deferred:** event type, previous/new status, event timestamp, reason, safe metadata, and request/correlation identifier.

**Integrity requirements**
- Index `appointment_id` and `actor_profile_id`.
- Treat history as append-only for ordinary application roles. Correct mistakes with a compensating event, not silent mutation or deletion.
- Do not store secrets, authentication tokens, or unnecessary patient-sensitive data in event metadata.
- Define which trusted service is permitted to append system events.

### appointment_cancellations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| appointment_id | uuid | No | FK → `appointments.id` | ERD |
| cancelled_by_profile_id | uuid | Yes | FK → `profiles.id` | ERD |

Stores cancellation information separately from the appointment's current state. The actor is optional in the ERD.

**Proposed integrity**
- Enforce at most one canonical cancellation record per appointment if the business process permits only one cancellation event. If cancellation/reinstatement/re-cancellation is supported, use an event-history model instead of a one-row assumption.
- Index `appointment_id` and `cancelled_by_profile_id`.
- Cancellation and appointment status change must occur atomically.

**Deferred:** cancellation reason, timestamp, initiator category, fee/refund semantics (if any), and whether cancellation records can be amended.

### slot_reservations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| patient_id | uuid | No | FK → `patients.id` | ERD |
| doctor_clinic_service_id | uuid | No | FK → `doctor_clinic_services.id` | ERD |
| waitlist_offer_id | uuid | Yes | FK → `waitlist_offers.id` | ERD |

Represents a temporary claim on a slot for a patient/service. The optional waitlist offer link associates a reservation with a waitlist offer.

**Deferred:** exact slot start/end, expiration timestamp, reservation state, unique public token/hash, and conversion into an appointment.

**Critical booking integrity requirements**
- Reservation creation must be atomic with the slot-conflict check.
- A reservation must expire automatically or be treated as expired by every availability and booking query once its expiry time passes.
- Only one valid active claim may protect a conflicting slot, according to the finalized slot granularity and overlap rules.
- Reservation consumption and appointment creation must be one transaction or an idempotent workflow with equivalent guarantees.
- A reservation created from a waitlist offer must be tied to the correct patient, service, offer, and offered slot. Validate ownership and offer eligibility server-side.
- Do not trust a client-supplied reservation ID or token without verifying its owner, state, expiry, and service/slot match.

### clinic_booking_policies

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |

The ERD models one booking-policy record per clinic.

**Proposed integrity**
- UNIQUE (`clinic_id`) to enforce the one-to-one relationship.
- Indexing the unique clinic key is sufficient for clinic lookup.

**Deferred:** booking horizon, minimum notice, cancellation/reschedule windows, slot hold duration, patient booking limits, overbooking rules, and policy activation/versioning. These must be explicitly specified before implementation.

## 3. Appointment lifecycle integrity

The ERD does not enumerate status values or transitions. The following are required design controls, not a claim that a particular status catalogue has already been approved:

1. Define one canonical appointment state machine and reject transitions not allowed from the current state.
2. Perform every state transition through a trusted server/database operation; never allow clients to update status columns directly.
3. Update the appointment and append its history event in the same transaction.
4. If cancellation is represented in the separate cancellation table, write that record and transition the appointment atomically.
5. Make booking, confirmation, cancellation, and rescheduling operations idempotent so retries cannot create duplicate appointments or duplicate lifecycle effects.
6. Define whether rescheduling mutates an appointment or creates a linked replacement; preserve the original appointment history either way.
7. Revalidate clinic hours, doctor schedule, exceptions, breaks, unavailability, service schedule, and conflicting appointments at commit time.

## 4. Concurrency and double-booking prevention

A client-side availability check is advisory only. Two users may request the same slot concurrently.

The final database implementation must provide a single authoritative concurrency boundary. Choose and test a mechanism appropriate to the finalized slot model, such as:
- a PostgreSQL exclusion constraint over a time range for conflicting active bookings, where the model and status filtering support it; or
- a transaction with explicit row/advisory locking and a final conflict query, with a carefully defined lock key and consistent lock order.

Do not rely on a plain “SELECT then INSERT” sequence without locking or a database constraint. Under concurrent requests, that pattern can double-book.

The same conflict rules must account for active slot reservations as well as confirmed appointments. Expired/cancelled reservations must stop blocking availability. The chosen approach must be tested with concurrent transactions, not only sequential unit tests.

## 5. Tenant isolation and authorization

- Patients may read only their own patient-linked appointments and reservation records.
- Clinic staff may access appointments only within their authorized clinic scope.
- Doctor access must be constrained to the relevant doctor-clinic affiliation and permitted workflow.
- Derive clinic scope through `doctor_clinic_services → doctor_clinics → clinics`; do not trust a clinic_id supplied independently by the browser.
- Appointment history and cancellation actor identity must be set by trusted authentication context, not accepted as arbitrary client values.
- RLS policies must be designed for both direct database access and server-mediated operations. A service-role key must never be exposed in the browser.
- Privileged booking and lifecycle functions should validate authorization and all related ownership links before changing records.

## 6. Referential integrity and retention

- Avoid cascading deletion from patients, services, doctors, or clinics into appointments and their history.
- Prefer deactivation/anonymization policies that preserve legally and operationally required records.
- Define patient deletion and privacy-erasure behavior separately from appointment retention; do not silently orphan or destroy operational history.
- Restrict direct mutation of appointment history and cancellation audit records.
- Final FK delete actions, anonymization behavior and retention periods require a separate privacy/legal and technical review; they are not Week 01 business-policy blockers.

## 7. Required tests before release

- Two concurrent requests attempting to book the same doctor/service/time.
- Two concurrent requests where one holds a slot reservation and the other attempts direct booking.
- Expired reservation no longer blocks a slot.
- Reservation cannot be consumed by a different patient.
- When the deferred waitlist module is introduced, verify an offer cannot be used by a different patient or for a different service/slot.
- Appointment creation retry with the same idempotency key does not create duplicates.
- Invalid appointment state transition is rejected.
- Appointment status and history cannot diverge after a transaction failure.
- Cancellation record and state transition commit or roll back together.
- Patient, doctor, and clinic staff cannot access another tenant's records.
- Schedule changes made after availability display are revalidated at booking commit.

## 8. Technical implementation items before SQL generation

1. Final exact SQL types, nullability, defaults and check/enum representation.
2. Exact range/exclusion constraint or lock-key and lock-order implementation.
3. Idempotency payload hash and retention period.
4. Index definitions and pending-expiry execution strategy.
5. FK delete actions, privacy/retention and anonymization rules.
6. Final RLS expressions and hardened privileged function boundaries.

## 9. Approved booking and lifecycle decisions — authoritative reconciliation

The business decisions previously listed as unresolved are now approved and fully specified in [12 — Approved Business Schema and Workflow Specification](12-approved-business-schema-and-workflow-specification.md):

- Clinic-configurable `instant` / `doctor_approval` mode; assigned doctor or assigned-clinic administrator may approve/reject.
- Canonical statuses include `pending`, `confirmed`, `cancelled`, `rejected`, `expired`, `rescheduled`, `completed` and `no_show`.
- Pending approval requests hold the slot for 30 minutes; expiry is enforced during reads/booking as well as by cleanup processing.
- Rejection is terminal and releases the hold.
- Linked replacement appointment for rescheduling. In approval mode, original remains confirmed until replacement approval; approval atomically confirms replacement and marks original rescheduled.
- Patient cancellation cutoff defaults to 120 minutes and is clinic-configurable; clinic administrator may override with a required reason.
- Booking idempotency key is scoped to authenticated patient and operation; same-key/same-payload retry returns original result; different-payload reuse is rejected.
- Doctor appointment and reservation overlap is prohibited across all clinic affiliations, including configured buffers. Working schedules may overlap across clinics.
- No-show may be marked by assigned doctor or assigned-clinic administrator at least 15 minutes after start. Assigned doctor marks completion.
- Appointment state, cancellation/reservation effects and append-only history commit atomically.

The exact PostgreSQL exclusion/locking design, index definitions, idempotency retention/hash representation, SQL types, FK actions and RLS implementation remain technical work. No client-side check is authoritative.

## 10. Review outcome

The five tables in this review are represented with the PK/FK relationships shown in the approved ERD. Patient identity remains distinct from login identity. Booking integrity requirements cover atomic reservation, appointment creation, lifecycle history, cancellation, tenant scope, and concurrent double-booking prevention. Unspecified columns and state values remain open. **No migration SQL is generated by this document.**
