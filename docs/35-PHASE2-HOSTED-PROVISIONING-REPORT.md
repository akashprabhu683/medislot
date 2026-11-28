# MEDISLOT — Phase 2 Hosted Database Provisioning & Catalog Execution Report (Final Calibrated Safety Baseline)

**Document Reference:** `docs/35-PHASE2-HOSTED-PROVISIONING-REPORT.md`
**Repository:** `akashprabhu683/medislot`
**Working Branch:** `test/database-integration-and-service-defaults`
**Base Commit:** `7377b3e`
**Target Database:** Hosted Supabase PostgreSQL 17 (`medislot` / `wscobdchavyfrwqmagso` in Mumbai `ap-south-1`)
**Audit Scope:** Preflight Only — Strict Fail-Closed Execution Package
**Execution Status:** **STOPPED — PENDING MANUAL OPERATOR REVIEW & AUTHORIZATION (ZERO HOSTED MUTATIONS EXECUTED)**
**Revision Date:** 2026-11-10

---

## 1. Summary of Safety Corrections Implemented

This revision incorporates the complete set of safety checks and guards:

1. **Identity Provisioning SQL (`supabase/phase2-identity-provisioning.sql`):**
   - **Mode:** Mutating (Requires explicit operator authorization).
   - Validates that target clinics Metro (`c111...0001`) and Sunrise (`c222...0002`) exist and are active.
   - Validates that application roles (`doctor`, `clinic_admin`, `patient`) each have exactly 1 record in `public.roles`.
   - Requires exactly 1 Auth account in `auth.users` for each target email, rejects duplicate normalized email matches, and requires `email_confirmed_at IS NOT NULL`.
   - Preserves all fail-closed absence checks for profiles, user_roles, doctors, patients, and clinic_admins.
   - Uses plain, non-destructive `INSERT` statements only (no `ON CONFLICT DO UPDATE`, no silent resolution).
   - Enforces exact profile-to-role mappings and entity postcondition counts inside a single transaction.

2. **Catalog Seeding SQL (`supabase/hosted-catalog-seed-phase2.sql`):**
   - **Mode:** Mutating (Requires explicit operator authorization).
   - Validates that both doctors exist and are active, both clinics exist and are active, and all 3 canonical specializations (`e111...0001`, `e111...0002`, `e111...0003`) exist and are active.
   - Validates absence of deterministic affiliation UUIDs AND doctor/clinic natural keys.
   - Validates absence of deterministic service UUIDs AND service natural keys `(doctor_clinic_id, specialization_id)`.
   - Validates absence of deterministic schedule UUIDs.
   - **Cross-Clinic Schedule Collision Preflight:** Actively tests across all doctor clinics for time overlap (`starts_at_local < ends_at_local` intersection), date overlap (`effective_from` to `effective_to`), and active status.
   - Uses accurate schema column names from migration 17 (`default_duration_minutes`, `default_slot_interval_minutes`, `default_buffer_before_minutes`, `default_buffer_after_minutes`; omits non-existent `affiliation_notes`).
   - Plain `INSERT` statements with `consultation_fee = NULL` for all 4 services.
   - Strict postcondition assertions for 4 doctor-spec links, 3 affiliations, 4 services, and 10 disjoint schedules.

3. **Auth Account Creation Scripts (`scripts/auth_preflight.js`, `scripts/auth_create.js`):**
   - `auth_preflight.js` (**Read-Only**): Fully paginated GoTrue listing (`perPage: 100`), case-insensitive email normalization, explicit null email handling, fail-stop on any existing target account.
   - `auth_create.js` (**Mutating** — Requires explicit operator authorization):
     - Executes read-only preflight first.
     - Persists each successfully created account immediately to local recovery file `.auth_recovery.json`.
     - Explicitly excludes secrets (no passwords, tokens, or service-role keys stored).
     - Excluded from git via `.gitignore`.
     - Explicit file-write error handling: aborts immediately if recovery logging fails to prevent unrecorded accounts.
     - Documents TOCTOU race conditions and partial-creation manual recovery.

4. **Scoped Rollback Specifications (`supabase/rollback-*.sql`):**
   - **Mode:** Targeted Emergency Recovery (Manual Execution Only).
   - Clearly documents dependency order: Catalog Rollback must execute BEFORE Identity Rollback.
   - Scoped strictly to deterministic UUIDs and resolved entity IDs; zero domain-wide wildcards.
   - Read-only preview queries provided for operator inspection prior to execution.
   - Auth users are never deleted by SQL (manual GoTrue admin deletion only).

5. **Post-Provisioning Verification (`supabase/verify-phase2-provisioning.sql`):**
   - **Mode:** Strict Read-Only Verification.
   - 13 discrete assertions covering accounts, roles, doctors, patients, admins, services (fee NULL), affiliations, schedules, clinic hours bounds, and availability RPC slot generation.
   - Negative tests for off-days and eliminated Wednesday Sunrise sessions.

---

## 2. Stage Breakdown & Operational Classifications

| Step | Operation / Script | Classification | Required Precondition / Approval |
|:---:|:---|:---:|:---|
| **0** | Preflight Baseline & Environment Inspection | **Read-Only** | Automated |
| **1** | Paginated Auth Preflight (`scripts/auth_preflight.js`) | **Read-Only** | Automated |
| **2** | Auth Account Creation (`scripts/auth_create.js`) | **MUTATING** | **Requires Explicit Operator Approval** |
| **3** | Identity Provisioning SQL (`supabase/phase2-identity-provisioning.sql`) | **MUTATING** | **Requires Explicit Operator Approval** |
| **4** | Catalog Seeding SQL (`supabase/hosted-catalog-seed-phase2.sql`) | **MUTATING** | **Requires Explicit Operator Approval** |
| **5** | Verification Suite (`supabase/verify-phase2-provisioning.sql`) | **Read-Only** | Automated post-seeding check |
| **6** | Catalog Rollback (`supabase/rollback-catalog-seed-phase2.sql`) | **MUTATING** | **Emergency Manual Recovery Only** |
| **7** | Identity Rollback (`supabase/rollback-identity-provisioning.sql`) | **MUTATING** | **Emergency Manual Recovery Only** |

---

## 3. Auth Account Creation Specification

### 3.1 Read-Only Auth Preflight Script (`scripts/auth_preflight.js`)

```javascript
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error("[ERROR] Missing required environment variable: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export const targetEmails = Object.freeze([
  "dr.sharma@example.medislot.test",
  "dr.patel@example.medislot.test",
  "admin.metro@example.medislot.test",
  "admin.sunrise@example.medislot.test",
  "patient.demo@example.medislot.test",
]);

export async function runAuthPreflight({ expectAbsent = false } = {}) {
  console.log(">>> [PREFLIGHT] Starting paginated GoTrue user traversal...");
  const existingUsers = [];
  let page = 1;
  const perPage = 100;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`GoTrue user listing failed on page ${page}: ${error.message}`);
    const users = data?.users ?? [];
    existingUsers.push(...users);
    if (users.length < perPage) hasMore = false;
    else page++;
  }

  console.log(`[PREFLIGHT] Traversed ${page} page(s), inspected ${existingUsers.length} total GoTrue user(s).`);

  const collidingAccounts = [];
  for (const user of existingUsers) {
    const normalizedEmail = typeof user.email === "string" ? user.email.trim().toLowerCase() : null;
    if (normalizedEmail && targetEmails.includes(normalizedEmail)) {
      collidingAccounts.push({
        id: user.id,
        email: normalizedEmail,
        confirmed: Boolean(user.email_confirmed_at),
        createdAt: user.created_at,
      });
    }
  }

  if (collidingAccounts.length === 0) {
    console.log("[PREFLIGHT PASS] All 5 target emails are completely absent from auth.users. Safe to proceed.");
    return { status: "absent", count: 0, totalUsers: existingUsers.length };
  }

  const allConfirmed = collidingAccounts.length === 5 && collidingAccounts.every((c) => c.confirmed);
  if (!expectAbsent && allConfirmed) {
    console.log("[VERIFICATION PASS] All 5 target accounts exist and are confirmed in auth.users:");
    for (const c of collidingAccounts) {
      console.log(` - User: ${c.email} | ID: ${c.id} | Confirmed: ${c.confirmed}`);
    }
    return { status: "verified", count: 5, accounts: collidingAccounts, totalUsers: existingUsers.length };
  }

  console.error(`[PREFLIGHT HALT] Found ${collidingAccounts.length}/5 target account(s) in auth.users (expectAbsent=${expectAbsent}):`);
  for (const c of collidingAccounts) {
    console.error(` - ID: ${c.id} | Email: ${c.email} | Confirmed: ${c.confirmed} | CreatedAt: ${c.createdAt}`);
  }
  throw new Error(
    `Preflight check failed: Found ${collidingAccounts.length} target accounts (allConfirmed=${allConfirmed}). Expected 0 for preflight or 5 confirmed for post-verification.`
  );
}

if (process.argv[1] && process.argv[1].endsWith("auth_preflight.js")) {
  runAuthPreflight().catch((err) => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });
}
```

### 3.2 Mutating Account Creation Runner (`scripts/auth_create.js`)

```javascript
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { runAuthPreflight } from "./auth_preflight.js";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const demoPassword = process.env.MEDISLOT_DEMO_PASSWORD || process.env.DEMO_ACCOUNTS_PASSWORD;
const allowCreation = process.env.MEDISLOT_ALLOW_AUTH_CREATION;

if (!supabaseUrl || !serviceKey || !demoPassword) {
  console.error("[ERROR] Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MEDISLOT_DEMO_PASSWORD.");
  process.exit(1);
}

if (allowCreation !== "YES") {
  console.error("[ERROR] Safety guard active: MEDISLOT_ALLOW_AUTH_CREATION must be set to 'YES' to proceed with account creation.");
  process.exit(1);
}

const expectedSupabaseUrl = "https://wscobdchavyfrwqmagso.supabase.co";

if (supabaseUrl !== expectedSupabaseUrl) {
  console.error("[ERROR] Supabase URL does not match the authorized MEDISLOT project.");
  process.exit(1);
}

const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export const accountDefinitions = Object.freeze([
  { email: "dr.sharma@example.medislot.test", name: "Dr. Anita Sharma", phone: "+919845000001" },
  { email: "dr.patel@example.medislot.test", name: "Dr. Rajesh Patel", phone: "+919845000002" },
  { email: "admin.metro@example.medislot.test", name: "Admin Metro Health", phone: "+919845000003" },
  { email: "admin.sunrise@example.medislot.test", name: "Admin Sunrise Specialty", phone: "+919845000004" },
  { email: "patient.demo@example.medislot.test", name: "Demo Patient", phone: "+919845000005" },
]);

const recoveryFilePath = path.resolve(process.cwd(), ".auth_recovery.json");

if (fs.existsSync(recoveryFilePath)) {
  console.error("[SAFETY HALT] Recovery journal already exists. Manual inspection required.");
  process.exit(1);
}

export async function createDemoAuthAccounts() {
  console.log(">>> [AUTH PROVISIONING] Step 1: Enforcing Read-Only Auth Preflight...");
  await runAuthPreflight({ expectAbsent: true });

  console.log(">>> [AUTH PROVISIONING] Step 2: Beginning Account Creation...");
  const executionCreatedAccounts = [];

  for (const acc of accountDefinitions) {
    try {
      console.log(`[PROVISIONING] Creating user: ${acc.email}...`);
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email: acc.email,
        password: demoPassword,
        email_confirm: true,
        user_metadata: { full_name: acc.name, phone_e164: acc.phone },
      });

      if (error || !data?.user) {
        throw new Error(`GoTrue rejected creation for ${acc.email}: ${error?.message ?? "No user object returned"}`);
      }

      const record = {
        id: data.user.id,
        email: acc.email,
        created_at: new Date().toISOString(),
      };
      executionCreatedAccounts.push(record);
      console.log(`[CREATED] User: ${acc.email} | ID: ${data.user.id} | Confirmed: true`);

      try {
        const payload = {
          session_started_at: executionCreatedAccounts[0].created_at,
          last_updated_at: record.created_at,
          total_created: executionCreatedAccounts.length,
          created_accounts: executionCreatedAccounts,
        };
        fs.writeFileSync(recoveryFilePath, JSON.stringify(payload, null, 2), "utf8");
      } catch (writeErr) {
        console.error(`[FATAL] Failed to persist account ${acc.email} (${data.user.id}) to recovery file: ${writeErr.message}`);
        console.error("[SAFETY HALT] Halting further account creation immediately to prevent untracked orphans.");
        throw new Error(`Recovery log persistence failure: ${writeErr.message}`);
      }
    } catch (err) {
      console.error(`\n================================================================================`);
      console.error(`[EXECUTION HALTED] Account creation stopped on ${acc.email}: ${err.message}`);
      console.error(`[MANUAL RECOVERY REQUIRED] Accounts created prior to abort:`);
      for (const created of executionCreatedAccounts) {
        console.error(` - ID: ${created.id} | Email: ${created.email}`);
      }
      console.error(`Check local recovery file: ${recoveryFilePath}`);
      console.error(`To recover manually, delete these specific IDs using GoTrue admin API.`);
      console.error(`================================================================================\n`);
      throw err;
    }
  }

  console.log(`\n>>> [AUTH PROVISIONING COMPLETE] Exactly ${executionCreatedAccounts.length}/5 accounts created and confirmed.`);
  console.log(`Recovery log persisted cleanly at: ${recoveryFilePath}`);
  return executionCreatedAccounts;
}

if (process.argv[1] && process.argv[1].endsWith("auth_create.js")) {
  createDemoAuthAccounts().catch((err) => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });
}
```

---

## 4. Script 1: Identity & Role Provisioning SQL (`supabase/phase2-identity-provisioning.sql`)

See the full executable file at [supabase/phase2-identity-provisioning.sql](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/supabase/phase2-identity-provisioning.sql).

---

## 5. Script 2: Catalog Seeding SQL (`supabase/hosted-catalog-seed-phase2.sql`)

See the full executable file at [supabase/hosted-catalog-seed-phase2.sql](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/supabase/hosted-catalog-seed-phase2.sql).

---

## 6. Rollback Specifications

- Catalog Rollback: [supabase/rollback-catalog-seed-phase2.sql](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/supabase/rollback-catalog-seed-phase2.sql)
- Identity Rollback: [supabase/rollback-identity-provisioning.sql](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/supabase/rollback-identity-provisioning.sql)

---

## 7. Post-Provisioning Verification Suite

See the full verification suite at [supabase/verify-phase2-provisioning.sql](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/supabase/verify-phase2-provisioning.sql).
