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
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("comprehensive clinic analytics returns all required overview, daily, weekly, and doctor metrics", async () => {
  let callArgs;
  const mockData = {
    clinics: [
      {
        clinic_id: "21000000-0000-4000-8000-000000000001",
        clinic_name: "Metro Health Center",
        timezone: "Asia/Kolkata",
        total_appointments: 14,
        pending_approvals: 2,
        confirmed: 5,
        completed: 4,
        cancelled: 2,
        rejected: 0,
        expired: 0,
        rescheduled: 0,
        no_show: 1,
      },
    ],
    overview: {
      patients_with_appointment_history: 12,
      total_active_doctors: 3,
      today_appointments: 4,
      upcoming_appointments: 6,
      cancelled_appointments: 2,
      completed_appointments: 4,
      total_appointments: 14,
      confirmed_appointments: 5,
      pending_appointments: 2,
    },
    daily: [
      { date: "2026-11-01", total: 4, confirmed: 2, completed: 1, cancelled: 1, pending: 0, no_show: 0 },
      { date: "2026-11-02", total: 5, confirmed: 2, completed: 2, cancelled: 0, pending: 1, no_show: 0 },
      { date: "2026-11-03", total: 5, confirmed: 1, completed: 1, cancelled: 1, pending: 1, no_show: 1 },
    ],
    weekly: [
      { week_start: "2026-10-26", total: 9, confirmed: 4, completed: 3, cancelled: 1, pending: 1, no_show: 0 },
      { week_start: "2026-11-02", total: 5, confirmed: 1, completed: 1, cancelled: 1, pending: 1, no_show: 1 },
    ],
    doctors: [
      {
        doctor_id: "33000000-0000-4000-8000-000000000001",
        doctor_name: "Dr. Anita Sharma",
        professional_title: "Senior Cardiologist",
        clinic_id: "21000000-0000-4000-8000-000000000001",
        clinic_name: "Metro Health Center",
        specialization_name: "Cardiology",
        total_appointments: 8,
        confirmed: 3,
        completed: 3,
        cancelled: 1,
        pending: 1,
        no_show: 0,
      },
      {
        doctor_id: "33000000-0000-4000-8000-000000000002",
        doctor_name: "Dr. Rajesh Patel",
        professional_title: "General Practitioner",
        clinic_id: "21000000-0000-4000-8000-000000000001",
        clinic_name: "Metro Health Center",
        specialization_name: "General Medicine",
        total_appointments: 6,
        confirmed: 2,
        completed: 1,
        cancelled: 1,
        pending: 1,
        no_show: 1,
      },
    ],
  };

  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        if (name === "get_clinic_admin_analytics") {
          callArgs = args;
          return { data: mockData, error: null };
        }
        return { data: null, error: { message: "unknown rpc" } };
      },
    }),
  }), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30`, {
      headers: { Authorization: "Bearer test-admin-token" },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.deepEqual(callArgs, {
      p_from_local_date: "2026-11-01",
      p_to_local_date: "2026-11-30",
    });

    // 1. Patients with appointment history
    assert.equal(body.data.overview.patients_with_appointment_history, 12);
    assert.equal(body.data.overview.total_registered_patients, undefined);
    // 2. Total active doctors
    assert.equal(body.data.overview.total_active_doctors, 3);
    // 3. Today's appointments
    assert.equal(body.data.overview.today_appointments, 4);
    // 4. Upcoming appointments
    assert.equal(body.data.overview.upcoming_appointments, 6);
    // 5. Cancelled appointments
    assert.equal(body.data.overview.cancelled_appointments, 2);
    // 6. Completed appointments
    assert.equal(body.data.overview.completed_appointments, 4);
    // 7. Daily appointment statistics
    assert.equal(body.data.daily.length, 3);
    assert.equal(body.data.daily[0].date, "2026-11-01");
    assert.equal(body.data.daily[0].total, 4);
    // 8. Weekly appointment statistics
    assert.equal(body.data.weekly.length, 2);
    assert.equal(body.data.weekly[0].week_start, "2026-10-26");
    assert.equal(body.data.weekly[0].total, 9);
    // 9. Doctor-wise appointment counts
    assert.equal(body.data.doctors.length, 2);
    assert.equal(body.data.doctors[0].doctor_name, "Dr. Anita Sharma");
    assert.equal(body.data.doctors[0].total_appointments, 8);
    assert.equal(body.data.doctor_pagination.total, 2);
  });
});

test("doctor-wise analytics controls: clinic filtering, name search, sorting, and pagination", async () => {
  const doctorList = [
    {
      doctor_id: "33000000-0000-4000-8000-000000000001",
      doctor_name: "Dr. Anita Sharma",
      professional_title: "Senior Cardiologist",
      clinic_id: "21000000-0000-4000-8000-000000000001",
      clinic_name: "Metro Health Center",
      specialization_name: "Cardiology",
      total_appointments: 25,
      confirmed: 15,
      completed: 8,
      cancelled: 2,
    },
    {
      doctor_id: "33000000-0000-4000-8000-000000000002",
      doctor_name: "Dr. Brijesh Verma",
      professional_title: "Neurologist",
      clinic_id: "21000000-0000-4000-8000-000000000002",
      clinic_name: "Sunrise Clinic",
      specialization_name: "Neurology",
      total_appointments: 10,
      confirmed: 6,
      completed: 3,
      cancelled: 1,
    },
    {
      doctor_id: "33000000-0000-4000-8000-000000000003",
      doctor_name: "Dr. Chitra Nair",
      professional_title: "Pediatrician",
      clinic_id: "21000000-0000-4000-8000-000000000001",
      clinic_name: "Metro Health Center",
      specialization_name: "Pediatrics",
      total_appointments: 40,
      confirmed: 20,
      completed: 18,
      cancelled: 2,
    },
  ];

  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async (name, args) => {
        return {
          data: {
            clinics: [],
            overview: { total_registered_patients: 50, total_active_doctors: 3 },
            daily: [],
            weekly: [],
            doctors: doctorList,
          },
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    // 1. Search by doctor name
    const searchRes = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&doctorSearch=Anita`, {
      headers: { Authorization: "Bearer token" },
    });
    const searchBody = await searchRes.json();
    assert.equal(searchRes.status, 200);
    assert.equal(searchBody.data.doctors.length, 1);
    assert.equal(searchBody.data.doctors[0].doctor_name, "Dr. Anita Sharma");
    assert.equal(searchBody.data.doctor_pagination.total, 1);

    // 2. Filter by clinic
    const clinicRes = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&clinicId=21000000-0000-4000-8000-000000000002`, {
      headers: { Authorization: "Bearer token" },
    });
    const clinicBody = await clinicRes.json();
    assert.equal(clinicRes.status, 200);
    assert.equal(clinicBody.data.doctors.length, 1);
    assert.equal(clinicBody.data.doctors[0].doctor_name, "Dr. Brijesh Verma");

    // 3. Sorting by name ascending
    const sortNameRes = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&sortBy=name_asc`, {
      headers: { Authorization: "Bearer token" },
    });
    const sortNameBody = await sortNameRes.json();
    assert.equal(sortNameBody.data.doctors[0].doctor_name, "Dr. Anita Sharma");
    assert.equal(sortNameBody.data.doctors[1].doctor_name, "Dr. Brijesh Verma");
    assert.equal(sortNameBody.data.doctors[2].doctor_name, "Dr. Chitra Nair");

    // 4. Sorting by appointment count ascending
    const sortApptsAscRes = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&sortBy=appointments_asc`, {
      headers: { Authorization: "Bearer token" },
    });
    const sortApptsAscBody = await sortApptsAscRes.json();
    assert.equal(sortApptsAscBody.data.doctors[0].total_appointments, 10);
    assert.equal(sortApptsAscBody.data.doctors[1].total_appointments, 25);
    assert.equal(sortApptsAscBody.data.doctors[2].total_appointments, 40);

    // 5. Pagination (page 1, limit 2)
    const page1Res = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&sortBy=appointments_desc&page=1&limit=2`, {
      headers: { Authorization: "Bearer token" },
    });
    const page1Body = await page1Res.json();
    assert.equal(page1Body.data.doctors.length, 2);
    assert.equal(page1Body.data.doctors[0].total_appointments, 40);
    assert.equal(page1Body.data.doctors[1].total_appointments, 25);
    assert.equal(page1Body.data.doctor_pagination.page, 1);
    assert.equal(page1Body.data.doctor_pagination.totalPages, 2);

    // 6. Pagination (page 2, limit 2)
    const page2Res = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&sortBy=appointments_desc&page=2&limit=2`, {
      headers: { Authorization: "Bearer token" },
    });
    const page2Body = await page2Res.json();
    assert.equal(page2Body.data.doctors.length, 1);
    assert.equal(page2Body.data.doctors[0].total_appointments, 10);
    assert.equal(page2Body.data.doctor_pagination.page, 2);
  });
});

test("clinic analytics rejects invalid query parameters and unauthorized roles", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient-1" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({ data: null, error: { code: "42501", message: "unauthorized" } }),
    }),
  }), async (baseUrl) => {
    // 1. Patient gets 403
    const unauthorized = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(unauthorized.status, 403);
    const unauthBody = await unauthorized.json();
    assert.equal(unauthBody.error.code, "CLINIC_ADMIN_REQUIRED");

    // 2. Invalid date range (reversed)
    const reversed = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-30&to=2026-11-01`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(reversed.status, 400);
    const revBody = await reversed.json();
    assert.equal(revBody.error.code, "INVALID_DATE_RANGE");

    // 3. Invalid pagination query parameters (e.g. limit 0)
    const invalidQuery = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&limit=0`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(invalidQuery.status, 400);
    const queryBody = await invalidQuery.json();
    assert.equal(queryBody.error.code, "INVALID_QUERY_PARAMS");

    // 4. Invalid clinicId uuid
    const invalidClinic = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30&clinicId=not-a-uuid`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(invalidClinic.status, 400);
    const clinicBody = await invalidClinic.json();
    assert.equal(clinicBody.error.code, "INVALID_QUERY_PARAMS");
  });
});

test("clinic analytics handles empty datasets without exposing PII or crashing", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "admin-empty" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({
        data: {
          clinics: [],
          overview: {
            total_registered_patients: 0,
            total_active_doctors: 0,
            today_appointments: 0,
            upcoming_appointments: 0,
            cancelled_appointments: 0,
            completed_appointments: 0,
            total_appointments: 0,
            confirmed_appointments: 0,
            pending_appointments: 0,
          },
          daily: [],
          weekly: [],
          doctors: [],
        },
        error: null,
      }),
    }),
  }), async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30`, {
      headers: { Authorization: "Bearer token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.overview.total_registered_patients, 0);
    assert.equal(body.data.overview.total_active_doctors, 0);
    assert.equal(body.data.daily.length, 0);
    assert.equal(body.data.weekly.length, 0);
    assert.equal(body.data.doctors.length, 0);
    assert.equal(body.data.doctor_pagination.total, 0);
    assert.equal(body.data.doctor_pagination.totalPages, 1);
  });
});
