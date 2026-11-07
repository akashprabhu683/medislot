import { env } from "../config/env.js";
import { createSupabaseServiceClient } from "../lib/supabase.js";

const supabase = createSupabaseServiceClient({
  url: env.SUPABASE_URL,
  serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
});

if (!supabase) {
  throw new Error(
    "Pending appointment expiry requires SUPABASE_URL and the server-only SUPABASE_SERVICE_ROLE_KEY.",
  );
}

const { data, error } = await supabase.rpc("expire_pending_appointments", {
  p_batch_size: 100,
});

if (error) {
  console.error("Pending appointment expiry failed:", error.code ?? "DATABASE_ERROR");
  process.exitCode = 1;
} else {
  console.log(`Pending appointment expiry completed; expired ${data ?? 0} appointment(s).`);
}
