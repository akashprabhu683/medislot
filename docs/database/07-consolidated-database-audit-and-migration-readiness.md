# MEDISLOT — Consolidated Database Audit and Migration Readiness

Status: **Business decisions finalized; technical physical design and migration readiness still under review**
Database target: PostgreSQL on Supabase
Tenant model: Multiple clinics; clinics may optionally belong to an organization.

## 1. Audit scope and inventory

Reviewed the three Mermaid ERDs and six physical-design review documents:

- `docs/erd/01-identity-and-clinics.mmd`
- `docs/erd/02-scheduling.mmd`
- `docs/erd/03-appointments-and-workflows.mmd`
- `docs/database/01-identity-physical-design-review.md`
- `docs/database/02-organizations-and-clinics-physical-design-review.md`
- `docs/database/03-doctor-affiliations-and-verification-physical-design-review.md`
- `docs/database/04-clinic-hours-and-doctor-availability-physical-design-review.md`
- `docs/database/05-patient-booking-and-appointment-integrity-review.md`
- `docs/database/06-waitlist-notifications-reviews-and-audit-physical-design-review.md`

The ERDs contain 20, 14, and 20 table declarations respectively, with shared entities across diagrams. The deduplicated inventory is **44 unique tables**.

## 2. Consolidated table inventory

### Identity and tenant foundation
1. profiles
2. roles
3. user_roles
4. patients
5. doctors
6. organizations
7. organization_admins
8. clinics
9. clinic_admins
10. organization_registration_requests
11. clinic_registration_requests
12. clinic_contacts
13. clinic_facilities

### Specializations, affiliations and verification
14. specializations
15. clinic_specializations
16. doctor_specializations
17. doctor_clinics
18. doctor_clinic_services
19. doctor_documents
20. doctor_verification_requests

### Scheduling and availability
21. clinic_operating_sessions
22. clinic_operating_exceptions
23. clinic_operating_exception_sessions
24. doctor_schedules
25. doctor_schedule_breaks
26. doctor_schedule_exceptions
27. doctor_schedule_exception_sessions
28. doctor_schedule_exception_breaks
29. doctor_unavailability
30. doctor_clinic_service_schedules

### Booking and appointment workflows
31. appointments
32. appointment_history
33. appointment_cancellations
34. slot_reservations
35. clinic_booking_policies
36. notifications
37. notification_logs
38. clinic_reminder_settings
39. clinic_reminder_intervals
40. appointment_waitlist
41. waitlist_offers
42. doctor_reviews
43. clinic_reviews
44. audit_logs

## 3. Cross-ERD relationship audit

The following structural rules are consistent across the diagrams and physical reviews:

- A profile is backed by Supabase Auth; application profile identity must use the Auth user UUID.
- A patient may have no profile, supporting provisional/walk-in records. A linked profile is optional and should not be duplicated.
- A doctor requires a profile and is distinct from a patient record.
- A clinic may optionally belong to an organization; an organization may contain multiple clinics. Do not make organization_id unique on clinics.
- Organization-admin and clinic-admin assignments are tenant-specific and must not be treated as interchangeable privileges.
- Doctor specializations are doctor-level associations; clinic specializations are clinic catalogue associations.
- A doctor-clinic service inherits its clinic and doctor context through doctor_clinics. Avoid redundant, independently writable doctor_id or clinic_id fields on the service unless a deliberate denormalized design is introduced with consistency enforcement.
- Clinic and doctor schedules are separate constraints. Service-specific schedules must be applied according to a finalized override/narrowing rule.
- Appointments reference patients and doctor-clinic services. Doctor and clinic identity should be resolved through the service affiliation.
- Appointment history is append-oriented. Appointment state changes and history events must be committed atomically.
- Waitlist offers and slot reservations must be linked with patient/service/slot consistency checks.
- Notifications belong to a recipient profile and may optionally reference an appointment.
- Reviews are linked to appointments and must validate the doctor/clinic against the appointment's service.
- Audit scope must be tenant-consistent when both organization and clinic are supplied.

No direct contradictory FK path was identified in the reviewed ERD declarations. This is a structural review, not a generated-schema comparison against a live database.

## 4. Critical integrity controls to preserve in migrations

### Identity and tenant
- Partial unique index on non-null patients.profile_id.
- Unique doctors.profile_id.
- Unique user_roles(profile_id, role_id).
- Unique organization_admins(profile_id, organization_id).
- Unique clinic_admins(profile_id, clinic_id).
- Keep clinics.organization_id nullable and non-unique.
- Tenant authorization must be enforced through RLS and trusted server-side checks, not merely FK existence.

### Doctor affiliation and verification
- Proposed unique clinic_specializations(clinic_id, specialization_id).
- Proposed unique doctor_specializations(doctor_id, specialization_id).
- Proposed unique doctor_clinics(doctor_id, clinic_id), subject to the business rule for multiple engagements.
- Proposed unique doctor_clinic_services(doctor_clinic_id, specialization_id), subject to the service catalogue rule.
- Enforce that a document's verification request belongs to the same doctor.
- Enforce that a scoped doctor_unavailability.doctor_clinic_id belongs to the same doctor_id.

### Scheduling
- Prevent ambiguous overlapping sessions/exceptions according to the final recurrence model.
- Validate breaks against their parent session.
- Apply clinic hours, doctor schedule, exceptions, breaks, unavailability and service schedules consistently.
- Calculate local schedules using the clinic timezone.
- Revalidate availability in the booking transaction.

### Booking and workflows
- One clinic booking policy per clinic, consistent with ERD cardinality.
- One clinic reminder-settings row per clinic, consistent with ERD cardinality.
- At most one doctor review and one clinic review per appointment, consistent with ERD cardinality.
- Appointment cancellation and appointment state changes must be atomic.
- Slot reservations and appointment creation must be protected from concurrent double booking.
- Waitlist offer acceptance and reservation creation must be atomic and idempotent.
- Notification delivery attempts and audit events must not be silently rewritten by ordinary application roles.

These are design constraints. Some are proposals in the physical reviews and must not be mistaken for previously approved business attributes.

## 5. Cross-table consistency rules requiring explicit enforcement

Independent foreign keys do not guarantee these ownership relationships:

1. doctor_documents.doctor_id must match the doctor_id on its linked doctor_verification_requests row.
2. doctor_unavailability.doctor_id must match the doctor_id on its optional doctor_clinic_id affiliation.
3. doctor_clinic_services.specialization_id should be allowed by the clinic's specialization catalogue, if that catalogue is authoritative.
4. audit_logs.clinic_id must belong to audit_logs.organization_id when both values are present.
5. doctor_reviews.doctor_id and clinic_reviews.clinic_id must match the doctor and clinic reached through the appointment's service.
6. A slot reservation linked to a waitlist offer must match the offer's patient, service and offered slot.
7. A service-specific schedule must reference a valid service and follow the chosen schedule override semantics.

Choose composite foreign keys, database triggers, or trusted transactional functions as appropriate. RLS alone is not a substitute for referential consistency.

## 6. Remaining technical migration-readiness work

The core Week 01 business rules are now approved in documents 11 and 12, and role/tenant authorization intent is documented in document 13. The following engineering details must still be finalized before executable migrations can be considered safe:

### A. Remaining physical attributes
Many of the 44 tables still require exact PostgreSQL types, nullability, defaults, checks and uniqueness. Prioritize the Week 01 core tables: identity/profile, clinics, doctor affiliations/services, clinic and doctor schedules, appointments, history, cancellations, reservations and booking policies. Advanced tables for waitlist, reviews, organization workflows, document verification and reminder preferences are deferred and must not block the core demonstration. Document 12 lists the approved business attributes for core tables; it is not a substitute for final DDL review.

### B. Lifecycle catalogues
The Week 01 appointment and reservation lifecycle, including approval, rejection, expiry, cancellation, rescheduling, completion and no-show, is specified in document 12. State machines for deferred organization registration, credential verification, waitlist, notification delivery and review moderation remain out of Week 01 scope.

### C. Scheduling implementation details
Approved semantics are in document 12. Remaining technical details include exact recurrence column types, DST ambiguity handling, overnight normalization, schedule versioning, buffer range representation and doctor-wide overlap constraint/locking strategy.

### D. Security and retention
Role and tenant authorization intent is documented in document 13. Still required: executable RLS policies for in-scope tables, hardened trusted function boundaries, FK delete actions, deactivation/anonymization/retention rules and audit-log access controls. Doctor document storage is deferred from Week 01; do not build public document access.

## 7. Required implementation order

1. Freeze the canonical column-level schema specification for all 44 tables.
2. Define enums/check constraints and lifecycle transitions.
3. Define all FK actions, composite ownership constraints, indexes and uniqueness rules.
4. Design and review RLS policies and privileged database functions.
5. Generate ordered, reversible SQL migrations.
6. Apply migrations to a non-production Supabase environment.
7. Verify constraints, RLS, tenant isolation, and concurrent booking behavior with automated tests.
8. Run the mandatory pre-launch security toolkit against the implemented stack before deployment.

## 8. Audit verdict

**Relationship design:** mapped across 44 unique tables.

**Cross-ERD consistency:** no direct contradictory relationship declaration found in the reviewed diagrams.

**Business specification:** Week 01 decisions and core workflow semantics are approved and reconciled in documents 11–13.

**Physical specification:** still requires exact PostgreSQL types, nullability, defaults, constraints, indexes, FK actions, RLS and function implementation details.

**Migration readiness:** not yet safe for SQL generation. This is now a technical review gate, not an unresolved business-policy gate.

**Next artifact:** finalize the physical column/constraint specification for the Week 01 core tables, then obtain explicit authorization for a separate migration implementation phase.

No SQL was generated and no Supabase database was modified during this audit.
