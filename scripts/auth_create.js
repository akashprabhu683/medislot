// ============================================================================
// MEDISLOT PHASE 2: AUTH ACCOUNT CREATION RUNNER (MUTATING)
// File: scripts/auth_create.js
// Mode: MUTATING — CREATES EXACTLY 5 CONFIRMED DEMO ACCOUNTS VIA GOTRUE ADMIN API
// Prerequisites: Explicit operator authorization; clean pass from auth_preflight.js
// ============================================================================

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

// Local recovery log path. Excluded from git via .gitignore.
const recoveryFilePath = path.resolve(process.cwd(), ".auth_recovery.json");

if (fs.existsSync(recoveryFilePath)) {
  console.error("[SAFETY HALT] Recovery journal already exists. Manual inspection required.");
  process.exit(1);
}

/**
 * Creates 5 confirmed demo accounts via the GoTrue Admin API.
 *
 * SAFETY INVARIANTS:
 * 1. Enforces read-only preflight before attempting ANY creation.
 * 2. Immediately persists each newly created Auth user ID and email to .auth_recovery.json.
 * 3. Never writes passwords, tokens, or service-role credentials to disk.
 * 4. Explicitly handles recovery file-write failures: if persistence fails, creation aborts immediately.
 * 5. In case of failure, logs exact IDs created so far for manual administrator remediation.
 *
 * NOTE ON RACE CONDITIONS (TOCTOU):
 * Between the completion of runAuthPreflight() and subsequent createUser() calls,
 * an external actor or concurrent process could theoretically create a conflicting account.
 * If that occurs, GoTrue will reject the collision with a 422 error, triggering the catch
 * block, recording all previously created accounts in the recovery file, and halting safely.
 * Local file persistence minimizes risk but cannot protect against abrupt OS kernel panics
 * or catastrophic power interruptions before filesystem flushes.
 */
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

      // Immediately write to local recovery file. Fail-fast if file write fails.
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

// Allow direct CLI execution: `node scripts/auth_create.js`
if (process.argv[1] && process.argv[1].endsWith("auth_create.js")) {
  createDemoAuthAccounts().catch((err) => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });
}
