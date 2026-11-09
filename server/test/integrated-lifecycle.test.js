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

// -----------------------------------------------------------------------------
// Scenario A: Instant Confirmation -> Confirmed -> Complete Lifecycle
// -----------------------------------------------------------------------------
test("Scenario A: Instant booking creates confirmed appointment and doctor/staff completes it", async () => {
  const serviceId = "25000000-0000-4000-8000-000000000001";
  const appointmentId = "27000000-0000-4000-8000-000000000001";

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "user-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "create_appointment") {
            assert.equal(args.p_service_id, serviceId);
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  booking_reference: "APT-20261109-INST",
                  appointment_status: "confirmed",
                  confirmation_mode_snapshot: "instant",
                  scheduled_start_at: args.p_requested_start_at,
                },
              ],
              error: null,
            };
          }
          if (name === "complete_appointment") {
            assert.equal(args.p_appointment_id, appointmentId);
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  appointment_status: "completed",
                  completed_at: new Date().toISOString(),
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
      // 1. Patient creates appointment under instant policy
      const bookRes = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: "POST",
        headers: {
          Authorization: "Bearer patient-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          serviceId,
          startAt: "2026-11-10T10:00:00+05:30",
          idempotencyKey: "test-idempotency-key-scenario-a-01",
        }),
      });
      const bookBody = await bookRes.json();
      assert.equal(bookRes.status, 201);
      assert.equal(bookBody.data.appointment_status, "confirmed");
      assert.equal(bookBody.data.confirmation_mode_snapshot, "instant");

      // 2. Doctor / Staff marks appointment complete
      const completeRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/complete`, {
        method: "POST",
        headers: { Authorization: "Bearer doctor-token" },
      });
      const completeBody = await completeRes.json();
      assert.equal(completeRes.status, 200);
      assert.equal(completeBody.data.appointment_status, "completed");
    },
  );
});

// -----------------------------------------------------------------------------
// Scenario B: Doctor Approval Workflow -> Pending -> Approve / Reject
// -----------------------------------------------------------------------------
test("Scenario B1: Approval-required booking creates pending_approval appointment and doctor approves it", async () => {
  const serviceId = "25000000-0000-4000-8000-000000000002";
  const appointmentId = "27000000-0000-4000-8000-000000000002";

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "user-2" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "create_appointment") {
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  booking_reference: "APT-20261109-APPR",
                  appointment_status: "pending_approval",
                  confirmation_mode_snapshot: "doctor_approval",
                  pending_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
                },
              ],
              error: null,
            };
          }
          if (name === "approve_appointment") {
            assert.equal(args.p_appointment_id, appointmentId);
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  appointment_status: "confirmed",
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
      // 1. Patient books under doctor approval policy
      const bookRes = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: "POST",
        headers: {
          Authorization: "Bearer patient-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          serviceId,
          startAt: "2026-11-10T14:00:00+05:30",
          idempotencyKey: "test-idempotency-key-scenario-b-01",
        }),
      });
      const bookBody = await bookRes.json();
      assert.equal(bookRes.status, 201);
      assert.equal(bookBody.data.appointment_status, "pending_approval");

      // 2. Doctor approves pending appointment
      const approveRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/approve`, {
        method: "POST",
        headers: { Authorization: "Bearer doctor-token" },
      });
      const approveBody = await approveRes.json();
      assert.equal(approveRes.status, 200);
      assert.equal(approveBody.data.appointment_status, "confirmed");
    },
  );
});

test("Scenario B2: Approval-required booking can be rejected by doctor with reason", async () => {
  const appointmentId = "27000000-0000-4000-8000-000000000003";
  let capturedReason = null;

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "doctor-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "reject_appointment") {
            assert.equal(args.p_appointment_id, appointmentId);
            capturedReason = args.p_reason;
            return {
              data: [
                {
                  appointment_id: appointmentId,
                  appointment_status: "rejected",
                  rejection_reason: args.p_reason,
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
      const rejectRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reject`, {
        method: "POST",
        headers: {
          Authorization: "Bearer doctor-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reason: "Emergency surgery during this slot",
        }),
      });
      const rejectBody = await rejectRes.json();
      assert.equal(rejectRes.status, 200);
      assert.equal(rejectBody.data.appointment_status, "rejected");
      assert.equal(capturedReason, "Emergency surgery during this slot");
    },
  );
});

// -----------------------------------------------------------------------------
// Scenario C: Cancellation Cutoff Enforcement
// -----------------------------------------------------------------------------
test("Scenario C: Cancellation cutoff passed returns 409 CANCELLATION_CUTOFF_PASSED", async () => {
  const appointmentId = "27000000-0000-4000-8000-000000000004";

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "cancel_appointment") {
            return {
              data: null,
              error: {
                code: "55000",
                message: "CANCELLATION_CUTOFF_PASSED: cannot cancel within policy cutoff window",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const cancelRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/cancel`, {
        method: "POST",
        headers: {
          Authorization: "Bearer patient-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          idempotencyKey: "test-idempotency-key-scenario-c-01",
        }),
      });
      const cancelBody = await cancelRes.json();
      assert.equal(cancelRes.status, 409);
      assert.equal(cancelBody.error.code, "CANCELLATION_CUTOFF_PASSED");
    },
  );
});

// -----------------------------------------------------------------------------
// Scenario D: Rescheduling
// -----------------------------------------------------------------------------
test("Scenario D: Reschedule creates new appointment with original policy snapshot", async () => {
  const originalAppointmentId = "27000000-0000-4000-8000-000000000005";
  const newAppointmentId = "27000000-0000-4000-8000-000000000006";

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name, args) => {
          if (name === "reschedule_appointment") {
            assert.equal(args.p_original_appointment_id, originalAppointmentId);
            return {
              data: [
                {
                  appointment_id: newAppointmentId,
                  booking_reference: "APT-20261109-RSCH",
                  appointment_status: "confirmed",
                  confirmation_mode_snapshot: "instant",
                  scheduled_start_at: args.p_requested_start_at,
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
      const reschRes = await fetch(`${baseUrl}/api/v1/appointments/${originalAppointmentId}/reschedule`, {
        method: "POST",
        headers: {
          Authorization: "Bearer patient-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          startAt: "2026-11-12T11:00:00+05:30",
          idempotencyKey: "test-idempotency-key-scenario-d-01",
          reason: "Schedule conflict with work meeting",
        }),
      });
      const reschBody = await reschRes.json();
      assert.equal(reschRes.status, 201);
      assert.equal(reschBody.data.appointment_id, newAppointmentId);
      assert.equal(reschBody.data.appointment_status, "confirmed");
    },
  );
});

// -----------------------------------------------------------------------------
// Scenario E: Cross-role & Cross-clinic Authorization Rejection
// -----------------------------------------------------------------------------
test("Scenario E: Unauthorized cross-role or cross-clinic action returns 403 FORBIDDEN", async () => {
  const foreignAppointmentId = "27000000-0000-4000-8000-000000000099";

  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "unauthorized-user" }, error: null }),
      createRpcClient: () => ({
        rpc: async (name) => {
          if (name === "complete_appointment") {
            return {
              data: null,
              error: {
                code: "42501",
                message: "insufficient_privilege: actor does not belong to this clinic or appointment",
              },
            };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        },
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/appointments/${foreignAppointmentId}/complete`, {
        method: "POST",
        headers: { Authorization: "Bearer unauthorized-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.error.code, "FORBIDDEN");
    },
  );
});
