-- ============================================================================
-- MEDISLOT PHASE 2: IDENTITY ROLLBACK SPECIFICATION
-- File: supabase/rollback-identity-provisioning.sql
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Mode: TARGETED RECOVERY (Manual Execution Only — Deactivates Identities & Roles)
-- Dependency: Must be executed AFTER Catalog Rollback has deactivated affiliations!
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: READ-ONLY PREVIEW QUERY (Run before executing recovery transaction)
-- Resolves target emails to exact Auth IDs and displays all records slated for mutation.
-- ----------------------------------------------------------------------------
WITH target_users AS (
  SELECT id, lower(trim(email)) AS email
    FROM auth.users
   WHERE lower(trim(email)) IN (
     'dr.sharma@example.medislot.test',
     'dr.patel@example.medislot.test',
     'admin.metro@example.medislot.test',
     'admin.sunrise@example.medislot.test',
     'patient.demo@example.medislot.test'
   )
)
SELECT 'profile' AS entity, p.id::text, p.full_name AS details_1, p.email AS details_2, p.is_active
  FROM public.profiles p
  JOIN target_users tu ON tu.id = p.id
UNION ALL
SELECT 'user_role', ur.id::text, ur.profile_id::text, r.name, null, true
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  JOIN target_users tu ON tu.id = ur.profile_id
 WHERE (
       (tu.email IN ('dr.sharma@example.medislot.test', 'dr.patel@example.medislot.test') AND r.name = 'doctor') OR
       (tu.email IN ('admin.metro@example.medislot.test', 'admin.sunrise@example.medislot.test') AND r.name = 'clinic_admin') OR
       (tu.email = 'patient.demo@example.medislot.test' AND r.name = 'patient')
 )
UNION ALL
SELECT 'doctor', d.id::text, d.profile_id::text, d.professional_title, tu.email, d.is_active
  FROM public.doctors d
  JOIN target_users tu ON tu.id = d.profile_id
UNION ALL
SELECT 'patient', pt.id::text, pt.profile_id::text, pt.full_name, tu.email, pt.is_active
  FROM public.patients pt
  JOIN target_users tu ON tu.id = pt.profile_id
UNION ALL
SELECT 'clinic_admin', ca.id::text, ca.profile_id::text, ca.clinic_id::text, tu.email, ca.is_active
  FROM public.clinic_admins ca
  JOIN target_users tu ON tu.id = ca.profile_id
ORDER BY entity, id;

-- ----------------------------------------------------------------------------
-- STEP 2: TRANSACTIONAL IDENTITY RECOVERY MUTATION
-- Scoped strictly to resolved profile UUIDs for the 5 target accounts.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_sharma_id      uuid;
    v_patel_id       uuid;
    v_metro_id       uuid;
    v_sunrise_id     uuid;
    v_patient_id     uuid;

    v_doctor_role_id       uuid;
    v_clinic_admin_role_id uuid;
    v_patient_role_id      uuid;

    v_count          integer;
    v_admins_updated integer;
    v_docs_updated   integer;
    v_pats_updated   integer;
    v_roles_deleted  integer;
    v_profs_updated  integer;

    v_clinic_metro_id   constant uuid := 'c1111111-0000-4000-8000-000000000001';
    v_clinic_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';
BEGIN
    RAISE NOTICE '>>> [IDENTITY ROLLBACK] Stage 1: Resolving and Verifying Target Identities and Roles...';

    -- Resolve each target email
    SELECT id INTO v_sharma_id  FROM auth.users WHERE lower(trim(email)) = 'dr.sharma@example.medislot.test';
    SELECT id INTO v_patel_id   FROM auth.users WHERE lower(trim(email)) = 'dr.patel@example.medislot.test';
    SELECT id INTO v_metro_id   FROM auth.users WHERE lower(trim(email)) = 'admin.metro@example.medislot.test';
    SELECT id INTO v_sunrise_id FROM auth.users WHERE lower(trim(email)) = 'admin.sunrise@example.medislot.test';
    SELECT id INTO v_patient_id FROM auth.users WHERE lower(trim(email)) = 'patient.demo@example.medislot.test';

    -- Resolve and validate canonical roles (fail-closed checks)
    SELECT count(*), (array_agg(id))[1] INTO v_count, v_doctor_role_id
      FROM public.roles WHERE name = 'doctor';
    IF v_count <> 1 OR v_doctor_role_id IS NULL THEN
        RAISE EXCEPTION 'ROLLBACK PRECONDITION FAILED: Expected exactly 1 role row for doctor, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*), (array_agg(id))[1] INTO v_count, v_clinic_admin_role_id
      FROM public.roles WHERE name = 'clinic_admin';
    IF v_count <> 1 OR v_clinic_admin_role_id IS NULL THEN
        RAISE EXCEPTION 'ROLLBACK PRECONDITION FAILED: Expected exactly 1 role row for clinic_admin, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*), (array_agg(id))[1] INTO v_count, v_patient_role_id
      FROM public.roles WHERE name = 'patient';
    IF v_count <> 1 OR v_patient_role_id IS NULL THEN
        RAISE EXCEPTION 'ROLLBACK PRECONDITION FAILED: Expected exactly 1 role row for patient, found %', v_count
            USING ERRCODE = 'P0001';
    END IF;

    -- 1. Deactivate Clinic Admin Memberships
    WITH updated AS (
        UPDATE public.clinic_admins
           SET is_active = false
         WHERE (profile_id = v_metro_id   AND clinic_id = v_clinic_metro_id)
            OR (profile_id = v_sunrise_id AND clinic_id = v_clinic_sunrise_id)
         RETURNING 1
    )
    SELECT count(*) INTO v_admins_updated FROM updated;
    RAISE NOTICE 'Clinic admin memberships deactivated: %', v_admins_updated;

    -- 2. Deactivate Doctors
    WITH updated AS (
        UPDATE public.doctors
           SET is_active = false, updated_at = now()
         WHERE profile_id IN (v_sharma_id, v_patel_id)
         RETURNING 1
    )
    SELECT count(*) INTO v_docs_updated FROM updated;
    RAISE NOTICE 'Doctors deactivated: %', v_docs_updated;

    -- 3. Deactivate Patient
    WITH updated AS (
        UPDATE public.patients
           SET is_active = false, updated_at = now()
         WHERE profile_id = v_patient_id
         RETURNING 1
    )
    SELECT count(*) INTO v_pats_updated FROM updated;
    RAISE NOTICE 'Patients deactivated: %', v_pats_updated;

    -- 4. Delete User Role Junctions (Scoped strictly to Phase 2 profile-role pairs)
    WITH deleted AS (
        DELETE FROM public.user_roles
         WHERE (v_sharma_id  IS NOT NULL AND profile_id = v_sharma_id  AND role_id = v_doctor_role_id)
            OR (v_patel_id   IS NOT NULL AND profile_id = v_patel_id   AND role_id = v_doctor_role_id)
            OR (v_metro_id   IS NOT NULL AND profile_id = v_metro_id   AND role_id = v_clinic_admin_role_id)
            OR (v_sunrise_id IS NOT NULL AND profile_id = v_sunrise_id AND role_id = v_clinic_admin_role_id)
            OR (v_patient_id IS NOT NULL AND profile_id = v_patient_id AND role_id = v_patient_role_id)
         RETURNING 1
    )
    SELECT count(*) INTO v_roles_deleted FROM deleted;
    RAISE NOTICE 'User role assignments deleted: %', v_roles_deleted;

    -- 5. Deactivate Profiles (Zero destructive deletions)
    WITH updated AS (
        UPDATE public.profiles
           SET is_active = false, updated_at = now()
         WHERE id IN (v_sharma_id, v_patel_id, v_metro_id, v_sunrise_id, v_patient_id)
         RETURNING 1
    )
    SELECT count(*) INTO v_profs_updated FROM updated;
    RAISE NOTICE 'Profiles deactivated: %', v_profs_updated;

    RAISE NOTICE '>>> [IDENTITY ROLLBACK COMPLETE] Intended recovery state reached: Seeded identities deactivated.';
    RAISE NOTICE '>>> NOTE: Auth users in auth.users are preserved. Delete them via GoTrue Admin API if required.';
END;
$$;
