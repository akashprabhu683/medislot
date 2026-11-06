# Physical Database Design Review — 03: Specializations, Doctor Affiliations and Verification

Status: **Review specification — not SQL**
Scope: `specializations`, `clinic_specializations`, `doctor_specializations`, `doctor_clinics`, `doctor_clinic_services`, `doctor_documents`, `doctor_verification_requests`

This review records the physical-design implications supported by the approved relationship diagram. The diagram identifies UUID keys and foreign-key relationships, but does not specify all business attributes. Unspecified fields and lifecycle rules remain deferred.

## 1. Table specifications

### specializations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD identifier |

**Deferred:** canonical specialization name/key, description, active status, display ordering, and uniqueness/case-normalization rules.

### clinic_specializations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |
| specialization_id | uuid | No | FK → `specializations.id` | ERD |

**Proposed integrity**
- UNIQUE (`clinic_id`, `specialization_id`) to prevent duplicate clinic catalogue entries.
- Index `specialization_id` for reverse lookup.
- Clinic and specialization delete behavior must preserve historical appointment/service references; RESTRICT is the conservative proposal.

### doctor_specializations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_id | uuid | No | FK → `doctors.id` | ERD |
| specialization_id | uuid | No | FK → `specializations.id` | ERD |

**Proposed integrity**
- UNIQUE (`doctor_id`, `specialization_id`).
- Index `specialization_id`.
- This is a doctor-level qualification/classification association. It does not by itself establish that the doctor offers that specialization at a particular clinic.

### doctor_clinics

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_id | uuid | No | FK → `doctors.id` | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |

**Proposed integrity**
- UNIQUE (`doctor_id`, `clinic_id`) unless the business rules explicitly permit multiple distinct engagements for the same doctor-clinic pair.
- Index `clinic_id` for clinic roster queries.
- This association is the tenant-scoped affiliation boundary for doctor services and schedules.
- Do not infer clinic authorization solely from a doctor-level specialization.

**Deferred:** affiliation status, start/end dates, consultation mode, employment/contract type, approval state, and whether multiple engagements per pair are permitted.

### doctor_clinic_services

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_clinic_id | uuid | No | FK → `doctor_clinics.id` | ERD |
| specialization_id | uuid | No | FK → `specializations.id` | ERD |

**Proposed integrity**
- UNIQUE (`doctor_clinic_id`, `specialization_id`) to prevent duplicate service-specialization associations within one affiliation.
- Index `specialization_id`.
- A service belongs to one doctor-clinic affiliation, so its clinic context is derived through `doctor_clinic_id`.
- If the clinic maintains an approved specialization catalogue, validate that the selected specialization is listed for that clinic. This cross-table rule needs a trusted trigger/function or server-side transaction; a simple FK cannot enforce it.

**Deferred:** service-specific display name, description, fee, duration, booking buffer, consultation mode, and service activation state. Do not assume these fields without the approved schema specification.

### doctor_verification_requests

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_id | uuid | No | FK → `doctors.id` | ERD |

**Deferred:** request status, submitted/reviewed timestamps, reviewer identity, decision notes, verification category, resubmission policy, and whether multiple requests can exist per doctor.

**Integrity considerations**
- Index `doctor_id`.
- Do not add UNIQUE(`doctor_id`) until the rules establish whether a doctor can submit more than one verification request over time.
- Verification status must be changed through a trusted review workflow.

### doctor_documents

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_id | uuid | No | FK → `doctors.id` | ERD |
| verification_request_id | uuid | Yes | FK → `doctor_verification_requests.id` | ERD shows optional request association |

**Proposed integrity**
- Index `doctor_id`.
- Partial index `verification_request_id` where non-null.
- The optional request association permits a doctor document to exist outside a specific verification request, as shown by the relationship diagram.
- Enforce that a linked verification request belongs to the same doctor. A plain FK does not guarantee this cross-table ownership rule; use a composite key/FK design or a trusted trigger after the intended physical model is confirmed.

**Deferred:** storage object key/path, document type, original filename, MIME type, file size, checksum, upload time, expiry date, review state, and retention policy. Do not store private document bytes directly in ordinary relational rows unless explicitly required. Supabase Storage access must be governed by tenant/owner-aware policies.

## 2. Relationship and integrity matrix

| Relationship | Cardinality from ERD | Integrity requirement |
|---|---|---|
| Clinic ↔ specialization | Many-to-many through `clinic_specializations` | Unique clinic/specialization pair |
| Doctor ↔ specialization | Many-to-many through `doctor_specializations` | Unique doctor/specialization pair |
| Doctor ↔ clinic | Many-to-many through `doctor_clinics` | Unique pair unless multiple engagements are explicitly allowed |
| Doctor-clinic affiliation → services | One-to-many | Service must reference one affiliation |
| Specialization → doctor-clinic services | One-to-many | Service specialization must reference catalogue |
| Doctor → verification requests | One-to-many | Preserve request history unless lifecycle rules say otherwise |
| Doctor → documents | One-to-many | Documents owned by one doctor |
| Verification request → documents | Optional one-to-many association | If linked, request must belong to same doctor |

## 3. Security and tenant isolation

- A clinic administrator may manage only affiliations and services for clinics within their authorized scope.
- A doctor may manage their own profile-level specialization claims and documents, subject to verification workflow.
- A doctor must not be able to self-approve verification or alter reviewer decisions.
- Private verification files should use non-public storage buckets and short-lived signed access where appropriate.
- Validate file size, allowed MIME types, extension/content consistency, and upload ownership in a trusted server-side workflow.
- RLS policies must cover both relational rows and Storage objects. A UUID path alone is not authorization.
- Cross-table ownership checks (document ↔ doctor ↔ verification request; service ↔ affiliation ↔ clinic) require more than independent foreign keys.

## 4. Delete and retention policy

- Prefer deactivation/archival over hard deletion for doctors, clinics, specializations used by services, verification requests, or documents.
- Avoid cascading deletion from doctor or clinic roots into appointment-relevant service records.
- Final FK actions and retention periods remain unresolved until the approved lifecycle requirements are available.

## 5. Unresolved before SQL generation

1. Canonical specialization attributes and uniqueness rules.
2. Doctor-clinic affiliation lifecycle and whether duplicate engagements are permitted.
3. Complete doctor-clinic service attributes and booking semantics.
4. Verification request status model, review authority, resubmission, and history retention.
5. Document metadata, storage bucket strategy, access policy, expiry and retention.
6. Exact cross-table ownership enforcement design.
7. Final RLS policy matrix and FK delete behavior.

## 6. Review outcome

The relationship structure in the approved ERD is preserved. Proposed uniqueness and indexing rules are explicitly labeled as proposals. No unspecified service, verification, or document attributes are presented as approved facts. **No migration SQL is generated by this document.**
