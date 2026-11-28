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
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

// ============================================================================
// CHECK 1: Doctor Onboarding (Guest -> Sign-in -> Return -> Preserved Form -> Submission)
// ============================================================================
test("Check 1: Doctor onboarding: guest draft -> auth return -> form preservation -> submission", async () => {
  // Step 1: Guest visits #join-doctor and fills provider application form
  const guestDraft = {
    fullName: "Dr. Elena Rostova",
    phoneE164: "+919876543210",
    professionalTitle: "Cardiologist",
    bio: "Consultant cardiologist with focus on preventive care.",
    clinicId: "11111111-1111-4111-8111-111111111111",
    specializationId: "33333333-3333-4333-8333-333333333331",
    serviceName: "Cardiology Consultation",
  };

  // Simulate client-side sessionStorage persistence (DoctorOnboardingPage.jsx & App.jsx)
  const mockSessionStorage = new Map();
  function guestSimulateSubmit(form) {
    mockSessionStorage.set("medislot_doctor_apply_draft", JSON.stringify(form));
    mockSessionStorage.set("medislot_auth_return_hash", "#join-doctor");
    return { authRequired: true, redirectHash: "#join-doctor" };
  }

  const guestSubmitResult = guestSimulateSubmit(guestDraft);
  assert.equal(guestSubmitResult.authRequired, true);
  assert.equal(mockSessionStorage.get("medislot_auth_return_hash"), "#join-doctor");
  assert.deepEqual(JSON.parse(mockSessionStorage.get("medislot_doctor_apply_draft")), guestDraft);

  // Step 2: Sign-in and return to #join-doctor with form preservation
  const authenticatedUser = {
    id: "doctor-user-777",
    email: "elena.rostova@example.medislot.test",
    user_metadata: {
      full_name: "Dr. Elena Rostova",
      phone_e164: "+919876543210",
    },
  };

  let restoredForm = null;
  let activeHash = "#clinics";

  function simulateAuthReturn(user) {
    const returnHash = mockSessionStorage.get("medislot_auth_return_hash");
    const savedDraft = mockSessionStorage.get("medislot_doctor_apply_draft");
    if (savedDraft) {
      const parsed = JSON.parse(savedDraft);
      restoredForm = {
        ...parsed,
        fullName: parsed.fullName || user?.user_metadata?.full_name || "",
        phoneE164: parsed.phoneE164 || user?.user_metadata?.phone_e164 || "",
      };
    }
    if (user && returnHash === "#join-doctor") {
      activeHash = "#join-doctor";
      mockSessionStorage.delete("medislot_auth_return_hash");
      mockSessionStorage.delete("medislot_doctor_apply_draft");
    }
  }

  simulateAuthReturn(authenticatedUser);

  // Assert user returned to #join-doctor and draft was completely restored
  assert.equal(activeHash, "#join-doctor");
  assert.deepEqual(restoredForm, guestDraft);
  assert.equal(mockSessionStorage.has("medislot_auth_return_hash"), false);
  assert.equal(mockSessionStorage.has("medislot_doctor_apply_draft"), false);

  // Step 3: Authenticated submission to registered backend endpoint
  let rpcReceivedArgs = null;
  const mockRpcClient = {
    rpc: async (fnName, args) => {
      if (fnName === "bootstrap_doctor_profile") {
        rpcReceivedArgs = args;
        return {
          data: "29000000-0000-4000-8000-000000000009",
          error: null,
        };
      }
      return { data: null, error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  const app = createApp({
    verifyAccessToken: async (token) => {
      if (token === "valid-doctor-token") {
        return { user: authenticatedUser, error: null };
      }
      return { user: null, error: new Error("Unauthorized") };
    },
    createRpcClient: () => mockRpcClient,
  });

  await withServer(app, async (baseUrl) => {
    // 3a. Unauthenticated submission is rejected with 401
    const unauthResponse = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(restoredForm),
    });
    assert.equal(unauthResponse.status, 401);

    // 3b. Authenticated submission with restored form draft succeeds
    const response = await fetch(`${baseUrl}/api/v1/doctors/onboard`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-doctor-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(restoredForm),
    });

    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.affiliation_status, "pending");
    assert.equal(body.data.doctor_id, "29000000-0000-4000-8000-000000000009");

    // Verify correct fields passed to trusted RPC
    assert.equal(rpcReceivedArgs.p_full_name, "Dr. Elena Rostova");
    assert.equal(rpcReceivedArgs.p_phone_e164, "+919876543210");
    assert.equal(rpcReceivedArgs.p_professional_title, "Cardiologist");
    assert.equal(rpcReceivedArgs.p_bio, "Consultant cardiologist with focus on preventive care.");
    assert.equal(rpcReceivedArgs.p_clinic_id, "11111111-1111-4111-8111-111111111111");
    assert.equal(rpcReceivedArgs.p_specialization_id, "33333333-3333-4333-8333-333333333331");
    assert.equal(rpcReceivedArgs.p_service_name, "Cardiology Consultation");
  });
});

// ============================================================================
// CHECK 2: Patient Directory (Clinic administrator isolation, search, pagination)
// ============================================================================
test("Check 2: Patient directory: clinic administrator isolation, search, and pagination", async () => {
  const clinicAId = "11111111-1111-4111-8111-111111111111";
  const clinicBId = "22222222-2222-4222-8222-222222222222"; // Unadministered clinic

  const patientsList = [
    {
      id: "pat-1",
      full_name: "Alice Sharma",
      email: "alice.sharma@example.test",
      phone_e164: "+919876543210",
      totalAppointments: 4,
      lastAppointmentDate: "2026-11-20T10:00:00Z",
    },
    {
      id: "pat-2",
      full_name: "Bob Patel",
      email: "bob.patel@example.test",
      phone_e164: "+919876543211",
      totalAppointments: 2,
      lastAppointmentDate: "2026-11-18T14:30:00Z",
    },
    {
      id: "pat-3",
      full_name: "Charlie Verma",
      email: "charlie.verma@example.test",
      phone_e164: "+919876543212",
      totalAppointments: 1,
      lastAppointmentDate: "2026-11-15T09:00:00Z",
    },
  ];

  function createDirectoryMockClient({ authorizedClinics = [clinicAId] } = {}) {
    return {
      rpc: async (fnName) => {
        if (fnName === "current_user_has_role") {
          return { data: true, error: null };
        }
        return { data: null, error: { message: `Unknown RPC ${fnName}` } };
      },
      from: (table) => {
        if (table === "clinic_admins") {
          return {
            select: () => ({
              eq: (field, val) => {
                if (field === "clinic_id") {
                  return {
                    eq: () => Promise.resolve({
                      data: authorizedClinics.includes(val) ? [{ clinic_id: val }] : [],
                      error: null,
                    }),
                  };
                }
                if (field === "is_active" && val === true) {
                  return Promise.resolve({
                    data: authorizedClinics.map((cId) => ({ clinic_id: cId })),
                    error: null,
                  });
                }
                return Promise.resolve({ data: [], error: null });
              },
            }),
          };
        }
        if (table === "doctor_clinics") {
          return {
            select: () => ({
              in: (_field, clinicIds) => Promise.resolve({
                data: clinicIds.includes(clinicAId)
                  ? [{ id: "dc-1", clinic_id: clinicAId }]
                  : [],
                error: null,
              }),
            }),
          };
        }
        if (table === "doctor_clinic_services") {
          return {
            select: () => ({
              in: () => Promise.resolve({
                data: [{ id: "dcs-1", doctor_clinic_id: "dc-1" }],
                error: null,
              }),
            }),
          };
        }
        if (table === "appointments") {
          return {
            select: () => ({
              in: () => {
                const appointmentRows = patientsList.map((p) => ({
                  id: `apt-${p.id}`,
                  patient_id: p.id,
                  scheduled_start_at: p.lastAppointmentDate,
                  patient: {
                    id: p.id,
                    full_name: p.full_name,
                    email: p.email,
                    phone_e164: p.phone_e164,
                  },
                }));
                return Promise.resolve({
                  data: appointmentRows,
                  error: null,
                });
              },
            }),
          };
        }
        return { select: () => Promise.resolve({ data: [], error: null }) };
      },
    };
  }

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
    createRpcClient: () => createDirectoryMockClient(),
  });

  await withServer(app, async (baseUrl) => {
    // 2a. Clinic Administrator views patient directory for their authorized clinic
    const resA = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicAId}`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    assert.equal(resA.status, 200);
    const bodyA = await resA.json();
    assert.equal(bodyA.success, true);
    assert.equal(bodyA.data.total, 3);
    assert.equal(bodyA.data.patients.length, 3);
    assert.equal(bodyA.data.patients[0].fullName, "Alice Sharma");

    // 2b. Isolation: attempting to view an unauthorized clinic returns 403
    const resB = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicBId}`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    assert.equal(resB.status, 403);
    const bodyB = await resB.json();
    assert.equal(bodyB.error.code, "FORBIDDEN");

    // 2c. Search filter: search matches by name
    const resSearch = await fetch(
      `${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicAId}&search=Alice`,
      { headers: { Authorization: "Bearer admin-token" } }
    );
    assert.equal(resSearch.status, 200);
    const bodySearch = await resSearch.json();
    assert.equal(bodySearch.data.total, 1);
    assert.equal(bodySearch.data.patients[0].fullName, "Alice Sharma");

    // 2d. Search filter: non-matching query returns 0 items
    const resNoMatch = await fetch(
      `${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicAId}&search=NonExistent`,
      { headers: { Authorization: "Bearer admin-token" } }
    );
    assert.equal(resNoMatch.status, 200);
    const bodyNoMatch = await resNoMatch.json();
    assert.equal(bodyNoMatch.data.total, 0);
    assert.equal(bodyNoMatch.data.patients.length, 0);

    // 2e. Pagination: page 1 with limit 1
    const resPage1 = await fetch(
      `${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicAId}&page=1&limit=1`,
      { headers: { Authorization: "Bearer admin-token" } }
    );
    assert.equal(resPage1.status, 200);
    const bodyPage1 = await resPage1.json();
    assert.equal(bodyPage1.data.page, 1);
    assert.equal(bodyPage1.data.limit, 1);
    assert.equal(bodyPage1.data.total, 3);
    assert.equal(bodyPage1.data.totalPages, 3);
    assert.equal(bodyPage1.data.patients.length, 1);
    assert.equal(bodyPage1.data.patients[0].fullName, "Alice Sharma");

    // 2f. Pagination: page 2 with limit 1
    const resPage2 = await fetch(
      `${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicAId}&page=2&limit=1`,
      { headers: { Authorization: "Bearer admin-token" } }
    );
    assert.equal(resPage2.status, 200);
    const bodyPage2 = await resPage2.json();
    assert.equal(bodyPage2.data.page, 2);
    assert.equal(bodyPage2.data.patients.length, 1);
    assert.equal(bodyPage2.data.patients[0].fullName, "Bob Patel");
  });
});

// ============================================================================
// CHECK 3: Specializations (Add, Public Discovery, and Active Service Removal Guard)
// ============================================================================
test("Check 3: Specializations: add association -> public discovery -> active service removal protection", async () => {
  const clinicId = "11111111-1111-4111-8111-111111111111";
  const specCardiology = {
    id: "33333333-3333-4333-8333-333333333331",
    name: "Cardiology",
    description: "Heart care",
    is_active: true,
  };
  const specNeurology = {
    id: "33333333-3333-4333-8333-333333333334",
    name: "Neurology",
    description: "Brain care",
    is_active: true,
  };

  const allSpecs = [specCardiology, specNeurology];

  let associations = [
    {
      id: "cs-1",
      clinic_id: clinicId,
      specialization_id: specCardiology.id,
      is_active: true,
      created_at: "2026-11-01T00:00:00Z",
      specialization: specCardiology,
    },
  ];

  const mockDoctorClinics = [{ id: "dc-1", clinic_id: clinicId, is_active: true }];
  const mockDoctorServices = [
    { id: "dcs-1", doctor_clinic_id: "dc-1", specialization_id: specCardiology.id, is_active: true },
  ];

  function createSpecMockClient() {
    return {
      rpc: async (name, args) => {
        if (name === "current_user_has_role") {
          return { data: args.p_role === "clinic_admin", error: null };
        }
        return { data: null, error: { message: `Unexpected RPC ${name}` } };
      },
      from: (table) => {
        if (table === "clinic_admins") {
          return {
            select: () => ({
              eq: (field1, val1) => {
                if (field1 === "clinic_id") {
                  return {
                    eq: (_field2, val2) => {
                      const match = val1 === clinicId && val2 === true;
                      return Promise.resolve({ data: match ? [{ clinic_id: clinicId }] : [], error: null });
                    },
                  };
                }
                if (field1 === "is_active" && val1 === true) {
                  return Promise.resolve({ data: [{ clinic_id: clinicId }], error: null });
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
                    order: () => Promise.resolve({ data: allSpecs.filter((s) => s.is_active === val), error: null }),
                  };
                }
                const found = allSpecs.filter((s) => s.id === val);
                return Promise.resolve({ data: found, error: null });
              },
            }),
          };
        }
        if (table === "clinic_specializations") {
          return {
            select: () => ({
              eq: (field1, val1) => {
                if (field1 === "clinic_id") {
                  return {
                    eq: (field2, val2) => {
                      const found = associations.filter(
                        (a) => a.clinic_id === val1 && a.specialization_id === val2
                      );
                      return Promise.resolve({ data: found, error: null });
                    },
                  };
                }
                return Promise.resolve({ data: [], error: null });
              },
            }),
            insert: (record) => {
              const newEntry = {
                id: `cs-${Date.now()}`,
                clinic_id: record.clinic_id,
                specialization_id: record.specialization_id,
                is_active: true,
                created_at: new Date().toISOString(),
                specialization: allSpecs.find((s) => s.id === record.specialization_id),
              };
              associations.push(newEntry);
              return {
                select: () => Promise.resolve({ data: [newEntry], error: null }),
              };
            },
            delete: () => ({
              eq: (field, val) => {
                associations = associations.filter((a) => a.id !== val);
                return Promise.resolve({ error: null });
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
              eq: (_f1, specId) => ({
                eq: (_f2, _active) => ({
                  in: (_f3, dcIds) => {
                    const active = mockDoctorServices.filter(
                      (s) => dcIds.includes(s.doctor_clinic_id) && s.specialization_id === specId && s.is_active
                    );
                    return Promise.resolve({ data: active, error: null });
                  },
                }),
              }),
            }),
          };
        }
        // Discovery views
        if (
          table === "public_clinics" ||
          table === "public_specializations" ||
          table === "public_clinic_specializations" ||
          table === "public_doctor_clinics" ||
          table === "public_doctor_services"
        ) {
          const rows = {
            public_clinics: [{ id: clinicId, name: "Metro Health Center", is_active: true }],
            public_specializations: allSpecs,
            public_clinic_specializations: associations.map((a) => ({
              clinic_id: a.clinic_id,
              specialization_id: a.specialization_id,
            })),
            public_doctor_clinics: mockDoctorClinics,
            public_doctor_services: mockDoctorServices,
          };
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
        }
        return { select: () => Promise.resolve({ data: [], error: null }) };
      },
    };
  }

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
    createRpcClient: () => createSpecMockClient(),
  });

  await withServer(app, async (baseUrl) => {
    // 3a. Add unassociated specialization (Neurology)
    const addRes = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        clinicId,
        specializationId: specNeurology.id,
      }),
    });
    assert.equal(addRes.status, 201);
    const addBody = await addRes.json();
    assert.equal(addBody.success, true);
    assert.equal(addBody.data.specializationId, specNeurology.id);

    // 3b. Duplicate addition is rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/v1/clinic-admin/specializations`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        clinicId,
        specializationId: specNeurology.id,
      }),
    });
    assert.equal(dupRes.status, 409);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.error.code, "DUPLICATE_ASSOCIATION");

    // 3c. Public discovery reflects newly added specialization
    const discoveryRes = await fetch(`${baseUrl}/api/v1/discovery`);
    assert.equal(discoveryRes.status, 200);
    const discoveryBody = await discoveryRes.json();
    assert.equal(discoveryBody.success, true);

    const clinicInDiscovery = discoveryBody.data.clinics.find((c) => c.id === clinicId);
    assert.ok(clinicInDiscovery, "Clinic must appear in discovery");
    const linkedSpecIds = clinicInDiscovery.specializations.map((s) => s.id);
    assert.ok(
      linkedSpecIds.includes(specNeurology.id),
      "Newly added Neurology specialization must appear in public discovery"
    );
    assert.ok(
      linkedSpecIds.includes(specCardiology.id),
      "Existing Cardiology specialization must also be present"
    );

    // 3d. Removal protection: Deleting Cardiology (active doctor services exist) is rejected with 409
    const deleteProtectedRes = await fetch(
      `${baseUrl}/api/v1/clinic-admin/specializations/${specCardiology.id}?clinicId=${clinicId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      }
    );
    assert.equal(deleteProtectedRes.status, 409);
    const deleteProtectedBody = await deleteProtectedRes.json();
    assert.equal(deleteProtectedBody.error.code, "SPECIALIZATION_IN_USE");
    assert.match(
      deleteProtectedBody.error.message,
      /Cannot remove specialization.*active doctor consultation services/i
    );

    // Verify Cardiology was NOT removed
    assert.ok(
      associations.some((a) => a.specialization_id === specCardiology.id),
      "Cardiology must remain associated due to active doctor services"
    );

    // 3e. Safe deletion: Deleting Neurology (no active doctor services) succeeds with 200
    const deleteSafeRes = await fetch(
      `${baseUrl}/api/v1/clinic-admin/specializations/${specNeurology.id}?clinicId=${clinicId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      }
    );
    const deleteSafeBody = await deleteSafeRes.json();
    if (deleteSafeRes.status !== 200) {
      console.error("DELETE SAFE ERROR:", deleteSafeRes.status, deleteSafeBody);
    }
    assert.equal(deleteSafeRes.status, 200);
    assert.equal(deleteSafeBody.success, true);

    // Verify Neurology is removed from associations
    assert.ok(
      !associations.some((a) => a.specialization_id === specNeurology.id),
      "Neurology should be successfully removed"
    );
  });
});
