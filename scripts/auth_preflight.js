// ============================================================================
// MEDISLOT PHASE 2: AUTH PREFLIGHT PROBE (READ-ONLY)
// File: scripts/auth_preflight.js
// Mode: STRICT READ-ONLY PREFLIGHT (Zero mutations, Zero creations)
// ============================================================================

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

/**
 * Runs a paginated inspection across all users in GoTrue.
 * Enforces a strict fail-stop if ANY target account already exists.
 * Does not mutate, confirm, adopt, or delete any record.
 */
export async function runAuthPreflight({ expectAbsent = false } = {}) {
  console.log(">>> [PREFLIGHT] Starting paginated GoTrue user traversal...");
  const existingUsers = [];
  let page = 1;
  const perPage = 100;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`GoTrue user listing failed on page ${page}: ${error.message}`);
    }

    const users = data?.users ?? [];
    existingUsers.push(...users);

    if (users.length < perPage) {
      hasMore = false;
    } else {
      page++;
    }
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

  // Preflight check: 0 accounts present (Initial clean slate)
  if (collidingAccounts.length === 0) {
    console.log("[PREFLIGHT PASS] All 5 target emails are completely absent from auth.users. Safe to proceed.");
    return { status: "absent", count: 0, totalUsers: existingUsers.length };
  }

  // Post-creation verification check: exactly 5 confirmed accounts present
  const allConfirmed = collidingAccounts.length === 5 && collidingAccounts.every((c) => c.confirmed);
  if (!expectAbsent && allConfirmed) {
    console.log(`[VERIFICATION PASS] All 5 target accounts exist and are confirmed in auth.users:`);
    for (const c of collidingAccounts) {
      console.log(` - User: ${c.email} | ID: ${c.id} | Confirmed: ${c.confirmed}`);
    }
    return { status: "verified", count: 5, accounts: collidingAccounts, totalUsers: existingUsers.length };
  }

  // Any other state is a failure: partial creation, unconfirmed users, or collision before creation
  console.error(`[PREFLIGHT HALT] Found ${collidingAccounts.length}/5 target account(s) in auth.users (expectAbsent=${expectAbsent}):`);
  for (const c of collidingAccounts) {
    console.error(` - ID: ${c.id} | Email: ${c.email} | Confirmed: ${c.confirmed} | CreatedAt: ${c.createdAt}`);
  }
  throw new Error(
    `Preflight check failed: Found ${collidingAccounts.length} target accounts (allConfirmed=${allConfirmed}). Expected 0 for preflight or 5 confirmed for post-verification.`
  );
}

// Allow direct CLI execution: `node scripts/auth_preflight.js`
if (process.argv[1] && process.argv[1].endsWith("auth_preflight.js")) {
  runAuthPreflight().catch((err) => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });
}
