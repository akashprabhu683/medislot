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
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

const clinicId = "21000000-0000-4000-8000-000000000001";
const affiliationId = "24000000-0000-4000-8000-000000000001";
const sessions = [{
  weekday: 1,
  starts_at_local: "09:00",
  ends_at_local: "17:00",
  effective_from: "2026-11-09",
  effective_to: null,
}];

test("clinic operating-hours route forwards validated sessions to the scoped RPC", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "clinic-admin" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return { data: { clinic_id: clinicId, saved: true, conflicts: [], conflict_count: 0 }, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/clinics/${clinicId}/operating-hours`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer verified-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessions }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.saved, true);
    assert.equal(call.accessToken, "verified-token");
    assert.equal(call.name, "replace_clinic_operating_sessions");
    assert.deepEqual(call.args, { p_clinic_id: clinicId, p_sessions: sessions });
  });
});

test("doctor weekly schedule route forwards the affiliation and validated sessions", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return { data: { doctor_clinic_id: affiliationId, saved: true, conflicts: [], conflict_count: 0 }, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/weekly-schedule`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessions }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.saved, true);
    assert.equal(call.name, "replace_doctor_schedules");
    assert.equal(call.accessToken, "doctor-token");
    assert.equal(call.args.p_doctor_clinic_id, affiliationId);
  });
});

test("schedule management rejects invalid IDs and malformed local times before database access", async () => {
  let rpcCalled = false;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => {
        rpcCalled = true;
        return { data: {}, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/clinics/not-a-uuid/operating-hours`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessions: [{ ...sessions[0], starts_at_local: "25:90" }] }),
    });
    assert.equal(response.status, 400);
    assert.equal(rpcCalled, false);
  });
});

test("schedule management requires authentication", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("invalid") }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/weekly-schedule`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessions }),
    });
    assert.equal(response.status, 401);
  });
});


test("schedule targets are loaded through an authenticated caller-scoped RPC", async () => {
  let receivedToken;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "clinic-admin" }, error: null }),
    createRpcClient: (accessToken) => {
      receivedToken = accessToken;
      return {
        rpc: async (name) => {
          assert.equal(name, "list_my_schedule_targets");
          return {
            data: { clinics: [{ clinic_id: clinicId }], doctor_affiliations: [] },
            error: null,
          };
        },
      };
    },
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/targets`, {
      headers: { Authorization: "Bearer verified-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(receivedToken, "verified-token");
    assert.equal(body.data.clinics[0].clinic_id, clinicId);
  });
});


test("schedule mutation maps database authorization and validation failures safely", async () => {
  let rpcError = { code: "42501", message: "internal permission detail" };
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "user" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({ data: null, error: rpcError }),
    }),
  }), async (baseUrl) => {
    const url = `${baseUrl}/api/v1/schedules/clinics/${clinicId}/operating-hours`;
    const options = {
      method: "PUT",
      headers: {
        Authorization: "Bearer verified-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessions }),
    };
    const forbidden = await fetch(url, options);
    const forbiddenBody = await forbidden.json();
    assert.equal(forbidden.status, 403);
    assert.equal(forbiddenBody.error.code, "SCHEDULE_FORBIDDEN");
    assert.equal(forbiddenBody.error.message.includes("internal permission detail"), false);

    rpcError = { code: "22023", message: "raw SQL validation detail" };
    const invalid = await fetch(url, options);
    const invalidBody = await invalid.json();
    assert.equal(invalid.status, 400);
    assert.equal(invalidBody.error.code, "INVALID_SCHEDULE");
    assert.equal(invalidBody.error.message.includes("raw SQL validation detail"), false);
  });
});


test("clinic booking policy route forwards validated policy values to the trusted RPC", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "clinic-admin" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return {
          data: {
            clinic_id: clinicId,
            confirmation_mode: "doctor_approval",
            patient_cancellation_cutoff_minutes: 180,
            policy_version: 2,
          },
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/clinics/${clinicId}/booking-policy`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        confirmationMode: "doctor_approval",
        patientCancellationCutoffMinutes: 180,
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.policy_version, 2);
    assert.equal(call.name, "update_clinic_booking_policy");
    assert.equal(call.accessToken, "admin-token");
    assert.deepEqual(call.args, {
      p_clinic_id: clinicId,
      p_confirmation_mode: "doctor_approval",
      p_patient_cancellation_cutoff_minutes: 180,
    });
  });
});

test("clinic booking policy route rejects unsupported confirmation modes and cutoff values", async () => {
  let rpcCalled = false;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "user" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => {
        rpcCalled = true;
        return { data: {}, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/clinics/${clinicId}/booking-policy`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        confirmationMode: "automatic",
        patientCancellationCutoffMinutes: 999999,
      }),
    });
    assert.equal(response.status, 400);
    assert.equal(rpcCalled, false);
  });
});

test("doctor weekly schedule route forwards sessions with break intervals", async () => {
  let call;
  const sessionsWithBreaks = [{
    weekday: 1,
    starts_at_local: "09:00",
    ends_at_local: "17:00",
    effective_from: "2026-11-09",
    effective_to: null,
    breaks: [{
      starts_at_local: "13:00",
      ends_at_local: "14:00",
      label: "Lunch break",
    }],
  }];

  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return { data: { doctor_clinic_id: affiliationId, saved: true, conflicts: [], conflict_count: 0 }, error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/weekly-schedule`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessions: sessionsWithBreaks }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.saved, true);
    assert.equal(call.name, "replace_doctor_schedules");
    assert.equal(call.args.p_sessions[0].breaks[0].starts_at_local, "13:00");
    assert.equal(call.args.p_sessions[0].breaks[0].ends_at_local, "14:00");
    assert.equal(call.args.p_sessions[0].breaks[0].label, "Lunch break");
  });
});

test("doctor weekly schedule rejects breaks outside working hours or with invalid times", async () => {
  let rpcCalled = false;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => {
        rpcCalled = true;
        return { data: {}, error: null };
      },
    }),
  }), async (baseUrl) => {
    // Break ends after session ends
    const response1 = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/weekly-schedule`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sessions: [{
          weekday: 1,
          starts_at_local: "09:00",
          ends_at_local: "17:00",
          effective_from: "2026-11-09",
          effective_to: null,
          breaks: [{ starts_at_local: "16:00", ends_at_local: "18:00" }],
        }],
      }),
    });
    assert.equal(response1.status, 400);

    // Break start >= break end
    const response2 = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/weekly-schedule`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sessions: [{
          weekday: 1,
          starts_at_local: "09:00",
          ends_at_local: "17:00",
          effective_from: "2026-11-09",
          effective_to: null,
          breaks: [{ starts_at_local: "14:00", ends_at_local: "13:00" }],
        }],
      }),
    });
    assert.equal(response2.status, 400);
    assert.equal(rpcCalled, false);
  });
});

test("doctor unavailable dates route adds an unavailable date through the trusted RPC", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return {
          data: {
            doctor_clinic_id: affiliationId,
            exception_date: "2026-12-01",
            reason: "Medical conference",
            saved: true,
            conflicts: [],
            conflict_count: 0,
          },
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/unavailable-dates`, {
      method: "POST",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        date: "2026-12-01",
        reason: "Medical conference",
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.saved, true);
    assert.equal(call.name, "add_doctor_unavailable_date");
    assert.equal(call.args.p_doctor_clinic_id, affiliationId);
    assert.equal(call.args.p_date, "2026-12-01");
    assert.equal(call.args.p_reason, "Medical conference");
  });
});

test("doctor unavailable dates route removes an unavailable date", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "doctor" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return {
          data: {
            doctor_clinic_id: affiliationId,
            exception_date: "2026-12-01",
            removed: true,
          },
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/schedules/doctor-affiliations/${affiliationId}/unavailable-dates/2026-12-01`, {
      method: "DELETE",
      headers: {
        Authorization: "Bearer doctor-token",
      },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.removed, true);
    assert.equal(call.name, "remove_doctor_unavailable_date");
    assert.equal(call.args.p_doctor_clinic_id, affiliationId);
    assert.equal(call.args.p_date, "2026-12-01");
  });
});

