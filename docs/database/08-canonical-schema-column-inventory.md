# MEDISLOT Canonical Schema Inventory — ERD-Confirmed Columns

Status: **Canonical relationship/column inventory; not executable DDL**
Database: PostgreSQL (Supabase)
Tenant model: multiple clinics; a clinic may optionally belong to an organization.
Source of truth: the three approved Mermaid ERDs under `docs/erd/`.

## How to read this inventory

- **ERD-confirmed** means the table, UUID primary key, and listed FK column are explicitly present in the ERD.
- **Nullable** is marked only where the ERD's optional relationship indicates it. Confirm the intended nullability in the final product rule before migration.
- The ERDs do not define non-key business columns, timestamp fields, defaults, enum values, checks, or complete delete actions. Those are not fabricated here.
- UUID primary keys are shown as `uuid id PK` in the diagrams. The generator/default strategy (for example `gen_random_uuid()`) still needs to be set consistently in DDL.
- This inventory does not replace the six table-level physical design reviews or the consolidated audit.

## 1. Identity and tenant foundation

| Table | ERD-confirmed columns |
|---|---|
| profiles | `id uuid PK` |
| roles | `id uuid PK` |
| user_roles | `id uuid PK`; `profile_id uuid FK → profiles.id`; `role_id uuid FK → roles.id` |
| patients | `id uuid PK`; `profile_id uuid FK → profiles.id` (required and unique under approved Decision 16) |
| doctors | `id uuid PK`; `profile_id uuid FK → profiles.id` |
| organizations | `id uuid PK` |
| organization_admins | `id uuid PK`; `profile_id uuid FK → profiles.id`; `organization_id uuid FK → organizations.id` |
| clinics | `id uuid PK`; `organization_id uuid nullable FK → organizations.id` |
| clinic_admins | `id uuid PK`; `profile_id uuid FK → profiles.id`; `clinic_id uuid FK → clinics.id` |
| organization_registration_requests | `id uuid PK`; `requested_by_profile_id uuid FK → profiles.id`; `reviewed_by_profile_id uuid nullable FK → profiles.id` |
| clinic_registration_requests | `id uuid PK`; `organization_id uuid FK → organizations.id`; `requested_by_profile_id uuid FK → profiles.id`; `reviewed_by_profile_id uuid nullable FK → profiles.id` |
| clinic_contacts | `id uuid PK`; `clinic_id uuid FK → clinics.id` |
| clinic_facilities | `id uuid PK`; `clinic_id uuid FK → clinics.id` |

## 2. Specializations, affiliations and verification

| Table | ERD-confirmed columns |
|---|---|
| specializations | `id uuid PK` |
| clinic_specializations | `id uuid PK`; `clinic_id uuid FK → clinics.id`; `specialization_id uuid FK → specializations.id` |
| doctor_specializations | `id uuid PK`; `doctor_id uuid FK → doctors.id`; `specialization_id uuid FK → specializations.id` |
| doctor_clinics | `id uuid PK`; `doctor_id uuid FK → doctors.id`; `clinic_id uuid FK → clinics.id` |
| doctor_clinic_services | `id uuid PK`; `doctor_clinic_id uuid FK → doctor_clinics.id`; `specialization_id uuid FK → specializations.id` |
| doctor_documents | `id uuid PK`; `doctor_id uuid FK → doctors.id`; `verification_request_id uuid nullable FK → doctor_verification_requests.id` |
| doctor_verification_requests | `id uuid PK`; `doctor_id uuid FK → doctors.id` |

## 3. Scheduling and availability

| Table | ERD-confirmed columns |
|---|---|
| clinic_operating_sessions | `id uuid PK`; `clinic_id uuid FK → clinics.id` |
| clinic_operating_exceptions | `id uuid PK`; `clinic_id uuid FK → clinics.id` |
| clinic_operating_exception_sessions | `id uuid PK`; `exception_id uuid FK → clinic_operating_exceptions.id` |
| doctor_schedules | `id uuid PK`; `doctor_clinic_id uuid FK → doctor_clinics.id` |
| doctor_schedule_breaks | `id uuid PK`; `doctor_schedule_id uuid FK → doctor_schedules.id` |
| doctor_schedule_exceptions | `id uuid PK`; `doctor_clinic_id uuid FK → doctor_clinics.id` |
| doctor_schedule_exception_sessions | `id uuid PK`; `exception_id uuid FK → doctor_schedule_exceptions.id` |
| doctor_schedule_exception_breaks | `id uuid PK`; `exception_session_id uuid FK → doctor_schedule_exception_sessions.id` |
| doctor_unavailability | `id uuid PK`; `doctor_id uuid FK → doctors.id`; `doctor_clinic_id uuid nullable FK → doctor_clinics.id` |
| doctor_clinic_service_schedules | `id uuid PK`; `doctor_clinic_service_id uuid FK → doctor_clinic_services.id` |

## 4. Appointments and workflows

| Table | ERD-confirmed columns |
|---|---|
| appointments | `id uuid PK`; `patient_id uuid FK → patients.id`; `doctor_clinic_service_id uuid FK → doctor_clinic_services.id` |
| appointment_history | `id uuid PK`; `appointment_id uuid FK → appointments.id`; `actor_profile_id uuid nullable FK → profiles.id` |
| appointment_cancellations | `id uuid PK`; `appointment_id uuid FK → appointments.id`; `cancelled_by_profile_id uuid nullable FK → profiles.id` |
| slot_reservations | `id uuid PK`; `appointment_id uuid FK → appointments.id` (required and unique in the Week 01 physical design) |
| clinic_booking_policies | `id uuid PK`; `clinic_id uuid FK → clinics.id` |
| notifications | `id uuid PK`; `recipient_profile_id uuid FK → profiles.id`; `appointment_id uuid nullable FK → appointments.id` |
| notification_logs | `id uuid PK`; `notification_id uuid FK → notifications.id` |
| clinic_reminder_settings | `id uuid PK`; `clinic_id uuid FK → clinics.id` |
| clinic_reminder_intervals | `id uuid PK`; `reminder_settings_id uuid FK → clinic_reminder_settings.id` |
| appointment_waitlist | `id uuid PK`; `patient_id uuid FK → patients.id`; `doctor_clinic_service_id uuid FK → doctor_clinic_services.id` |
| waitlist_offers | `id uuid PK`; `waitlist_entry_id uuid FK → appointment_waitlist.id` |
| doctor_reviews | `id uuid PK`; `appointment_id uuid FK → appointments.id`; `doctor_id uuid FK → doctors.id` |
| clinic_reviews | `id uuid PK`; `appointment_id uuid FK → appointments.id`; `clinic_id uuid FK → clinics.id` |
| audit_logs | `id uuid PK`; `actor_profile_id uuid nullable FK → profiles.id`; `organization_id uuid nullable FK → organizations.id`; `clinic_id uuid nullable FK → clinics.id` |

### 4.1 Technical-support entities added after the original 44-table inventory

| Table | ERD-confirmed columns |
|---|---|
| doctor_booking_claims | `id uuid PK`; `doctor_id uuid FK → doctors.id`; `clinic_id uuid FK → clinics.id`; `appointment_id uuid FK → appointments.id` (required and unique in the Week 01 physical design) |
| idempotency_requests | `id uuid PK`; `patient_id uuid FK → patients.id` |

These two tables are implementation-support additions, not new user-facing features. `doctor_booking_claims` provides a single doctor-wide buffered-overlap namespace across clinics and always belongs to one appointment. A pending doctor-approval appointment has one separate one-to-one slot_reservations row; instant-confirmed appointments have no reservation row. Patient/service ownership is derived from the appointment. `idempotency_requests` protects retries for instant bookings and other supported mutations. The optional waitlist_offer_id, patient_id and service_id reservation relationships are removed from the Week 01 ERD because waitlists are deferred. See [15 — Technical Decisions and RLS Security Design](15-technical-decisions-and-rls-security-design.md).

## 5. Relationships and constraints that must be carried into DDL

The following are design proposals or business-integrity requirements documented in the physical reviews. They are not all directly encoded by a simple FK.

### Uniqueness candidates
- `roles.name` unique after the role catalogue is finalized.
- `user_roles(profile_id, role_id)` unique.
- `doctors.profile_id` unique.
- `patients.profile_id` is NOT NULL and UNIQUE: exactly one patient row per authenticated profile (approved Decision 16).
- `organization_admins(profile_id, organization_id)` unique.
- `clinic_admins(profile_id, clinic_id)` unique.
- `clinic_specializations(clinic_id, specialization_id)` unique.
- `doctor_specializations(doctor_id, specialization_id)` unique.
- `doctor_clinics(doctor_id, clinic_id)` unique only if historical/multiple engagements are not required.
- `clinic_booking_policies(clinic_id)` unique.
- `clinic_reminder_settings(clinic_id)` unique.
- `doctor_reviews(appointment_id)` unique.
- `clinic_reviews(appointment_id)` unique.
- `doctor_clinic_services(doctor_clinic_id, specialization_id)` only if one offering per specialization per affiliation is the adopted rule.

### Cross-reference integrity
- A doctor document and its verification request must identify the same doctor.
- A doctor_unavailability.doctor_clinic_id, when present, must belong to doctor_unavailability.doctor_id.
- A service's specialization must be permitted by the relevant clinic/doctor catalogues if those catalogues are authoritative.
- Review doctor/clinic must match the appointment's service affiliation.
- A waitlist offer and its reservation must match patient, service and offered slot.
- If both audit organization_id and clinic_id are present, the clinic must belong to that organization.
- Schedule breaks must be contained by their parent session; exception breaks must be contained by their exception session.

Use composite foreign keys, checks, triggers, or trusted transactional functions where appropriate. Independent foreign keys do not enforce same-owner consistency.

## 6. Still required for a complete physical schema

The approved ERDs do not define the business columns required to run the application. Before executable migrations, the canonical design still needs:

1. All non-key columns for clinic/org profiles, registration requests, contacts, facilities and specializations.
2. Doctor-clinic engagement and service catalogue fields, including fee, duration and consultation mode if those are product requirements.
3. Verification request states, reviewer fields, document metadata and storage-key semantics.
4. Recurrence, local-time, timezone, effective-date and exception precedence fields for scheduling.
5. Appointment date/time, duration, booking reference, lifecycle state and rescheduling/cancellation data.
6. Reservation slot boundaries, expiry and state; replay metadata is stored only in idempotency_requests.
7. Booking policy values and the exact slot-generation/overlap rules.
8. Waitlist preferences, priority, expiry and offer state.
9. Notification content/template, channels, recipient preferences, provider attempt details and deduplication.
10. Reminder interval values/units, timezone and quiet-hour behavior.
11. Review rating/text/moderation attributes.
12. Audit event/action/entity/time metadata and retention classification.
13. Exact FK delete actions, UUID defaults, timestamp conventions, check constraints, enum catalogues and indexes.
14. Complete RLS policies and the privileged server-side functions required for cross-row/transactional integrity.

## 7. Implementation guardrails

- Do not use guessed columns to make a migration appear complete.
- Do not make clinic organization_id unique; the tenant model allows multiple clinics per organization.
- Do not duplicate auth passwords or secrets in profiles.
- Keep doctor verification files private in Supabase Storage.
- Treat tenant authorization as an RLS and trusted-server concern, not merely an FK concern.
- Appointment slot claims, cancellation and waitlist offer acceptance must be concurrency-safe database transactions.
- Keep history and audit records append-oriented.
- Never expose Supabase service-role credentials to the browser.

## 8. Approved business attributes and workflow reconciliation

The ERD-confirmed PK/FK inventory above remains unchanged except for the approved appointment self-reference shown in the updated appointment ERD. The assignment-critical non-key attributes and business semantics are specified in [12 — Approved Business Schema and Workflow Specification](12-approved-business-schema-and-workflow-specification.md). This includes:

- Clinic booking policy: confirmation mode, 120-minute default patient cancellation cutoff, 30-minute pending hold, policy version and update audit metadata.
- Appointments: unique booking reference, start/end instants, clinic timezone snapshot, constrained lifecycle status, confirmation-mode/policy snapshot, pending expiry, linked reschedule reference and lifecycle timestamps.
- Appointment history/cancellations: transition, actor, reason, source and timestamp metadata; append-only and transactionally consistent.
- Slot reservations: exact slot range, expiry, state, patient-scoped idempotency and atomic linkage to booking operations.
- Scheduling: clinic IANA timezone, weekly recurrence, effective dates, exception precedence, duration/interval/buffer and service-specific narrowing semantics.
- Doctor profiles: basic clinic-admin verification only for Week 01; credential-document workflows deferred.

These are approved business requirements and proposed physical attributes, not ERD-confirmed facts. Exact PostgreSQL types, nullability, defaults and constraints remain technical design work. Do not silently treat this specification as executable DDL.

## 9. Completion status

This file consolidates every key/FK column visible in the three ERDs into one canonical inventory. The original conceptual model contains 44 tables; two approved technical-support entities are now added to the appointment ERD, bringing the current documented model to 46 tables. It is complete **at the ERD-confirmed column level**, not a full physical DDL specification. Business decisions are now approved and reconciled in document 12; exact types, nullability, constraints, indexes, FK actions, RLS and function implementation still require engineering review before executable DDL.
