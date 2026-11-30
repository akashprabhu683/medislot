import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";
import { parseCorsOrigins, normalizeOrigin, PRODUCTION_FRONTEND_ORIGIN } from "../src/config/env.js";

async function withServer(app, callback) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("health endpoint returns API status without exposing secrets", async () => {
  await withServer(createApp({ supabaseConfigured: false }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.service, "medislot-api");
    assert.equal(body.data.dependencies.supabaseAuthConfigured, false);
    assert.equal("SUPABASE_URL" in body, false);
  });
});

test("unknown API routes return a consistent 404 response", async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/unknown`);
    const body = await response.json();
    assert.equal(response.status, 404);
    assert.equal(body.error.code, "NOT_FOUND");
  });
});

test("protected route rejects missing bearer tokens", async () => {
  await withServer(createApp({ verifyAccessToken: async () => ({ user: { id: "user-1" } }) }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`);
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "AUTH_REQUIRED");
  });
});

test("protected route rejects invalid access tokens", async () => {
  await withServer(createApp({ verifyAccessToken: async () => ({ user: null, error: new Error("invalid") }) }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "INVALID_TOKEN");
  });
});

test("protected route returns only the verified identity", async () => {
  await withServer(createApp({
    verifyAccessToken: async (token) => token === "valid-token"
      ? ({ user: { id: "auth-user-123", email: "patient@example.test" }, error: null })
      : ({ user: null, error: new Error("invalid") }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data, { id: "auth-user-123", email: "patient@example.test" });
  });
});

test("production frontend origin (https://medislot-lake.vercel.app) is allowed by default and receives CORS permission", async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
  });
});

test("production frontend origin receives CORS permission for OPTIONS preflight on appointments and discovery", async () => {
  await withServer(createApp(), async (baseUrl) => {
    // OPTIONS preflight on /api/v1/appointments/mine
    const preflightAppointments = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://medislot-lake.vercel.app",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "Authorization,Accept",
      },
    });
    assert.equal(preflightAppointments.status, 204);
    assert.equal(preflightAppointments.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
    assert.ok((preflightAppointments.headers.get("access-control-allow-methods") ?? "").includes("GET"));
    assert.ok((preflightAppointments.headers.get("access-control-allow-headers") ?? "").includes("Authorization"));

    // OPTIONS preflight on /api/v1/discovery
    const preflightDiscovery = await fetch(`${baseUrl}/api/v1/discovery`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://medislot-lake.vercel.app",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "Accept",
      },
    });
    assert.equal(preflightDiscovery.status, 204);
    assert.equal(preflightDiscovery.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
  });
});

test("CORS origin normalization handles trailing slashes in configuration gracefully", async () => {
  await withServer(createApp({
    corsOrigins: ["https://medislot-lake.vercel.app/", "http://localhost:5173/"],
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(response.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
  });
});

test("unapproved browser origins do not receive CORS permission", async () => {
  await withServer(createApp({ corsOrigins: ["http://localhost:5173"] }), async (baseUrl) => {
    // GET request
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: "https://untrusted.example" },
    });
    assert.equal(response.headers.get("access-control-allow-origin"), null);

    // OPTIONS preflight
    const preflight = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted.example",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "Authorization",
      },
    });
    assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  });
});

test("approved browser origins receive CORS permission with PUT method in preflight", async () => {
  await withServer(createApp({ corsOrigins: ["http://localhost:5173"] }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/clinics/21000000-0000-4000-8000-000000000001/booking-policy`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "Authorization,Content-Type",
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
    const allowedMethods = response.headers.get("access-control-allow-methods") ?? "";
    assert.ok(allowedMethods.includes("PUT"), "CORS preflight must allow PUT method");
  });
});

test("CORS headers are applied to error responses for approved origins", async () => {
  await withServer(createApp({
    corsOrigins: ["https://medislot-lake.vercel.app"],
    verifyAccessToken: async () => ({ user: null, error: new Error("invalid") }),
  }), async (baseUrl) => {
    // 404 response
    const notFound = await fetch(`${baseUrl}/api/v1/nonexistent-route`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");

    // 401 response
    const unauthorized = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: {
        Origin: "https://medislot-lake.vercel.app",
        Authorization: "Bearer invalid-token",
      },
    });
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
  });
});

test("health check endpoint is exempt from rate limiting", async () => {
  await withServer(createApp({
    rateLimitMax: 3,
    rateLimitWindowMs: 60000,
  }), async (baseUrl) => {
    for (let i = 0; i < 8; i++) {
      const response = await fetch(`${baseUrl}/api/v1/health`);
      assert.equal(response.status, 200, `Health check request #${i + 1} must return 200`);
      const body = await response.json();
      assert.equal(body.success, true);
    }
  });
});

test("application endpoints are protected by rate limiting", async () => {
  await withServer(createApp({
    rateLimitMax: 2,
    rateLimitWindowMs: 60000,
    corsOrigins: ["https://medislot-lake.vercel.app"],
    verifyAccessToken: async () => ({ user: null, error: new Error("unauthorized") }),
  }), async (baseUrl) => {
    // First 2 requests should reach route handler (401 due to missing auth)
    const res1 = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(res1.status, 401);

    const res2 = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(res2.status, 401);

    // 3rd request should be blocked by rate limit (HTTP 429)
    const res3 = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: "https://medislot-lake.vercel.app" },
    });
    assert.equal(res3.status, 429);
    assert.equal(res3.headers.get("access-control-allow-origin"), "https://medislot-lake.vercel.app");
    const body = await res3.json();
    assert.equal(body.error.code, "RATE_LIMITED");

    // But health endpoint is exempt and still returns 200!
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
  });
});

test("parseCorsOrigins normalizes inputs and always includes production and local origins", () => {
  const origins = parseCorsOrigins({
    clientUrl: "https://medislot-lake.vercel.app/",
    corsOrigins: "http://localhost:5173/, https://custom-clinic.com/ ",
  });
  assert.ok(origins.includes("https://medislot-lake.vercel.app"));
  assert.ok(origins.includes("http://localhost:5173"));
  assert.ok(origins.includes("https://custom-clinic.com"));
  assert.ok(!origins.includes("https://medislot-lake.vercel.app/"));
  assert.equal(origins.some((o) => o.endsWith("/")), false, "No origin may contain a trailing slash");
});


test("public availability endpoint calls the database RPC without a user token", async () => {
  let captured;
  await withServer(createApp({
    createRpcClient: (accessToken) => {
      captured = { accessToken };
      return {
        rpc: async (name, args) => ({
          data: [{ slot_start_at: "2026-11-09T03:30:00.000Z", slot_end_at: "2026-11-09T04:00:00.000Z" }],
          error: null,
        }),
      };
    },
  }), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/availability?serviceId=25000000-0000-4000-8000-000000000001&date=2026-11-09`,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.slots.length, 1);
    assert.equal(captured.accessToken, null);
  });
});

test("appointment creation requires a verified token and forwards it to the scoped RPC client", async () => {
  let captured;
  await withServer(createApp({
    verifyAccessToken: async (token) => ({
      user: token === "valid-user-token" ? { id: "patient-1", email: "patient@example.test" } : null,
      error: token === "valid-user-token" ? null : new Error("invalid"),
    }),
    createRpcClient: (accessToken) => {
      captured = accessToken;
      return {
        rpc: async (name, args) => ({
          data: [{
            appointment_id: "27000000-0000-4000-8000-000000000001",
            booking_reference: "MED-TESTREFERENCE",
            appointment_status: "confirmed",
          }],
          error: null,
        }),
      };
    },
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-09T09:00:00+05:30",
        idempotencyKey: "client-booking-request-0001",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.appointment_status, "confirmed");
    assert.equal(captured, "valid-user-token");
  });
});

test("appointment creation maps a database slot conflict to HTTP 409", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({
        data: null,
        error: { code: "23P01", message: "requested slot is no longer available" },
      }),
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-09T09:00:00+05:30",
        idempotencyKey: "client-booking-request-0002",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 409);
    assert.equal(body.error.code, "SLOT_UNAVAILABLE");
  });
});

test("appointment creation rejects timestamps without an explicit timezone offset", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: () => ({ rpc: async () => ({ data: [], error: null }) }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-09T09:00:00",
        idempotencyKey: "client-booking-request-0003",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.error.code, "INVALID_BODY");
  });
});


test("appointment cancellation forwards idempotency and optional reason to the trusted RPC", async () => {
  let rpcCall;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        rpcCall = { accessToken, name, args };
        return {
          data: [{ appointment_id: args.p_appointment_id, appointment_status: "cancelled" }],
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const appointmentId = "27000000-0000-4000-8000-000000000001";
    const response = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/cancel`, {
      method: "POST",
      headers: {
        Authorization: "Bearer patient-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idempotencyKey: "patient-cancel-request-0001",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.appointment_status, "cancelled");
    assert.equal(rpcCall.name, "cancel_appointment");
    assert.equal(rpcCall.accessToken, "patient-token");
    assert.equal(rpcCall.args.p_idempotency_key, "patient-cancel-request-0001");
    assert.equal(rpcCall.args.p_reason, null);
  });
});


test("completion and no-show endpoints call their dedicated authenticated database commands", async () => {
  const calls = [];
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "staff-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        calls.push({ name, args });
        return { data: [{ appointment_id: args.p_appointment_id, appointment_status: "completed" }], error: null };
      },
    }),
  }), async (baseUrl) => {
    const appointmentId = "27000000-0000-4000-8000-000000000001";
    const headers = { Authorization: "Bearer staff-token" };
    const completed = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/complete`, {
      method: "POST",
      headers,
    });
    const noShow = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/no-show`, {
      method: "POST",
      headers,
    });
    assert.equal(completed.status, 200);
    assert.equal(noShow.status, 200);
    assert.deepEqual(calls.map((call) => call.name), [
      "complete_appointment",
      "mark_appointment_no_show",
    ]);
  });
});


test("reschedule endpoint forwards the original appointment, offset-aware time and idempotency key", async () => {
  let rpcCall;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        rpcCall = { name, args };
        return {
          data: [{ appointment_id: "28000000-0000-4000-8000-000000000001", appointment_status: "pending" }],
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const originalId = "27000000-0000-4000-8000-000000000001";
    const response = await fetch(`${baseUrl}/api/v1/appointments/${originalId}/reschedule`, {
      method: "POST",
      headers: {
        Authorization: "Bearer patient-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startAt: "2026-11-10T10:30:00+05:30",
        idempotencyKey: "patient-reschedule-request-01",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.appointment_status, "pending");
    assert.equal(rpcCall.name, "reschedule_appointment");
    assert.equal(rpcCall.args.p_original_appointment_id, originalId);
    assert.equal(rpcCall.args.p_idempotency_key, "patient-reschedule-request-01");
    assert.equal(rpcCall.args.p_requested_start_at, "2026-11-10T05:00:00.000Z");
  });
});


test("public discovery returns only clinics with approved doctor services", async () => {
  const clinic = {
    id: "21000000-0000-4000-8000-000000000001",
    name: "Synthetic Clinic",
    city: "Chennai",
    timezone: "Asia/Kolkata",
  };
  const specialization = {
    id: "22000000-0000-4000-8000-000000000001",
    name: "Cardiology",
  };
  const affiliation = {
    doctor_clinic_id: "24000000-0000-4000-8000-000000000001",
    doctor_id: "23000000-0000-4000-8000-000000000001",
    clinic_id: clinic.id,
    full_name: "Synthetic Doctor",
    professional_title: "MD",
    bio: null,
  };
  const service = {
    id: "25000000-0000-4000-8000-000000000001",
    doctor_clinic_id: affiliation.doctor_clinic_id,
    doctor_id: affiliation.doctor_id,
    clinic_id: clinic.id,
    specialization_id: specialization.id,
    display_name: "Cardiology Consultation",
    duration_minutes: 30,
  };
  const rows = {
    public_clinics: [clinic],
    public_specializations: [specialization],
    public_doctor_clinics: [affiliation],
    public_doctor_services: [service],
  };

  await withServer(createApp({
    createRpcClient: () => ({
      from(table) {
        const query = {
          select() { return this; },
          order() { return this; },
          limit() { return this; },
          ilike() { return this; },
          in() { return this; },
          then(resolve, reject) {
            return Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/discovery?city=Chennai&specialty=Cardiology`,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.clinics.length, 1);
    assert.equal(body.data.clinics[0].doctors[0].full_name, "Synthetic Doctor");
    assert.equal(body.data.clinics[0].doctors[0].services[0].display_name, "Cardiology Consultation");
  });
});


test("public discovery returns clinics with their mapped specializations and filters by clinic specialization", async () => {
  const clinicA = {
    id: "21000000-0000-4000-8000-000000000001",
    name: "Clinic Alpha",
    city: "Bengaluru",
    timezone: "Asia/Kolkata",
  };
  const clinicB = {
    id: "21000000-0000-4000-8000-000000000002",
    name: "Clinic Beta",
    city: "Chennai",
    timezone: "Asia/Kolkata",
  };
  const specCardio = {
    id: "22000000-0000-4000-8000-000000000001",
    name: "Cardiology",
  };
  const specDerma = {
    id: "22000000-0000-4000-8000-000000000002",
    name: "Dermatology",
  };
  const clinicSpecs = [
    { clinic_id: clinicA.id, specialization_id: specCardio.id },
    { clinic_id: clinicB.id, specialization_id: specDerma.id },
  ];
  const rows = {
    public_clinics: [clinicA, clinicB],
    public_specializations: [specCardio, specDerma],
    public_clinic_specializations: clinicSpecs,
    public_doctor_clinics: [],
    public_doctor_services: [],
  };

  await withServer(createApp({
    createRpcClient: () => ({
      from(table) {
        const query = {
          select() { return this; },
          order() { return this; },
          limit() { return this; },
          ilike() { return this; },
          in() { return this; },
          then(resolve, reject) {
            return Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    }),
  }), async (baseUrl) => {
    // 1. Without filter: returns both clinics with their mapped specializations
    const resAll = await fetch(`${baseUrl}/api/v1/discovery`);
    const bodyAll = await resAll.json();
    assert.equal(resAll.status, 200);
    assert.equal(bodyAll.data.clinics.length, 2);
    assert.equal(bodyAll.data.clinics[0].specializations[0].name, "Cardiology");
    assert.equal(bodyAll.data.clinics[1].specializations[0].name, "Dermatology");

    // 2. Filter by Cardiology: returns only Clinic Alpha
    const resCardio = await fetch(`${baseUrl}/api/v1/discovery?specialty=Cardiology`);
    const bodyCardio = await resCardio.json();
    assert.equal(resCardio.status, 200);
    assert.equal(bodyCardio.data.clinics.length, 1);
    assert.equal(bodyCardio.data.clinics[0].name, "Clinic Alpha");

    // 3. Filter by Dermatology: returns only Clinic Beta
    const resDerma = await fetch(`${baseUrl}/api/v1/discovery?specialty=Dermatology`);
    const bodyDerma = await resDerma.json();
    assert.equal(resDerma.status, 200);
    assert.equal(bodyDerma.data.clinics.length, 1);
    assert.equal(bodyDerma.data.clinics[0].name, "Clinic Beta");
  });
});


test("appointment list uses the verified user token and RLS-scoped database query", async () => {
  const appointment = {
    id: "27000000-0000-4000-8000-000000000001",
    booking_reference: "MED-TESTREFERENCE",
    status: "confirmed",
  };
  let receivedToken;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: (accessToken) => {
      receivedToken = accessToken;
      const query = {
        select() { return this; },
        order() { return this; },
        eq(column, value) {
          assert.equal(column, "patient_id");
          assert.equal(value, "patient-row-1");
          return this;
        },
        limit() { return this; },
        then(resolve, reject) {
          return Promise.resolve({ data: [appointment], error: null }).then(resolve, reject);
        },
      };
      return {
        rpc: async (name, args) => {
          if (name === "current_patient_id") return { data: "patient-row-1", error: null };
          if (name === "current_user_has_role" && args.p_role === "doctor") return { data: false, error: null };
          if (name === "current_user_has_role" && args.p_role === "clinic_admin") return { data: false, error: null };
          throw new Error(`Unexpected RPC: ${name}`);
        },
        from: (table) => {
          assert.equal(table, "appointments");
          return query;
        },
      };
    },
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer verified-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("pragma"), "no-cache");
    assert.equal(receivedToken, "verified-token");
    assert.deepEqual(body.data.appointments, [appointment]);
    assert.equal(body.data.canCancel, true);
    assert.deepEqual(body.data.actor, {
      isPatient: true,
      isDoctor: false,
      isClinicAdmin: false,
    });
  });
});


test("clinic admin can list pending affiliations and review one through the trusted RPC", async () => {
  const affiliationId = "29000000-0000-4000-8000-000000000001";
  let reviewArgs;
  const affiliation = {
    id: affiliationId,
    verification_status: "pending",
    doctor: { professional_title: "Consultant", profile: { full_name: "Synthetic Doctor" } },
    clinic: { name: "Synthetic Clinic" },
  };

  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "clinic-admin-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "current_user_has_role") {
          assert.equal(args.p_role, "clinic_admin");
          return { data: true, error: null };
        }
        if (name === "list_pending_doctor_affiliations") {
          return { data: [{
            affiliation_id: affiliationId,
            doctor_id: "29000000-0000-4000-8000-000000000002",
            clinic_id: "29000000-0000-4000-8000-000000000003",
            clinic_name: "Synthetic Clinic",
            doctor_full_name: "Synthetic Doctor",
            professional_title: "Consultant",
            bio: null,
            requested_at: "2026-11-07T10:00:00.000Z",
          }], error: null };
        }
        if (name === "review_doctor_affiliation") {
          reviewArgs = args;
          return { data: affiliationId, error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  }), async (baseUrl) => {
    const listResponse = await fetch(`${baseUrl}/api/v1/doctor-affiliations/pending`, {
      headers: { Authorization: "Bearer clinic-admin-token" },
    });
    const listBody = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.equal(listBody.data.affiliations[0].doctor_full_name, "Synthetic Doctor");
    assert.equal(listBody.data.affiliations[0].clinic_name, "Synthetic Clinic");

    const reviewResponse = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/review`, {
      method: "POST",
      headers: {
        Authorization: "Bearer clinic-admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ decision: "approved", reason: "Credentials checked in clinic" }),
    });
    const reviewBody = await reviewResponse.json();
    assert.equal(reviewResponse.status, 200);
    assert.equal(reviewBody.data.decision, "approved");
    assert.deepEqual(reviewArgs, {
      p_doctor_clinic_id: affiliationId,
      p_decision: "approved",
      p_reason: "Credentials checked in clinic",
    });
  });
});

test("non-admin users cannot list pending doctor affiliations", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({ data: false, error: null }),
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/doctor-affiliations/pending`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 403);
    assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
  });
});


test("doctor onboarding forwards validated identity and clinic details to the pending-affiliation RPC", async () => {
  let rpcCall;
  const doctorId = "29000000-0000-4000-8000-000000000009";
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor-user-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        rpcCall = { name, args };
        return { data: doctorId, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Synthetic Doctor",
        phoneE164: "+919876543210",
        professionalTitle: "Consultant",
        bio: "Synthetic profile for integration testing.",
        clinicId: "29000000-0000-4000-8000-000000000003",
        specializationId: "29000000-0000-4000-8000-000000000004",
        serviceName: "Consultation",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.doctor_id, doctorId);
    assert.equal(body.data.affiliation_status, "pending");
    assert.equal(rpcCall.name, "bootstrap_doctor_profile");
    assert.equal(rpcCall.args.p_phone_e164, "+919876543210");
    assert.equal(rpcCall.args.p_clinic_id, "29000000-0000-4000-8000-000000000003");
  });
});

test("doctor onboarding maps database constraints to 400, 404 and 409", async () => {
  let rpcError = { code: "23503", message: "clinic not found" };
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doc-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({ data: null, error: rpcError }),
    }),
  }), async (baseUrl) => {
    // 23503 -> 404
    const res404 = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Doctor Name",
        phoneE164: "+919876543210",
        clinicId: "29000000-0000-4000-8000-000000000003",
        specializationId: "29000000-0000-4000-8000-000000000004",
        serviceName: "General Consultation",
      }),
    });
    assert.equal(res404.status, 404);
    const body404 = await res404.json();
    assert.equal(body404.error.code, "CLINIC_OR_SPECIALTY_NOT_FOUND");

    // 23505 -> 409
    rpcError = { code: "23505", message: "duplicate profile" };
    const res409 = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Doctor Name",
        phoneE164: "+919876543210",
        clinicId: "29000000-0000-4000-8000-000000000003",
        specializationId: "29000000-0000-4000-8000-000000000004",
        serviceName: "General Consultation",
      }),
    });
    assert.equal(res409.status, 409);
    const body409 = await res409.json();
    assert.equal(body409.error.code, "CONFLICT");

    // 23514 -> 400 (Specialization is not offered by the selected clinic)
    rpcError = { code: "23514", message: "Specialization is not offered by the selected clinic" };
    const res400 = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Doctor Name",
        phoneE164: "+919876543210",
        clinicId: "29000000-0000-4000-8000-000000000003",
        specializationId: "29000000-0000-4000-8000-000000000004",
        serviceName: "General Consultation",
      }),
    });
    assert.equal(res400.status, 400);
    const body400 = await res400.json();
    assert.equal(body400.error.code, "INVALID_REQUEST");
    assert.equal(body400.error.message, "Specialization is not offered by the selected clinic");
  });
});

test("GET /api/v1/appointments/mine resolves correct role flags for doctor, clinic admin, and guest", async () => {
  function makeApp(roleType) {
    return createApp({
      verifyAccessToken: async () => ({ user: { id: "user-1" }, error: null }),
      createRpcClient: () => {
        const query = {
          select() { return this; },
          order() { return this; },
          eq() { return this; },
          limit() { return this; },
          then(resolve, reject) {
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return {
          rpc: async (name, args) => {
            if (name === "current_patient_id") {
              return { data: roleType === "patient" ? "patient-row-1" : null, error: null };
            }
            if (name === "current_user_has_role") {
              if (args.p_role === "doctor") return { data: roleType === "doctor", error: null };
              if (args.p_role === "clinic_admin") return { data: roleType === "clinic_admin", error: null };
            }
            return { data: null, error: null };
          },
          from: () => query,
        };
      },
    });
  }

  // Doctor role resolution
  await withServer(makeApp("doctor"), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer doc-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.data.actor, {
      isPatient: false,
      isDoctor: true,
      isClinicAdmin: false,
    });
  });

  // Clinic admin role resolution
  await withServer(makeApp("clinic_admin"), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.data.actor, {
      isPatient: false,
      isDoctor: false,
      isClinicAdmin: true,
    });
  });

  // Unlinked user role resolution
  await withServer(makeApp("none"), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer guest-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.data.actor, {
      isPatient: false,
      isDoctor: false,
      isClinicAdmin: false,
    });
  });
});

test("GET /api/v1/appointments/mine rejects unauthenticated requests with 401", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("invalid token") }),
  }), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error.code, "AUTH_REQUIRED");
  });
});

test("GET /api/v1/appointments/mine enforces no-store caching and prevents conditional 304 re-use", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "user-1" }, error: null }),
    createRpcClient: () => {
      const query = {
        select() { return this; },
        order() { return this; },
        eq() { return this; },
        limit() { return this; },
        then(resolve, reject) {
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return {
        rpc: async () => ({ data: null, error: null }),
        from: () => query,
      };
    },
  }), async (baseUrl) => {
    const firstRes = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(firstRes.status, 200);
    assert.equal(firstRes.headers.get("cache-control"), "private, no-store");
    const etag = firstRes.headers.get("etag");

    // Second request with conditional header must still return 200 (not 304) due to no-store
    const secondRes = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: {
        Authorization: "Bearer valid-token",
        ...(etag ? { "If-None-Match": etag } : {}),
      },
    });
    assert.equal(secondRes.status, 200);
    assert.equal(secondRes.headers.get("cache-control"), "private, no-store");
  });
});

test("GET /api/v1/appointments/mine uses schema-valid select columns and enriches RLS-masked patient services via public views", async () => {
  let capturedSelect = "";
  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-user-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "current_patient_id") return { data: "patient-row-1", error: null };
        if (name === "current_user_has_role") return { data: false, error: null };
        return { data: null, error: null };
      },
      from(table) {
        const query = {
          select(cols) {
            if (table === "appointments") capturedSelect = cols;
            return this;
          },
          order() { return this; },
          eq() { return this; },
          in() { return this; },
          limit() { return this; },
          then(resolve, reject) {
            const payload = {
              appointments: [{
                id: "appt-1",
                booking_reference: "MED-2026-0001",
                scheduled_start_at: "2026-12-07T09:00:00Z",
                scheduled_end_at: "2026-12-07T09:30:00Z",
                clinic_timezone: "Asia/Kolkata",
                status: "confirmed",
                confirmation_mode_snapshot: "instant",
                pending_expires_at: null,
                cancelled_at: null,
                completed_at: null,
                no_show_at: null,
                doctor_clinic_service_id: "svc-1",
                patient: { full_name: "Demo Patient", phone_e164: "+919800000001" },
                service: null,
              }],
              public_doctor_services: [{
                id: "svc-1",
                doctor_clinic_id: "dc-1",
                doctor_id: "doc-1",
                clinic_id: "clinic-1",
                display_name: "General Medical Consultation [Demo]",
                duration_minutes: 30,
                consultation_fee: null,
              }],
              public_clinics: [{
                id: "clinic-1",
                name: "Metro Health Center",
                city: "Bengaluru",
                address_line1: "100 Innovation Boulevard",
                timezone: "Asia/Kolkata",
              }],
              public_doctor_clinics: [{
                doctor_clinic_id: "dc-1",
                doctor_id: "doc-1",
                clinic_id: "clinic-1",
                full_name: "Anita Sharma",
                professional_title: "MD, General Medicine",
              }],
            };
            return Promise.resolve({ data: payload[table] ?? [], error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(res.status, 200);
    assert.equal(capturedSelect.includes("price_amount"), false);
    assert.equal(capturedSelect.includes("price_currency"), false);
    assert.equal(capturedSelect.includes("profiles(id,full_name,professional_title)"), false);
    assert.equal(capturedSelect.includes("consultation_fee"), true);
    assert.equal(capturedSelect.includes("doctors(professional_title,profile:profiles(id,full_name))"), true);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.appointments.length, 1);
    const appt = body.data.appointments[0];
    assert.equal(appt.service.display_name, "General Medical Consultation [Demo]");
    assert.equal(appt.service.doctor_clinic.clinic.name, "Metro Health Center");
    assert.equal(appt.service.doctor_clinic.doctor.professional_title, "MD, General Medicine");
    assert.equal(appt.service.doctor_clinic.doctor.profile.full_name, "Anita Sharma");
  });
});

test("GET /api/v1/appointments/mine logs sanitized metadata without secrets when database query fails", async () => {
  const originalConsoleError = console.error;
  const loggedMessages = [];
  console.error = (...args) => loggedMessages.push(args.join(" "));

  try {
    const app = createApp({
      verifyAccessToken: async () => ({ user: { id: "user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async () => ({ data: null, error: null }),
        from() {
          const query = {
            select() { return this; },
            order() { return this; },
            eq() { return this; },
            limit() { return this; },
            then(resolve, reject) {
              return Promise.resolve({
                data: null,
                error: { code: "42703", message: "column does not exist", details: null, hint: null },
              }).then(resolve, reject);
            },
          };
          return query;
        },
      }),
    });

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
        headers: { Authorization: "Bearer secret-jwt-token-do-not-log" },
      });
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.error.code, "INTERNAL_SERVER_ERROR");
    });

    assert.equal(loggedMessages.length, 1);
    assert.equal(loggedMessages[0].includes("42703"), true);
    assert.equal(loggedMessages[0].includes("/mine"), true);
    assert.equal(loggedMessages[0].includes("secret-jwt-token-do-not-log"), false);
  } finally {
    console.error = originalConsoleError;
  }
});

test("GET /api/v1/appointments/mine still returns HTTP 200 with original appointments when public-view enrichment fails", async () => {
  const originalAppointment = {
    id: "appt-fallback-1",
    booking_reference: "MED-2026-0002",
    scheduled_start_at: "2026-12-08T10:00:00Z",
    scheduled_end_at: "2026-12-08T10:30:00Z",
    clinic_timezone: "Asia/Kolkata",
    status: "pending",
    confirmation_mode_snapshot: "manual",
    pending_expires_at: null,
    cancelled_at: null,
    completed_at: null,
    no_show_at: null,
    doctor_clinic_service_id: "svc-unavailable",
    patient: { full_name: "Demo Patient", phone_e164: "+919800000001" },
    service: null,
  };

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-user-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "current_patient_id") return { data: "patient-row-1", error: null };
        if (name === "current_user_has_role") return { data: false, error: null };
        return { data: null, error: null };
      },
      from(table) {
        const query = {
          select() { return this; },
          order() { return this; },
          eq() { return this; },
          in() { return this; },
          limit() { return this; },
          then(resolve, reject) {
            if (table === "appointments") {
              return Promise.resolve({ data: [originalAppointment], error: null }).then(resolve, reject);
            }
            return Promise.resolve({
              data: null,
              error: { code: "42501", message: "public view enrichment unavailable" },
            }).then(resolve, reject);
          },
        };
        return query;
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/mine`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.appointments.length, 1);
    assert.deepEqual(body.data.appointments[0], originalAppointment);
  });
});
