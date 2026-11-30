import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

async function withServer(app, callback) {
  const server = app.listen(0);
  try {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    return await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("1. Patient Profile - GET rejects unauthenticated requests with 401", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("Missing token") }),
    createRpcClient: () => ({}),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/patient/profile`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.success, false);
  });
});

test("2. Patient Profile - GET returns profile and patient details for authenticated caller", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "pat-uuid-001", email: "patient@example.com", user_metadata: { full_name: "Original Name" } },
      error: null,
    }),
    createRpcClient: () => ({
      from: (table) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "profiles") {
                return {
                  data: {
                    id: "pat-uuid-001",
                    full_name: "Original Name",
                    email: "patient@example.com",
                    phone_e164: "+919876543210",
                    is_active: true,
                    created_at: "2026-11-01T10:00:00Z",
                    updated_at: "2026-11-05T10:00:00Z",
                  },
                  error: null,
                };
              }
              if (table === "patients") {
                return {
                  data: {
                    id: "patient-rec-001",
                    profile_id: "pat-uuid-001",
                    full_name: "Original Name",
                    email: "patient@example.com",
                    phone_e164: "+919876543210",
                    is_active: true,
                    created_at: "2026-11-01T10:00:00Z",
                    updated_at: "2026-11-05T10:00:00Z",
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
          }),
        }),
      }),
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.id, "pat-uuid-001");
    assert.equal(body.data.fullName, "Original Name");
    assert.equal(body.data.phoneE164, "+919876543210");
    assert.equal(body.data.patientId, "patient-rec-001");
    assert.equal(body.data.hasPatientRecord, true);
  });
});

test("3. Patient Profile - PUT validates full name and E.164 phone formatting", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "pat-uuid-001", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({}),
  });

  await withServer(app, async (baseUrl) => {
    // Blank name
    const resBlankName = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "   ", phoneE164: "+919876543210" }),
    });
    assert.equal(resBlankName.status, 400);

    // Invalid phone (not E.164)
    const resBadPhone = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Valid Name", phoneE164: "9876543210" }),
    });
    assert.equal(resBadPhone.status, 400);

    // Invalid phone characters
    const resAlphaPhone = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Valid Name", phoneE164: "+1-800-DOCTOR" }),
    });
    assert.equal(resAlphaPhone.status, 400);
  });
});

test("4. Patient Profile - PUT successfully updates profile via bootstrap_patient_profile RPC", async () => {
  let invokedParams = null;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "pat-uuid-001", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name, params) => {
        if (name === "bootstrap_patient_profile") {
          invokedParams = params;
          return { data: "patient-rec-001", error: null };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Akash Updated", phoneE164: "+919876543211" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.fullName, "Akash Updated");
    assert.equal(body.data.phoneE164, "+919876543211");
    assert.equal(body.data.patientId, "patient-rec-001");

    assert.deepEqual(invokedParams, {
      p_full_name: "Akash Updated",
      p_phone_e164: "+919876543211",
    });
  });
});

test("5. Patient Profile - strictly forwards bearer accessToken to createRpcClient", async () => {
  let capturedToken = null;
  const app = createApp({
    verifyAccessToken: async (token) => ({
      user: { id: "pat-uuid-001", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: (token) => {
      capturedToken = token;
      return {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: "pat-uuid-001" }, error: null }),
            }),
          }),
        }),
        rpc: async () => ({ data: "patient-rec-001", error: null }),
      };
    },
  });

  await withServer(app, async (baseUrl) => {
    await fetch(`${baseUrl}/api/v1/patient/profile`, {
      headers: { Authorization: "Bearer verified-bearer-jwt" },
    });
    assert.equal(capturedToken, "verified-bearer-jwt");
  });
});

test("6. Patient Profile - returns 503 when database access is unconfigured", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "pat-uuid-001", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => null,
  });

  await withServer(app, async (baseUrl) => {
    const resGet = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      headers: { Authorization: "Bearer token" },
    });
    assert.equal(resGet.status, 503);
    const bodyGet = await resGet.json();
    assert.equal(bodyGet.error.code, "DATABASE_NOT_CONFIGURED");

    const resPut = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Valid Name", phoneE164: "+919876543210" }),
    });
    assert.equal(resPut.status, 503);
    const bodyPut = await resPut.json();
    assert.equal(bodyPut.error.code, "DATABASE_NOT_CONFIGURED");
  });
});

test("7. Patient Profile - GET sets private no-store cache headers and PUT accepts unchanged profile details", async () => {
  const existingProfile = {
    id: "pat-uuid-001",
    full_name: "Akash Prabhu",
    email: "patient@example.com",
    phone_e164: "+919876543210",
    is_active: true,
    updated_at: "2026-11-30T10:00:00Z",
  };
  let rpcCalls = 0;

  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "pat-uuid-001", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      from: (table) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === "patients"
                ? { ...existingProfile, id: "patient-rec-001", profile_id: "pat-uuid-001" }
                : existingProfile,
              error: null,
            }),
          }),
        }),
      }),
      rpc: async (name, params) => {
        if (name === "bootstrap_patient_profile") {
          rpcCalls += 1;
          assert.equal(params.p_full_name, "Akash Prabhu");
          assert.equal(params.p_phone_e164, "+919876543210");
          return { data: "patient-rec-001", error: null };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const resGet = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      headers: { Authorization: "Bearer token" },
    });
    assert.equal(resGet.status, 200);
    assert.equal(resGet.headers.get("cache-control"), "private, no-store");

    const resPut = await fetch(`${baseUrl}/api/v1/patient/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Akash Prabhu", phoneE164: "+919876543210" }),
    });
    assert.equal(resPut.status, 200);
    const bodyPut = await resPut.json();
    assert.equal(bodyPut.success, true);
    assert.equal(bodyPut.data.fullName, "Akash Prabhu");
    assert.equal(bodyPut.data.phoneE164, "+919876543210");
    assert.equal(rpcCalls, 1);
  });
});
