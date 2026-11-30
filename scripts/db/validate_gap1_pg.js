import { spawn, spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const PG_BIN = "C:\\Users\\akash\\pgsql\\pgsql\\bin";
const PG_PORT = "54339";
const DATA_DIR = path.join(process.env.TEMP || "C:\\temp", "pg_medislot_gap1_validate");

function runPsql(sql, dbName = "postgres", subClaim = null) {
  const psqlExe = path.join(PG_BIN, "psql.exe");
  const prefix = subClaim ? `SET request.jwt.claim.sub = '${subClaim}';\n` : "";
  const fullSql = prefix + sql;
  const result = execFileSync(
    psqlExe,
    ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-p", PG_PORT, "-U", "postgres", "-d", dbName, "-t", "-A"],
    { input: fullSql, encoding: "utf8" }
  );
  const lines = result.trim().split("\n").filter((l) => l.trim() !== "SET");
  return lines.join("\n").trim();
}

function runPsqlFile(filePath, dbName = "postgres") {
  const psqlExe = path.join(PG_BIN, "psql.exe");
  execFileSync(
    psqlExe,
    ["-X", "-v", "ON_ERROR_STOP=1", "-p", PG_PORT, "-U", "postgres", "-d", dbName, "-f", filePath],
    { encoding: "utf8", stdio: "inherit" }
  );
}

async function main() {
  console.log("=== STEP 1: Initialize temporary PostgreSQL cluster ===");
  if (fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }

  execFileSync(path.join(PG_BIN, "initdb.exe"), [
    "-D", DATA_DIR,
    "-U", "postgres",
    "-A", "trust",
    "-E", "UTF8"
  ], { stdio: "pipe" });

  console.log("=== STEP 2: Start PostgreSQL on port " + PG_PORT + " ===");
  const pgProcess = spawn(
    path.join(PG_BIN, "postgres.exe"),
    ["-D", DATA_DIR, "-p", PG_PORT],
    { stdio: "pipe" }
  );

  let started = false;
  for (let i = 0; i < 30; i++) {
    const isReady = spawnSync(path.join(PG_BIN, "pg_isready.exe"), [
      "-p", PG_PORT, "-U", "postgres"
    ]);
    if (isReady.status === 0) {
      started = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!started) {
    pgProcess.kill();
    throw new Error("PostgreSQL failed to start within 15 seconds.");
  }
  console.log("PostgreSQL server ready on port " + PG_PORT);

  try {
    console.log("=== STEP 3: Create database medislot_test and auth schema ===");
    runPsql("CREATE DATABASE medislot_test;");

    const authPreamble = `
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      -- Test-only compatibility stub for Supabase's managed event-trigger function
      -- referenced by 20261115144718_harden_anonymous_rpc_execution.sql.
      CREATE OR REPLACE FUNCTION public.rls_auto_enable() RETURNS event_trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        NULL;
      END;
      $$;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          CREATE ROLE service_role NOLOGIN BYPASSRLS;
        END IF;
      END
      $$;
    `;
    runPsql(authPreamble, "medislot_test");

    console.log("=== STEP 4: Apply all migrations in order ===");
    const migrationsDir = path.resolve("supabase/migrations");
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of migrationFiles) {
      console.log(`Applying migration: ${file}`);
      runPsqlFile(path.join(migrationsDir, file), "medislot_test");
    }
    console.log("All migrations applied successfully!");

    console.log("=== STEP 5: Seed synthetic fixtures ===");
    // Admin 1 (manages Clinic 1 & Clinic 2)
    const admin1Id = "11111111-1111-4000-8000-000000000001";
    // Admin 2 (manages Clinic 3 only - completely isolated)
    const admin2Id = "11111111-1111-4000-8000-000000000002";

    // Clinics
    const clinic1Id = "22222222-2222-4000-8000-000000000001"; // Asia/Kolkata
    const clinic2Id = "22222222-2222-4000-8000-000000000002"; // America/New_York
    const clinic3Id = "22222222-2222-4000-8000-000000000003"; // America/Los_Angeles (Admin 2's clinic)

    // Doctors
    const doc1Id = "33333333-3333-4000-8000-000000000001"; // Dr. Anita Sharma (Cardiology) - affiliated with Clinic 1 AND Clinic 2
    const doc2Id = "33333333-3333-4000-8000-000000000002"; // Dr. Rajesh Patel (General Medicine) - affiliated with Clinic 1 only
    const doc3Id = "33333333-3333-4000-8000-000000000003"; // Dr. Carlos Mendez (Pediatrics) - affiliated with Clinic 3 only (Admin 2)

    // Patients
    const patient1Id = "44444444-4444-4000-8000-000000000001"; // Shared patient: booked at Clinic 1 and Clinic 2
    const patient2Id = "44444444-4444-4000-8000-000000000002"; // Clinic 1 only
    const patient3Id = "44444444-4444-4000-8000-000000000003"; // Clinic 3 only (Admin 2's patient)

    // Specializations & Services
    const specCardioId = "55555555-5555-4000-8000-000000000001";
    const specGenId = "55555555-5555-4000-8000-000000000002";
    const service1Id = "66666666-6666-4000-8000-000000000001";
    const service2Id = "66666666-6666-4000-8000-000000000002";

    // Doctor clinic affiliations
    const dc1Id = "77777777-7777-4000-8000-000000000001"; // Doc 1 @ Clinic 1
    const dc2Id = "77777777-7777-4000-8000-000000000002"; // Doc 1 @ Clinic 2
    const dc3Id = "77777777-7777-4000-8000-000000000003"; // Doc 2 @ Clinic 1
    const dc4Id = "77777777-7777-4000-8000-000000000004"; // Doc 3 @ Clinic 3

    // Doctor clinic services
    const dcs1Id = "88888888-8888-4000-8000-000000000001"; // Doc 1 @ Clinic 1 Service
    const dcs2Id = "88888888-8888-4000-8000-000000000002"; // Doc 1 @ Clinic 2 Service
    const dcs3Id = "88888888-8888-4000-8000-000000000003"; // Doc 2 @ Clinic 1 Service
    const dcs4Id = "88888888-8888-4000-8000-000000000004"; // Doc 3 @ Clinic 3 Service

    const seedSql = `
      -- Users & Profiles
      INSERT INTO auth.users (id, email) VALUES
        ('${admin1Id}', 'admin1@medislot.test'),
        ('${admin2Id}', 'admin2@medislot.test'),
        ('${doc1Id}', 'anita@medislot.test'),
        ('${doc2Id}', 'rajesh@medislot.test'),
        ('${doc3Id}', 'carlos@medislot.test'),
        ('${patient1Id}', 'patient1@medislot.test'),
        ('${patient2Id}', 'patient2@medislot.test'),
        ('${patient3Id}', 'patient3@medislot.test');

      INSERT INTO public.profiles (id, full_name, email, phone_e164, is_active) VALUES
        ('${admin1Id}', 'Admin One', 'admin1@medislot.test', '+919876543210', true),
        ('${admin2Id}', 'Admin Two', 'admin2@medislot.test', '+14155552671', true),
        ('${doc1Id}', 'Dr. Anita Sharma', 'anita@medislot.test', '+919876543211', true),
        ('${doc2Id}', 'Dr. Rajesh Patel', 'rajesh@medislot.test', '+919876543212', true),
        ('${doc3Id}', 'Dr. Carlos Mendez', 'carlos@medislot.test', '+14155552672', true),
        ('${patient1Id}', 'Shared Patient P1', 'patient1@medislot.test', '+919876543220', true),
        ('${patient2Id}', 'Clinic1 Patient P2', 'patient2@medislot.test', '+919876543221', true),
        ('${patient3Id}', 'Clinic3 Patient P3', 'patient3@medislot.test', '+14155552673', true);

      INSERT INTO public.user_roles (profile_id, role_id)
      SELECT p.profile_id, r.id
      FROM (VALUES
        ('${admin1Id}'::uuid, 'clinic_admin'),
        ('${admin2Id}'::uuid, 'clinic_admin'),
        ('${doc1Id}'::uuid, 'doctor'),
        ('${doc2Id}'::uuid, 'doctor'),
        ('${doc3Id}'::uuid, 'doctor'),
        ('${patient1Id}'::uuid, 'patient'),
        ('${patient2Id}'::uuid, 'patient'),
        ('${patient3Id}'::uuid, 'patient')
      ) AS p(profile_id, role_name)
      JOIN public.roles r ON r.name = p.role_name;

      INSERT INTO public.patients (id, profile_id, full_name, email, phone_e164, is_active) VALUES
        ('${patient1Id}', '${patient1Id}', 'Shared Patient P1', 'patient1@medislot.test', '+919876543220', true),
        ('${patient2Id}', '${patient2Id}', 'Clinic1 Patient P2', 'patient2@medislot.test', '+919876543221', true),
        ('${patient3Id}', '${patient3Id}', 'Clinic3 Patient P3', 'patient3@medislot.test', '+14155552673', true);

      INSERT INTO public.doctors (id, profile_id, professional_title, bio, is_active) VALUES
        ('${doc1Id}', '${doc1Id}', 'Senior Cardiologist', 'Cardiology specialist', true),
        ('${doc2Id}', '${doc2Id}', 'General Physician', 'Internal medicine', true),
        ('${doc3Id}', '${doc3Id}', 'Pediatrician', 'Child healthcare', true);

      INSERT INTO public.clinics (
        id, name, address_line1, city, state, country_code, contact_phone, contact_email, timezone, is_active
      ) VALUES
        ('${clinic1Id}', 'Metro City Clinic', '100 Innovation Blvd', 'Bengaluru', 'Karnataka', 'IN', '+918020000001', 'metro@example.com', 'Asia/Kolkata', true),
        ('${clinic2Id}', 'Eastside Health', '200 Park Ave', 'New York', 'NY', 'US', '+12125550101', 'eastside@example.com', 'America/New_York', true),
        ('${clinic3Id}', 'Pacific Care Center', '300 Ocean Ave', 'San Francisco', 'CA', 'US', '+14155550102', 'pacific@example.com', 'America/Los_Angeles', true);

      -- Admin memberships
      INSERT INTO public.clinic_admins (id, clinic_id, profile_id, is_active) VALUES
        (gen_random_uuid(), '${clinic1Id}', '${admin1Id}', true),
        (gen_random_uuid(), '${clinic2Id}', '${admin1Id}', true),
        (gen_random_uuid(), '${clinic3Id}', '${admin2Id}', true);

      -- Specializations & Services
      INSERT INTO public.specializations (id, name) VALUES
        ('${specCardioId}', 'Cardiology'),
        ('${specGenId}', 'General Medicine')
      ON CONFLICT (name) DO NOTHING;

      INSERT INTO public.doctor_specializations (doctor_id, specialization_id) VALUES
        ('${doc1Id}', '${specCardioId}'),
        ('${doc2Id}', '${specGenId}');

      -- Doctor clinics (approved affiliations)
      INSERT INTO public.doctor_clinics (id, doctor_id, clinic_id, verification_status, is_active) VALUES
        ('${dc1Id}', '${doc1Id}', '${clinic1Id}', 'approved', true),
        ('${dc2Id}', '${doc1Id}', '${clinic2Id}', 'approved', true),
        ('${dc3Id}', '${doc2Id}', '${clinic1Id}', 'approved', true),
        ('${dc4Id}', '${doc3Id}', '${clinic3Id}', 'approved', true);

      -- Doctor clinic services
      INSERT INTO public.doctor_clinic_services (id, doctor_clinic_id, specialization_id, display_name, consultation_fee, duration_minutes, slot_interval_minutes, is_active) VALUES
        ('${dcs1Id}', '${dc1Id}', '${specCardioId}', 'Cardiac Consultation', 1000.00, 30, 30, true),
        ('${dcs2Id}', '${dc2Id}', '${specCardioId}', 'Specialty Cardiac', 1200.00, 30, 30, true),
        ('${dcs3Id}', '${dc3Id}', '${specGenId}', 'General Consultation', 500.00, 30, 30, true),
        ('${dcs4Id}', '${dc4Id}', '${specGenId}', 'Pediatric Care', 800.00, 30, 30, true);

      -- APPOINTMENTS: Covering all statuses, dates, timezones, and combinations
      INSERT INTO public.appointments (
        patient_id, doctor_clinic_service_id, booking_reference,
        scheduled_start_at, scheduled_end_at, clinic_timezone,
        status, confirmation_mode_snapshot, booking_policy_version, pending_expires_at
      ) VALUES
        -- Clinic 1: Confirmed past completed appointment for Patient 1
        ('${patient1Id}', '${dcs1Id}', 'REF-001', '2026-11-05 10:00:00+05:30', '2026-11-05 10:30:00+05:30', 'Asia/Kolkata', 'completed', 'instant', 1, null),
        -- Clinic 1: Cancelled appointment for Patient 2
        ('${patient2Id}', '${dcs1Id}', 'REF-002', '2026-11-06 11:00:00+05:30', '2026-11-06 11:30:00+05:30', 'Asia/Kolkata', 'cancelled', 'instant', 1, null),
        -- Clinic 1: Rejected appointment
        ('${patient2Id}', '${dcs3Id}', 'REF-003', '2026-11-07 14:00:00+05:30', '2026-11-07 14:30:00+05:30', 'Asia/Kolkata', 'rejected', 'doctor_approval', 1, null),
        -- Clinic 1: No-show appointment
        ('${patient1Id}', '${dcs3Id}', 'REF-004', '2026-11-08 09:00:00+05:30', '2026-11-08 09:30:00+05:30', 'Asia/Kolkata', 'no_show', 'instant', 1, null),
        -- Clinic 1: Rescheduled (old superseded record)
        ('${patient2Id}', '${dcs1Id}', 'REF-005', '2026-11-09 10:00:00+05:30', '2026-11-09 10:30:00+05:30', 'Asia/Kolkata', 'rescheduled', 'instant', 1, null),
        -- Clinic 1: Future Confirmed upcoming appointment
        ('${patient2Id}', '${dcs1Id}', 'REF-006', now() + interval '5 days', now() + interval '5 days 30 mins', 'Asia/Kolkata', 'confirmed', 'instant', 1, null),
        -- Clinic 1: Future Pending upcoming appointment (unexpired hold)
        ('${patient1Id}', '${dcs3Id}', 'REF-007', now() + interval '6 days', now() + interval '6 days 30 mins', 'Asia/Kolkata', 'pending', 'doctor_approval', 1, now() + interval '20 mins'),
        -- Clinic 1: Future Pending expired appointment (should NOT count as upcoming!)
        ('${patient2Id}', '${dcs3Id}', 'REF-008', now() + interval '7 days', now() + interval '7 days 30 mins', 'Asia/Kolkata', 'pending', 'doctor_approval', 1, now() - interval '10 mins'),

        -- Clinic 2: Appointments under Admin 1 in America/New_York
        -- Confirmed appointment for Shared Patient 1 (tests patient deduplication across Clinic 1 & 2!)
        ('${patient1Id}', '${dcs2Id}', 'REF-009', '2026-11-10 15:00:00-05', '2026-11-10 15:30:00-05', 'America/New_York', 'confirmed', 'instant', 1, null),
        -- Completed appointment for Patient 1 at Clinic 2
        ('${patient1Id}', '${dcs2Id}', 'REF-010', '2026-11-12 16:00:00-05', '2026-11-12 16:30:00-05', 'America/New_York', 'completed', 'instant', 1, null),

        -- Clinic 3: Admin 2 (Isolated Clinic) appointments
        ('${patient3Id}', '${dcs4Id}', 'REF-011', '2026-11-10 10:00:00-08', '2026-11-10 10:30:00-08', 'America/Los_Angeles', 'confirmed', 'instant', 1, null);
    `;
    runPsql(seedSql, "medislot_test");
    console.log("Synthetic fixtures seeded successfully!");

    console.log("=== STEP 6: Execute analytics tests against isolated PostgreSQL ===");

    // Test 6.1: Admin 1 analytics across all their clinics (Clinic 1 and Clinic 2)
    console.log("--> Testing Admin 1 analytics across all administered clinics...");
    const rawResAdmin1 = runPsql(
      "SELECT public.get_clinic_admin_analytics('2026-11-01'::date, '2026-11-30'::date, null);",
      "medislot_test",
      admin1Id
    );
    const resAdmin1 = JSON.parse(rawResAdmin1);

    // Verify top-level structure
    assert.ok(resAdmin1.overview, "Must have overview");
    assert.ok(Array.isArray(resAdmin1.clinics), "Must have clinics array");
    assert.ok(Array.isArray(resAdmin1.daily), "Must have daily array");
    assert.ok(Array.isArray(resAdmin1.weekly), "Must have weekly array");
    assert.ok(Array.isArray(resAdmin1.doctors), "Must have doctors array");

    // Verification of Clinic Isolation: Admin 1 only sees Clinic 1 and Clinic 2, NOT Clinic 3!
    assert.equal(resAdmin1.clinics.length, 2, "Admin 1 should only see 2 clinics");
    const clinicNames = resAdmin1.clinics.map((c) => c.clinic_name);
    assert.ok(clinicNames.includes("Metro City Clinic"), "Includes Clinic 1");
    assert.ok(clinicNames.includes("Eastside Health"), "Includes Clinic 2");
    assert.ok(!clinicNames.includes("Pacific Care Center"), "Must NOT include Admin 2's clinic!");

    // Verification of Patients with appointment history:
    // Patient 1 has appointments at Clinic 1 and Clinic 2.
    // Patient 2 has appointments at Clinic 1.
    // Patient 3 has appointments only at Clinic 3.
    // Across Clinic 1 & 2, distinct patients = 2 (Patient 1 and Patient 2). Deduplication verified!
    assert.equal(
      resAdmin1.overview.patients_with_appointment_history,
      2,
      "Deduplicated patients with appointment history across Clinic 1 & 2 must be 2"
    );
    assert.equal(
      resAdmin1.overview.total_registered_patients,
      undefined,
      "Misleading total_registered_patients alias must not be present"
    );

    // Verification of Active Doctors:
    // Doc 1 is active at Clinic 1 and Clinic 2.
    // Doc 2 is active at Clinic 1.
    // Doc 3 is at Clinic 3.
    // Total active distinct doctors for Admin 1 = 2 (Doc 1 and Doc 2).
    assert.equal(
      resAdmin1.overview.total_active_doctors,
      2,
      "Deduplicated active doctors across Clinic 1 & 2 must be 2"
    );

    // Verification of Completed Appointments in November:
    // REF-001 (Clinic 1, completed) + REF-010 (Clinic 2, completed) = 2
    assert.equal(resAdmin1.overview.completed_appointments, 2);

    // Verification of Cancelled Appointments in November:
    // REF-002 (Clinic 1, cancelled) = 1
    assert.equal(resAdmin1.overview.cancelled_appointments, 1);

    // Verification of Upcoming Appointments:
    // REF-006 (confirmed future) = 1
    // REF-007 (pending future, unexpired) = 1
    // REF-008 (pending future, EXPIRED) = excluded!
    // REF-005 (rescheduled) = excluded!
    // Total upcoming = 2
    assert.equal(
      resAdmin1.overview.upcoming_appointments,
      2,
      "Upcoming appointments must include confirmed & active pending, and exclude expired/rescheduled"
    );

    // Test 6.2: Single Clinic filtering (Clinic 1 only)
    console.log("--> Testing Admin 1 filtered to Clinic 1 only...");
    const rawResClinic1 = runPsql(
      `SELECT public.get_clinic_admin_analytics('2026-11-01'::date, '2026-11-30'::date, '${clinic1Id}'::uuid);`,
      "medislot_test",
      admin1Id
    );
    const resClinic1 = JSON.parse(rawResClinic1);
    assert.equal(resClinic1.clinics.length, 1);
    assert.equal(resClinic1.clinics[0].clinic_name, "Metro City Clinic");
    // Clinic 1 completed appointments = 1 (REF-001)
    assert.equal(resClinic1.overview.completed_appointments, 1);

    // Test 6.3: Multi-tenant boundary enforcement (Admin 1 querying Clinic 3)
    console.log("--> Testing cross-clinic unauthorized access rejection (42501)...");
    let unauthorizedFailed = false;
    try {
      runPsql(
        `SELECT public.get_clinic_admin_analytics('2026-11-01'::date, '2026-11-30'::date, '${clinic3Id}'::uuid);`,
        "medislot_test",
        admin1Id
      );
    } catch (err) {
      unauthorizedFailed = true;
      assert.ok(
        err.message.includes("42501") || err.message.includes("Unauthorized clinic access"),
        `Error must be 42501: ${err.message}`
      );
    }
    assert.ok(unauthorizedFailed, "Querying an unauthorized clinic must throw 42501");

    // Test 6.4: Admin 2 (completely separate clinic)
    console.log("--> Testing Admin 2 analytics isolation...");
    const rawResAdmin2 = runPsql(
      "SELECT public.get_clinic_admin_analytics('2026-11-01'::date, '2026-11-30'::date, null);",
      "medislot_test",
      admin2Id
    );
    const resAdmin2 = JSON.parse(rawResAdmin2);
    assert.equal(resAdmin2.clinics.length, 1);
    assert.equal(resAdmin2.clinics[0].clinic_name, "Pacific Care Center");
    assert.equal(resAdmin2.overview.patients_with_appointment_history, 1);
    assert.equal(resAdmin2.overview.total_active_doctors, 1);

    // Test 6.5: Empty dataset / empty date range
    console.log("--> Testing empty dataset in future range (2027-01-01 to 2027-01-15)...");
    const rawEmpty = runPsql(
      "SELECT public.get_clinic_admin_analytics('2027-01-01'::date, '2027-01-15'::date, null);",
      "medislot_test",
      admin1Id
    );
    const resEmpty = JSON.parse(rawEmpty);
    assert.equal(resEmpty.overview.total_appointments, 0);
    assert.equal(resEmpty.overview.completed_appointments, 0);
    assert.equal(resEmpty.daily.length, 0);
    assert.equal(resEmpty.weekly.length, 0);
    // Doctor list still exists for active doctors with 0 appointments
    assert.ok(resEmpty.doctors.length >= 2);
    assert.equal(resEmpty.doctors[0].total_appointments, 0);

    // Test 6.6: Invalid date range validation (> 93 days, reversed dates)
    console.log("--> Testing invalid date range error handling (22023)...");
    let reversedFailed = false;
    try {
      runPsql(
        "SELECT public.get_clinic_admin_analytics('2026-11-30'::date, '2026-11-01'::date, null);",
        "medislot_test",
        admin1Id
      );
    } catch (err) {
      reversedFailed = true;
      assert.ok(err.message.includes("22023") || err.message.includes("date range"));
    }
    assert.ok(reversedFailed, "Reversed date range must throw 22023");

    let rangeTooLongFailed = false;
    try {
      runPsql(
        "SELECT public.get_clinic_admin_analytics('2026-01-01'::date, '2026-06-01'::date, null);",
        "medislot_test",
        admin1Id
      );
    } catch (err) {
      rangeTooLongFailed = true;
      assert.ok(err.message.includes("22023") || err.message.includes("date range"));
    }
    assert.ok(rangeTooLongFailed, "Date range > 93 days must throw 22023");

    console.log("=== ALL POSTGRESQL FIXTURE TESTS PASSED WITH 100% SUCCESS ===");
  } finally {
    console.log("=== STEP 7: Shutting down isolated PostgreSQL server ===");
    try {
      execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", DATA_DIR, "-m", "immediate", "stop"], { stdio: "ignore" });
    } catch (e) {
      pgProcess.kill();
    }
    // Allow brief time for process to terminate
    await new Promise((r) => setTimeout(r, 1000));
    try {
      fs.rmSync(DATA_DIR, { recursive: true, force: true });
    } catch (e) {
      // Temp directory cleanup
    }
    console.log("Isolated PostgreSQL cluster stopped and cleaned up.");
  }
}

main().catch((err) => {
  console.error("FATAL ERROR IN POSTGRESQL VALIDATION:", err);
  process.exit(1);
});
