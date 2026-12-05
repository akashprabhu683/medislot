import { requireSupabase } from "./supabase.js";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export async function apiRequest(path, options = {}) {
  if (!path.startsWith("/")) {
    throw new Error("API paths must start with /.");
  }

  const client = requireSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;

  const headers = new Headers(options.headers ?? {});
  headers.set("Accept", "application/json");

  if (sessionData.session?.access_token) {
    headers.set("Authorization", `Bearer ${sessionData.session.access_token}`);
  }

  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    cache: options.cache ?? "no-store",
    headers,
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? `API request failed (${response.status}).`);
    error.status = response.status;
    error.code = payload?.error?.code ?? "API_REQUEST_FAILED";
    throw error;
  }

  return payload?.data ?? payload;
}


export async function publicApiRequest(path, options = {}) {
  if (!path.startsWith("/")) {
    throw new Error("API paths must start with /.");
  }

  const headers = new Headers(options.headers ?? {});
  headers.set("Accept", "application/json");
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    cache: options.cache ?? "no-store",
    headers,
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? `API request failed (${response.status}).`);
    error.status = response.status;
    error.code = payload?.error?.code ?? "API_REQUEST_FAILED";
    throw error;
  }

  return payload?.data ?? payload;
}
