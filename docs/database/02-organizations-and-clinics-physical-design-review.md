# Physical Database Design Review — 02: Organizations and Clinics

Status: **Review specification — not SQL**
Scope: `organizations`, `organization_admins`, `clinics`, `clinic_admins`, `organization_registration_requests`, `clinic_registration_requests`, `clinic_contacts`, `clinic_facilities`

This review translates the approved relationship diagram into a minimal physical-design proposal. The diagram establishes entity identifiers and relationships, but does not supply the complete business attributes for these tables. Unspecified attributes are therefore marked as deferred.

## 1. Shared conventions

- PostgreSQL on Supabase.
- UUID primary keys for application-owned records.
- UTC timestamps using `timestamptz`.
- Tenant boundaries must be enforced with database constraints, trusted server-side authorization, and RLS.
- Organization and clinic ownership must not be inferred from client-supplied identifiers alone.

## 2. Table specifications

### organizations

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD identifier; default proposed |

**Deferred:** legal/display name, registration number, organization type, address, contact details, lifecycle status, timestamps, and soft-delete policy. No uniqueness rule can be safely specified until the actual registration identifier requirements are known.

### organization_admins

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| profile_id | uuid | No | FK → `profiles.id` | ERD relationship |
| organization_id | uuid | No | FK → `organizations.id` | ERD relationship |

**Proposed integrity**
- UNIQUE (`profile_id`, `organization_id`) to prevent duplicate assignment.
- Index `organization_id` for listing administrators by organization.
- Suggested FK deletion behavior: profile RESTRICT or soft-deactivate membership; organization CASCADE only if organization deletion is legally and operationally permitted. Final behavior is unresolved.

### clinics

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| organization_id | uuid | Yes | FK → `organizations.id` | ERD shows optional organization parent |

**Approved structural implication**
- A clinic may exist without an organization parent.
- A clinic may belong to an organization.
- Multiple clinics may belong to one organization.

**Proposed integrity**
- Index `organization_id`.
- Do not add a UNIQUE constraint to `organization_id`; the relationship is one-to-many.
- FK delete behavior must preserve clinic records and their appointment history; RESTRICT is the conservative proposal.

**Deferred:** clinic name, code, address, contact details, timezone, operating status, and onboarding state.

### clinic_admins

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| profile_id | uuid | No | FK → `profiles.id` | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |

**Proposed integrity**
- UNIQUE (`profile_id`, `clinic_id`).
- Index `clinic_id`.
- A clinic administrator's authority must be scoped to the referenced clinic and must not automatically grant organization-wide privileges.

### organization_registration_requests

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| requested_by_profile_id | uuid | No | FK → `profiles.id` | ERD relationship |
| reviewed_by_profile_id | uuid | Yes | FK → `profiles.id` | ERD shows optional reviewer |

**Deferred:** submitted organization details, status values, review decision, reviewer notes, submitted/reviewed timestamps, and duplicate-pending-request policy.

**Integrity proposal**
- Index `requested_by_profile_id`.
- Index `reviewed_by_profile_id` where non-null.
- Reviewer must be authorized by a trusted workflow; do not accept reviewer identity from an untrusted client.

### clinic_registration_requests

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| organization_id | uuid | No | FK → `organizations.id` | ERD relationship |
| requested_by_profile_id | uuid | No | FK → `profiles.id` | ERD relationship |
| reviewed_by_profile_id | uuid | Yes | FK → `profiles.id` | ERD shows optional reviewer |

**Integrity proposal**
- Index `organization_id`.
- Index `requested_by_profile_id`.
- Partial index `reviewed_by_profile_id` where non-null.
- The requester must be authorized to submit a clinic request for the referenced organization.
- Reviewer authorization must be validated server-side.

**Deferred:** submitted clinic details, request status, decision fields, timestamps, and request deduplication rules.

### clinic_contacts

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD relationship |

**Integrity proposal**
- Index `clinic_id`.
- Multiple contacts per clinic are supported by the ERD.
- Contact type, value, display order, primary-contact flag, and verification state are deferred because the source does not define them.

### clinic_facilities

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD relationship |

**Integrity proposal**
- Index `clinic_id`.
- Multiple facility records per clinic are supported.
- Facility name/type, description, availability, and structured catalogue design are deferred.

## 3. Tenant-integrity and authorization review

| Risk | Required control |
|---|---|
| Clinic administrator accesses another clinic | RLS policy checks membership for the exact clinic |
| Organization administrator accesses unrelated organization | RLS policy checks membership for the exact organization |
| Clinic registration submitted for an unrelated organization | Trusted server-side authorization verifies requester membership/authority |
| User forges reviewer identity | Reviewer identity assigned by trusted workflow, not client payload |
| Clinic without organization incorrectly rejected | Keep `clinics.organization_id` nullable |
| Duplicate administrator membership | Composite unique constraint on profile and tenant IDs |

RLS policies must be designed alongside the complete membership model. A foreign key alone does not prove that a profile is authorized to act for a tenant.

## 4. Delete and retention policy

The conservative proposal is to avoid cascading deletion from organizations or clinics into operational history. Clinic and organization deactivation should be preferred over hard deletion once appointments, audit records, or registration decisions exist.

Final FK actions remain unresolved until retention and deletion requirements are confirmed. Do not implement blanket `ON DELETE CASCADE` for tenant roots.

## 5. Unresolved before SQL generation

1. Organization and clinic required attributes, formats, and uniqueness rules.
2. Registration-request payloads, statuses, and lifecycle transitions.
3. Contact and facility attribute models.
4. Whether organization and clinic administrators can hold multiple tenant memberships concurrently.
5. Approved tenant-scoped RLS policy matrix.
6. Soft-delete, deactivation, and historical-retention requirements.
7. Exact FK deletion behavior for tenant roots and membership records.

## 6. Review outcome

The approved relationship structure is preserved, including the optional organization parent on clinics and the organization/clinic administrator associations. Proposed constraints are identified as proposals. **No migration SQL is generated by this document.**
