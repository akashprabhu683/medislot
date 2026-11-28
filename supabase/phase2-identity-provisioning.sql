-- ============================================================================
-- MEDISLOT PHASE 2: SCRIPT 1 — STRICT FAIL-CLOSED IDENTITY PROVISIONING
-- File: supabase/phase2-identity-provisioning.sql
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Mode: SAFE TRANSACTIONAL PROVISIONING (Plain INSERT with Strict Absence Checks)
-- Dependencies: Exactly 5 pre-created, confirmed Auth accounts in auth.users
-- ============================================================================

DO $$
DECLARE
    -- Canonical Application Role UUIDs (Phase 1 Baseline)
    v_doctor_role_id       uuid;
    v_clinic_admin_role_id uuid;
    v_patient_role_id      uuid;

    -- Canonical Clinic UUIDs (Phase 1 Baseline)
    v_clinic_metro_id   constant uuid := 'c1111111-0000-4000-8000-000000000001';
    v_clinic_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';

    -- Dynamic Auth User IDs
    v_auth_sharma_id        uuid;
    v_auth_patel_id         uuid;
    v_auth_admin_metro_id   uuid;
    v_auth_admin_sunrise_id uuid;
    v_auth_patient_id       uuid;

    -- Precondition Counts & Diagnostics
    v_count                 integer;
    v_confirmed_count       integer;
    v_metro_active          boolean;
    v_sunrise_active        boolean;

    -- Dynamic Returned IDs
    v_doc_sharma_id         uuid;
    v_doc_patel_id          uuid;
    v_patient_id            uuid;

    -- Postcondition Counts
    v_prof_count            integer;
    v_role_count            integer;
    v_doc_count             integer;
    v_pat_count             integer;
    v_admin_count           integer;
BEGIN
    RAISE NOTICE '>>> [SCRIPT 1] Stage 1: Validating Base Infrastructure Preconditions...';

    -- ------------------------------------------------------------------------
    -- 1. Precondition: Verify Target Clinics Exist and are Active
    -- ------------------------------------------------------------------------
    SELECT is_active INTO v_metro_active
      FROM public.clinics
     WHERE id = v_clinic_metro_id;

    SELECT is_active INTO v_sunrise_active
      FROM public.clinics
     WHERE id = v_clinic_sunrise_id;

    IF v_metro_active IS NULL OR NOT v_metro_active THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Metro Health Center (%) does not exist or is inactive.', v_clinic_metro_id
            USING ERRCODE = 'P0001';
    END IF;

    IF v_sunrise_active IS NULL OR NOT v_sunrise_active THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Sunrise Specialty Clinic (%) does not exist or is inactive.', v_clinic_sunrise_id
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 2. Precondition: Verify Exactly One Valid Record for Each Required Role
    -- ------------------------------------------------------------------------
    SELECT count(*), (array_agg(id))[1] INTO v_count, v_doctor_role_id
      FROM public.roles
     WHERE name = 'doctor';
    IF v_count <> 1 OR v_doctor_role_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 role row for doctor, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*), (array_agg(id))[1] INTO v_count, v_clinic_admin_role_id
      FROM public.roles
     WHERE name = 'clinic_admin';
    IF v_count <> 1 OR v_clinic_admin_role_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 role row for clinic_admin, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*), (array_agg(id))[1] INTO v_count, v_patient_role_id
      FROM public.roles
     WHERE name = 'patient';
    IF v_count <> 1 OR v_patient_role_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 role row for patient, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 3. Precondition: Verify Exactly One Confirmed Auth Account per Target Email
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 1] Stage 2: Verifying Target Auth Accounts and Confirmation Status...';

    -- 3A. Dr. Anita Sharma
    SELECT count(*),
           count(CASE WHEN email_confirmed_at IS NOT NULL THEN 1 END),
           (array_agg(id ORDER BY id))[1]
      INTO v_count, v_confirmed_count, v_auth_sharma_id
      FROM auth.users
     WHERE lower(trim(email)) = 'dr.sharma@example.medislot.test';

    IF v_count = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user for Dr. Sharma (dr.sharma@example.medislot.test) does not exist.'
            USING ERRCODE = 'P0001';
    ELSIF v_count > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate Auth users (%) detected for normalized email dr.sharma@example.medislot.test.'
            , v_count USING ERRCODE = 'P0001';
    ELSIF v_confirmed_count <> 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user dr.sharma@example.medislot.test exists but is NOT confirmed.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 3B. Dr. Rajesh Patel
    SELECT count(*),
           count(CASE WHEN email_confirmed_at IS NOT NULL THEN 1 END),
           (array_agg(id ORDER BY id))[1]
      INTO v_count, v_confirmed_count, v_auth_patel_id
      FROM auth.users
     WHERE lower(trim(email)) = 'dr.patel@example.medislot.test';

    IF v_count = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user for Dr. Patel (dr.patel@example.medislot.test) does not exist.'
            USING ERRCODE = 'P0001';
    ELSIF v_count > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate Auth users (%) detected for normalized email dr.patel@example.medislot.test.'
            , v_count USING ERRCODE = 'P0001';
    ELSIF v_confirmed_count <> 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user dr.patel@example.medislot.test exists but is NOT confirmed.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 3C. Admin Metro Health
    SELECT count(*),
           count(CASE WHEN email_confirmed_at IS NOT NULL THEN 1 END),
           (array_agg(id ORDER BY id))[1]
      INTO v_count, v_confirmed_count, v_auth_admin_metro_id
      FROM auth.users
     WHERE lower(trim(email)) = 'admin.metro@example.medislot.test';

    IF v_count = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user for Admin Metro (admin.metro@example.medislot.test) does not exist.'
            USING ERRCODE = 'P0001';
    ELSIF v_count > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate Auth users (%) detected for normalized email admin.metro@example.medislot.test.'
            , v_count USING ERRCODE = 'P0001';
    ELSIF v_confirmed_count <> 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user admin.metro@example.medislot.test exists but is NOT confirmed.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 3D. Admin Sunrise Specialty
    SELECT count(*),
           count(CASE WHEN email_confirmed_at IS NOT NULL THEN 1 END),
           (array_agg(id ORDER BY id))[1]
      INTO v_count, v_confirmed_count, v_auth_admin_sunrise_id
      FROM auth.users
     WHERE lower(trim(email)) = 'admin.sunrise@example.medislot.test';

    IF v_count = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user for Admin Sunrise (admin.sunrise@example.medislot.test) does not exist.'
            USING ERRCODE = 'P0001';
    ELSIF v_count > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate Auth users (%) detected for normalized email admin.sunrise@example.medislot.test.'
            , v_count USING ERRCODE = 'P0001';
    ELSIF v_confirmed_count <> 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user admin.sunrise@example.medislot.test exists but is NOT confirmed.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 3E. Demo Patient
    SELECT count(*),
           count(CASE WHEN email_confirmed_at IS NOT NULL THEN 1 END),
           (array_agg(id ORDER BY id))[1]
      INTO v_count, v_confirmed_count, v_auth_patient_id
      FROM auth.users
     WHERE lower(trim(email)) = 'patient.demo@example.medislot.test';

    IF v_count = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user for Patient (patient.demo@example.medislot.test) does not exist.'
            USING ERRCODE = 'P0001';
    ELSIF v_count > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate Auth users (%) detected for normalized email patient.demo@example.medislot.test.'
            , v_count USING ERRCODE = 'P0001';
    ELSIF v_confirmed_count <> 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user patient.demo@example.medislot.test exists but is NOT confirmed.'
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 4. Precondition: Strict Absence Checks on Public Schema
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 1] Stage 3: Enforcing Strict Absence Preconditions on Target Records...';

    -- 4A. Profiles must not exist
    IF EXISTS (
        SELECT 1 FROM public.profiles
         WHERE id IN (v_auth_sharma_id, v_auth_patel_id, v_auth_admin_metro_id, v_auth_admin_sunrise_id, v_auth_patient_id)
            OR lower(trim(email)) IN (
                'dr.sharma@example.medislot.test',
                'dr.patel@example.medislot.test',
                'admin.metro@example.medislot.test',
                'admin.sunrise@example.medislot.test',
                'patient.demo@example.medislot.test'
            )
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting profile records already exist. Fresh provisioning requires vacant profiles.'
            USING ERRCODE = 'P0004';
    END IF;

    -- 4B. User Roles must not exist
    IF EXISTS (
        SELECT 1 FROM public.user_roles
         WHERE profile_id IN (v_auth_sharma_id, v_auth_patel_id, v_auth_admin_metro_id, v_auth_admin_sunrise_id, v_auth_patient_id)
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting user_roles records already exist for target profiles.'
            USING ERRCODE = 'P0004';
    END IF;

    -- 4C. Doctors must not exist
    IF EXISTS (
        SELECT 1 FROM public.doctors
         WHERE profile_id IN (v_auth_sharma_id, v_auth_patel_id)
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting doctor records already exist for Sharma or Patel.'
            USING ERRCODE = 'P0004';
    END IF;

    -- 4D. Patients must not exist
    IF EXISTS (
        SELECT 1 FROM public.patients
         WHERE profile_id = v_auth_patient_id
            OR lower(trim(email)) = 'patient.demo@example.medislot.test'
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting patient record already exists for Demo Patient.'
            USING ERRCODE = 'P0004';
    END IF;

    -- 4E. Clinic Admins must not exist
    IF EXISTS (
        SELECT 1 FROM public.clinic_admins
         WHERE profile_id IN (v_auth_admin_metro_id, v_auth_admin_sunrise_id)
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting clinic_admins records already exist for target admins.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 5. Plain Ingestion: Public Profiles (All 5 Accounts)
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 1] Stage 4: Executing Plain INSERTs for Profiles, Roles, and Domain Entities...';

    INSERT INTO public.profiles (id, full_name, email, phone_e164, is_active)
    VALUES
        (v_auth_sharma_id,        'Dr. Anita Sharma',        'dr.sharma@example.medislot.test',      '+919845000001', true),
        (v_auth_patel_id,         'Dr. Rajesh Patel',        'dr.patel@example.medislot.test',       '+919845000002', true),
        (v_auth_admin_metro_id,   'Admin Metro Health',      'admin.metro@example.medislot.test',    '+919845000003', true),
        (v_auth_admin_sunrise_id, 'Admin Sunrise Specialty', 'admin.sunrise@example.medislot.test',  '+919845000004', true),
        (v_auth_patient_id,       'Demo Patient',            'patient.demo@example.medislot.test',  '+919845000005', true);

    -- ------------------------------------------------------------------------
    -- 6. Plain Ingestion: User Role Assignments (Exactly 5 Associations)
    -- ------------------------------------------------------------------------
    INSERT INTO public.user_roles (profile_id, role_id)
    VALUES
        (v_auth_sharma_id,        v_doctor_role_id),
        (v_auth_patel_id,         v_doctor_role_id),
        (v_auth_admin_metro_id,   v_clinic_admin_role_id),
        (v_auth_admin_sunrise_id, v_clinic_admin_role_id),
        (v_auth_patient_id,       v_patient_role_id);

    -- ------------------------------------------------------------------------
    -- 7. Plain Ingestion: Doctor Records (Synthetic Demonstrations)
    -- ------------------------------------------------------------------------
    INSERT INTO public.doctors (profile_id, professional_title, bio, is_active)
    VALUES
        (v_auth_sharma_id, 'Doctor (General Medicine & Cardiology) [Demo]',
         'Synthetic demonstration profile for patient booking and schedule management workflows.', true)
    RETURNING id INTO v_doc_sharma_id;

    INSERT INTO public.doctors (profile_id, professional_title, bio, is_active)
    VALUES
        (v_auth_patel_id, 'Doctor (Pediatrics) [Demo]',
         'Synthetic demonstration profile for patient booking and schedule management workflows.', true)
    RETURNING id INTO v_doc_patel_id;

    -- ------------------------------------------------------------------------
    -- 8. Plain Ingestion: Patient Record
    -- ------------------------------------------------------------------------
    INSERT INTO public.patients (profile_id, full_name, email, phone_e164, is_active)
    VALUES
        (v_auth_patient_id, 'Demo Patient', 'patient.demo@example.medislot.test', '+919845000005', true)
    RETURNING id INTO v_patient_id;

    -- ------------------------------------------------------------------------
    -- 9. Plain Ingestion: Clinic Administrator Memberships
    -- ------------------------------------------------------------------------
    INSERT INTO public.clinic_admins (profile_id, clinic_id, is_active)
    VALUES
        (v_auth_admin_metro_id,   v_clinic_metro_id,   true),
        (v_auth_admin_sunrise_id, v_clinic_sunrise_id, true);

    -- ------------------------------------------------------------------------
    -- 10. Rigorous Postcondition Verifications (Values & Exact Mappings)
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 1] Stage 5: Verifying Postcondition Records and Role Mappings...';

    -- 10A. Profiles: Exactly 5 active records with exact emails
    SELECT count(*) INTO v_prof_count
      FROM public.profiles
     WHERE is_active
       AND id IN (v_auth_sharma_id, v_auth_patel_id, v_auth_admin_metro_id, v_auth_admin_sunrise_id, v_auth_patient_id)
       AND (
           (id = v_auth_sharma_id        AND email = 'dr.sharma@example.medislot.test'     AND full_name = 'Dr. Anita Sharma') OR
           (id = v_auth_patel_id         AND email = 'dr.patel@example.medislot.test'      AND full_name = 'Dr. Rajesh Patel') OR
           (id = v_auth_admin_metro_id   AND email = 'admin.metro@example.medislot.test'   AND full_name = 'Admin Metro Health') OR
           (id = v_auth_admin_sunrise_id AND email = 'admin.sunrise@example.medislot.test' AND full_name = 'Admin Sunrise Specialty') OR
           (id = v_auth_patient_id       AND email = 'patient.demo@example.medislot.test' AND full_name = 'Demo Patient')
       );

    IF v_prof_count <> 5 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected exactly 5 verified active profiles, found %', v_prof_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 10B. User Roles: Exact profile-to-role mappings
    SELECT count(*) INTO v_role_count
      FROM public.user_roles ur
     WHERE (
           (ur.profile_id = v_auth_sharma_id        AND ur.role_id = v_doctor_role_id) OR
           (ur.profile_id = v_auth_patel_id         AND ur.role_id = v_doctor_role_id) OR
           (ur.profile_id = v_auth_admin_metro_id   AND ur.role_id = v_clinic_admin_role_id) OR
           (ur.profile_id = v_auth_admin_sunrise_id AND ur.role_id = v_clinic_admin_role_id) OR
           (ur.profile_id = v_auth_patient_id       AND ur.role_id = v_patient_role_id)
     );

    IF v_role_count <> 5 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Exact profile-to-role mapping assertion failed. Expected 5, found %', v_role_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 10C. Doctors: Exactly 2 active records matching Sharma and Patel
    SELECT count(*) INTO v_doc_count
      FROM public.doctors
     WHERE is_active
       AND id IN (v_doc_sharma_id, v_doc_patel_id)
       AND (
           (id = v_doc_sharma_id AND profile_id = v_auth_sharma_id) OR
           (id = v_doc_patel_id  AND profile_id = v_auth_patel_id)
       );

    IF v_doc_count <> 2 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected exactly 2 active doctors with matching profiles, found %', v_doc_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 10D. Patient: Exactly 1 active patient record matching Demo Patient
    SELECT count(*) INTO v_pat_count
      FROM public.patients
     WHERE is_active
       AND id = v_patient_id
       AND profile_id = v_auth_patient_id
       AND email = 'patient.demo@example.medislot.test';

    IF v_pat_count <> 1 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected exactly 1 active patient with matching profile, found %', v_pat_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 10E. Clinic Admins: Exactly 2 active clinic administrator assignments
    SELECT count(*) INTO v_admin_count
      FROM public.clinic_admins
     WHERE is_active
       AND (
           (profile_id = v_auth_admin_metro_id   AND clinic_id = v_clinic_metro_id) OR
           (profile_id = v_auth_admin_sunrise_id AND clinic_id = v_clinic_sunrise_id)
       );

    IF v_admin_count <> 2 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected exactly 2 active clinic admin memberships, found %', v_admin_count
            USING ERRCODE = 'P0003';
    END IF;

    RAISE NOTICE '>>> [SCRIPT 1 COMPLETE] Identity provisioning succeeded: 5 Profiles, 5 Role Assignments, 2 Doctors, 1 Patient, 2 Clinic Admins.';
    RAISE NOTICE '>>> Resolved Doctor IDs: Sharma=%, Patel=%; Patient ID: %', v_doc_sharma_id, v_doc_patel_id, v_patient_id;
END;
$$;
