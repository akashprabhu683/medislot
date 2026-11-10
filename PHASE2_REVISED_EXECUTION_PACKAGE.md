# MEDISLOT Phase 2 — Revised Execution Package

This is an operator runbook for the synthetic hosted demonstration seed. The package is intentionally fail-closed.

## Current state

- Branch: `phase2-provisioning-safety-review`
- Status: review draft; **do not execute against hosted Supabase yet**.
- No hosted SQL or Auth mutations have been performed by the GitHub editing work.
- Target project: `wscobdchavyfrwqmagso` (Mumbai, PostgreSQL 17).

Read `docs/35-PHASE2-HOSTED-PROVISIONING-REPORT.md` before using any file.

## Commands

Run from the repository root in PowerShell. Set secrets in the current terminal session; do not put them in tracked files.

```powershell
$env:SUPABASE_URL = "https://wscobdchavyfrwqmagso.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
node scripts/auth_preflight.js
```

The preflight is read-only. It must find zero target accounts before creation begins.

Auth creation is gated and mutating. It must only be run after explicit approval:

```powershell
$env:MEDISLOT_ALLOW_AUTH_CREATION = "YES"
$env:MEDISLOT_DEMO_PASSWORD = "<strong-demo-password>"
node scripts/auth_create.js
```

The script creates only the five new synthetic `.test` identities. It refuses if any target email already exists. It never confirms or updates an existing account. It writes a local `.auth_recovery.json` journal; keep this file private and do not commit it.

## SQL stages

Use the Supabase SQL editor only after reviewing the report and receiving approval for the specific stage:

1. `supabase/phase2-identity-provisioning.sql` — mutating.
2. `supabase/hosted-catalog-seed-phase2.sql` — mutating.
3. `supabase/verify-phase2-provisioning.sql` — read-only.

The Phase 2 catalog package inserts 3 doctor-specialization links, 3 affiliations, 4 services with NULL consultation fees, and 10 weekly doctor schedules. Clinic operating hours (12 sessions) are expected from Phase 1.

## Rollback

Both rollback SQL files are preview-only by default. They contain `v_execute := false`; changing this to true is a separate destructive approval step. Never run a rollback to test it.

- `supabase/rollback-catalog-seed-phase2.sql` deactivates exact schedule/service/affiliation IDs and deletes only the three deterministic doctor-specialization junction rows. Run this first.
- `supabase/rollback-identity-provisioning.sql` deactivates the five synthetic profiles/entities and removes their role links. It preserves Auth users and profiles. Run this second.

## Stop conditions

Stop on any existing target Auth email, duplicate normalized email, unexpected project ref, missing/duplicate role, existing deterministic ID or natural key, active schedule overlap, failed postcondition, SQL exception, or verification mismatch. Do not repair a hosted partial state by rerunning the seed. Reconcile it from the journal and live database first.

Auth and Postgres are separate systems. A crash between Auth creation and local journal update can leave a pending journal entry even if the Auth request succeeded. A matching existing email on a later run must be reconciled manually.
