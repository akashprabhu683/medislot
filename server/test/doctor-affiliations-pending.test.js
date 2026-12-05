import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("pending affiliations: admin sees pending affiliations for both authorized clinics only", async () => {
  const adminClinics = new Set([
    "c1111111-0000-4000-8000-000000000001",
    "c2222222-0000-4000-8000-000000000002",
  ]);
  const dbRows = [
    {
      affiliation_id: "f9a56341-e91d-4a2c-a295-94f3743e1d54",
      doctor_id: "e8459238-6c91-4728-966c-e22e53c8fd29",
      clinic_id: "c1111111-0000-4000-8000-000000000001",
      clinic_name: "Metro Health Center",
      doctor_full_name: "Demo Doctor",
      verification_status: "pending",
    },
    {
      affiliation_id: "a563c784-b344-46da-935f-b8a41be960a2",
      doctor_id: "e8459238-6c91-4728-966c-e22e53c8fd29",
      clinic_id: "c2222222-0000-4000-8000-000000000002",
      clinic_name: "Sunrise Specialty Clinic",
      doctor_full_name: "Demo Doctor",
      verification_status: "pending",
    },
    {
      affiliation_id: "33333333-0000-4000-8000-000000000003",
      doctor_id: "e8459238-6c91-4728-966c-e22e53c8fd29",
      clinic_id: "c3333333-0000-4000-8000-000000000003",
      clinic_name: "Other Clinic",
      doctor_full_name: "Other Doctor",
      verification_status: "pending",
    },
    {
      affiliation_id: "44444444-0000-4000-8000-000000000004",
      doctor_id: "e8459238-6c91-4728-966c-e22e53c8fd29",
      clinic_id: "c1111111-0000-4000-8000-000000000001",
      clinic_name: "Metro Health Center",
      doctor_full_name: "Approved Doctor",
      verification_status: "approved",
    },
  ];

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-id", email: "admin.demo@example.medislot.test" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "current_user_has_role") return { data: true, error: null };
        if (name === "list_pending_doctor_affiliations") {
          return {
            data: dbRows.filter(
              (r) => r.verification_status === "pending" && adminClinics.has(r.clinic_id),
            ),
            error: null,
          };
        }
        return { data: null, error: null };
      },
      from: () => ({
        select: () => ({
          in: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/pending`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.affiliations.length, 2);
    const ids = body.data.affiliations.map((a) => a.affiliation_id);
    assert.ok(ids.includes("f9a56341-e91d-4a2c-a295-94f3743e1d54"));
    assert.ok(ids.includes("a563c784-b344-46da-935f-b8a41be960a2"));
    assert.ok(!ids.includes("33333333-0000-4000-8000-000000000003"));
    assert.ok(!ids.includes("44444444-0000-4000-8000-000000000004"));
  });
});

test("pending affiliations: non-admin user is rejected with 403", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-id", email: "patient.demo@example.medislot.test" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "current_user_has_role") return { data: false, error: null };
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/doctor-affiliations/pending`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
  });
});
