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

const clinicId = "21000000-0000-4000-8000-000000000001";
const affiliationId = "24000000-0000-4000-8000-000000000001";
const doctorId = "23000000-0000-4000-8000-000000000001";
const serviceId = "26000000-0000-4000-8000-000000000001";

test("clinic-admin: GET /api/v1/doctor-affiliations/roster returns doctor roster for clinic admin", async () => {
  let rpcCalls = [];
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          rpcCalls.push({ name, args });
          if (name === "current_user_has_role") {
            assert.equal(args.p_role, "clinic_admin");
            return { data: true, error: null };
          }
          if (name === "list_clinic_doctor_roster") {
            return {
              data: [
                {
                  affiliation_id: affiliationId,
                  clinic_id: clinicId,
                  clinic_name: "Sunrise Health Clinic",
                  doctor_id: doctorId,
                  doctor_full_name: "Dr. Asha Rao",
                  professional_title: "Consultant Cardiologist",
                  email: "asha.rao@example.com",
                  phone_e164: "+919876543210",
                  verification_status: "approved",
                  is_active: true,
                  services: [
                    {
                      id: serviceId,
                      display_name: "General Consultation",
                      consultation_fee: 500,
                      duration_minutes: 30,
                      slot_interval_minutes: 30,
                      is_active: true,
                    },
                  ],
                },
              ],
              error: null,
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/roster`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.roster.length, 1);
      assert.equal(body.data.roster[0].doctor_full_name, "Dr. Asha Rao");
      assert.equal(body.data.roster[0].services.length, 1);
      assert.equal(body.data.roster[0].services[0].consultation_fee, 500);
    },
  );
});

test("clinic-admin: GET /api/v1/doctor-affiliations/roster rejects non-clinic-admin callers with 403", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "patient-user" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "current_user_has_role") {
            return { data: false, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/roster`, {
        headers: { Authorization: "Bearer patient-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
    },
  );
});

test("clinic-admin: PATCH /api/v1/doctor-affiliations/:id/status updates affiliation active status", async () => {
  let statusCall = null;
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "set_doctor_affiliation_active_status") {
            statusCall = args;
            return { data: args.p_doctor_clinic_id, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/status`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ isActive: false, reason: "On extended clinical sabbatical" }),
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.affiliation_id, affiliationId);
      assert.equal(body.data.is_active, false);
      assert.deepEqual(statusCall, {
        p_doctor_clinic_id: affiliationId,
        p_is_active: false,
        p_reason: "On extended clinical sabbatical",
      });
    },
  );
});

test("clinic-admin: PATCH /api/v1/doctor-affiliations/:id/status validates UUID and isActive payload", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({ rpc: async () => ({ data: null, error: null }) }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/not-a-uuid/status`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ isActive: "yes" }),
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "INVALID_REQUEST");
    },
  );
});

test("clinic-admin: PATCH /api/v1/doctor-affiliations/:id/services/:serviceId updates service attributes", async () => {
  let serviceCall = null;
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "manage_doctor_clinic_service") {
            serviceCall = args;
            return { data: args.p_service_id, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/services/${serviceId}`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          consultationFee: 750,
          durationMinutes: 45,
          slotIntervalMinutes: 45,
          isActive: true,
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.service_id, serviceId);
      assert.equal(body.data.consultationFee, 750);
      assert.equal(body.data.durationMinutes, 45);
      assert.deepEqual(serviceCall, {
        p_service_id: serviceId,
        p_consultation_fee: 750,
        p_duration_minutes: 45,
        p_slot_interval_minutes: 45,
        p_is_active: true,
      });
    },
  );
});

test("clinic-admin: PATCH /api/v1/doctor-affiliations/:id/services/:serviceId validates input constraints", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({ rpc: async () => ({ data: null, error: null }) }),
    }),
    async (baseUrl) => {
      // Invalid negative fee
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/services/${serviceId}`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ consultationFee: -50 }),
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "INVALID_REQUEST");
    },
  );
});
