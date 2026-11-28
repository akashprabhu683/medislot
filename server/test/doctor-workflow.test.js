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

test("doctor-affiliations: non-doctor returns isDoctor false and empty affiliations", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-user-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "current_user_has_role" && args?.p_role === "doctor") {
          return { data: false, error: null };
        }
        if (name === "current_doctor_id") {
          return { data: null, error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/mine`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.isDoctor, false);
    assert.equal(body.data.doctor, null);
    assert.deepEqual(body.data.affiliations, []);
  });
});

test("doctor-affiliations: doctor returns profile and multiple clinic affiliations with status", async () => {
  const doctorId = "23000000-0000-4000-8000-000000000001";
  const clinic1Id = "c1111111-0000-4000-8000-000000000001";
  const clinic2Id = "c2222222-0000-4000-8000-000000000002";

  const doctorProfile = {
    id: doctorId,
    professional_title: "Consultant Cardiologist",
    bio: "Senior heart specialist",
    profile: {
      id: "user-dr-1",
      full_name: "Dr. Anita Sharma",
      email: "dr.sharma@example.medislot.test",
      phone_e164: "+919876543210",
    },
  };

  const affiliations = [
    {
      id: "aff-1",
      clinic_id: clinic1Id,
      verification_status: "approved",
      is_active: true,
      created_at: "2026-11-08T10:00:00Z",
      services: [
        {
          id: "srv-1",
          specialization_id: "spec-1",
          display_name: "General Consultation",
          consultation_fee: 500,
          duration_minutes: 30,
        },
      ],
    },
    {
      id: "aff-2",
      clinic_id: clinic2Id,
      verification_status: "pending",
      is_active: false,
      created_at: "2026-11-09T08:00:00Z",
      services: [
        {
          id: "srv-2",
          specialization_id: "spec-2",
          display_name: "Cardiology Review",
          consultation_fee: 800,
          duration_minutes: 45,
        },
      ],
    },
  ];

  const clinics = [
    { id: clinic1Id, name: "Metro Health Center", city: "Bengaluru", timezone: "Asia/Kolkata" },
    { id: clinic2Id, name: "Sunrise Specialty Clinic", city: "Chennai", timezone: "Asia/Kolkata" },
  ];

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-dr-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "current_user_has_role" && args?.p_role === "doctor") {
          return { data: true, error: null };
        }
        if (name === "current_doctor_id") {
          return { data: doctorId, error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
      from: (table) => {
        if (table === "doctors") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: doctorProfile, error: null }),
              }),
            }),
          };
        }
        if (table === "doctor_clinics") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({ data: affiliations, error: null }),
              }),
            }),
          };
        }
        if (table === "public_clinics") {
          return {
            select: async () => ({ data: clinics, error: null }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/mine`, {
      headers: { Authorization: "Bearer doctor-token" },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.isDoctor, true);
    assert.equal(body.data.doctor.full_name, "Dr. Anita Sharma");
    assert.equal(body.data.doctor.professional_title, "Consultant Cardiologist");
    assert.equal(body.data.affiliations.length, 2);

    const aff1 = body.data.affiliations[0];
    assert.equal(aff1.clinic_name, "Metro Health Center");
    assert.equal(aff1.verification_status, "approved");
    assert.equal(aff1.is_active, true);
    assert.equal(aff1.services[0].display_name, "General Consultation");

    const aff2 = body.data.affiliations[1];
    assert.equal(aff2.clinic_name, "Sunrise Specialty Clinic");
    assert.equal(aff2.verification_status, "pending");
    assert.equal(aff2.is_active, false);
  });
});

test("doctor appointment decision: approval and rejection call dedicated RPCs", async () => {
  const calls = [];
  const appointmentId = "27000000-0000-4000-8000-000000000001";

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-dr-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        calls.push({ name, args });
        if (name === "approve_appointment") {
          return { data: [{ appointment_id: args.p_appointment_id, appointment_status: "confirmed" }], error: null };
        }
        if (name === "reject_appointment") {
          return { data: [{ appointment_id: args.p_appointment_id, appointment_status: "rejected" }], error: null };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    // 1. Approve
    const approveRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/approve`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token" },
    });
    const approveBody = await approveRes.json();
    assert.equal(approveRes.status, 200);
    assert.equal(approveBody.data.appointment_status, "confirmed");

    // 2. Reject with reason
    const rejectRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/reject`, {
      method: "POST",
      headers: {
        Authorization: "Bearer doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Emergency procedure conflict" }),
    });
    const rejectBody = await rejectRes.json();
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectBody.data.appointment_status, "rejected");

    assert.equal(calls.length, 2);
    assert.equal(calls[0].name, "approve_appointment");
    assert.equal(calls[1].name, "reject_appointment");
    assert.equal(calls[1].args.p_reason, "Emergency procedure conflict");
  });
});

test("doctor outcome: complete and no-show handle early no-show rejection safely", async () => {
  const appointmentId = "27000000-0000-4000-8000-000000000001";

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-dr-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "complete_appointment") {
          return { data: [{ appointment_id: args.p_appointment_id, appointment_status: "completed" }], error: null };
        }
        if (name === "mark_appointment_no_show") {
          // Simulate the 15-minute rule failure from Postgres
          const error = new Error("NO_SHOW_NOT_YET_ELIGIBLE");
          error.code = "55000";
          return { data: null, error };
        }
        throw new Error(`Unexpected RPC: ${name}`);
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    // 1. Complete
    const completeRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/complete`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token" },
    });
    const completeBody = await completeRes.json();
    assert.equal(completeRes.status, 200);
    assert.equal(completeBody.data.appointment_status, "completed");

    // 2. Premature No-show returns 409 NO_SHOW_NOT_YET_ELIGIBLE
    const noShowRes = await fetch(`${baseUrl}/api/v1/appointments/${appointmentId}/no-show`, {
      method: "POST",
      headers: { Authorization: "Bearer doctor-token" },
    });
    const noShowBody = await noShowRes.json();
    assert.equal(noShowRes.status, 409);
    assert.equal(noShowBody.error.code, "NO_SHOW_NOT_YET_ELIGIBLE");
  });
});
