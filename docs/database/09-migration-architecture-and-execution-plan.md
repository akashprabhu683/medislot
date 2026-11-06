# MEDISLOT — Migration Architecture and Execution Plan

Status: Implementation plan; no SQL in this document.
Target: Supabase PostgreSQL with Supabase Auth and private Storage.
Schema source: `docs/database/08-canonical-schema-column-inventory.md`.

## 1. Migration principles

1. Migrations are the authoritative, version-controlled database history.
2. Each migration must be deterministic, repeatable in a fresh Supabase project, and safe to apply in sequence.
3. Do not edit an already-applied migration. Add a forward corrective migration.
4. Avoid destructive table/column changes without a data migration, rollback strategy, and explicit review.
5. Keep schema DDL, RLS policies, functions/triggers, and Storage policies in logically separated migration files where practical.
6. Do not place service-role keys or database credentials in migrations, source control, client code, or logs.
7. Apply to a disposable/staging Supabase project first; do not use production as the first test target.

## 2. Proposed migration layout

```text
supabase/
  config.toml
  migrations/
    0001_extensions_and_shared_types.sql
    0002_identity_and_roles.sql
    0003_organizations_and_clinics.sql
    0004_specializations_and_doctor_affiliations.sql
    0005_doctor_verification_and_storage.sql
    0006_clinic_operating_hours.sql
    0007_doctor_schedules_and_exceptions.sql
    0008_appointments_and_booking_policies.sql
    0009_slot_reservations_and_booking_functions.sql
    0010_waitlist_and_offers.sql
    0011_notifications_and_reminders.sql
    0012_reviews_and_audit_logs.sql
    0013_indexes_and_integrity_constraints.sql
    0014_rls_policies.sql
    0015_privileged_functions_and_triggers.sql
    0016_storage_policies.sql
  tests/
    database/
```

This is an ordering proposal, not a statement that these files or all required table attributes already exist. Migration filenames may be consolidated or split after the canonical column specification is complete.

## 3. Dependency order

### Foundation
- Required extensions and shared enum/domain types.
- Auth-linked profiles and role catalogue/assignments.
- Organization and clinic roots.
- Tenant administrator assignments and registration requests.

### Doctor and clinic catalogue
- Specializations.
- Clinic/doctor specialization associations.
- Doctor-clinic affiliations and service offerings.
- Doctor verification requests and documents.
- Private Storage bucket and object access policies after metadata semantics are finalized.

### Availability
- Clinic operating sessions and dated exceptions.
- Doctor recurring schedules and breaks.
- Doctor schedule exceptions and exception breaks.
- Doctor unavailability.
- Service-specific schedule overrides.

### Booking
- Clinic booking policy.
- Appointment records and history.
- Cancellation records.
- Slot reservations.
- Transactional booking/claim functions and concurrency protection.

### Workflow
- Waitlist entries and offers.
- Notifications and delivery attempt logs.
- Clinic reminder settings and intervals.
- Doctor and clinic reviews.
- Audit logs.

### Security and final integrity
- Composite ownership constraints and remaining indexes.
- RLS policies for all tables.
- Narrowly scoped privileged functions.
- Storage policies.
- Grants/revokes and security-definer hardening.

## 4. RLS policy design matrix

Every table must have an explicit policy decision. “Enable RLS” without policies is not a complete implementation. The final matrix must identify SELECT, INSERT, UPDATE and DELETE separately.

| Data group | Patient | Doctor | Clinic admin | Organization admin | Platform reviewer | Server worker |
|---|---|---|---|---|---|---|
| profiles | own profile | own profile | limited authorized view | limited authorized view | policy-defined | minimum required |
| patients | own record | only if care relationship permits | clinic-scoped operational access | only through authorized clinics | policy-defined | booking/notification scope |
| doctors | public approved fields; own private fields | own record | affiliated-clinic scope | clinics in organization | verification scope | scheduling scope |
| roles/assignments | no self-grant | no self-grant | clinic-scoped assignment only if permitted | organization-scoped assignment only if permitted | privileged | no unrestricted browser use |
| organizations/clinics | public/booking fields | affiliated clinic fields | own clinic | clinics in assigned organization | registration review | operational scope |
| doctor documents/verification | no access | own documents/status | only if explicitly authorized | only if explicitly authorized | verification scope | narrow document-processing scope |
| schedules/services | bookable availability | own schedules | authorized clinic | authorized organization clinics | administrative | availability/booking |
| appointments/reservations | own appointments | assigned service appointments | authorized clinic | authorized organization clinics | policy-defined | transactional booking |
| waitlist | own entries/offers | only operationally necessary | authorized clinic | authorized organization clinics | policy-defined | offer generation |
| notifications | own recipient records | own recipient records | only authorized clinic notifications | only authorized scope | policy-defined | dispatch |
| reviews | own submitted reviews | own received reviews | clinic reviews for own clinic | authorized organization scope | moderation scope | aggregation only if needed |
| audit logs | no access | no access | narrowly scoped events | organization scope | privileged audit access | append-only writer |

This matrix is a design baseline, not a set of ready-to-apply policies. Final policies must be written against actual columns, role names, and authorization helper functions.

## 5. Security-definer function requirements

Any SECURITY DEFINER function must:
- Set a fixed safe search_path.
- Be owned by a dedicated non-login role where supported.
- Revoke EXECUTE from PUBLIC by default.
- Grant EXECUTE only to intended roles.
- Validate the caller using trusted auth context.
- Re-check tenant scope and row ownership inside the function.
- Avoid dynamic SQL unless identifiers/values are safely parameterized.
- Emit auditable outcomes for sensitive operations.

Candidate transactional operations:
- Claim/confirm a slot reservation.
- Create appointment from a reservation.
- Cancel/reschedule an appointment with state and history updates.
- Accept a waitlist offer and consume its reservation atomically.
- Record a verification decision and audit event.
- Create notification/outbox records alongside business state changes.

Do not implement these functions until the exact lifecycle and state transitions are specified.

## 6. Booking concurrency strategy

The final implementation must choose a database-enforced slot model. An application-level “check availability then insert” is insufficient.

Evaluate and document:
- A canonical slot key or normalized time range.
- A PostgreSQL exclusion constraint for overlapping active time ranges where appropriate, or a locked slot/claim row model.
- Reservation expiry and cleanup behavior.
- Idempotency key scope and uniqueness.
- Transaction isolation/locking behavior.
- Atomic reservation-to-appointment transition.
- Treatment of cancelled, expired, and rescheduled appointments.
- Consistent clinic-local timezone conversion to stored instants.

The final mechanism must be covered by concurrent integration tests that attempt to claim the same slot simultaneously.

## 7. Supabase Auth and Storage boundaries

- `profiles.id` must map to `auth.users.id`; profile creation should be performed by a trusted trigger or server-side flow with defined failure handling.
- Never expose the service-role key through any `VITE_*` variable or browser bundle.
- Browser clients use the publishable/anon key with RLS.
- Private doctor verification files must use a private bucket and policies that check doctor ownership or reviewer authority.
- Prefer storing object keys over public URLs.
- Validate file type, size, ownership and upload authorization server-side; do not trust filename extensions alone.
- Signed URLs must be short-lived and issued only after authorization.
- Storage deletion/retention must follow the verification and legal retention policy.

## 8. Required migration test gates

Before applying a migration set to any shared environment:

1. Apply all migrations to an empty disposable Supabase database.
2. Re-apply using the documented reset workflow to prove deterministic setup.
3. Verify every expected table, column, constraint, index, function, trigger, policy and bucket.
4. Run negative RLS tests for cross-patient, cross-doctor, cross-clinic and cross-organization access.
5. Verify no user can grant themselves privileged roles.
6. Test document storage with unauthenticated, unrelated doctor, clinic admin and authorized reviewer identities.
7. Run booking concurrency tests for simultaneous claims.
8. Test rollback/forward-fix procedures on a disposable copy.
9. Run application integration tests against the migrated database.
10. Record migration version and test evidence in CI artifacts.

## 9. Current blocker

The ERDs confirm the 44-table relationship inventory and the key/FK columns, but many application-critical attributes and lifecycle rules are still not specified in the committed physical reviews. In particular, appointment timestamps/status, schedule recurrence, slot boundaries/expiry, and state transitions are required to implement useful booking functions and database constraints.

Therefore, this plan intentionally does not generate placeholder DDL or unsafe RLS policies. The next executable artifact must be based on a completed, authoritative column-level specification for those fields. This is a specification dependency, not a request for repeated approval.
