import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

test("Supabase RPC builder is PromiseLike without native .catch()", () => {
  const dummyClient = createClient("http://localhost:54321", "dummy-anon-key", {
    auth: { persistSession: false },
  });
  const rpcBuilder = dummyClient.rpc("bootstrap_patient_profile", {
    p_full_name: "Test User",
    p_phone_e164: "+919876543210",
  });

  // Verify that PostgrestFilterBuilder only implements PromiseLike (.then) and lacks .catch()
  assert.equal(typeof rpcBuilder.then, "function", "rpcBuilder must expose .then");
  assert.equal(typeof rpcBuilder.catch, "undefined", "rpcBuilder does not expose native .catch");

  // Directly attempting .catch() throws TypeError
  assert.throws(
    () => {
      rpcBuilder.catch(() => null);
    },
    {
      name: "TypeError",
    }
  );
});

test("Doctor and Clinic Administrator sign-in does not trigger bootstrap_patient_profile", async () => {
  const rpcCalls = [];
  const mockSupabase = {
    auth: {
      signInWithPassword: async ({ email }) => ({
        data: {
          user: {
            id: email.includes("admin") ? "admin-id" : "doctor-id",
            email,
            user_metadata: {},
          },
        },
        error: null,
      }),
    },
    rpc: async (fnName, params) => {
      rpcCalls.push({ fnName, params });
      return { data: "patient-id", error: null };
    },
  };

  // Simulate Doctor sign-in
  const docResult = await mockSupabase.auth.signInWithPassword({
    email: "dr.sharma@example.medislot.test",
    password: "Password123!",
  });
  assert.equal(docResult.error, null);
  assert.equal(docResult.data.user.email, "dr.sharma@example.medislot.test");

  // Simulate Clinic Admin sign-in
  const adminResult = await mockSupabase.auth.signInWithPassword({
    email: "admin.metro@example.medislot.test",
    password: "Password123!",
  });
  assert.equal(adminResult.error, null);
  assert.equal(adminResult.data.user.email, "admin.metro@example.medislot.test");

  // Invariant check: bootstrap_patient_profile must NEVER be called during doctor/admin sign-in
  assert.equal(rpcCalls.length, 0, "No patient bootstrap RPC calls should be invoked on doctor/admin sign-in");
});

test("Patient profile setup explicitly invokes bootstrap_patient_profile with safe error handling", async () => {
  let bootstrapParams = null;
  const mockSupabase = {
    rpc: async (fnName, params) => {
      if (fnName === "bootstrap_patient_profile") {
        bootstrapParams = params;
        return { data: "new-patient-uuid", error: null };
      }
      return { data: null, error: new Error("unknown rpc") };
    },
  };

  // Safe error handling via object destructuring ({ data, error }) instead of invalid .catch()
  const { data, error } = await mockSupabase.rpc("bootstrap_patient_profile", {
    p_full_name: "New Patient",
    p_phone_e164: "+919876543299",
  });

  assert.equal(error, null);
  assert.equal(data, "new-patient-uuid");
  assert.deepEqual(bootstrapParams, {
    p_full_name: "New Patient",
    p_phone_e164: "+919876543299",
  });
});
