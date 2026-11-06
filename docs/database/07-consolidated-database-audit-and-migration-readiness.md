# MEDISLOT — Consolidated Database Audit and Migration Readiness

Status: **Consolidated audit — migration SQL not yet authorized by specification completeness**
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

## 6. Migration-readiness blockers

The relationship design is sufficiently mapped for implementation planning, but the reviewed documents do not contain a complete approved physical definition for every table. The following must be resolved in the canonical schema specification before executable migrations can be considered safe:

### A. Missing table attributes
Many tables currently have only an id and relationship columns. Required attributes, data types, nullability, defaults, checks, and uniqueness are not fully defined for:
- Organization and clinic profiles and registration requests.
- Contact and facility records.
- Specialization catalogue and service offerings.
- Verification requests and document metadata.
- Clinic and doctor schedules, sessions, exceptions, and breaks.
- Appointment times, status, duration, booking reference, and lifecycle metadata.
- Slot reservation times, expiry, state, and idempotency.
- Waitlist preferences, offer timing and lifecycle.
- Notification content, channels, provider attempts and delivery states.
- Reminder interval units and preferences.
- Review rating/content/moderation.
- Audit event details and retention metadata.

### B. Lifecycle catalogues
The following state machines and transition rules need canonical definitions:
- Organization and clinic registration requests.
- Doctor verification requests.
- Clinic/doctor schedule exceptions and approvals.
- Appointment lifecycle and cancellation/rescheduling.
- Slot reservation and waitlist offer lifecycle.
- Notification delivery lifecycle.
- Review moderation.

### C. Scheduling semantics
- Recurrence representation and effective date ranges.
- Clinic timezone source and local-time/DST handling.
- Exception precedence.
- Overnight session behavior.
- Service schedule replace/narrow/supplement semantics.
- Slot duration, interval, buffers, and overlap definition.

### D. Security and retention
- Complete role and tenant-scope matrix.
- RLS policies for all 44 tables.
- Trusted function/service boundaries and service-role key handling.
- Private Supabase Storage bucket and object authorization for doctor documents.
- FK delete actions, deactivation, archival, anonymization and retention.
- Audit log access and tamper-resistance.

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

**Physical specification:** incomplete; many required attributes and lifecycle rules are still deferred.

**Migration readiness:** not yet safe for full SQL generation. Generating migrations now would require inventing business columns and lifecycle semantics that are not established in these reviewed artifacts.

**Recommended next artifact:** one canonical, column-level schema specification covering all 44 tables, explicitly separating confirmed requirements from implementation defaults and unresolved items.

No SQL was generated and no Supabase database was modified during this audit.
