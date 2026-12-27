import { env } from "./config/env.js";
import { lookup } from "node:dns";
import { createApp } from "./app.js";
import { createSupabaseAuthVerifier, createSupabaseServiceClient } from "./lib/supabase.js";
import { createEmailService } from "./services/emailService.js";

// Temporary production diagnostic: verify DNS resolution from the Render runtime.
if (env.SUPABASE_URL) {
  const supabaseHostname = new URL(env.SUPABASE_URL).hostname;
  lookup(supabaseHostname, { all: true }, (error, addresses) => {
    console.log("[DNS DIAGNOSTIC] Supabase hostname lookup", {
      hostname: supabaseHostname,
      error: error ? { code: error.code, message: error.message } : null,
      addresses: addresses ?? [],
    });
  });
} else {
  console.warn("[DNS DIAGNOSTIC] SUPABASE_URL is not configured.");
}

const verifyAccessToken = createSupabaseAuthVerifier({
  url: env.SUPABASE_URL,
  publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
});

const createServiceClient = env.SUPABASE_SERVICE_ROLE_KEY
  ? () => createSupabaseServiceClient({
      url: env.SUPABASE_URL,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    })
  : null;

const emailService = createEmailService({ env });

const app = createApp({
  corsOrigins: env.corsOrigins,
  rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
  rateLimitMax: env.RATE_LIMIT_MAX,
  supabaseConfigured: env.supabaseConfigured,
  supabaseUrl: env.SUPABASE_URL,
  supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY,
  verifyAccessToken,
  createServiceClient,
  emailService,
});

const server = app.listen(env.PORT, () => {
  console.log(`MEDISLOT API listening on port ${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server.`);
  server.close((error) => {
    if (error) {
      console.error("Error while closing HTTP server:", error);
      process.exitCode = 1;
    }
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
