# MEDISLOT — Technical Decisions and Database Security Design

Status: **Proposed implementation baseline; review required before DDL**
Target: Supabase PostgreSQL + Express API
Authority: documents 11–14 and the approved Week 01 assignment scope.
Boundary: documentation only. No SQL, migrations, or Supabase changes are included.

## 1. Decisions adopted as engineering defaults

These choices resolve technical questions from document 14 without reopening approved business policy.

| Topic | Recommended baseline | Reason |
|---|---|---|
| Idempotency | Dedicated `idempotency_requests` table, separate from slot reservations | Both instant and approval bookings need replay protection; a reservation row alone cannot represent every operation. |
| Cross-clinic overlap | Dedicated doctor-wide `doctor_booking_claims` table with canonical transaction-scoped advisory lock and deterministic overlap query | A single conflict namespace across clinics and services; all claim writers serialize through the database command boundary. |
| Buffer handling | Expand claim range by service buffer-before and buffer-after before inserting the claim | Prevents appointments from touching another appointment's required preparation/cleanup buffer. |
| Schedule changes | Existing appointments retain their stored UTC instants and clinic timezone snapshot; schedule edits affect only future availability calculations and new bookings | Avoids silently moving or invalidating existing patient bookings. |
| Booking policy changes | Continue the approved policy-version snapshot; policy changes apply only to new bookings | Preserves the approved business decision and reproducible history. |
| Retention | Soft-deactivate users, clinics, doctors and services; retain appointment/history/audit lineage; define anonymization only after a retention/legal review | Avoids destructive cascades and protects operational traceability. |
| Service identity | Appointment references a specific doctor-clinic service, which resolves to doctor and clinic through its affiliation | Keeps booking scope relational and tenant-consistent. |
| Role source | Seeded `roles` plus trusted `user_roles` assignments; authorization is checked against verified identity and active clinic assignments | Prevents self-granting roles through client-editable metadata. |
| Server access | User-scoped Supabase client for patient/doctor/admin operations; service-role key only for narrowly defined provisioning or maintenance tasks | Avoids silently bypassing RLS for normal user requests. |

These are implementation recommendations. They do not alter the approved booking modes, approval authority, cancellation rules, no-show authority, scheduling precedence or rescheduling semantics.

## 2. Database-level doctor-wide overlap protection

### 2.1 Why the current appointment table is insufficient by itself

An appointment stores the requested appointment interval. The overlap rule must also cover service buffers and must apply to the same doctor even when two bookings belong to different clinics or services. A query that checks availability and then inserts an appointment is race-prone.

### 2.2 Recommended claim model

Add one implementation table, `doctor_booking_claims`, as a database integrity projection:

- `id uuid PK`
- `doctor_id uuid NN FK doctors`
- `clinic_id uuid NN FK clinics`
- `appointment_id uuid NN UQ FK appointments`
- `claim_start_at timestamptz NN`
- `claim_end_at timestamptz NN`
- `claim_status text NN` — active, released, consumed, expired
- `created_at timestamptz NN`
- `released_at timestamptz NULL`

A claim is created for every appointment and always belongs to that appointment, whether it is pending or confirmed. The claim interval is calculated as:

- start = appointment start − buffer_before
- end = appointment end + buffer_after

Only rows with claim_status = active participate in overlap checks. Every trusted command obtains the same doctor-scoped transaction advisory lock before expiring stale pending claims and checking the half-open buffered range against active claims. The appointment_id is required and unique, so a claim never switches between appointment and reservation ownership. A pending doctor-approval appointment has one separate slot_reservations row; instant-confirmed appointments have no reservation row. The advisory-lock protocol is the primary integrity mechanism for Week 01; a GiST exclusion constraint is deferred until extension/operator-class behavior is validated on the target Supabase version. Do not use expires_at > now() in an index predicate: time-dependent predicates are not immutable. Expiry is a transactional state transition.

The claim table is not an independently editable user-facing resource. It is inserted, consumed, released and expired only within trusted booking lifecycle transactions.

### 2.3 Transaction rules

- Booking creates appointment, claim, idempotency result and history atomically. Instant mode creates no reservation; doctor-approval mode creates one slot_reservations row linked one-to-one to the pending appointment.
- Approval marks the reservation consumed and confirms the appointment; the appointment's claim remains active throughout.
- Rejection/expiry marks the reservation released/expired and releases the appointment's claim atomically.
- Cancellation releases the claim only after cancellation authorization succeeds.
- Approval-mode rescheduling retains the original confirmed appointment and claim until the replacement is approved; the pending replacement has its own claim and one-to-one reservation. Both claims must coexist only if their buffered intervals do not overlap.
- Instant-mode rescheduling creates the replacement and switches claim state in one transaction.
- Completion/no-show do not release a claim early; the claim represents a scheduled time interval, not the appointment's later administrative status.
- Before inserting a claim, the booking transaction acquires the canonical doctor-scoped transaction lock, expires stale pending appointments and their reservations, releases their claims, then inserts the new claim. The cleanup worker performs the same transition; it is not the correctness mechanism.

**Required tests:** parallel conflicting inserts for one doctor across clinics; buffer-edge conflicts; pending expiry racing with a new booking; approval racing with cancellation; reschedule approval/rejection; transaction rollback after claim insertion.

### 2.4 Important PostgreSQL implementation check

Week 01 uses the doctor-scoped transaction advisory lock plus deterministic overlap query as the selected mechanism. All claim writes must occur inside trusted database command functions. Multi-doctor operations acquire locks in ascending doctor UUID order. A hash collision may serialize unrelated doctors but cannot permit overlapping claims. A GiST exclusion constraint may be added later as a redundant backstop after disposable-database validation. Never use an unprotected availability query.

## 3. Idempotency model

Add an `idempotency_requests` table:

- `id uuid PK`
- `patient_id uuid NN FK patients`
- `operation text NN` — booking, reschedule, cancellation or another explicitly supported mutation
- `idempotency_key text NN`
- `request_hash text NN` — hash of canonical validated request payload
- `resource_type text NN`
- `resource_id uuid NULL`
- `response_status integer NULL`
- `created_at timestamptz NN DEFAULT now()`
- `expires_at timestamptz NN`

Unique key: patient + operation + idempotency_key.

Behavior:
1. First request claims the key within the same transaction as the operation. The idempotency_requests row is independent of slot_reservations and is required for both instant and approval bookings.
2. Same key and same request hash returns the stored original outcome/resource.
3. Same key with a different request hash returns a conflict; it never silently replays a different operation.
4. Concurrent identical requests serialize on the unique key and return one logical result.
5. Store only the minimum response metadata needed for replay; never store auth tokens or unnecessary patient data.
6. Keep records for a documented replay window (recommended 24 hours for the Week 01 demo), then prune through a trusted maintenance process. Do not delete appointment/history records when idempotency records expire.

The API must require an idempotency key for create-booking and reschedule mutations. Other mutation endpoints may adopt the same mechanism where retry ambiguity exists.

## 4. Schedule and policy versioning

- Existing appointments are immutable snapshots of scheduled UTC start/end and clinic IANA timezone.
- Changing recurring clinic or doctor hours does not move existing appointments.
- New availability is calculated from current effective schedules and exceptions.
- A schedule change that would make a future confirmed appointment fall outside current hours must produce an explicit conflict report for the administrator; it must not silently cancel, move or rewrite that appointment.
- If schedule history/version identifiers are needed for audit, add a schedule revision identifier or append-only schedule change event. Do not copy the full schedule into every appointment unless the product later requires historical reconstruction of the exact availability calculation.
- Booking policy version and confirmation mode remain snapshotted on every appointment as already approved.

## 5. Table-by-table RLS policy intent

RLS is required for every table exposed through Supabase APIs. Tables not exposed to browser clients should still have least-privilege grants and server-only access. RLS is not a substitute for API authorization or FK integrity.

| Table group | Anonymous | Patient | Doctor | Clinic administrator |
|---|---|---|---|---|
| profiles | No direct read | Own profile only | Own profile only | No general profile directory; only minimum identity fields needed for assigned clinic workflows |
| roles | No direct write; role labels may be server-resolved | No writes | No writes | No writes |
| user_roles | No access | Own role claims read only if needed | Own role claims read only if needed | No role assignment; trusted provisioning only |
| patients | No access | Own linked patient row | No direct patient directory; only patient identity needed for own appointments | Patients attached to appointments in assigned clinic, minimum necessary fields |
| doctors | Public approved directory fields only | Public approved directory fields | Own doctor row | Doctors affiliated with assigned clinic, minimum necessary fields |
| clinics | Active public discovery fields | Active public discovery fields | Affiliated clinics only | Assigned clinic(s) only |
| clinic_admins | No access | No access | No access | Own assignment read only; assignment writes trusted-only |
| clinic_contacts | Public contact fields only | Public contact fields | Affiliated clinic contact fields | Assigned clinic only |
| specializations and clinic_specializations | Active public catalogue only | Active public catalogue only | Public catalogue and own links | Assigned clinic catalogue and links |
| doctor_specializations | Approved public doctor-specialty links only | Same public links | Own links | Links for assigned-clinic doctors |
| doctor_clinics | Approved active public affiliations only | Same public affiliations | Own affiliations | Assigned clinic affiliations |
| doctor_clinic_services | Active public service fields only | Active public service fields | Own services | Assigned clinic services |
| clinic schedules/exceptions | Public availability projection only; not raw administrative tables | Public availability projection only | Own/affiliated clinic schedule data as needed | Assigned clinic schedule data |
| doctor schedules/breaks/exceptions/unavailability | No raw access | No raw access | Own schedules and unavailability | Assigned clinic schedules only; doctor-wide unavailability should expose only availability impact, not private reason |
| service schedules | Public availability projection only | Public availability projection only | Own service schedules | Assigned clinic service schedules |
| clinic_booking_policies | No direct access | No direct access; effective rules may be returned by API | Read effective policy needed for assigned doctor workflow | Read/update assigned clinic policy through trusted operation |
| appointments | No access | Own appointments | Appointments for own doctor identity and active affiliations | Appointments for assigned clinics |
| appointment_history | No access | Own appointment history | History for own appointments | History for assigned-clinic appointments |
| appointment_cancellations | No access | Own cancellation record | Relevant cancellation records for own appointments | Assigned-clinic cancellation records |
| slot_reservations | No access | Own reservation state only | No direct access | No direct access unless operationally necessary |
| doctor_booking_claims | No access | No access | No direct access | No direct access |
| idempotency_requests | No direct access | No direct access; API uses verified identity | No access | No access |
| audit_logs | No access | No access | No general access | Assigned-clinic audit read only if needed; append is trusted-only |

### 5.1 Mandatory policy conditions

- Derive user identity from `auth.uid()` / verified access token. Never trust a client-supplied profile, patient, doctor, role, clinic or actor ID as authorization proof.
- Patient ownership must be established by a trusted profile-to-patient mapping. A patient must not change their profile_id to claim another patient's record.
- Doctor ownership must be established by the doctor row linked to the authenticated profile. Clinic access is then limited to active affiliations.
- Clinic-admin access must be established by an active clinic_admins row for that clinic. A role label alone is insufficient to authorize a tenant.
- Clinic scoping for appointments must resolve through appointment → service → doctor_clinic → clinic. Do not trust a clinic_id supplied in the appointment request.
- Public discovery must use explicit column grants or safe views so private profile fields and administrative columns are not accidentally exposed.
- Direct client writes to appointment lifecycle fields, claim rows, reservation consumption, idempotency outcomes, history and audit logs are denied.
- Role assignments, clinic-admin assignments and doctor verification approval are trusted administrative operations.
- A doctor cannot approve/reject their own appointment unless the approved workflow explicitly permits the assigned doctor; the actor must still be the assigned doctor for that appointment.
- An administrator's override is limited to clinics assigned to that administrator and must record actor, reason and action in history/audit.
- Avoid policies that query each other recursively. Use carefully designed helper functions or trusted server operations, and test policy evaluation for recursion and privilege escalation.

## 6. Supabase and Express authorization architecture

Recommended default:

1. Browser signs in with Supabase Auth and receives a user access token.
2. Browser calls Express API with the bearer token.
3. Express verifies the token using the supported Supabase auth verification path.
4. For ordinary user-scoped database operations, Express creates/uses a Supabase client carrying that user's JWT so RLS applies.
5. High-privilege operations use narrowly scoped server-only commands with explicit actor and clinic checks, transaction boundaries, and audit writes.
6. Service-role key is never sent to the browser, embedded in Vite variables, written to logs, or used as a blanket shortcut for normal patient/doctor/admin CRUD.
7. Any SECURITY DEFINER function must have a fixed safe search_path, schema-qualified references, minimal execute grants, no unsafe dynamic SQL and internal actor/tenant validation.
8. Do not rely on user-editable JWT metadata for privileged role assignment. Use trusted app metadata or database-backed role assignments maintained by server-side provisioning.

## 7. Cross-tenant integrity and grants

- Composite foreign keys or trusted validation must ensure a service belongs to the appointment's resolved doctor-clinic affiliation.
- doctor_unavailability.doctor_clinic_id, when present, must belong to the same doctor_id.
- doctor_booking_claims.doctor_id and clinic_id must match the appointment's resolved service affiliation; every claim has exactly one appointment owner.
- An audit row's clinic_id must match the entity's actual tenant where the entity is clinic-owned.
- Revoke broad table privileges from anon/authenticated by default. Grant only the columns/operations needed by explicitly supported flows.
- Tables used only by server-side workflows should not be exposed in PostgREST schemas unnecessarily.
- RLS policies must be accompanied by negative tests for every role and every tenant boundary.

## 8. Operational and retention defaults

- Do not hard-delete appointment, appointment history, cancellation, claim lineage or audit records through application features.
- Deactivate clinics/doctors/services to stop future discovery/booking while retaining past appointments.
- Account deletion requires a separate process: remove authentication access, detach/anonymize eligible profile attributes where permitted, preserve non-identifying operational facts and legally required audit records, and ensure appointments remain referentially valid.
- Never invent a fixed legal retention duration. Before production, the project owner must decide retention periods based on applicable law, operational needs and provider terms.
- For this educational demo, use synthetic patient records only and document any seeded test data.

## 9. Patient identity decision — approved

Week 01 requires authenticated patient accounts; guest booking is not supported. Every `patients` row must have a non-null, unique `profile_id` referencing exactly one authenticated profile. Patient creation/linking is performed through trusted registration/bootstrap logic. The API derives patient ownership from the verified Supabase Auth identity and does not accept a client-supplied patient/profile ID as authorization proof. Appointment reads and mutations are scoped to that linked patient. Guest verification, appointment claiming and guest recovery flows are deferred.

This decision is recorded as Decision 16 in document 11 and reflected in documents 13 and 14.

## 10. Review gates

- Gate A: physical table scope, columns, ownership relationships and core numeric/time defaults are finalized in documents 14, 17 and 18.
- Gate B: RLS policy intent and public data boundary are finalized in documents 15–16; base policies/views are implemented in the RLS migration. Full tenant-negative tests remain.
- Gate C: core schema, RLS/public discovery and patient-bootstrap migrations are authored and pass the PostgreSQL 17 CI schema harness. Booking lifecycle commands and their workflow tests remain to be implemented.
- Gate D: validate the complete migration chain on local Supabase/Docker, including booking concurrency and full role/tenant negative tests; complete security toolkit checks 00–27 plus B1–B7 before deployment.
- Gate E: separate explicit approval is required before applying any migration to the user's connected/live Supabase project.

## 11. Explicit non-actions

- SQL migration files now exist in the repository under supabase/migrations/; they have been tested against a disposable PostgreSQL 17 CI database.
- No connected/live Supabase database, policies, functions, storage, data or project settings have been changed.
- No live credentials or patient data have been accessed.
- The CI Auth schema is a minimal synthetic test fixture, not a connection to the user's Supabase project.


## 12. Final engineering baseline

The remaining engineering defaults are finalized in [18 — DDL Implementation Baseline](18-ddl-implementation-baseline.md). In particular, Week 01 selects advisory-lock serialization plus deterministic active-claim overlap checks, rather than requiring a GiST exclusion constraint before the target Supabase extension/operator classes are verified. Idempotency retention is 24 hours. Patient bootstrap derives identity from auth.uid().