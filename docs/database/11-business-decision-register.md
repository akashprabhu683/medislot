# MEDISLOT — Business Decision Register

Status: **In progress — decisions recorded as they are approved**
Source requirements: `FULLSTACK_TASK1.pdf` (Week 01 MEDISLOT assignment)
Database target: Supabase PostgreSQL
Tenant model: multiple clinics; clinics may optionally belong to organizations.

## Decision 01 — Clinic appointment confirmation mode

**Status: APPROVED**

**Decision:** Each clinic configures its own appointment confirmation mode.

Allowed modes:

1. `instant` — when a patient successfully books a valid available slot, the appointment is confirmed immediately.
2. `doctor_approval` — a successful booking request is created as pending and requires an authorized doctor decision.

**Scope:** This is a clinic-level setting, not a global application setting. The booking operation must read the setting for the selected clinic and apply it consistently.

**Required behavior:**

- The selected clinic's mode is applied when a booking is created.
- Instant mode must not create a pending appointment that waits for manual approval.
- Doctor-approval mode must not present a booking request as confirmed before approval.
- Only an authorized doctor assigned to the relevant clinic/service, or an explicitly authorized clinic administrator if that permission is approved, may approve or reject the request.
- Approval/rejection must be transactional, recorded in appointment history, and reflected consistently in patient, doctor and clinic dashboards.
- A pending request must continue to protect its slot for the configured reservation/holding period; the exact expiry and release behavior remains unresolved.
- Changing a clinic's mode must affect new booking requests. It must not silently rewrite the state of existing appointments.

**Database impact:** The clinic booking policy needs a required confirmation-mode attribute with a constrained value. The exact column name/type/default will be included in the final physical schema. Existing appointment state and history design must support pending and confirmed transitions.

**Open dependencies:**

- Whether a doctor-approval request expires automatically, and after how long.
- Whether a clinic administrator can approve/reject when a doctor is unavailable.
- Whether rejection is represented as a terminal appointment status or a separate request outcome.
- Whether the clinic may change the confirmation mode while pending requests exist.

## Decision 02 — Rescheduling model

**Status: APPROVED**

**Decision:** Rescheduling creates a new linked appointment. The original appointment is retained and marked as rescheduled; it is not overwritten or deleted.

**Required behavior:**

- The replacement appointment must reference the original appointment, and the original must be traceable to its replacement.
- The new slot must be validated and secured before the reschedule operation is committed.
- Creating the replacement and transitioning the original appointment to its rescheduled state must happen atomically. If the new slot cannot be secured or any part of the operation fails, the original appointment must remain unchanged.
- The original appointment's patient, clinic, doctor, previous slot, status transitions and audit/history records must remain available.
- The replacement appointment follows the clinic's configured confirmation mode. For a clinic using doctor approval, the replacement may be pending and must not be represented as confirmed until approved.
- The operation must prevent duplicate active replacements for the same reschedule request and preserve slot-overlap protection.
- Patient and authorized clinic/doctor views must clearly distinguish the original rescheduled appointment from its replacement.

**Database impact:** The appointment model needs a nullable self-reference or equivalent explicit relationship identifying the appointment being replaced. The appointment state model must include a terminal rescheduled outcome (or an equivalent formally defined state), and history must record the relationship and transition. Exact column names, constraints and indexes will be finalized in the canonical schema.

## Decision 03 — Cancellation policy

**Status: APPROVED**

**Decision:** Each clinic configures its own patient cancellation cutoff. A patient may cancel an appointment only before that clinic's configured deadline relative to the appointment start.

**Required behavior:**

- The cutoff is clinic-specific and must be evaluated using the appointment clinic's local timezone.
- The clinic's configured cutoff is applied to patient-initiated cancellations. The exact default and permitted configuration range will be finalized in the physical schema and product defaults.
- Authorized clinic staff may cancel outside the patient cutoff when operationally necessary; staff cancellation must capture an actor and reason.
- Cancellation must atomically update appointment state, release the reserved slot when appropriate, and append an immutable history/audit event.
- Cancellation rules must not permit a patient to cancel another patient's appointment.
- Rescheduled appointments are separate linked records; cancellation of one record must not silently erase or rewrite the other record's history.

**Database impact:** Clinic booking/cancellation policy requires a configurable cutoff value and unit/representation. Cancellation history must retain actor, actor role, reason, timestamp and relevant prior state. Exact columns, constraints and defaults will be finalized in the canonical schema.

## Remaining decisions

The following items remain unresolved. They must be approved or assigned explicit implementation defaults before executable migrations:

1. No-show marking authority and timing.
2. Consultation duration, slot interval, buffer and timezone/DST rules.
3. Doctor schedule recurrence and effective-date rules.
4. Clinic and doctor exception precedence.
5. Pending-request/slot reservation expiry and idempotency scope.
6. Whether overlapping doctor schedules across clinics are allowed.
7. Minimum patient, doctor and clinic profile fields for the Week 01 demo.
8. Whether doctor verification is included in the Week 01 demo.
9. Which advanced modules (waitlist, reviews, extended notifications, organization administration) are deferred.

## Implementation guardrail

An approved business decision is not permission to generate SQL immediately. First reconcile all decisions into the canonical column-level schema, appointment state machine, role/tenant authorization matrix and booking transaction design. Generate migrations only after those specifications are reviewed.

No SQL was generated and no Supabase database was modified by recording this decision.