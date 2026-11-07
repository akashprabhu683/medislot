# MEDISLOT — Role, Tenant Authorization and Workflow Matrix

Status: **Approved authorization intent; implementation specification, not SQL/RLS**
Authority: `FULLSTACK_TASK1.pdf`, approved business decisions, and `12-approved-business-schema-and-workflow-specification.md`
Primary roles: patient, doctor, clinic administrator
Tenant boundary: clinic; organization-level administration is deferred.

## 1. Authorization principles

- The authenticated Supabase user UUID maps to `profiles.id`; never trust client-supplied actor IDs.
- Resolve patient, doctor and clinic-admin memberships from persisted relationships.
- Clinic scope is derived through `appointments → doctor_clinic_services → doctor_clinics → clinics`; do not trust an independently supplied clinic ID.
- A doctor can act only for appointments attached to the doctor's own active doctor-clinic affiliation/service.
- A clinic administrator can act only for clinics where an active `clinic_admins` assignment exists.
- Patients can act only on their own patient record and appointments.
- Organization membership does not grant Week 01 application permissions.
- Frontend route guards improve UX but are not authorization controls. Enforce permissions in trusted server/database operations and RLS.
- The service-role key must remain server-only. Do not allow browser clients to write lifecycle status/history directly.

## 2. Role/action matrix

| Capability | Patient | Assigned doctor | Clinic administrator |
|---|---|---|---|
| Register/login/logout/password reset | Own account | Own account | Own account |
| Browse public clinics/doctors/services | Read public/active data | Read public/active data | Read assigned clinic data |
| Read private patient profile | Own profile only | Minimum patient details for own appointments | Patients within assigned clinic operational scope |
| Create appointment | Own patient identity only | No patient booking on behalf unless separately authorized | May create on behalf only through explicit audited staff workflow |
| Approve/reject pending booking | No | Yes, for own service/affiliation | Yes, for assigned clinic; override authority |
| Cancel appointment | Own appointment before clinic cutoff | No general cancellation; exceptional action only if separately authorized | Yes, assigned clinic; may override cutoff with reason |
| Reschedule appointment | Own appointment subject to cancellation cutoff | No general patient reschedule | May reschedule only through audited admin workflow |
| Mark completed | No | Yes, assigned doctor | No, unless explicit operational override is added later |
| Mark no-show | No | Yes, assigned doctor, at least 15 minutes after start | Yes, assigned clinic, at least 15 minutes after start |
| Manage recurring availability | No | Own doctor-clinic schedules | Assigned clinic schedules; cannot impersonate doctor without audited staff action |
| Manage clinic hours/policy | No | No | Assigned clinic only |
| Manage doctor affiliation/service | No | No | Assigned clinic only |
| Basic doctor verification | No | Read own status | Assigned clinic only |
| View appointment analytics | Own history only | Own appointment metrics | Assigned clinic only |
| Read/write appointment history | Read own history | Read own relevant history | Read assigned clinic history; append via trusted actions only |
| Manage waitlist/reviews/advanced notifications | Deferred | Deferred | Deferred |

## 3. Clinic approval and override rules

- The assigned doctor may approve/reject a pending booking request for their own service.
- An administrator assigned to the appointment's clinic may also approve/reject, including when the doctor is unavailable.
- Both actions must verify the request is still pending and the 30-minute hold has not expired.
- Approval consumes the hold and confirms the appointment atomically.
- Rejection requires no mandatory reason for Week 01, but an optional reason should be retained; it releases the hold atomically.
- A clinic administrator cannot approve or reject a request belonging to another clinic.

## 4. Patient cancellation and staff override

- Patient cancellation is allowed only for the authenticated patient's own appointment and only when current time is no later than the configured cancellation deadline (default 120 minutes before appointment start).
- The cutoff is evaluated against the clinic timezone and appointment instant; comparisons use absolute timestamps.
- A clinic administrator for the appointment's clinic may cancel after the cutoff, with a mandatory non-empty reason.
- Staff action records actor profile, role, clinic, reason, previous state, new state and timestamp.
- Cancellation, hold release, cancellation row and appointment history event commit or roll back together.
- Patient cannot cancel a different patient's appointment by guessing an ID.

## 5. Rescheduling authorization and atomicity

- Patient may request rescheduling for their own appointment subject to the clinic cancellation cutoff.
- The replacement appointment is linked to the original through the approved self-reference.
- In instant mode, the new slot is acquired, replacement confirmed and original marked rescheduled in one transaction.
- In doctor-approval mode, the original stays confirmed and retains its original slot while the replacement request is pending and holds the new slot for 30 minutes.
- Assigned doctor or clinic administrator approval atomically confirms the replacement and marks the original rescheduled; rejection/expiry releases only the new slot and leaves the original unchanged.
- Clinic administrator may initiate a reschedule for operational reasons, with an audit reason.
- Duplicate requests are prevented by idempotency and active replacement constraints.

## 6. Completion and no-show

- Only the assigned doctor can mark a consultation completed in the Week 01 baseline.
- The assigned doctor or clinic administrator for the appointment's clinic may mark no-show at least 15 minutes after scheduled start.
- Both transitions are one-way terminal operations for ordinary workflows and append history in the same transaction.
- A no-show operation must fail if the appointment is pending, cancelled, rejected, expired, rescheduled or completed.

## 7. RLS and trusted-operation design requirements

RLS policies should be specified per table, not by a single generic "authenticated users can read" rule.

- `profiles`: self-read/update with safe column-level restrictions; clinic administrators may read minimum profile fields for operational records in their clinic.
- `patients`: linked patient can read/update own permitted fields; clinic staff can read minimum fields for assigned-clinic appointments; patient creation/linking uses trusted profile bootstrap.
- `doctors`: doctor can read/update allowed own profile fields; public discovery exposes only approved fields for active doctors; clinic admin can manage doctors affiliated with assigned clinic.
- `clinics`, `clinic_contacts`, `specializations`, public service catalogue: public read of active discovery fields; writes restricted to assigned clinic administrators.
- `clinic_admins`: users can read own active assignments; assignment writes restricted to trusted onboarding/admin process.
- `doctor_clinics`, `doctor_clinic_services`: doctor reads own affiliations; clinic admin reads/writes only assigned clinic affiliations; patients see only active public service details.
- Schedule tables: public read only of bookable availability projections; doctors manage own schedules; clinic administrators manage clinic hours and assigned affiliation schedules.
- `appointments`: patient reads own; doctor reads appointments for own affiliation/service; clinic administrator reads assigned clinic appointments. Direct client status updates denied.
- `appointment_history`, `appointment_cancellations`, `slot_reservations`: scoped reads; writes only through trusted lifecycle operations; history is append-only.
- `clinic_booking_policies`: public discovery may expose only safe booking-policy fields; writes only by assigned clinic administrators; secrets/internal notes never public.
- `audit_logs`: scoped read only for authorized clinic administrators; insert via trusted server/database operation; ordinary update/delete denied.
- Deferred modules remain denied/not exposed until their own policies are specified.
- Use private Storage buckets for any future doctor documents, with per-doctor/clinic authorization; document verification is deferred in Week 01.

## 8. Required authorization and integration tests

1. Patient A cannot read/update Patient B's profile, appointments, history or reservations.
0. An unauthenticated visitor cannot create an appointment or patient record; patient bootstrap links the authenticated profile exactly once, and a patient cannot reassign that link.
2. Doctor A cannot read or mutate Doctor B's appointments or schedules.
3. A doctor cannot approve/reject an appointment for another doctor's service.
4. Clinic admin A cannot read or mutate clinic B data.
5. Clinic admin A can override cancellation cutoff only for their clinic and only with a reason.
6. Organization membership alone grants no clinic access.
7. Client cannot directly mutate appointment status, actor identity, appointment history or cancellation audit data.
8. Public discovery never exposes patient/private appointment data.
9. RLS and server authorization agree for every sensitive table/action.
10. Expired/invalid auth tokens cannot invoke privileged lifecycle operations.

No SQL or executable RLS policy is included. No live Supabase policy or database was changed.
