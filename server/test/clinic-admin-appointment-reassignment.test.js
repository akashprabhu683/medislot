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

const appointmentId = "31000000-0000-4000-8000-000000000001";
const doctorId1 = "23000000-0000-4000-8000-000000000001";
const doctorId2 = "23000000-0000-4000-8000-000000000002";
const clinicId = "21000000-0000-4000-8000-000000000001";
const serviceId = "26000000-0000-4000-8000-000000000002";

test("clinic-admin: POST /api/v1/appointments/:id/reassign successfully reassigns to an eligible doctor", async () => {
  let rpcCall = null;
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "reassign_appointment") {
            rpcCall = args;
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  booking_reference: "MED-TEST1234",
                  previous_doctor_id: doctorId1,
                  new_doctor_id: doctorId2,
                  clinic_id: clinicId,
                  doctor_clinic_service_id: serviceId,
                  scheduled_start_at: "2026-11-30T10:00:00.000Z",
                  scheduled_end_at: "2026-11-30T10:30:00.000Z",
                  status: "confirmed",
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
      const res = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetDoctorId: doctorId2,
          reason: "Dr. Sharma called in sick; reassigning to on-duty cardiologist Dr. Patel.",
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.appointment_id, appointmentId);
      assert.equal(body.data.previous_doctor_id, doctorId1);
      assert.equal(body.data.new_doctor_id, doctorId2);
      assert.deepEqual(rpcCall, {
        p_appointment_id: appointmentId,
        p_target_doctor_id: doctorId2,
        p_reason: "Dr. Sharma called in sick; reassigning to on-duty cardiologist Dr. Patel.",
        p_target_service_id: null,
      });
    },
  );
});

test("clinic-admin: POST /api/v1/appointments/:id/reassign rejects unauthorized clinic access with 403", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "unauthorized-admin" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "reassign_appointment") {
            return {
              data: null,
              error: {
                code: "42501",
                message: "You do not administer the clinic for this appointment",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer unauthorized-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetDoctorId: doctorId2,
          reason: "Unauthorized attempt",
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "FORBIDDEN");
    },
  );
});

test("clinic-admin: POST /api/v1/appointments/:id/reassign rejects inactive affiliation with 400", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "reassign_appointment") {
            return {
              data: null,
              error: {
                code: "22023",
                message: "The target doctor does not have an active approved affiliation or compatible service at this clinic",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetDoctorId: doctorId2,
          reason: "Assigning to doctor with deactivated affiliation",
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "INVALID_REQUEST");
    },
  );
});

test("clinic-admin: POST /api/v1/appointments/:id/reassign rejects specialization mismatch with 400", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "reassign_appointment") {
            assert.equal(args.p_target_service_id, serviceId);
            return {
              data: null,
              error: {
                code: "22023",
                message: "The selected target service is not active, does not match the appointment specialization, or is not offered by the doctor at this clinic",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetDoctorId: doctorId2,
          targetServiceId: serviceId,
          reason: "Attempting to assign cardiology appointment to pediatric service",
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "INVALID_REQUEST");
    },
  );
});

test("clinic-admin: POST /api/v1/appointments/:id/reassign rejects unavailable/conflicting slot with 409", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "reassign_appointment") {
            return {
              data: null,
              error: {
                code: "23P01",
                message: "The target doctor is not available for this appointment slot",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetDoctorId: doctorId2,
          reason: "Assigning to double-booked doctor",
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 409);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "SLOT_UNAVAILABLE");
    },
  );
});

test("clinic-admin: POST /api/v1/appointments/:id/reassign validates required parameters", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: () => ({ rpc: async () => ({ data: null, error: null }) }),
    }),
    async (baseUrl) => {
      // 1. Missing reason
      const res1 = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetDoctorId: doctorId2 }),
      });
      assert.equal(res1.status, 400);
      const body1 = await res1.json();
      assert.equal(body1.error.code, "INVALID_REQUEST");

      // 2. Non-UUID doctor ID
      const res2 = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reassign`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetDoctorId: "not-a-uuid", reason: "Valid reason" }),
      });
      assert.equal(res2.status, 400);
      const body2 = await res2.json();
      assert.equal(body2.error.code, "INVALID_REQUEST");
    },
  );
});
