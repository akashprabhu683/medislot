async function defaultRequest(path, options) {
  const { apiRequest } = await import("./api.js");
  return apiRequest(path, options);
}

const ENDPOINT_BY_ROLE = {
  patient: "/api/v1/patient/profile",
  doctor: "/api/v1/doctor/profile",
  clinic_admin: "/api/v1/clinic-admin/profile",
};

export async function fetchRoleProfile(role, request = defaultRequest) {
  const endpoint = ENDPOINT_BY_ROLE[role] ?? ENDPOINT_BY_ROLE.patient;
  const result = await request(endpoint);
  return result?.data ?? result ?? null;
}

export async function saveRoleProfile(role, { fullName, phoneE164 }, request = defaultRequest) {
  const endpoint = ENDPOINT_BY_ROLE[role] ?? ENDPOINT_BY_ROLE.patient;
  const result = await request(endpoint, {
    method: "PUT",
    body: JSON.stringify({ fullName, phoneE164 }),
  });
  return result?.data ?? result ?? null;
}

export async function fetchPatientProfile(request = defaultRequest) {
  return fetchRoleProfile("patient", request);
}

export async function savePatientProfile(payload, request = defaultRequest) {
  return saveRoleProfile("patient", payload, request);
}
