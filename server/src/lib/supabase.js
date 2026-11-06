import { createClient } from "@supabase/supabase-js";

export function createSupabaseAuthVerifier({ url, publishableKey }) {
  if (!url || !publishableKey) return null;

  const supabase = createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  return async function verifyAccessToken(accessToken) {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user) {
      return { user: null, error: error ?? new Error("Invalid access token") };
    }
    return { user: data.user, error: null };
  };
}
