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

const clinicAId = "11111111-1111-4111-8111-111111111111";
const clinicCId = "33333333-3333-4333-8333-333333333333"; // Unadministered clinic

const mockAdminClinics = [
  { clinic_id: clinicAId, is_active: true },
];

const mockDoctorClinics = [
  { id: "44444444-4444-4444-8444-444444444441", clinic_id: clinicAId },
  { id: "44444444-4444-4444-8444-444444444443", clinic_id: clinicCId },
];

const mockServices = [
  { id: "55555555-5555-4555-8555-555555555551", doctor_clinic_id: "44444444-4444-4444-8444-444444444441" },
  { id: "55555555-5555-4555-8555-555555555553", doctor_clinic_id: "44444444-4444-4444-8444-444444444443" },
];

const mockAppointments = [
  {
    id: "77777777-7777-4777-8777-777777777771",
    patient_id: "66666666-6666-4666-8666-666666666661",
    doctor_clinic_service_id: "55555555-5555-4555-8555-555555555551",
    scheduled_start_at: "2026-11-10T10:00:00Z",
    patient: {
      id: "66666666-6666-4666-8666-666666666661",
      full_name: "Dr. Alice Sharma",
      email: "alice.patient@example.com",
      phone_e164: "+919876543210",
    },
  },
  {
    id: "77777777-7777-4777-8777-777777777772",
    patient_id: "66666666-6666-4666-8666-666666666661",
    doctor_clinic_service_id: "55555555-5555-4555-8555-555555555551",
    scheduled_start_at: "2026-11-20T14:00:00Z",
    patient: {
      id: "66666666-6666-4666-8666-666666666661",
      full_name: "Dr. Alice Sharma",
      email: "alice.patient@example.com",
      phone_e164: "+919876543210",
    },
  },
  {
    id: "77777777-7777-4777-8777-777777777773",
    patient_id: "66666666-6666-4666-8666-666666666662",
    doctor_clinic_service_id: "55555555-5555-4555-8555-555555555551",
    scheduled_start_at: "2026-11-15T09:30:00Z",
    patient: {
      id: "66666666-6666-4666-8666-666666666662",
      full_name: "Bob Patel",
      email: "bob.patel@example.com",
      phone_e164: "+919876543211",
    },
  },
  {
    id: "77777777-7777-4777-8777-777777777774",
    patient_id: "66666666-6666-4666-8666-666666666663",
    doctor_clinic_service_id: "55555555-5555-4555-8555-555555555553", // Unadministered Clinic C
    scheduled_start_at: "2026-11-18T11:00:00Z",
    status: "confirmed",
    patient: {
      id: "66666666-6666-4666-8666-666666666663",
      full_name: "Charlie Verma",
      email: "charlie.verma@example.com",
      phone_e164: "+919876543212",
      created_at: "2026-10-05T08:00:00Z",
    },
  },
  {
    id: "77777777-7777-4777-8777-777777777775",
    patient_id: "66666666-6666-4666-8666-666666666661", // Alice also has an appointment at unadministered Clinic C
    doctor_clinic_service_id: "55555555-5555-4555-8555-555555555553", // Unadministered Clinic C
    scheduled_start_at: "2026-11-25T15:00:00Z",
    status: "confirmed",
    patient: {
      id: "66666666-6666-4666-8666-666666666661",
      full_name: "Dr. Alice Sharma",
      email: "alice.patient@example.com",
      phone_e164: "+919876543210",
      created_at: "2026-10-01T08:00:00Z",
    },
  },
];

function createMockRpcClient({ isAdmin = true, adminClinics = mockAdminClinics, appointmentsError = null } = {}) {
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
            eq: () => Promise.resolve({ data: adminClinics, error: null }),
          }),
        };
      }
      if (table === "doctor_clinics") {
        return {
          select: () => ({
            in: (field, values) => {
              const filtered = mockDoctorClinics.filter((dc) => values.includes(dc[field]));
              return Promise.resolve({ data: filtered, error: null });
            },
          }),
        };
      }
      if (table === "doctor_clinic_services") {
        return {
          select: () => ({
            in: (field, values) => {
              const filtered = mockServices.filter((s) => values.includes(s[field]));
              return Promise.resolve({ data: filtered, error: null });
            },
          }),
        };
      }
      if (table === "appointments") {
        if (appointmentsError) {
          return {
            select: () => ({
              in: () => ({
                order: () => Promise.reject(appointmentsError),
              }),
            }),
          };
        }
        return {
          select: () => ({
            in: (field, values) => ({
              order: () => {
                const filtered = mockAppointments.filter((a) => values.includes(a[field]));
                return Promise.resolve({ data: filtered, error: null });
              },
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  });
}

test("1. Authorized clinic administrator can view their clinic's patients", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.total, 2);
      assert.equal(body.data.patients.length, 2);

      // Alice has 2 appointments, Bob has 1
      const alice = body.data.patients.find((p) => p.fullName === "Dr. Alice Sharma");
      assert.ok(alice);
      assert.equal(alice.appointmentCount, 2);
      assert.equal(alice.lastAppointmentDate, "2026-11-20T14:00:00Z");

      const bob = body.data.patients.find((p) => p.fullName === "Bob Patel");
      assert.ok(bob);
      assert.equal(bob.appointmentCount, 1);
      assert.equal(bob.lastAppointmentDate, "2026-11-15T09:30:00Z");
    },
  );
});

test("2. Patient from another clinic is not exposed", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      // Charlie Verma only visited Clinic C, so must never appear
      const charlie = body.data.patients.find((p) => p.fullName === "Charlie Verma");
      assert.equal(charlie, undefined);

      // Attempting to filter by unauthorized Clinic C returns 403
      const unauthorizedRes = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?clinicId=${clinicCId}`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const unauthorizedBody = await unauthorizedRes.json();
      assert.equal(unauthorizedRes.status, 403);
      assert.equal(unauthorizedBody.error.code, "FORBIDDEN");
    },
  );
});

test("3. Unauthenticated request is rejected", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: null, error: new Error("Missing token") }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients`);
      assert.equal(res.status, 401);
    },
  );
});

test("4. Patient and doctor roles are rejected with 403", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "doctor-user" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: false }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients`, {
        headers: { Authorization: "Bearer non-admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
    },
  );
});

test("5. Search works correctly across name, email, and phone", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      // Search by name
      const resName = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?search=Alice`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyName = await resName.json();
      assert.equal(bodyName.data.total, 1);
      assert.equal(bodyName.data.patients[0].fullName, "Dr. Alice Sharma");

      // Search by email
      const resEmail = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?search=bob.patel`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyEmail = await resEmail.json();
      assert.equal(bodyEmail.data.total, 1);
      assert.equal(bodyEmail.data.patients[0].email, "bob.patel@example.com");

      // Search by phone
      const resPhone = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?search=9876543210`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyPhone = await resPhone.json();
      assert.equal(bodyPhone.data.total, 1);
      assert.equal(bodyPhone.data.patients[0].phone, "+919876543210");

      // Non-matching search
      const resNone = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?search=nonexistent`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyNone = await resNone.json();
      assert.equal(bodyNone.data.total, 0);
      assert.equal(bodyNone.data.patients.length, 0);
    },
  );
});

test("6. Pagination works correctly", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const resPage1 = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?page=1&limit=1`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyPage1 = await resPage1.json();
      assert.equal(bodyPage1.data.total, 2);
      assert.equal(bodyPage1.data.page, 1);
      assert.equal(bodyPage1.data.limit, 1);
      assert.equal(bodyPage1.data.totalPages, 2);
      assert.equal(bodyPage1.data.patients.length, 1);
      // Most recent visit first -> Alice (Nov 20)
      assert.equal(bodyPage1.data.patients[0].fullName, "Dr. Alice Sharma");

      const resPage2 = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?page=2&limit=1`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const bodyPage2 = await resPage2.json();
      assert.equal(bodyPage2.data.total, 2);
      assert.equal(bodyPage2.data.page, 2);
      assert.equal(bodyPage2.data.patients.length, 1);
      // Second patient -> Bob (Nov 15)
      assert.equal(bodyPage2.data.patients[0].fullName, "Bob Patel");
    },
  );
});

test("7. Invalid query parameters are rejected with 400", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      // Invalid clinicId UUID
      const resInvalidClinic = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?clinicId=not-a-uuid`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resInvalidClinic.status, 400);
      const body1 = await resInvalidClinic.json();
      assert.equal(body1.error.code, "INVALID_QUERY_PARAMS");

      // Negative page
      const resNegativePage = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?page=-5`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resNegativePage.status, 400);

      // Exorbitant limit
      const resExorbitantLimit = await fetch(`${baseUrl}/api/v1/clinic-admin/patients?limit=1000`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(resExorbitantLimit.status, 400);
    },
  );
});

test("8. Patient information is restricted to the approved fields", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);

      for (const p of body.data.patients) {
        const keys = Object.keys(p).sort();
        const approvedKeys = [
          "appointmentCount",
          "email",
          "fullName",
          "id",
          "lastAppointmentDate",
          "patientId",
          "phone",
        ].sort();

        assert.deepEqual(keys, approvedKeys);
        assert.equal(typeof p.id, "string");
        assert.equal(typeof p.fullName, "string");
        assert.equal(typeof p.email, "string");
        assert.equal(typeof p.phone, "string");
        assert.equal(typeof p.appointmentCount, "number");
        assert.equal(typeof p.lastAppointmentDate, "string");

        // Explicitly assert absence of any sensitive attributes
        assert.equal(p.password, undefined);
        assert.equal(p.password_hash, undefined);
        assert.equal(p.notes, undefined);
        assert.equal(p.medical_records, undefined);
        assert.equal(p.profile_id, undefined);
      }
    },
  );
});

test("9. Authorized clinic administrator can retrieve patient history and summary", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.ok(body.data.patient);
      assert.equal(body.data.patient.id, aliceId);
      assert.equal(body.data.patient.fullName, "Dr. Alice Sharma");
      assert.equal(body.data.patient.email, "alice.patient@example.com");
      assert.equal(body.data.patient.phone, "+919876543210");

      assert.ok(Array.isArray(body.data.appointments));
      assert.equal(body.data.appointments.length, 2);

      assert.ok(body.data.summary);
      assert.equal(body.data.summary.total, 2);
      assert.equal(typeof body.data.summary.confirmed, "number");
      assert.equal(typeof body.data.summary.completed, "number");
      assert.equal(typeof body.data.summary.cancelled, "number");
      assert.equal(typeof body.data.summary.no_show, "number");
    },
  );
});

test("10. Patient history excludes appointments from unadministered clinics", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      // Alice has an appointment 77777777-7777-4777-8777-777777777775 at Clinic C
      // This must NEVER be returned to Admin of Clinic A
      const clinicCAppt = body.data.appointments.find(
        (a) => a.id === "77777777-7777-4777-8777-777777777775"
      );
      assert.equal(clinicCAppt, undefined);
      assert.equal(body.data.appointments.length, 2);
    },
  );
});

test("11. Patient with only another administrator's clinic history receives 404", async () => {
  const charlieId = "66666666-6666-4666-8666-666666666663"; // Visited Clinic C only
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${charlieId}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 404);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "PATIENT_NOT_FOUND");
    },
  );
});

test("12. Unauthenticated request to patient history receives 401", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: null, error: new Error("Missing token") }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`);
      assert.equal(res.status, 401);
    },
  );
});

test("13. Patient and doctor roles are rejected from patient history with 403", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "doctor-user" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: false }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`, {
        headers: { Authorization: "Bearer doctor-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 403);
      assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
    },
  );
});

test("14. Invalid patient UUID receives 400", async () => {
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/invalid-uuid/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.error.code, "INVALID_PATIENT_ID");
    },
  );
});

test("15. Non-existent patient UUID receives 404", async () => {
  const randomUuid = "99999999-9999-4999-8999-999999999999";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${randomUuid}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 404);
      assert.equal(body.error.code, "PATIENT_NOT_FOUND");
    },
  );
});

test("16. Patient history response does not leak credentials or sensitive fields", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({ isAdmin: true }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      const body = await res.json();
      assert.equal(res.status, 200);

      const patient = body.data.patient;
      assert.equal(patient.password, undefined);
      assert.equal(patient.password_hash, undefined);
      assert.equal(patient.notes, undefined);
      assert.equal(patient.medical_records, undefined);
      assert.equal(patient.profile_id, undefined);

      for (const appt of body.data.appointments) {
        assert.equal(appt.password, undefined);
        assert.equal(appt.notes, undefined);
        assert.equal(appt.doctor_clinic_service, undefined);
        assert.ok(appt.id);
        assert.ok(appt.bookingReference);
        assert.ok(appt.scheduledStartAt);
        assert.ok(appt.status);
      }
    },
  );
});

test("17. Database query failure in patient history returns 500 error", async () => {
  const aliceId = "66666666-6666-4666-8666-666666666661";
  await withServer(
    createApp({
      verifyAccessToken: async () => ({ user: { id: "admin-user-1" }, error: null }),
      createRpcClient: createMockRpcClient({
        isAdmin: true,
        appointmentsError: new Error("Database query timeout"),
      }),
    }),
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/clinic-admin/patients/${aliceId}/appointments`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.success, false);
    },
  );
});
