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
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test("Doctor Profile - GET rejects unauthenticated (401) and non-doctor callers (403)", async () => {
  const app = createApp({
    verifyAccessToken: async (token) => {
      if (token === "patient-jwt") {
        return { user: { id: "pat-1", email: "pat@example.com" }, error: null };
      }
      return { user: null, error: new Error("invalid") };
    },
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "current_user_has_role") return { data: false, error: null };
        if (name === "current_doctor_id") return { data: null, error: null };
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const unauth = await fetch(`${baseUrl}/api/v1/doctor/profile`);
    assert.equal(unauth.status, 401);

    const nonDoc = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      headers: { Authorization: "Bearer patient-jwt" },
    });
    assert.equal(nonDoc.status, 403);
    const body = await nonDoc.json();
    assert.equal(body.error.code, "DOCTOR_ROLE_REQUIRED");
  });
});

test("Doctor Profile - GET returns credentials, specializations, affiliations, and services", async () => {
  let capturedToken = null;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "doc-user-1", email: "dr.sharma@example.com" },
      error: null,
    }),
    createRpcClient: (token) => {
      capturedToken = token;
      return {
        rpc: async (name, args) => {
          if (name === "current_user_has_role" && args.p_role === "doctor") return { data: true, error: null };
          if (name === "current_doctor_id") return { data: "doc-1", error: null };
          return { data: null, error: null };
        },
        from(table) {
          const payload = {
            doctors: {
              id: "doc-1",
              professional_title: "MD, Cardiology",
              bio: "Senior cardiologist",
              is_active: true,
              updated_at: "2026-11-30T10:00:00Z",
              profile: {
                id: "doc-user-1",
                full_name: "Anita Sharma",
                email: "dr.sharma@example.com",
                phone_e164: "+919800000002",
              },
            },
            doctor_specializations: [
              { specialization: { id: "spec-1", name: "Cardiology", description: "Heart care" } },
            ],
            doctor_clinics: [
              {
                id: "dc-1",
                clinic_id: "clinic-1",
                verification_status: "approved",
                is_active: true,
                created_at: "2026-11-01T00:00:00Z",
                services: [
                  {
                    id: "svc-1",
                    specialization_id: "spec-1",
                    display_name: "Cardiology Consultation",
                    consultation_fee: 800,
                    duration_minutes: 30,
                    is_active: true,
                  },
                ],
                schedules: [
                  { id: "sch-1", weekday: 1, starts_at_local: "09:00:00", ends_at_local: "13:00:00", is_active: true },
                ],
              },
            ],
            public_clinics: [
              { id: "clinic-1", name: "Metro Health Center", city: "Bengaluru", address_line1: "100 Main Rd", timezone: "Asia/Kolkata" },
            ],
          };
          const chain = {
            select() { return this; },
            eq() { return this; },
            order() { return this; },
            maybeSingle: async () => ({ data: payload[table], error: null }),
            then(resolve, reject) {
              return Promise.resolve({ data: payload[table], error: null }).then(resolve, reject);
            },
          };
          return chain;
        },
      };
    },
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      headers: { Authorization: "Bearer doc-jwt-123" },
    });
    assert.equal(res.status, 200);
    assert.equal(capturedToken, "doc-jwt-123");
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.fullName, "Anita Sharma");
    assert.equal(body.data.professionalTitle, "MD, Cardiology");
    assert.equal(body.data.specializations[0].name, "Cardiology");
    assert.equal(body.data.affiliations[0].clinicName, "Metro Health Center");
    assert.equal(body.data.affiliations[0].services[0].consultationFee, 800);
  });
});

test("Doctor Profile - PUT updates personal info and rejects restricted professional/role fields", async () => {
  let updatedFields = null;
  let updatedUserId = null;
  const app = createApp({
    verifyAccessToken: async () => ({
      user: { id: "doc-user-1", email: "dr.sharma@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "current_user_has_role") return { data: true, error: null };
        if (name === "current_doctor_id") return { data: "doc-1", error: null };
        return { data: null, error: null };
      },
      from() {
        return {
          update(fields) {
            updatedFields = fields;
            return this;
          },
          eq(col, val) {
            if (col === "id") updatedUserId = val;
            return this;
          },
          select() { return this; },
          maybeSingle: async () => ({
            data: {
              id: "doc-user-1",
              full_name: updatedFields.full_name,
              email: "dr.sharma@example.com",
              phone_e164: updatedFields.phone_e164,
              updated_at: "2026-12-01T00:00:00Z",
            },
            error: null,
          }),
        };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const restrictedRes = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer doc-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Anita Sharma",
        phoneE164: "+919800000002",
        professionalTitle: "Chief Surgeon",
      }),
    });
    assert.equal(restrictedRes.status, 403);
    const restrictedBody = await restrictedRes.json();
    assert.equal(restrictedBody.error.code, "UNAUTHORIZED_FIELD_EDIT");

    const invalidRes = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer doc-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Anita Sharma", phoneE164: "not-e164" }),
    });
    assert.equal(invalidRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer doc-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Anita Sharma MD", phoneE164: "+919800000099" }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(updatedUserId, "doc-user-1");
    assert.deepEqual(updatedFields, { full_name: "Anita Sharma MD", phone_e164: "+919800000099" });
  });
});

test("Clinic Admin Profile - GET isolates clinics/audit logs and PUT rejects role/permission edits", async () => {
  const app = createApp({
    verifyAccessToken: async (token) => {
      if (token === "patient-jwt") return { user: { id: "pat-1", email: "pat@example.com" }, error: null };
      return { user: { id: "admin-1", email: "admin.metro@example.com" }, error: null };
    },
    createRpcClient: (token) => ({
      rpc: async (name) => {
        if (name === "current_user_has_role") return { data: token !== "patient-jwt", error: null };
        return { data: null, error: null };
      },
      from(table) {
        const payload = {
          profiles: {
            id: "admin-1",
            full_name: "Metro Admin",
            email: "admin.metro@example.com",
            phone_e164: "+918020000010",
            is_active: true,
            updated_at: "2026-11-30T10:00:00Z",
          },
          clinic_admins: [
            {
              id: "ca-1",
              clinic_id: "clinic-metro",
              is_active: true,
              created_at: "2026-11-01T00:00:00Z",
              clinic: {
                id: "clinic-metro",
                name: "Metro Health Center",
                city: "Bengaluru",
                address_line1: "100 Innovation Blvd",
                timezone: "Asia/Kolkata",
                contact_email: "contact@metro.example.test",
                contact_phone: "+918020000001",
                is_active: true,
              },
            },
          ],
          audit_logs: [
            {
              id: "log-1",
              clinic_id: "clinic-metro",
              actor_profile_id: "admin-1",
              action: "appointment.reassigned",
              entity_type: "appointment",
              entity_id: "appt-1",
              outcome: "success",
              reason: "Coverage",
              metadata: {},
              created_at: "2026-11-30T09:00:00Z",
            },
            {
              id: "log-other-clinic",
              clinic_id: "clinic-sunrise",
              actor_profile_id: "admin-2",
              action: "appointment.cancelled",
              entity_type: "appointment",
              entity_id: "appt-2",
              outcome: "success",
              reason: "Unauthorized leak test",
              metadata: {},
              created_at: "2026-11-30T08:00:00Z",
            },
          ],
        };
        return {
          select() { return this; },
          eq() { return this; },
          order() { return this; },
          limit() { return this; },
          update(fields) {
            this._fields = fields;
            return this;
          },
          maybeSingle: async () => ({
            data: table === "profiles" && this._fields
              ? { ...payload.profiles, ...this._fields }
              : payload[table],
            error: null,
          }),
          then(resolve, reject) {
            return Promise.resolve({ data: payload[table], error: null }).then(resolve, reject);
          },
        };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const nonAdminRes = await fetch(`${baseUrl}/api/v1/clinic-admin/profile`, {
      headers: { Authorization: "Bearer patient-jwt" },
    });
    assert.equal(nonAdminRes.status, 403);

    const adminRes = await fetch(`${baseUrl}/api/v1/clinic-admin/profile`, {
      headers: { Authorization: "Bearer admin-jwt" },
    });
    assert.equal(adminRes.status, 200);
    const adminBody = await adminRes.json();
    assert.equal(adminBody.data.clinics.length, 1);
    assert.equal(adminBody.data.clinics[0].name, "Metro Health Center");
    assert.equal(adminBody.data.activityHistory.length, 1);
    assert.equal(adminBody.data.activityHistory[0].clinicId, "clinic-metro");

    const roleEditRes = await fetch(`${baseUrl}/api/v1/clinic-admin/profile`, {
      method: "PUT",
      headers: { Authorization: "Bearer admin-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Metro Admin",
        phoneE164: "+918020000010",
        role: "super_admin",
      }),
    });
    assert.equal(roleEditRes.status, 403);
    const roleEditBody = await roleEditRes.json();
    assert.equal(roleEditBody.error.code, "UNAUTHORIZED_FIELD_EDIT");
  });
});
