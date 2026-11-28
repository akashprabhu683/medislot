# Phase 2 Hosted Provisioning — Independent Safety Review

**Status: NOT APPROVED FOR HOSTED EXECUTION.** This branch contains a reviewed draft package only. No hosted SQL has been executed and no Supabase Auth or database records have been created, changed, or deleted by this work.

## Target and scope

- Supabase project ref: `wscobdchavyfrwqmagso`
- Region: Mumbai (`ap-south-1`)
- PostgreSQL: 17
- Synthetic accounts use the reserved `.test` domain.
- Demo clinics: Metro Health Center (Bengaluru) and Sunrise Specialty Clinic (Chennai).
- The Phase 2 catalog seed creates 3 doctor-specialization links, 3 affiliations, 4 services with **NULL consultation fees**, and 10 doctor schedules.
- Clinic operating hours are supplied by the Phase 1 seed: Monday–Saturday, 09:00–18:00, for both clinics.

## Files in this branch

| File | Purpose | Effect |
|---|---|---|
| `scripts/auth_preflight.js` | Paginated read-only Auth inventory | Read-only |
| `scripts/auth_create.js` | Gated creation of five new synthetic Auth users | Mutating Auth |
| `supabase/phase2-identity-provisioning.sql` | Insert profiles, roles, doctors, patient and clinic-admin memberships | Mutating SQL |
| `supabase/hosted-catalog-seed-phase2.sql` | Insert doctor catalog, affiliations, services and schedules | Mutating SQL |
| `supabase/verify-phase2-provisioning.sql` | Assert identities, catalog counts and RPC availability | Read-only |
| `supabase/rollback-identity-provisioning.sql` | Preview-first deactivation of five demo identities and removal of role links | Mutating SQL only when enabled |
| `supabase/rollback-catalog-seed-phase2.sql` | Preview-first deactivation of catalog rows and deletion of exact junction rows | Mutating SQL only when enabled |
| `.gitignore` | Excludes local Auth recovery journal | Repository hygiene |
| `server/package.json` | Runs Node tests sequentially to avoid Windows ephemeral-port collisions | Test configuration |

## Automated validation

The GitHub Actions workflow includes a separate PostgreSQL 17 job for this package. It creates only the migrated schema and minimal Auth compatibility surface, applies the Phase 1 hosted catalog seed, inserts five synthetic confirmed Auth fixtures, executes the Phase 2 identity and catalog SQL, runs the read-only verification, and checks both rollback scripts in preview mode. It intentionally does not reuse the broader core-schema test script because that script leaves concurrency fixtures in its database. This CI job is isolated from hosted Supabase and does not create or modify hosted records.

## Required execution order — only after approval

1. **Read-only Auth preflight.** Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the local process environment. Run `node scripts/auth_preflight.js`. It must report all five targets missing. Any existing target, duplicate normalized email, or unexpected project host is a stop condition.
2. **Auth creation.** This is a separate, explicitly gated mutation. Set `MEDISLOT_ALLOW_AUTH_CREATION=YES` and `MEDISLOT_DEMO_PASSWORD` (12+ characters) only after approval. Run `node scripts/auth_create.js`. It checks the exact project host and paginates all users immediately before creating anything. It refuses to adopt, confirm, or overwrite an existing account.
3. **Identity SQL.** Review the five confirmed Auth identities and execute `phase2-identity-provisioning.sql` only after a separate approval.
4. **Catalog SQL.** Execute `hosted-catalog-seed-phase2.sql` only after the identity and Phase 1 prerequisites are verified and separately approved.
5. **Read-only verification.** Run `verify-phase2-provisioning.sql`. All assertions must pass. Any failure blocks demonstration sign-off.
6. **Rollback.** Both rollback scripts default to preview-only with `v_execute=false`. Do not change that value unless a separate rollback is explicitly approved. If both are required, run catalog rollback first and identity rollback second. The identity rollback preserves Auth users and profiles. Catalog rollback uses deterministic IDs and exact ownership/configuration assertions.

## Safety properties and known limitations

- SQL seeds use vacancy assertions and plain INSERT statements. There are no upserts in the Phase 2 SQL files.
- Identity provisioning resolves Auth UUIDs dynamically by normalized email and requires exactly five unique, confirmed accounts.
- The Auth creation script uses a local `.auth_recovery.json` journal, written before each remote request and updated after the response. The journal contains only synthetic email addresses, IDs, timestamps and states — never passwords or service-role keys.
- **Distributed transaction limitation:** GoTrue/Auth creation and the local filesystem cannot participate in one atomic transaction. If a process crashes after Supabase creates an account but before the journal records its returned ID, the journal remains in `pending` state. The next run will refuse to proceed because the target email exists. Reconcile that account manually from the Supabase Auth user list; do not retry blindly or delete it automatically.
- The catalog seed rejects existing active schedule overlaps across every clinic affiliation belonging to the same doctor, including overlaps within the proposed batch.
- The demo schedule plan intentionally removes the previous extra Wednesday Sunrise session. Sharma's Metro sessions are Monday/Wednesday/Friday; Sunrise sessions are Tuesday/Thursday. Patel's Metro sessions are Monday–Friday.
- All four service fees are NULL; no real pricing is seeded.
- The Phase 1 seed is a prerequisite and contains conflict-update statements. Do not rerun it against hosted data without a separate review and approval. Its existing hosted state must be inspected before Phase 2.
- The SQL scripts have not been executed against a local or hosted PostgreSQL instance in this review. GitHub content review is not a substitute for running them against a disposable database with the exact migrations applied.
- The verification script assumes the synthetic demo database has no pre-existing bookings that consume the eight expected Metro/Dr Sharma slots on the next Monday. If bookings are present, investigate rather than weakening the assertion.

## Approval boundary

This package is **review-ready, not execution-approved**. Approval to edit this GitHub branch does not authorize any hosted mutation. Each Auth creation, identity SQL, catalog SQL, and rollback action requires separate explicit approval. Never run SQL in the Supabase SQL editor or invoke Auth admin mutations merely because the files are present.
