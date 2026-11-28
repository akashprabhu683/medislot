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

const clinicAId = "11111111-1111-4111-8111-111111111111"; // Administered by admin-user-1
const clinicBId = "22222222-2222-4222-8222-222222222222"; // Unadministered

const specCardiology = {
  id: "33333333-3333-4333-8333-333333333331",
  name: "Cardiology",
  description: "Heart and cardiovascular care",
  is_active: true,
};
const specDermatology = {
  id: "33333333-3333-4333-8333-333333333332",
  name: "Dermatology",
  description: "Skin, hair, and nail health",
  is_active: true,
};
const specPediatrics = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Pediatrics",
  description: "Infant and adolescent care",
  is_active: true,
};
const specNeurology = {
  id: "33333333-3333-4333-8333-333333333334",
  name: "Neurology",
  description: "Brain and nervous system care",
  is_active: true,
};

const allMockGlobalSpecs = [specCardiology, specDermatology, specPediatrics, specNeurology];

function createMockRpcClient({ isAdmin = true } = {}) {
  let clinicSpecializations = [
    {
      id: "cs-1",
      clinic_id: clinicAId,
      specialization_id: specCardiology.id,
      is_active: true,
      created_at: "2026-11-01T00:00:00Z",
      specialization: specCardiology,
    },
    {
      id: "cs-2",
      clinic_id: clinicAId,
      specialization_id: specPediatrics.id,
      is_active: true,
      created_at: "2026-11-01T00:00:00Z",
      specialization: specPediatrics,
    },
    {
      id: "cs-3",
      clinic_id: clinicBId,
      specialization_id: specDermatology.id,
      is_active: true,
      created_at: "2026-11-01T00:00:00Z",
      specialization: specDermatology,
    },
  ];

  const mockDoctorClinics = [
    { id: "dc-1", clinic_id: clinicAId, is_active: true },
  ];

  const mockDoctorServices = [
    { id: "dcs-1", doctor_clinic_id: "dc-1", specialization_id: specPediatrics.id, is_active: true },
  ];

  return () => ({
    rpc: async (name, args) => {
      if (name === "current_user_has_role") {
        if (args.p_role === "clinic_admin") {
          return { data: isAdmin, error: null };
        }
        return { data: false, error: null };
      }
      throw new Error(`Unexpected RPC: ${name}`);
    },
    from: (table) => {
      if (table === "clinic_admins") {
        return {
          select: () => ({
            eq: (field1, val1) => {
              if (field1 === "clinic_id") {
                return {
                  eq: (_field2, val2) => {
                    const match = val1 === clinicAId && val2 === true;
                    return Promise.resolve({ data: match ? [{ clinic_id: clinicAId }] : [], error: null });
                  },
                };
              }
              if (field1 === "is_active" && val1 === true) {
                return Promise.resolve({ data: [{ clinic_id: clinicAId }], error: null });
              }
              return Promise.resolve({ data: [], error: null });
            },
          }),
        };
      }
      if (table === "specializations") {
        return {
          select: () => ({
            eq: (_field, val) => {
              if (typeof val === "boolean") {
                return {
                  order: () => Promise.resolve({ data: allMockGlobalSpecs.filter((s) => s.is_active === val), error: null }),
                };
              }
              const found = allMockGlobalSpecs.filter((s) => s.id === val);
              return Promise.resolve({ data: found, error: null });
            },
          }),
        };
      }
      if (table === "clinic_specializations") {
        return {
          select: () => ({
            in: (_field, values) => ({
              eq: (_f2, val2) => {
                const filtered = clinicSpecializations.filter((cs) => values.includes(cs.clinic_id) && cs.is_active === val2);
                return Promise.resolve({ data: filtered, error: null });
              },
            }),
            eq: (_f1, v1) => ({
              eq: (_f2, v2) => {
                const found = clinicSpecializations.filter((cs) => cs.clinic_id === v1 && cs.specialization_id === v2);
                return Promise.resolve({ data: found, error: null });
              },
            }),
          }),
          insert: (row) => ({
            select: () => {
              const newRecord = {
                id: `cs-new-${Date.now()}`,
                ...row,
                specialization: allMockGlobalSpecs.find((s) => s.id === row.specialization_id),
              };
              clinicSpecializations.push(newRecord);
              return Promise.resolve({ data: [newRecord], error: null });
            },
          }),
          delete: () => ({
            eq: (_field, id) => {
              clinicSpecializations = clinicSpecializations.filter((cs) => cs.id !== id);
              return Promise.resolve({ data: [], error: null });
            },
          }),
          update: (updates) => ({
            eq: (_field, id) => {
              const item = clinicSpecializations.find((cs) => cs.id === id);
              if (item) Object.assign(item, updates);
              return Promise.resolve({ data: [item], error: null });
            },
          }),
        };
      }
      if (table === "doctor_clinics") {
        return {
          select: () => ({
            eq: (_f1, v1) => ({
              eq: (_f2, v2) => {
                const found = mockDoctorClinics.filter((dc) => dc.clinic_id === v1 && dc.is_active === v2);
                return Promise.resolve({ data: found, error: null });
              },
            }),
          }),
        };
      }
      if (table === "doctor_clinic_services") {
        return {
          select: () => ({
            eq: (_f1, v1) => ({
              eq: (_f2, v2) => ({
                in: (_f3, values) => {
                  const found = mockDoctorServices.filter((dcs) => dcs.specialization_id === v1 && dcs.is_active === v2 && values.includes(dcs.doctor_clinic_id));
                  return Promise.resolve({ data: found, error: null });
                },
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  });
}

test("1. Authorized clinic administrator can list their clinic's specializations", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations?clinicId=${clinicAId}`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.specializations.length, 2);
      assert.ok(body.data.specializations.some((s) => s.name === "Cardiology"));
      assert.ok(body.data.specializations.some((s) => s.name === "Pediatrics"));
      assert.equal(body.data.availableSpecializations.length, 4);
    },
  );
});

test("2. Authorized administrator can add an existing specialization", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clinicId: clinicAId,
          specializationId: specNeurology.id,
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 201);
      assert.equal(body.success, true);
      assert.equal(body.data.name, "Neurology");
      assert.equal(body.data.clinicId, clinicAId);
    },
  );
});

test("3. Duplicate associations are prevented with 409", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clinicId: clinicAId,
          specializationId: specCardiology.id, // Already associated
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 409);
      assert.equal(body.error.code, "DUPLICATE_ASSOCIATION");
    },
  );
});

test("4. Administrator can remove a clinic association", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations/${specCardiology.id}?clinicId=${clinicAId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.removed, true);
      assert.equal(body.data.specializationId, specCardiology.id);
    },
  );
});

test("5. Administrator cannot modify another clinic's associations", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      // Add to unadministered clinic B
      const resAdd = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clinicId: clinicBId,
          specializationId: specCardiology.id,
        }),
      });
      assert.equal(resAdd.status, 403);
      const bodyAdd = await resAdd.json();
      assert.equal(bodyAdd.error.code, "FORBIDDEN");

      // Delete from unadministered clinic B
      const resDel = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations/${specDermatology.id}?clinicId=${clinicBId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resDel.status, 403);
      const bodyDel = await resDel.json();
      assert.equal(bodyDel.error.code, "FORBIDDEN");
    },
  );
});

test("6. Unauthenticated requests are rejected with 401", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: null, error: new Error("Missing token") }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const resGet = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`);
      assert.equal(resGet.status, 401);

      const resPost = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clinicId: clinicAId, specializationId: specNeurology.id }),
      });
      assert.equal(resPost.status, 401);

      const resDel = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations/${specCardiology.id}?clinicId=${clinicAId}`, {
        method: "DELETE",
      });
      assert.equal(resDel.status, 401);
    },
  );
});

test("7. Patient and doctor roles are rejected with 403", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "doctor-user" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: false }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations?clinicId=${clinicAId}`, {
        headers: { Authorization: "Bearer doctor-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
    },
  );
});

test("8. Invalid specialization and clinic identifiers are rejected with 400 or 404", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      // Malformed clinicId in GET
      const resGetInvalid = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations?clinicId=not-a-uuid`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resGetInvalid.status, 400);

      // Malformed POST body
      const resPostInvalid = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clinicId: "invalid",
          specializationId: "invalid",
        }),
      });
      assert.equal(resPostInvalid.status, 400);

      // Non-existent global specialization
      const resNonExistentSpec = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clinicId: clinicAId,
          specializationId: "99999999-9999-4999-8999-999999999999",
        }),
      });
      assert.equal(resNonExistentSpec.status, 404);
      const nonExistentBody = await resNonExistentSpec.json();
      assert.equal(nonExistentBody.error.code, "SPECIALIZATION_NOT_FOUND");
    },
  );
});

test("9. Existing doctor-service mappings and public discovery remain unaffected", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      // Attempt to remove specPediatrics which has active doctor service dcs-1
      const resDelInUse = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations/${specPediatrics.id}?clinicId=${clinicAId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resDelInUse.status, 409);
      const bodyDelInUse = await resDelInUse.json();
      assert.equal(bodyDelInUse.error.code, "SPECIALIZATION_IN_USE");
      assert.ok(bodyDelInUse.error.message.includes("active doctor consultation services"));

      // Verify that Pediatrics remains associated and active
      const resCheck = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations?clinicId=${clinicAId}`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyCheck = await resCheck.json();
      assert.ok(bodyCheck.data.specializations.some((s) => s.specializationId === specPediatrics.id));
    },
  );
});
