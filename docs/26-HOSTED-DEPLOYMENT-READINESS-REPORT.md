> **Historical snapshot — 8 November 2026.** This report is not a statement of the hosted Supabase project's current state. Its migration count, Auth-account count, catalog contents and deployment recommendations were recorded against commit `89e02b1`, before later repository changes. Do not execute the commands below based only on this document. As of the 29 November documentation reconciliation, hosted migration/account state still requires a fresh read-only check; remote migration, seeding, account creation and deployment are separate actions requiring explicit authorization.

## Current disposition

- Treat every environment observation below as historical evidence from 8 November 2026 only.
- The latest repository CI run (#353) passed all four jobs, but CI used isolated verification and does not prove the hosted project is migrated.
- The existence of the hosted Supabase project and application URLs does not prove the latest source is deployed.
- Next step: read-only inspect remote migration history, expected schema/RPCs and synthetic demo-account presence; then compare the Vercel/Render deployment commit. Do not mutate the hosted project during this documentation phase.

---

# MEDISLOT — Hosted Database Deployment Readiness Report

**Document Reference:** `docs/26-HOSTED-DEPLOYMENT-READINESS-REPORT.md`  
**Investigation Mode:** Read-Only Verification  
**Target Hosted Supabase Project:** `wscobdchavyfrwqmagso` (`https://wscobdchavyfrwqmagso.supabase.co`)  
**Auditor:** Automated Full-Stack & Database Engineering Assistant  
**Date:** 2026-11-08  
**Working Branch:** `test/database-integration-and-service-defaults`  

---

## 1. Executive Summary: The Crucial Reality Check

A read-only investigation was conducted to determine whether the MEDISLOT application can currently be demonstrated against the linked hosted Supabase environment.

### The Core Finding
> [!CAUTION]
> **The hosted Supabase database is completely unmigrated and empty.**
> While the code, migrations, and test suites are 100% verified locally and in CI, **zero migrations have been applied to the hosted Supabase production instance**, and **no demo accounts exist in hosted Supabase Auth**.
>
> Consequently, **the proposed 5-minute demonstration CANNOT currently work against the hosted database**. Any attempt to browse clinics or sign in against the hosted backend will fail immediately with 404/Empty schema responses.

---

## 2. Verified Environment & Database State

### 2.1 Git Status & Repository State
- **Branch:** `test/database-integration-and-service-defaults`
- **Current HEAD Commit:** `89e02b1` (*fix(database): enforce SECURITY DEFINER search path assertion and document staging-first CLI deployment*)
- **Tracking:** Up to date with `origin/test/database-integration-and-service-defaults`
- **Working Tree:** Clean (with untracked documentation files `24-WEEK1-PROTOTYPE-IMPLEMENTATION-PLAN.md` and `25-WEEK1-ASSIGNMENT-COMPLIANCE-REPORT.md`)
- **Uncommitted Code:** None.

### 2.2 Project Linkage
- **Configuration:** `supabase/config.toml` is configured for project ID `medislot`, PostgreSQL major version 17.
- **Link File:** `supabase/.temp/project-ref` confirms linkage to remote project: `wscobdchavyfrwqmagso`.
- **Client & Server Environment:**
  - `client/.env` sets `VITE_SUPABASE_URL=https://wscobdchavyfrwqmagso.supabase.co`
  - `server/.env` sets `SUPABASE_URL=https://wscobdchavyfrwqmagso.supabase.co`
  Both tiers point directly to the remote hosted project.

---

## 3. Test Database vs. Hosted Database Distinction

There is a fundamental difference between what was tested in the compliance audit and the actual state of the hosted database:

| Dimension | Automated Test Database (Where tests passed) | Hosted Supabase Database (`wscobdchavyfrwqmagso`) |
|---|---|---|
| **Environment** | Local disposable PostgreSQL 16.15/17 instance (`port 5433`) & GitHub Actions container | Cloud Hosted Supabase PostgreSQL 17 |
| **Migrations Applied** | **17 of 17 applied** (Clean baseline) | **0 of 17 applied** (Unmigrated) |
| **Public Schema Tables** | **29 tables** with forced RLS | **0 tables** (`definitions: []` in OpenAPI) |
| **Public Views** | **4 discovery views** (`public_clinics`, etc.) | **0 views** (`paths: []` in OpenAPI) |
| **Database Functions** | **22 functions** (`create_appointment`, etc.) | **0 functions** |
| **Auth Users** | 6 synthetic test users in local fixture | **0 demo users** in GoTrue Auth |
| **Why the distinction exists?** | The database CI and test scripts explicitly run against disposable local databases to strictly obey the instruction: *"Never run destructive commands or unreviewed migrations against the hosted production database."* | Migrations have been withheld pending explicit authorization. |

---

## 4. Hosted Database Schema Inspection

A live query to the hosted PostgREST OpenAPI endpoint (`https://wscobdchavyfrwqmagso.supabase.co/rest/v1/`) with the public project key yielded:

```json
{
  "definitions": [],
  "paths": []
}
```

- **Application Tables:** 0 present in the `public` schema.
- **Discovery Views:** None exposed.
- **RPC Endpoints:** None exposed.
- **Conclusion:** The hosted database contains only the default system schemas (`pg_catalog`, `information_schema`, `auth`, `storage`, `vault`, `extensions`). The MEDISLOT physical schema has not yet been applied.

---

## 5. Hosted Supabase Auth & Demo Accounts Inspection

A read-only authentication check was performed against the hosted Supabase GoTrue endpoint (`https://wscobdchavyfrwqmagso.supabase.co/auth/v1/token?grant_type=password`):

| Account Tested | Role | Result against Hosted Auth |
|---|---|---|
| `patient.alpha@example.medislot.test` | Patient | `400: Invalid login credentials` (User does not exist) |
| `dr.sharma@example.medislot.test` | Doctor | `400: Invalid login credentials` (User does not exist) |
| `admin.metro@example.medislot.test` | Clinic Admin | `400: Invalid login credentials` (User does not exist) |

### Key Technical Finding on Seed Data
In `supabase/seed.sql`, auth users were seeded via raw SQL:
```sql
insert into auth.users (id, email, raw_user_meta_data) values (...)
```
In hosted Supabase:
1. Direct SQL inserts into `auth.users` do not generate the bcrypt-hashed passwords required by GoTrue.
2. Even if migrations and `seed.sql` were applied directly, password login (`signInWithPassword`) would fail unless the accounts are provisioned via Supabase Auth's registration API or the GoTrue Admin API.

---

## 6. Can the 5-Minute Demonstration Work Today?

### **Verdict: NO.**

If an evaluator opens `http://localhost:5173` right now:
1. **Clinic Discovery:** The homepage will show empty clinic lists or an error banner because `GET /api/v1/discovery` queries `public_clinics`, which returns HTTP 404 from PostgREST.
2. **Authentication:** Attempting to log in as `patient.alpha`, `dr.sharma`, or `admin.metro` will fail with *"Invalid login credentials"*.
3. **Appointment Booking:** Booking an appointment will fail with database connection/RPC not found errors.

The demonstration is **only functional when pointing to a database that has the 17 migrations applied and demo accounts provisioned**.

---

## 7. Reconciliation: Audit Report vs. Actual State

| Topic | Audit Report Claim | Actual Reality | Remediation Required |
|---|---|---|---|
| **Schema Integrity** | 29 tables, forced RLS, 22 functions | Verified and true on **disposable local database**, but **completely missing on hosted Supabase**. | Apply migrations to hosted Supabase using `supabase migration up --remote`. |
| **Test Results** | 21 DB tests, 3 concurrency tests passed | Tests ran against local PostgreSQL 16.15/17. Test logic is sound and proven. | None; test results are genuine. |
| **Demo Accounts** | Pre-seeded accounts documented | Accounts exist only as local test fixtures; they do not exist in hosted GoTrue Auth. | Provision demo accounts in hosted Supabase Auth. |
| **Deployment Readiness** | Ready for staging-first deployment | Ready, but **not yet executed**. | Execute the safe deployment sequence. |

---

## 8. Exact Safe Deployment Sequence (To Be Authorized)

To transition MEDISLOT from locally verified to hosted demonstration readiness, the following exact sequence must be followed:

```mermaid
flowchart TD
    Step1["Step 1: Check Remote Drift\n(supabase migration list --remote)"] --> Step2["Step 2: Dry-Run\n(supabase db push --dry-run --remote)"]
    Step2 --> Step3["Step 3: Apply Migrations\n(supabase migration up --remote)"]
    Step3 --> Step4["Step 4: Verify PostgREST Schema\n(29 tables & 4 views exposed)"]
    Step4 --> Step5["Step 5: Apply Synthetic Seed\n(Clinics, Sessions, Schedules)"]
    Step5 --> Step6["Step 6: Provision Demo Auth Accounts\n(Patient, Doctor, Admin in GoTrue)"]
    Step6 --> Step7["Step 7: Execute 5-Minute Demo\n(Smooth & Error-Free)"]
```

### Step 1: Remote Drift Inspection
```bash
npx supabase migration list --remote
```

### Step 2: Dry-Run Migration Check
```bash
npx supabase db push --dry-run --remote
```

### Step 3: Apply All 17 Migrations to Hosted Database
```bash
npx supabase migration up --remote
```

### Step 4: Verify PostgREST Schema Cache
Verify that `https://wscobdchavyfrwqmagso.supabase.co/rest/v1/` exposes the 4 public views and core tables.

### Step 5: Seed Base Clinic & Schedule Data
Apply catalog data (clinics, operating sessions, doctor schedules, booking policies) to the hosted database.

### Step 6: Provision Demo Accounts in Hosted GoTrue Auth
Register the 3 demo accounts via Supabase Auth API (`auth.signUp`) so that valid password hashes are generated:
1. `patient.alpha@example.medislot.test` (`PatientPass123!`)
2. `dr.sharma@example.medislot.test` (`DoctorPass123!`)
3. `admin.metro@example.medislot.test` (`AdminPass123!`)

Link them to their respective roles in `public.user_roles`, `public.clinic_admins`, and `public.doctors`.

---

## 9. Single Recommended Next Action

### **Recommendation: Authorize and execute the remote migration application to hosted Supabase.**

**Specific Command:**
```bash
npx supabase migration up --remote
```

*Rationale:* The persona switcher, UI polish, and evaluation walkthrough are meaningless until the hosted Supabase instance actually possesses the database schema and public discovery views. Resolving the hosted database discrepancy is the strict prerequisite to making Week 1 functional.

*(Awaiting user approval before executing any deployment or remote SQL mutation).*

