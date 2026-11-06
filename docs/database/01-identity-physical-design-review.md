# Physical Database Design Review — 01: Identity and Core Roles

Status: **Review specification — not SQL**
Scope: `profiles`, `roles`, `user_roles`, `patients`, `doctors`

This document converts the approved relationship rules into a physical-design proposal. The source ERD is relationship-level, so attributes not explicitly established there are marked as proposed or deferred rather than represented as already approved facts.

## 1. Shared conventions

- Database: PostgreSQL on Supabase.
- Primary identifiers: UUID.
- UUID generation: `gen_random_uuid()` for application-owned entities.
- Timestamps: use `timestamptz` and store in UTC.
- Profile identity is owned by Supabase Auth; `profiles.id` must equal `auth.users.id`.
- Do not duplicate authentication credentials or password data in application tables.
- All tenant-scoped access must be enforced through RLS in addition to application authorization.

## 2. Table specifications

### profiles

| Column | Type | Null | Default / rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; FK to `auth.users(id)`; delete cascade | Required by approved rules |

**Relationship and behavior**
- One Auth user maps to at most one profile.
- Profile deletion follows Auth-user deletion.
- Profile is the principal referenced by role assignments, patient/doctor records, and administrative actions.

**Deferred attributes:** display name, phone, avatar, date of birth, address, and other personal details are not defined by the supplied relationship specification. Do not add them until the approved profile-field requirements are available.

### roles

| Column | Type | Null | Default / rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | Proposed physical default |
| name | text | No | UNIQUE; non-empty after trim | Diagram identifies a string role name |

**Relationship and behavior**
- Role definitions are shared catalogue records.
- A role can be assigned to many profiles through `user_roles`.
- Role names should be stable identifiers; display labels, if needed, should be separate from authorization keys.

**Deferred:** the complete approved role-name catalogue is not present in the supplied source. Do not seed guessed role names.

### user_roles

| Column | Type | Null | Default / rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | Diagram |
| profile_id | uuid | No | FK → `profiles.id`; ON DELETE CASCADE | Approved relationship |
| role_id | uuid | No | FK → `roles.id`; ON DELETE RESTRICT | Proposed delete behavior |

**Constraints and indexes**
- UNIQUE (`profile_id`, `role_id`) to prevent duplicate assignment.
- Index `role_id` for reverse lookup by role.
- The unique pair provides the profile-leading index for profile role lookup.

### patients

| Column | Type | Null | Default / rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | Diagram |
| profile_id | uuid | Yes | FK → `profiles.id`; ON DELETE SET NULL; UNIQUE when populated | Explicit approved rule |

**Constraints and indexes**
- A partial unique index on `profile_id` WHERE `profile_id IS NOT NULL`.
- Nullable `profile_id` supports provisional walk-in patients without an Auth profile.
- Do not make `profile_id` NOT NULL.
- Patient-owned appointment and reservation history must not be accidentally deleted when a profile is removed; patient deletion policy must be handled separately from profile deletion.

### doctors

| Column | Type | Null | Default / rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK; `gen_random_uuid()` | Diagram |
| profile_id | uuid | No | FK → `profiles.id`; UNIQUE; ON DELETE RESTRICT | Explicit required/unique rule; delete behavior proposed |

**Constraints and indexes**
- UNIQUE (`profile_id`) ensures at most one doctor record per profile.
- A doctor cannot exist without a profile.
- Prefer RESTRICT for profile deletion while a doctor record exists, preserving verification and appointment references. Account deactivation should be modeled separately from deletion.

## 3. Cross-table integrity checklist

| Check | Database enforcement |
|---|---|
| Profile identity matches Supabase Auth | PK/FK: `profiles.id → auth.users.id` |
| At most one patient per profile | Partial unique index on non-null `patients.profile_id` |
| At most one doctor per profile | UNIQUE `doctors.profile_id` |
| Profile-role many-to-many | FKs in `user_roles` |
| No duplicate role assignment | UNIQUE (`user_roles.profile_id`, `user_roles.role_id`) |
| No orphan role assignment | FK constraints |
| No orphan patient/doctor profile | FK constraints |

## 4. RLS and authorization notes

- Enable RLS on all five application tables.
- Do not treat possession of a row in `user_roles` as sufficient authorization without checking the relevant tenant scope for clinic/organization operations.
- Keep role catalogue writes restricted to trusted administrative/service workflows.
- Prevent users from granting themselves privileged roles. Role assignment must be performed through a trusted server-side workflow or tightly scoped database function.
- Policies for these tables must be reviewed together with the organization/clinic membership tables; tenant membership rules are not fully defined in this five-table slice.

## 5. Explicitly unresolved before SQL generation

1. Complete profile attributes and their validation rules.
2. Canonical role keys and the approved role catalogue.
3. Whether `roles.id` is UUID or a text key in the final physical schema. This proposal uses UUID because the relationship diagram labels the identifier as UUID and the role name as string.
4. Audit timestamp requirements and whether soft deletion is required.
5. Final RLS policy matrix and trusted role-assignment workflow.

## 6. Review outcome

The approved relationship rules are preserved. The column-level proposal above is intentionally minimal and separates explicit requirements from proposed implementation defaults. **No migration SQL is generated by this document.**
