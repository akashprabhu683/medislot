import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

function getEnvValue(filePath, key) {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath, "utf8");
  const match = content.match(new RegExp(`^${key}=(.*)$`, "m"));
  return match ? match[1].trim() : null;
}

const supabaseUrl =
  process.env.SUPABASE_URL ||
  getEnvValue("server/.env", "SUPABASE_URL") ||
  getEnvValue("client/.env", "VITE_SUPABASE_URL");

const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  getEnvValue("server/.env", "SUPABASE_SERVICE_ROLE_KEY");

const publishableKey =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  getEnvValue("server/.env", "SUPABASE_PUBLISHABLE_KEY") ||
  getEnvValue("client/.env", "VITE_SUPABASE_PUBLISHABLE_KEY");

const targetEmail = "admin.metro@example.medislot.test";
const targetUserId = "ba0d1a21-9bd3-4bb0-8277-aafa70067180";

if (!supabaseUrl) {
  console.error("[ERROR] Missing SUPABASE_URL in environment or .env files.");
  process.exit(1);
}

if (!serviceRoleKey) {
  console.error("[BLOCKED] SUPABASE_SERVICE_ROLE_KEY is not available in local environment or server/.env.");
  console.error("To restore Metro admin access, provide SUPABASE_SERVICE_ROLE_KEY in your local shell session or server/.env, then run:");
  console.error("  node scripts/restore_metro_admin.js");
  process.exit(1);
}

// Pre-validate publishableKey before performing any admin operations
if (!publishableKey) {
  console.error("[BLOCKED] Missing publishable key (SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_PUBLISHABLE_KEY).");
  console.error("Cannot verify post-update authentication. Aborting before modifying account password.");
  process.exit(1);
}

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  console.log(">>> [1/4] Verifying account existence on hosted Supabase...");
  const { data: userData, error: getUserError } = await adminClient.auth.admin.getUserById(targetUserId);

  if (getUserError || !userData?.user) {
    console.error(`[ERROR] Failed to locate user ${targetUserId} (${targetEmail}):`, getUserError?.message);
    process.exit(1);
  }

  if (userData.user.email?.toLowerCase() !== targetEmail.toLowerCase()) {
    console.error(`[ERROR] User ID ${targetUserId} matches email '${userData.user.email}', expected '${targetEmail}'.`);
    process.exit(1);
  }
  console.log(`[PASS] Confirmed account exists: ${targetEmail} (ID: ${targetUserId})`);

  // Prompt operator securely for password
  console.log("\n>>> [2/4] Operator Password Entry (Input is masked/hidden)");
  const password = await promptHiddenPassword("Enter new password for Metro admin: ");

  if (!password || password.length < 8) {
    console.error("\n[ERROR] Password must be at least 8 characters.");
    process.exit(1);
  }

  const confirmPassword = await promptHiddenPassword("Confirm new password: ");
  if (password !== confirmPassword) {
    console.error("\n[ERROR] Passwords do not match.");
    process.exit(1);
  }

  console.log("\n>>> [3/4] Updating password via Supabase Auth Admin API (updateUserById)...");
  // Update password without modifying account confirmation status unnecessarily
  const { data: updateData, error: updateError } = await adminClient.auth.admin.updateUserById(
    targetUserId,
    { password }
  );

  if (updateError) {
    console.error("[ERROR] Password update failed:", updateError.message);
    process.exit(1);
  }
  console.log("[PASS] Password updated successfully via auth.admin.updateUserById.");

  console.log(">>> [4/4] Verifying sign-in with newly set password...");
  const anonClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: signInData, error: signInError } = await anonClient.auth.signInWithPassword({
    email: targetEmail,
    password,
  });

  if (signInError || !signInData?.user) {
    console.error("[FAIL] Authentication verification failed:", signInError?.message);
    process.exit(1);
  }

  console.log(`[PASS] Verification successful! Authenticated as ${signInData.user.email}`);
  console.log("Preserved User ID:", signInData.user.id);
  console.log("Zero credentials or passwords were saved to disk, logs, or reports.\n");
  process.exit(0);
}

function promptHiddenPassword(query) {
  return new Promise((resolve) => {
    process.stdout.write(query);

    let password = "";
    const wasRaw = Boolean(process.stdin.isRaw);

    if (process.stdin.setRawMode) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();

    function cleanup() {
      process.stdin.removeListener("data", onData);
      if (process.stdin.setRawMode) {
        process.stdin.setRawMode(wasRaw);
      }
      process.stdin.pause();
    }

    function onData(chunk) {
      const input = chunk.toString("utf8");

      for (let i = 0; i < input.length; i++) {
        const char = input[i];

        if (char === "\n" || char === "\r" || char === "\u0004") {
          // Enter or EOT
          cleanup();
          process.stdout.write("\n");
          resolve(password);
          return;
        }

        if (char === "\u0003") {
          // Ctrl+C
          cleanup();
          process.stdout.write("\n");
          process.exit(1);
        }

        if (char === "\u0008" || char === "\x7f") {
          // Backspace
          if (password.length > 0) {
            password = password.slice(0, -1);
            process.stdout.write("\b \b");
          }
        } else if (char >= " " && char !== "\x7f") {
          // Normal printable character
          password += char;
          process.stdout.write("*");
        }
      }
    }

    process.stdin.on("data", onData);
  });
}

main().catch((err) => {
  console.error("[FATAL]", err.message);
  process.exit(1);
});
