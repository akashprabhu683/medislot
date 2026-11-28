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
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

test("clinic-admin: GET /clinics lists assigned clinics for authorized admin", async () => {
  const clinicId = "21000000-0000-4000-8000-000000000001";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "current_user_has_role") {
            assert.equal(args.p_role, "clinic_admin");
            return { data: true, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
        from: (table) => {
          assert.equal(table, "clinics");
          return {
            select: () => ({
              order: () => Promise.resolve({
                data: [
                  {
                    id: clinicId,
                    name: "Sunrise Specialty Clinic",
                    city: "Bengaluru",
                    timezone: "Asia/Kolkata",
                    is_active: true,
                  },
                ],
                error: null,
              }),
            }),
          };
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/clinics`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.clinics.length, 1);
      assert.equal(body.data.clinics[0].name, "Sunrise Specialty Clinic");
    },
  );
});

test("clinic-admin: GET /clinics rejects non-admin users with 403", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "patient-user" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "current_user_has_role") {
            return { data: false, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/clinics`, {
        headers: { Authorization: "Bearer patient-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
    },
  );
});

test("clinic-admin: GET /pending doctor affiliations enriches specialization and service details", async () => {
  const affiliationId = "29000000-0000-4000-8000-000000000010";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-2" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "current_user_has_role") {
            assert.equal(args.p_role, "clinic_admin");
            return { data: true, error: null };
          }
          if (name === "list_pending_doctor_affiliations") {
            return {
              data: [
                {
                  affiliation_id: affiliationId,
                  doctor_id: "22000000-0000-4000-8000-000000000001",
                  clinic_id: "21000000-0000-4000-8000-000000000001",
                  clinic_name: "Sunrise Specialty Clinic",
                  doctor_full_name: "Dr. Ananya Sharma",
                  professional_title: "Consultant Cardiologist",
                  bio: "Experienced cardiologist",
                  requested_at: "2026-11-09T08:00:00.000Z",
                },
              ],
              error: null,
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
        from: (table) => {
          assert.equal(table, "doctor_clinic_services");
          return {
            select: () => ({
              in: () => Promise.resolve({
                data: [
                  {
                    doctor_clinic_id: affiliationId,
                    display_name: "Cardiology Consultation",
                    specialization: { id: "spec-1", name: "Cardiology" },
                  },
                ],
                error: null,
              }),
            }),
          };
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/pending`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.affiliations.length, 1);
      assert.equal(body.data.affiliations[0].doctor_full_name, "Dr. Ananya Sharma");
      assert.equal(body.data.affiliations[0].specialization_name, "Cardiology");
      assert.equal(body.data.affiliations[0].service_name, "Cardiology Consultation");
    },
  );
});

test("clinic-admin: review doctor affiliation forwards rejection decision and reason", async () => {
  const affiliationId = "29000000-0000-4000-8000-000000000011";
  let rpcArgs;
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-3" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "review_doctor_affiliation") {
            rpcArgs = args;
            return { data: affiliationId, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          decision: "rejected",
          reason: "Clinic department at maximum capacity",
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.decision, "rejected");
      assert.equal(rpcArgs.p_doctor_clinic_id, affiliationId);
      assert.equal(rpcArgs.p_decision, "rejected");
      assert.equal(rpcArgs.p_reason, "Clinic department at maximum capacity");
    },
  );
});

test("clinic-admin: booking policy and operating hours enforce clinic admin authorization", async () => {
  const clinicId = "21000000-0000-4000-8000-000000000001";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "unauthorized-user" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "update_clinic_booking_policy" || name === "replace_clinic_operating_sessions") {
            return { data: null, error: { code: "42501", message: "not allowed" } };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      // 1. Booking policy forbidden check
      const policyRes = await fetch(`${baseUrl}/api/v1/schedules/clinics/${clinicId}/booking-policy`, {
        method: "PUT",
        headers: {
          Authorization: "Bearer unauthorized-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationMode: "doctor_approval",
          patientCancellationCutoffMinutes: 60,
        }),
      });
      assert.equal(policyRes.status, 403);
      const policyBody = await policyRes.json();
      assert.equal(policyBody.error.code, "SCHEDULE_FORBIDDEN");

      // 2. Operating hours forbidden check
      const hoursRes = await fetch(`${baseUrl}/api/v1/schedules/clinics/${clinicId}/operating-hours`, {
        method: "PUT",
        headers: {
          Authorization: "Bearer unauthorized-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessions: [
            {
              weekday: 1,
              starts_at_local: "09:00",
              ends_at_local: "17:00",
              effective_from: "2026-11-10",
            },
          ],
        }),
      });
      assert.equal(hoursRes.status, 403);
      const hoursBody = await hoursRes.json();
      assert.equal(hoursBody.error.code, "SCHEDULE_FORBIDDEN");
    },
  );
});

test("clinic-admin: review doctor affiliation maps database errors to appropriate HTTP status codes", async () => {
  const affiliationId = "29000000-0000-4000-8000-000000000011";
  let rpcErrorCode = "42501";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "review_doctor_affiliation") {
            return { data: null, error: { code: rpcErrorCode, message: "Database constraint" } };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      // 1. 42501 -> 403 FORBIDDEN
      rpcErrorCode = "42501";
      const res403 = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: "POST",
        headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "approved" }),
      });
      assert.equal(res403.status, 403);
      const body403 = await res403.json();
      assert.equal(body403.error.code, "FORBIDDEN");

      // 2. P0002 -> 404 AFFILIATION_NOT_FOUND
      rpcErrorCode = "P0002";
      const res404 = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: "POST",
        headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "approved" }),
      });
      assert.equal(res404.status, 404);
      const body404 = await res404.json();
      assert.equal(body404.error.code, "AFFILIATION_NOT_FOUND");

      // 3. 55000 -> 409 ALREADY_REVIEWED
      rpcErrorCode = "55000";
      const res409 = await fetch(`${baseUrl}/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: "POST",
        headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "approved" }),
      });
      assert.equal(res409.status, 409);
      const body409 = await res409.json();
      assert.equal(body409.error.code, "ALREADY_REVIEWED");
    },
  );
});
