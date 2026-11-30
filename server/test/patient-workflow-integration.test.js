import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";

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

// ============================================================================
// PART 1: MOCKED PATIENT WORKFLOW TESTS (Hermetic Unit / Component Tests)
// ============================================================================

test("[MOCK] patient workflow: discovery returns clinics with mapped specializations and contact info", async () => {
  const clinic = {
    id: "c1111111-0000-4000-8000-000000000001",
    name: "Metro Health Center",
    description: "Multispecialty family clinic in central Bangalore",
    address_line1: "100 Innovation Boulevard",
    locality: "Indiranagar",
    city: "Bengaluru",
    state: "Karnataka",
    postal_code: "560038",
    country_code: "IN",
    contact_phone: "+918020000001",
    contact_email: "contact@metro.example.medislot.test",
    timezone: "Asia/Kolkata",
  };
  const specialization = {
    id: "e1111111-0000-4000-8000-000000000001",
    name: "General Medicine",
    description: "Primary care and general medical consultations",
  };
  const clinicSpecs = [
    { clinic_id: clinic.id, specialization_id: specialization.id },
  ];
  const rows = {
    public_clinics: [clinic],
    public_specializations: [specialization],
    public_clinic_specializations: clinicSpecs,
    public_doctor_clinics: [],
    public_doctor_services: [],
  };

  const app = createApp({
    createRpcClient: () => ({
      from(table) {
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
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/discovery`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.clinics.length, 1);
    const returnedClinic = body.data.clinics[0];
    assert.equal(returnedClinic.name, "Metro Health Center");
    assert.equal(returnedClinic.contact_phone, "+918020000001");
    assert.equal(returnedClinic.contact_email, "contact@metro.example.medislot.test");
    assert.equal(returnedClinic.specializations.length, 1);
    assert.equal(returnedClinic.specializations[0].name, "General Medicine");
    assert.deepEqual(returnedClinic.doctors, []);
  });
});

test("[MOCK] patient workflow: appointment creation forwards valid payload and maps response", async () => {
  let createdPayload = null;
  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "test-patient-user-id" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        createdPayload = { name, args, accessToken };
        return {
          data: [{
            appointment_id: "27000000-0000-4000-8000-000000000099",
            booking_reference: "MED-PT-TEST-001",
            appointment_status: "confirmed",
          }],
          error: null,
        };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer patient-token-xyz",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-12T09:30:00+05:30",
        idempotencyKey: "patient-idempotency-key-0001",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.booking_reference, "MED-PT-TEST-001");
    assert.equal(body.data.appointment_status, "confirmed");
    assert.equal(createdPayload.name, "create_appointment");
    assert.equal(createdPayload.args.p_service_id, "25000000-0000-4000-8000-000000000001");
    assert.equal(createdPayload.args.p_idempotency_key, "patient-idempotency-key-0001");
  });
});

// ============================================================================
// PART 2: HOSTED SUPABASE INTEGRATION TESTS (Read-Only Phase 2 Catalog Verification)
// ============================================================================

test("[HOSTED INTEGRATION] discovery returns Phase 2 clinics, specializations, and doctors from hosted Supabase", async (t) => {
  if (!env.supabaseConfigured || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    t.skip("Hosted Supabase is not configured in environment");
    return;
  }

  const app = createApp({
    supabaseConfigured: true,
    supabaseUrl: env.SUPABASE_URL,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY,
  });

  await withServer(app, async (baseUrl) => {
    // 1. Unfiltered discovery
    const resAll = await fetch(`${baseUrl}/api/v1/discovery`);
    const bodyAll = await resAll.json();
    assert.equal(resAll.status, 200);
    assert.equal(bodyAll.success, true);
    assert.ok(bodyAll.data.clinics.length >= 2, "Expected at least 2 Phase 1 clinics");
    assert.ok(bodyAll.data.specializations.length >= 4, "Expected at least 4 Phase 1 specializations");

    const clinicNames = bodyAll.data.clinics.map((c) => c.name);
    assert.ok(clinicNames.includes("Metro Health Center"));
    assert.ok(clinicNames.includes("Sunrise Specialty Clinic"));

    // Check contact and specialization details
    const metro = bodyAll.data.clinics.find((c) => c.name === "Metro Health Center");
    assert.equal(metro.city, "Bengaluru");
    assert.equal(metro.contact_phone, "+918020000001");
    assert.equal(metro.contact_email, "contact@metro.example.medislot.test");
    const metroSpecs = metro.specializations.map((s) => s.name);
    assert.ok(metroSpecs.includes("General Medicine"));
    assert.ok(metroSpecs.includes("Pediatrics"));
    assert.ok(metroSpecs.includes("Cardiology"));

    // Verify Phase 2 doctors at Metro Health Center
    assert.ok(metro.doctors.length >= 2, "Expected at least 2 Phase 2 doctors at Metro");
    const metroDoctorNames = metro.doctors.map((d) => d.full_name);
    assert.ok(metroDoctorNames.includes("Dr. Anita Sharma"));
    assert.ok(metroDoctorNames.includes("Dr. Rajesh Patel"));

    const sharmaMetro = metro.doctors.find((d) => d.full_name === "Dr. Anita Sharma");
    assert.equal(sharmaMetro.services.length, 2);
    const sharmaMetroServices = sharmaMetro.services.map((s) => s.display_name);
    assert.ok(sharmaMetroServices.includes("General Medical Consultation [Demo]"));
    assert.ok(sharmaMetroServices.includes("Cardiology Consultation [Demo]"));

    const patelMetro = metro.doctors.find((d) => d.full_name === "Dr. Rajesh Patel");
    assert.equal(patelMetro.services.length, 1);
    assert.equal(patelMetro.services[0].display_name, "Pediatric Wellness Consultation [Demo]");

    const sunrise = bodyAll.data.clinics.find((c) => c.name === "Sunrise Specialty Clinic");
    assert.equal(sunrise.city, "Chennai");
    assert.equal(sunrise.contact_phone, "+914420000002");
    assert.equal(sunrise.contact_email, "contact@sunrise.example.medislot.test");
    const sunriseSpecs = sunrise.specializations.map((s) => s.name);
    assert.ok(sunriseSpecs.includes("General Medicine"));
    assert.ok(sunriseSpecs.includes("Dermatology"));

    // Verify Phase 2 doctors at Sunrise Specialty Clinic
    assert.ok(sunrise.doctors.length >= 1, "Expected at least 1 Phase 2 doctor at Sunrise");
    const sharmaSunrise = sunrise.doctors.find((d) => d.full_name === "Dr. Anita Sharma");
    assert.ok(sharmaSunrise, "Expected Dr. Anita Sharma at Sunrise");
    assert.equal(sharmaSunrise.services.length, 1);
    assert.ok(
      ["Specialist Review [Demo]", "Executive Health Consultation [Demo]"].includes(
        sharmaSunrise.services[0].display_name,
      ),
      `Unexpected service display_name: ${sharmaSunrise.services[0].display_name}`,
    );

    // 2. Specialty filtering: Cardiology should return only Metro Health Center
    const resCardio = await fetch(`${baseUrl}/api/v1/discovery?specialty=Cardiology`);
    const bodyCardio = await resCardio.json();
    assert.equal(resCardio.status, 200);
    assert.equal(bodyCardio.data.clinics.length, 1);
    assert.equal(bodyCardio.data.clinics[0].name, "Metro Health Center");

    // 3. Specialty filtering: Dermatology should return only Sunrise Specialty Clinic
    const resDerma = await fetch(`${baseUrl}/api/v1/discovery?specialty=Dermatology`);
    const bodyDerma = await resDerma.json();
    assert.equal(resDerma.status, 200);
    assert.equal(bodyDerma.data.clinics.length, 1);
    assert.equal(bodyDerma.data.clinics[0].name, "Sunrise Specialty Clinic");

    // 4. City filtering: Chennai should return only Sunrise Specialty Clinic
    const resCity = await fetch(`${baseUrl}/api/v1/discovery?city=Chennai`);
    const bodyCity = await resCity.json();
    assert.equal(resCity.status, 200);
    assert.equal(bodyCity.data.clinics.length, 1);
    assert.equal(bodyCity.data.clinics[0].name, "Sunrise Specialty Clinic");
  });
});
