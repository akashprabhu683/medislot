import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchPatientProfile,
  fetchRoleProfile,
  savePatientProfile,
  saveRoleProfile,
} from "./patientProfileApi.js";

test("fetchPatientProfile returns unwrapped profile data returned by apiRequest", async () => {
  let calledPath = null;
  const mockApiRequest = async (path) => {
    calledPath = path;
    // Matches client/src/lib/api.js behavior: returns payload.data directly
    return {
      id: "pat-uuid-001",
      email: "patient@example.com",
      fullName: "Akash Prabhu",
      phoneE164: "+919876543210",
    };
  };

  const profile = await fetchPatientProfile(mockApiRequest);
  assert.equal(calledPath, "/api/v1/patient/profile");
  assert.equal(profile.fullName, "Akash Prabhu");
  assert.equal(profile.phoneE164, "+919876543210");
});

test("savePatientProfile sends PUT /api/v1/patient/profile and resolves unwrapped data for unchanged profile", async () => {
  let capturedCall = null;
  const mockApiRequest = async (path, options) => {
    capturedCall = { path, options };
    // Matches client/src/lib/api.js behavior: returns payload.data without .success wrapper
    return {
      patientId: "patient-rec-001",
      fullName: "Akash Prabhu",
      phoneE164: "+919876543210",
      email: "patient@example.com",
    };
  };

  const saved = await savePatientProfile(
    { fullName: "Akash Prabhu", phoneE164: "+919876543210" },
    mockApiRequest,
  );

  assert.equal(capturedCall.path, "/api/v1/patient/profile");
  assert.equal(capturedCall.options.method, "PUT");
  assert.deepEqual(JSON.parse(capturedCall.options.body), {
    fullName: "Akash Prabhu",
    phoneE164: "+919876543210",
  });
  assert.equal(saved.patientId, "patient-rec-001");
  assert.equal(saved.fullName, "Akash Prabhu");
  assert.equal(saved.phoneE164, "+919876543210");
});

test("fetchRoleProfile and saveRoleProfile route doctor and clinic_admin to their role-specific APIs", async () => {
  const calls = [];
  const mockRequest = async (path, options) => {
    calls.push({ path, options });
    return { fullName: "Updated Name", phoneE164: "+919800000001" };
  };

  await fetchRoleProfile("doctor", mockRequest);
  await saveRoleProfile("doctor", { fullName: "Dr. A", phoneE164: "+919800000001" }, mockRequest);
  await fetchRoleProfile("clinic_admin", mockRequest);
  await saveRoleProfile("clinic_admin", { fullName: "Admin B", phoneE164: "+919800000002" }, mockRequest);

  assert.equal(calls[0].path, "/api/v1/doctor/profile");
  assert.equal(calls[1].path, "/api/v1/doctor/profile");
  assert.equal(calls[1].options.method, "PUT");
  assert.equal(calls[2].path, "/api/v1/clinic-admin/profile");
  assert.equal(calls[3].path, "/api/v1/clinic-admin/profile");
  assert.equal(calls[3].options.method, "PUT");
});
