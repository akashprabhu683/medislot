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

## Remaining decisions

The following items remain unresolved. They must be approved or assigned explicit implementation defaults before executable migrations:

1. Rescheduling model: update the same appointment with history, or create a linked replacement appointment.
2. Cancellation permissions and cutoff policy.
3. No-show marking authority and timing.
4. Consultation duration, slot interval, buffer and timezone/DST rules.
5. Doctor schedule recurrence and effective-date rules.
6. Clinic and doctor exception precedence.
7. Pending-request/slot reservation expiry and idempotency scope.
8. Whether overlapping doctor schedules across clinics are allowed.
9. Minimum patient, doctor and clinic profile fields for the Week 01 demo.
10. Whether doctor verification is included in the Week 01 demo.
11. Which advanced modules (waitlist, reviews, extended notifications, organization administration) are deferred.

## Implementation guardrail

An approved business decision is not permission to generate SQL immediately. First reconcile all decisions into the canonical column-level schema, appointment state machine, role/tenant authorization matrix and booking transaction design. Generate migrations only after those specifications are reviewed.

No SQL was generated and no Supabase database was modified by recording this decision.