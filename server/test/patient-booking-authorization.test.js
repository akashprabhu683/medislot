import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";

async function withServer(app, callback) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

const serviceId = "25000000-0000-4000-8000-000000000001";
const startAt = "2026-11-30T10:00:00.000+05:30";

// 1. Valid authenticated patient booking
test("1. Valid authenticated patient booking succeeds with 201", async () => {
  let rpcCalledWith = null;
  const app = createApp({
    verifyAccessToken: async (token) => {
      if (token === "valid-patient-token") {
        return { user: { id: "patient-user-1", email: "patient@example.com" }, error: null };
      }
      return { user: null, error: new Error("invalid token") };
    },
    createRpcClient: () => ({
      rpc: async (name, args) => {
        rpcCalledWith = { name, args };
        if (name === "create_appointment") {
          return {
            data: [
              {
                appointment_id: "31000000-0000-4000-8000-000000000001",
                booking_reference: "MED-PT-TEST-001",
                appointment_status: "confirmed",
                scheduled_start_at: startAt,
                scheduled_end_at: "2026-11-30T10:30:00.000+05:30",
                pending_expires_at: null,
              },
            ],
            error: null,
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-patient-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "valid-patient-booking-key-01",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.appointment_status, "confirmed");
    assert.equal(body.data.booking_reference, "MED-PT-TEST-001");
    assert.equal(rpcCalledWith.name, "create_appointment");
    assert.equal(rpcCalledWith.args.p_service_id, serviceId);
    assert.equal(rpcCalledWith.args.p_idempotency_key, "valid-patient-booking-key-01");
  });
});

// 2. Unauthenticated booking rejection
test("2. Unauthenticated booking rejection returns 401 AUTH_REQUIRED", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("No token") }),
    createRpcClient: () => ({ rpc: async () => ({ data: [], error: null }) }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "unauth-booking-key-0001",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "AUTH_REQUIRED");
  });
});

// 3. Authenticated user without a patient profile
test("3. Authenticated user without a patient profile returns 403 PATIENT_PROFILE_REQUIRED", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "user-without-patient-profile", email: "newuser@example.com", user_metadata: {} },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: null,
            error: { code: "42501", message: "An active patient profile is required" },
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token-no-patient-profile",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "no-patient-profile-key-01",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "PATIENT_PROFILE_REQUIRED");
    assert.match(body.error.message, /active patient profile is required/i);
  });
});

// 4. Doctor attempting patient-only booking
test("4. Doctor attempting patient-only booking is rejected with 403 and cannot auto-bootstrap", async () => {
  let bootstrapCalled = false;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: {
        id: "doctor-user-id",
        email: "dr.sharma@example.medislot.test",
        user_metadata: { full_name: "Dr. Anita Sharma", phone_e164: "+919845000001" },
      },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "create_appointment") {
          return {
            data: null,
            error: { code: "42501", message: "An active patient profile is required" },
          };
        }
        if (name === "current_user_has_role" && args?.p_role === "doctor") {
          return { data: true, error: null };
        }
        if (name === "current_user_has_role" && args?.p_role === "clinic_admin") {
          return { data: false, error: null };
        }
        if (name === "bootstrap_patient_profile") {
          bootstrapCalled = true;
          return { data: "patient-id-123", error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer doctor-access-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "doctor-attempt-patient-booking-key",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(bootstrapCalled, false, "Doctor must NOT be bootstrapped into patient role");
  });
});

// 5. Clinic administrator attempting patient-only booking
test("5. Clinic administrator attempting patient-only booking is rejected with 403 and cannot auto-bootstrap", async () => {
  let bootstrapCalled = false;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: {
        id: "admin-user-id",
        email: "admin.metro@example.medislot.test",
        user_metadata: { full_name: "Admin Metro Health", phone_e164: "+919845000003" },
      },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "create_appointment") {
          return {
            data: null,
            error: { code: "42501", message: "An active patient profile is required" },
          };
        }
        if (name === "current_user_has_role" && args?.p_role === "doctor") {
          return { data: false, error: null };
        }
        if (name === "current_user_has_role" && args?.p_role === "clinic_admin") {
          return { data: true, error: null };
        }
        if (name === "bootstrap_patient_profile") {
          bootstrapCalled = true;
          return { data: "patient-id-123", error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-access-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "admin-attempt-patient-booking-key",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(bootstrapCalled, false, "Clinic admin must NOT be bootstrapped into patient role");
  });
});

// 6. Invalid or expired access token
test("6. Invalid or expired access token is rejected with 401 INVALID_TOKEN", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("jwt expired") }),
    createRpcClient: () => ({ rpc: async () => ({ data: [], error: null }) }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer expired-access-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "expired-token-booking-key-01",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "INVALID_TOKEN");
  });
});

// 7. Duplicate idempotency key
test("7. Duplicate idempotency key with conflicting payload returns 409 IDEMPOTENCY_KEY_REUSED", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "patient-1", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: null,
            error: { code: "23505", message: "IDEMPOTENCY_KEY_REUSED" },
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "reused-idempotency-key-0001",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "IDEMPOTENCY_KEY_REUSED");
  });
});

// 8. Concurrent booking attempts for the same slot
test("8. Concurrent booking attempts for the same slot serialize safely via lock", async () => {
  let firstCallDone = false;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "patient-user", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          if (!firstCallDone) {
            firstCallDone = true;
            return {
              data: [
                {
                  appointment_id: "31000000-0000-4000-8000-000000000001",
                  booking_reference: "MED-FIRST-WINNER",
                  appointment_status: "confirmed",
                },
              ],
              error: null,
            };
          }
          // The second concurrent transaction finds the slot already claimed
          return {
            data: null,
            error: { code: "23P01", message: "The requested slot is no longer available" },
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const [res1, res2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/appointments`, {
        method: "POST",
        headers: { Authorization: "Bearer token-1", "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId, startAt, idempotencyKey: "concurrent-key-alpha-001" }),
      }),
      fetch(`${baseUrl}/api/v1/appointments`, {
        method: "POST",
        headers: { Authorization: "Bearer token-2", "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId, startAt, idempotencyKey: "concurrent-key-beta-0002" }),
      }),
    ]);

    const body1 = await res1.json();
    const body2 = await res2.json();

    assert.equal(res1.status, 201);
    assert.equal(body1.success, true);
    assert.equal(body1.data.booking_reference, "MED-FIRST-WINNER");

    assert.equal(res2.status, 409);
    assert.equal(body2.success, false);
    assert.equal(body2.error.code, "SLOT_UNAVAILABLE");
  });
});

// 9. Unavailable slot rejection
test("9. Unavailable slot rejection returns 409 SLOT_UNAVAILABLE", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "patient-1", email: "patient@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: null,
            error: { code: "23P01", message: "The requested slot is no longer available" },
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "unavailable-slot-key-0001",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "SLOT_UNAVAILABLE");
  });
});

// 10. Auto-bootstrap for legitimate patient with valid user metadata
test("10. Legitimate patient with profile metadata auto-bootstraps and completes booking", async () => {
  let bootstrapCalled = false;
  let createAppointmentCalls = 0;

  const app = createApp({
    verifyAccessToken: async () => ({
      user: {
        id: "new-patient-with-meta",
        email: "verified.patient@example.com",
        user_metadata: {
          full_name: "Verified Patient",
          phone_e164: "+919876543210",
        },
      },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "current_user_has_role") {
          return { data: false, error: null };
        }
        if (name === "bootstrap_patient_profile") {
          bootstrapCalled = true;
          assert.equal(args.p_full_name, "Verified Patient");
          assert.equal(args.p_phone_e164, "+919876543210");
          return { data: "bootstrapped-patient-uuid", error: null };
        }
        if (name === "create_appointment") {
          createAppointmentCalls++;
          if (createAppointmentCalls === 1) {
            // Fails initially before bootstrap
            return {
              data: null,
              error: { code: "42501", message: "An active patient profile is required" },
            };
          }
          // Succeeds on retry after bootstrap
          return {
            data: [
              {
                appointment_id: "31000000-0000-4000-8000-000000000099",
                booking_reference: "MED-BOOTSTRAP-SUCCESS",
                appointment_status: "confirmed",
              },
            ],
            error: null,
          };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token-with-metadata",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        startAt,
        idempotencyKey: "bootstrap-patient-key-0001",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.booking_reference, "MED-BOOTSTRAP-SUCCESS");
    assert.equal(bootstrapCalled, true);
    assert.equal(createAppointmentCalls, 2);
  });
});
