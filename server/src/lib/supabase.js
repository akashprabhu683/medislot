import { createClient } from "@supabase/supabase-js";

const authOptions = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
};

export function createSupabaseAuthVerifier({ url, publishableKey }) {
  if (!url || !publishableKey) return null;

  const supabase = createClient(url, publishableKey, authOptions);

  return async function verifyAccessToken(accessToken) {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user) {
      return { user: null, error: error ?? new Error("Invalid access token") };
    }
    return { user: data.user, error: null };
  };
}

export function createSupabaseRpcClient({ url, publishableKey, accessToken = null }) {
  if (!url || !publishableKey) return null;

  return createClient(url, publishableKey, {
    ...authOptions,
    global: {
      headers: accessToken
        ? { Authorization: `Bearer ${accessToken}` }
        : {},
    },
  });
}

export function createSupabaseServiceClient({ url, serviceRoleKey }) {
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, authOptions);
}
