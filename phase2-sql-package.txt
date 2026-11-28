# MEDISLOT — Phase 2 Canonical SQL & Architecture Alignment Package

**Current Status**: **READY FOR READ-ONLY PREFLIGHT (NOT EXECUTED — ZERO HOSTED STATEMENTS RUN)**  
**Target Environment**: Hosted Supabase PostgreSQL 17 (`medislot` / `wscobdchavyfrwqmagso`)  
**Active Branch**: `test/database-integration-and-service-defaults` (Starting commit: `21ffc81`)  
**Safety Scope**: Static compatibility analysis and SQL correction. Zero database statements executed on hosted Supabase, zero Supabase Auth mutations, zero schema changes. All UUID aggregations updated to PostgreSQL 17-compatible `(array_agg(col ORDER BY col))[1]`.

---

## 1. Section 1: Read-Only Preflight SQL Package

This preflight script executes purely read-only queries. It inspects Auth identities, profile and doctor records, duplicate mappings, affiliation natural keys and scheduling defaults, deterministic service ID collisions, configuration drift, planned-versus-planned schedule collisions across clinics, and planned-versus-existing schedule conflicts.

```sql
-- ============================================================================
-- MEDISLOT PHASE 2: SECTION 1 — READ-ONLY PREFLIGHT AUDIT
-- Status: NOT EXECUTED — PENDING USER APPROVAL
-- Mode: READ-ONLY (No state mutation)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- QUERY 1.1: Demo Doctor Auth, Profile & Role Alignment Preflight
-- Explicitly distinguishes MISSING mappings from DUPLICATE mappings.
-- Validated against schema: public.user_roles uses profile_id, public.doctors uses professional_title/bio.
-- ----------------------------------------------------------------------------
WITH planned_targets AS (
    SELECT 
        'dr.sharma@example.medislot.test'::text AS email,
        'Dr. Anita Sharma (Demo)'::text AS full_name,
        'Consultant Cardiologist'::text AS professional_title
    UNION ALL
    SELECT 
        'dr.patel@example.medislot.test'::text AS email,
        'Dr. Rajesh Patel (Demo)'::text AS full_name,
        'Pediatric Specialist'::text AS professional_title
),
auth_summary AS (
    SELECT 
        lower(trim(email)) AS norm_email,
        count(*) AS auth_count,
        (array_agg(id ORDER BY id))[1] AS sample_auth_id,
        min(email_confirmed_at) AS min_confirmed_at,
        max(banned_until) AS max_banned_until
    FROM auth.users
    GROUP BY lower(trim(email))
),
profile_summary AS (
    SELECT 
        p.id AS profile_id,
        p.email AS profile_email,
        p.full_name,
        p.phone_e164,
        p.is_active AS profile_active,
        count(*) OVER (PARTITION BY p.id) AS profile_count
    FROM public.profiles p
),
doctor_summary AS (
    SELECT 
        d.profile_id,
        count(*) AS doctor_count,
        (array_agg(d.id ORDER BY d.id))[1] AS sample_doctor_id,
        min(d.professional_title) AS sample_title,
        min(d.is_active::int)::boolean AS all_doctors_active
    FROM public.doctors d
    GROUP BY d.profile_id
),
role_summary AS (
    SELECT 
        ur.profile_id,
        count(*) AS doctor_role_count
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.name = 'doctor'
    GROUP BY ur.profile_id
)
SELECT 
    pt.email AS planned_email,
    
    -- Auth User Audit
    coalesce(a.auth_count, 0) AS auth_user_count,
    a.sample_auth_id AS auth_user_id,
    CASE 
        WHEN a.auth_count IS NULL OR a.auth_count = 0 THEN 'MISSING_AUTH_USER'
        WHEN a.auth_count > 1 THEN 'DUPLICATE_AUTH_USERS_DETECTED'
        WHEN a.min_confirmed_at IS NULL THEN 'AUTH_EMAIL_NOT_CONFIRMED'
        WHEN a.max_banned_until IS NOT NULL AND a.max_banned_until > now() THEN 'AUTH_USER_BANNED'
        ELSE 'AUTH_USER_VALID'
    END AS auth_status,
    
    -- Profile Audit
    coalesce(ps.profile_count, 0) AS profile_count,
    ps.profile_id,
    ps.full_name AS profile_name,
    ps.profile_active,
    CASE 
        WHEN a.auth_count IS NULL OR a.auth_count = 0 THEN 'AUTH_USER_MISSING'
        WHEN ps.profile_id IS NULL THEN 'MISSING_PROFILE'
        WHEN ps.profile_count > 1 THEN 'DUPLICATE_PROFILES_DETECTED'
        WHEN ps.profile_active IS NOT TRUE THEN 'PROFILE_INACTIVE'
        WHEN ps.full_name IS DISTINCT FROM pt.full_name THEN 'PROFILE_NAME_DRIFT'
        WHEN ps.profile_email IS DISTINCT FROM lower(trim(pt.email)) THEN 'PROFILE_EMAIL_MISMATCH'
        ELSE 'PROFILE_VALID'
    END AS profile_status,
    
    -- Doctor Record Audit
    coalesce(ds.doctor_count, 0) AS doctor_record_count,
    ds.sample_doctor_id AS doctor_id,
    ds.sample_title AS doctor_title,
    ds.all_doctors_active AS doctor_active,
    CASE 
        WHEN ps.profile_id IS NULL THEN 'PROFILE_MISSING'
        WHEN ds.doctor_count IS NULL OR ds.doctor_count = 0 THEN 'MISSING_DOCTOR_RECORD'
        WHEN ds.doctor_count > 1 THEN 'DUPLICATE_DOCTOR_RECORDS_DETECTED'
        WHEN ds.all_doctors_active IS NOT TRUE THEN 'DOCTOR_INACTIVE'
        WHEN ds.sample_title IS DISTINCT FROM pt.professional_title THEN 'TITLE_DRIFT'
        ELSE 'DOCTOR_VALID'
    END AS doctor_status,

    -- Role Mapping Audit (public.user_roles uses profile_id)
    coalesce(rs.doctor_role_count, 0) AS doctor_role_count,
    CASE 
        WHEN a.sample_auth_id IS NULL THEN 'AUTH_USER_MISSING'
        WHEN rs.doctor_role_count IS NULL OR rs.doctor_role_count = 0 THEN 'ROLE_MISSING'
        WHEN rs.doctor_role_count > 1 THEN 'DUPLICATE_DOCTOR_ROLES_DETECTED'
        ELSE 'ROLE_ASSIGNED_VALID'
    END AS role_status
FROM planned_targets pt
LEFT JOIN auth_summary a 
    ON a.norm_email = lower(trim(pt.email))
LEFT JOIN profile_summary ps 
    ON ps.profile_id = a.sample_auth_id
LEFT JOIN doctor_summary ds 
    ON ds.profile_id = ps.profile_id
LEFT JOIN role_summary rs 
    ON rs.profile_id = a.sample_auth_id;

-- ----------------------------------------------------------------------------
-- QUERY 1.2: Affiliation Preflight & Scheduling Defaults Drift
-- Verifies the 3 canonical affiliations against Metro Health and Sunrise Specialty.
-- Accurately references pa.doctor_email throughout.
-- ----------------------------------------------------------------------------
WITH planned_affiliations AS (
    SELECT 
        'a1111111-0000-4000-8000-000000000001'::uuid AS planned_affiliation_id,
        'dr.sharma@example.medislot.test'::text AS doctor_email,
        'c1111111-0000-4000-8000-000000000001'::uuid AS clinic_id,
        'Metro Health Center'::text AS clinic_name,
        30 AS expected_duration,
        30 AS expected_interval,
        0 AS expected_buffer_before,
        0 AS expected_buffer_after
    UNION ALL
    SELECT 
        'a1111111-0000-4000-8000-000000000002'::uuid,
        'dr.sharma@example.medislot.test'::text,
        'c2222222-0000-4000-8000-000000000002'::uuid,
        'Sunrise Specialty Clinic'::text,
        45, 45, 10, 10
    UNION ALL
    SELECT 
        'a2222222-0000-4000-8000-000000000001'::uuid,
        'dr.patel@example.medislot.test'::text,
        'c1111111-0000-4000-8000-000000000001'::uuid,
        'Metro Health Center'::text,
        30, 30, 5, 5
)
SELECT 
    pa.planned_affiliation_id,
    pa.doctor_email,
    pa.clinic_name,
    dc.id AS existing_affiliation_id,
    dc.verification_status,
    dc.is_active,
    CASE 
        WHEN d.id IS NULL THEN 'DOCTOR_NOT_PROVISIONED'
        WHEN c.id IS NULL THEN 'CLINIC_MISSING_FROM_PHASE1'
        WHEN dc.id IS NULL THEN 'AFFILIATION_PENDING_CREATION'
        WHEN dc.id IS DISTINCT FROM pa.planned_affiliation_id THEN 'AFFILIATION_NATURAL_ID_MISMATCH'
        WHEN dc.verification_status IS DISTINCT FROM 'approved' THEN 'AFFILIATION_NOT_APPROVED'
        WHEN dc.is_active IS NOT TRUE THEN 'AFFILIATION_INACTIVE'
        ELSE 'AFFILIATION_VALID'
    END AS affiliation_status,
    CASE 
        WHEN dc.id IS NULL THEN 'N/A'
        WHEN (dc.default_duration_minutes IS DISTINCT FROM pa.expected_duration OR
              dc.default_slot_interval_minutes IS DISTINCT FROM pa.expected_interval OR
              dc.default_buffer_before_minutes IS DISTINCT FROM pa.expected_buffer_before OR
              dc.default_buffer_after_minutes IS DISTINCT FROM pa.expected_buffer_after)
        THEN 'DEFAULTS_DRIFT_DETECTED'
        ELSE 'DEFAULTS_MATCH_PLANNED'
    END AS defaults_alignment,
    jsonb_build_object(
        'actual_duration', dc.default_duration_minutes,
        'expected_duration', pa.expected_duration,
        'actual_interval', dc.default_slot_interval_minutes,
        'expected_interval', pa.expected_interval,
        'actual_buffer_before', dc.default_buffer_before_minutes,
        'expected_buffer_before', pa.expected_buffer_before,
        'actual_buffer_after', dc.default_buffer_after_minutes,
        'expected_buffer_after', pa.expected_buffer_after
    ) AS defaults_detail
FROM planned_affiliations pa
LEFT JOIN auth.users au 
    ON lower(trim(au.email)) = lower(trim(pa.doctor_email))
LEFT JOIN public.profiles p 
    ON p.id = au.id
LEFT JOIN public.doctors d 
    ON d.profile_id = p.id
LEFT JOIN public.clinics c 
    ON c.id = pa.clinic_id
LEFT JOIN public.doctor_clinics dc 
    ON dc.doctor_id = d.id AND dc.clinic_id = pa.clinic_id;

-- ----------------------------------------------------------------------------
-- QUERY 1.3: Deterministic Service ID Collision & Configuration Drift Preflight
-- Targets public.doctor_clinic_services and inspects the 4 canonical services.
-- ----------------------------------------------------------------------------
WITH planned_services AS (
    SELECT 
        'f1111111-0000-4000-8000-000000000001'::uuid AS planned_service_id,
        'a1111111-0000-4000-8000-000000000001'::uuid AS planned_affiliation_id,
        'e1111111-0000-4000-8000-000000000001'::uuid AS specialization_id,
        'General Physician Consultation'::text AS display_name,
        'Routine consultation and diagnosis for general symptoms'::text AS description,
        500.00::numeric(10,2) AS consultation_fee,
        null::integer AS duration_minutes,
        null::integer AS slot_interval_minutes,
        null::integer AS buffer_before_minutes,
        null::integer AS buffer_after_minutes
    UNION ALL
    SELECT 
        'f1111111-0000-4000-8000-000000000002'::uuid,
        'a1111111-0000-4000-8000-000000000001'::uuid,
        'e1111111-0000-4000-8000-000000000003'::uuid,
        'Comprehensive Cardiac Evaluation',
        'Detailed cardiovascular assessment and preventive screening',
        1200.00::numeric(10,2),
        60, 60, 10, 10
    UNION ALL
    SELECT 
        'f1111111-0000-4000-8000-000000000003'::uuid,
        'a1111111-0000-4000-8000-000000000002'::uuid,
        'e1111111-0000-4000-8000-000000000001'::uuid,
        'Specialty Medical Review',
        'Second opinion and ongoing chronic disease management',
        800.00::numeric(10,2),
        null, null, null, null
    UNION ALL
    SELECT 
        'f2222222-0000-4000-8000-000000000001'::uuid,
        'a2222222-0000-4000-8000-000000000001'::uuid,
        'e1111111-0000-4000-8000-000000000002'::uuid,
        'Pediatric Consultation & Wellness',
        'Child health checkups, immunization review, and growth assessment',
        600.00::numeric(10,2),
        null, null, null, null
)
SELECT 
    ps.planned_service_id,
    ps.display_name AS planned_name,
    s.id AS existing_service_id,
    s.display_name AS existing_name,
    s.doctor_clinic_id AS existing_affiliation_id,
    s.specialization_id AS existing_specialization_id,
    s.consultation_fee AS existing_fee,
    CASE 
        WHEN s.id IS NULL THEN 'SERVICE_ID_FREE_AND_AVAILABLE'
        WHEN s.doctor_clinic_id IS DISTINCT FROM ps.planned_affiliation_id 
             OR s.specialization_id IS DISTINCT FROM ps.specialization_id THEN 'COLLISION_UNRELATED_SERVICE_OCCUPIES_ID'
        WHEN s.display_name IS DISTINCT FROM ps.display_name 
             OR s.description IS DISTINCT FROM ps.description
             OR s.consultation_fee IS DISTINCT FROM ps.consultation_fee
             OR s.duration_minutes IS DISTINCT FROM ps.duration_minutes
             OR s.slot_interval_minutes IS DISTINCT FROM ps.slot_interval_minutes
             OR s.buffer_before_minutes IS DISTINCT FROM ps.buffer_before_minutes
             OR s.buffer_after_minutes IS DISTINCT FROM ps.buffer_after_minutes THEN 'SERVICE_EXISTS_WITH_CONFIGURATION_DRIFT'
        ELSE 'SERVICE_EXISTS_IDENTICAL'
    END AS service_preflight_status
FROM planned_services ps
LEFT JOIN public.doctor_clinic_services s 
    ON s.id = ps.planned_service_id;

-- ----------------------------------------------------------------------------
-- QUERY 1.4: Planned vs. Planned Schedule Collisions (Cross-Clinic & Intra-Clinic)
-- Flags internal overlaps across affiliations for the same doctor.
-- Specifically flags the planned prototype Wednesday cross-clinic test window.
-- ----------------------------------------------------------------------------
WITH planned_schedules AS (
    -- Dr. Sharma @ Metro (Affiliation a1...1)
    SELECT 'dr.sharma@example.medislot.test'::text AS doctor_email, 'Metro Health Center'::text AS clinic_name, 'a1111111-0000-4000-8000-000000000001'::uuid AS aff_id, 1 AS weekday, '09:00:00'::time AS starts_at, '13:00:00'::time AS ends_at UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'Metro Health Center'::text, 'a1111111-0000-4000-8000-000000000001'::uuid, 3, '09:00:00'::time, '13:00:00'::time UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'Metro Health Center'::text, 'a1111111-0000-4000-8000-000000000001'::uuid, 5, '09:00:00'::time, '13:00:00'::time UNION ALL
    -- Dr. Sharma @ Sunrise (Affiliation a1...2)
    SELECT 'dr.sharma@example.medislot.test'::text, 'Sunrise Specialty Clinic'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 2, '10:00:00'::time, '16:00:00'::time UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'Sunrise Specialty Clinic'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 4, '10:00:00'::time, '16:00:00'::time UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'Sunrise Specialty Clinic'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 3, '10:00:00'::time, '14:00:00'::time UNION ALL
    -- Dr. Patel @ Metro (Affiliation a2...1)
    SELECT 'dr.patel@example.medislot.test'::text, 'Metro Health Center'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 1, '14:00:00'::time, '18:00:00'::time UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'Metro Health Center'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 2, '14:00:00'::time, '18:00:00'::time UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'Metro Health Center'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 3, '14:00:00'::time, '18:00:00'::time UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'Metro Health Center'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 4, '14:00:00'::time, '18:00:00'::time UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'Metro Health Center'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 5, '14:00:00'::time, '18:00:00'::time
)
SELECT 
    s1.doctor_email,
    s1.weekday,
    s1.clinic_name AS clinic_a,
    s1.starts_at AS start_a,
    s1.ends_at AS end_a,
    s2.clinic_name AS clinic_b,
    s2.starts_at AS start_b,
    s2.ends_at AS end_b,
    CASE 
        WHEN s1.aff_id = s2.aff_id THEN 'FATAL_SAME_AFFILIATION_OVERLAP'
        WHEN s1.doctor_email = 'dr.sharma@example.medislot.test' AND s1.weekday = 3 THEN 'INTENDED_CROSS_CLINIC_WEDNESDAY_TEST_OVERLAP'
        ELSE 'CROSS_CLINIC_OVERLAP_DETECTED'
    END AS overlap_classification
FROM planned_schedules s1
JOIN planned_schedules s2 
    ON s1.doctor_email = s2.doctor_email 
   AND s1.weekday = s2.weekday
   AND (s1.aff_id < s2.aff_id OR (s1.aff_id = s2.aff_id AND s1.starts_at < s2.starts_at))
WHERE s1.starts_at < s2.ends_at 
  AND s1.ends_at > s2.starts_at;

-- ----------------------------------------------------------------------------
-- QUERY 1.5: Planned vs. Existing Database Schedule Collisions
-- Uses actual column names (starts_at_local, ends_at_local, effective_from).
-- Flags CANNOT_EVALUATE_SCHEDULE_OVERLAPS_AFFILIATION_MISSING if affiliation absent.
-- ----------------------------------------------------------------------------
WITH planned_schedules AS (
    SELECT 'dr.sharma@example.medislot.test'::text AS doctor_email, 'a1111111-0000-4000-8000-000000000001'::uuid AS aff_id, 1 AS weekday, '09:00:00'::time AS starts_at, '13:00:00'::time AS ends_at, '2025-01-01'::date AS eff_from, null::date AS eff_to UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'a1111111-0000-4000-8000-000000000001'::uuid, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'a1111111-0000-4000-8000-000000000001'::uuid, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.sharma@example.medislot.test'::text, 'a1111111-0000-4000-8000-000000000002'::uuid, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
    SELECT 'dr.patel@example.medislot.test'::text, 'a2222222-0000-4000-8000-000000000001'::uuid, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date
)
SELECT 
    ps.doctor_email,
    ps.aff_id AS planned_affiliation_id,
    ps.weekday,
    ps.starts_at AS planned_start,
    ps.ends_at AS planned_end,
    es.id AS existing_schedule_id,
    es.starts_at_local AS existing_start,
    es.ends_at_local AS existing_end,
    CASE 
        WHEN dc.id IS NULL THEN 'CANNOT_EVALUATE_SCHEDULE_OVERLAPS_AFFILIATION_MISSING'
        WHEN es.id IS NULL THEN 'NO_COLLISION_CLEAR_TO_SCHEDULE'
        WHEN es.starts_at_local = ps.starts_at AND es.ends_at_local = ps.ends_at THEN 'EXACT_IDENTICAL_SCHEDULE_ALREADY_EXISTS'
        ELSE 'COLLISION_WITH_EXISTING_ACTIVE_SCHEDULE'
    END AS schedule_evaluation_status
FROM planned_schedules ps
LEFT JOIN public.doctor_clinics dc 
    ON dc.id = ps.aff_id
LEFT JOIN public.doctor_schedules es 
    ON es.doctor_clinic_id = ps.aff_id 
   AND es.weekday = ps.weekday 
   AND es.is_active = true
   AND es.starts_at_local < ps.ends_at 
   AND es.ends_at_local > ps.starts_at
   AND es.effective_from <= coalesce(ps.eff_to, 'infinity'::date)
   AND coalesce(es.effective_to, 'infinity'::date) >= ps.eff_from;
```

---

## 2. Section 2: Demo Doctor Provisioning SQL Package

This script checks for exactly one confirmed, unbanned Auth user per email before touching public tables. It matches the real database schema (`profiles(id, full_name, email, phone_e164, is_active)`, `doctors(profile_id, professional_title, bio, is_active)`, and `user_roles(profile_id, role_id)`). It never assumes a NULL name implies missing identity, never overwrites existing profile/doctor fields, and executes rigorous post-assertions on identity mappings and active states.

```sql
-- ============================================================================
-- MEDISLOT PHASE 2: SECTION 2 — DEMO DOCTOR PROVISIONING
-- Status: NOT EXECUTED — PENDING USER APPROVAL
-- Mode: SAFE TRANSACTIONAL PROVISIONING (Approach B: Dynamic Resolution)
-- Schema Alignment: profiles.phone_e164, user_roles.profile_id, doctors.professional_title
-- ============================================================================

DO $$
DECLARE
    v_doctor_role_id uuid;
    v_role_count integer;

    -- Dr. Anita Sharma Variables
    v_email_sharma constant text := 'dr.sharma@example.medislot.test';
    v_auth_count_sharma integer;
    v_auth_id_sharma uuid;
    v_auth_confirmed_sharma timestamptz;
    v_auth_banned_sharma timestamptz;
    v_prof_count_sharma integer;
    v_prof_name_sharma text;
    v_prof_email_sharma text;
    v_prof_active_sharma boolean;
    v_doc_count_sharma integer;
    v_doc_id_sharma uuid;
    v_doc_title_sharma text;
    v_doc_active_sharma boolean;

    -- Dr. Rajesh Patel Variables
    v_email_patel constant text := 'dr.patel@example.medislot.test';
    v_auth_count_patel integer;
    v_auth_id_patel uuid;
    v_auth_confirmed_patel timestamptz;
    v_auth_banned_patel timestamptz;
    v_prof_count_patel integer;
    v_prof_name_patel text;
    v_prof_email_patel text;
    v_prof_active_patel boolean;
    v_doc_count_patel integer;
    v_doc_id_patel uuid;
    v_doc_title_patel text;
    v_doc_active_patel boolean;

    -- Post-Assertion Validation Variables
    v_post_prof_count integer;
    v_post_doc_count integer;
    v_post_role_count integer;
    v_post_check_sharma record;
    v_post_check_patel record;
BEGIN
    RAISE NOTICE '>>> Starting Phase 2 Doctor Provisioning Preconditions...';

    -- 1. Assert exactly one 'doctor' role in public.roles
    SELECT count(*), (array_agg(id ORDER BY id))[1]
    INTO v_role_count, v_doctor_role_id
    FROM public.roles
    WHERE name = 'doctor';

    IF v_role_count <> 1 OR v_doctor_role_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 role named "doctor", found %', v_role_count;
    END IF;

    -- ------------------------------------------------------------------------
    -- 2. Validate Dr. Anita Sharma Auth Identity
    -- ------------------------------------------------------------------------
    SELECT count(*), (array_agg(id ORDER BY id))[1], min(email_confirmed_at), max(banned_until)
    INTO v_auth_count_sharma, v_auth_id_sharma, v_auth_confirmed_sharma, v_auth_banned_sharma
    FROM auth.users
    WHERE lower(trim(email)) = lower(trim(v_email_sharma));

    IF v_auth_count_sharma = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Missing auth user for %. Create via Supabase Auth Dashboard with Auto-Confirm.', v_email_sharma;
    ELSIF v_auth_count_sharma > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate auth users found for % (count: %)', v_email_sharma, v_auth_count_sharma;
    END IF;

    IF v_auth_confirmed_sharma IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user % exists but email_confirmed_at IS NULL.', v_email_sharma;
    END IF;

    IF v_auth_banned_sharma IS NOT NULL AND v_auth_banned_sharma > now() THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user % is banned until %.', v_email_sharma, v_auth_banned_sharma;
    END IF;

    -- ------------------------------------------------------------------------
    -- 3. Validate Dr. Rajesh Patel Auth Identity
    -- ------------------------------------------------------------------------
    SELECT count(*), (array_agg(id ORDER BY id))[1], min(email_confirmed_at), max(banned_until)
    INTO v_auth_count_patel, v_auth_id_patel, v_auth_confirmed_patel, v_auth_banned_patel
    FROM auth.users
    WHERE lower(trim(email)) = lower(trim(v_email_patel));

    IF v_auth_count_patel = 0 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Missing auth user for %. Create via Supabase Auth Dashboard with Auto-Confirm.', v_email_patel;
    ELSIF v_auth_count_patel > 1 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Duplicate auth users found for % (count: %)', v_email_patel, v_auth_count_patel;
    END IF;

    IF v_auth_confirmed_patel IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user % exists but email_confirmed_at IS NULL.', v_email_patel;
    END IF;

    IF v_auth_banned_patel IS NOT NULL AND v_auth_banned_patel > now() THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Auth user % is banned until %.', v_email_patel, v_auth_banned_patel;
    END IF;

    -- ------------------------------------------------------------------------
    -- 4. Provision Dr. Anita Sharma Profile, Role & Doctor Record
    -- ------------------------------------------------------------------------
    SELECT count(*), min(full_name), min(email), min(is_active::int)::boolean
    INTO v_prof_count_sharma, v_prof_name_sharma, v_prof_email_sharma, v_prof_active_sharma
    FROM public.profiles
    WHERE id = v_auth_id_sharma;

    IF v_prof_count_sharma = 0 THEN
        INSERT INTO public.profiles (id, full_name, email, phone_e164, is_active)
        VALUES (v_auth_id_sharma, 'Dr. Anita Sharma (Demo)', lower(trim(v_email_sharma)), null, true);
        RAISE NOTICE 'Provisioned profile for Dr. Anita Sharma (id: %)', v_auth_id_sharma;
    ELSIF v_prof_count_sharma = 1 THEN
        IF v_prof_name_sharma IS DISTINCT FROM 'Dr. Anita Sharma (Demo)' THEN
            RAISE EXCEPTION 'PROFILE DRIFT DETECTED: Profile for % exists with unexpected name "%". Refusing overwrite.',
                v_email_sharma, v_prof_name_sharma;
        END IF;
        IF v_prof_email_sharma IS DISTINCT FROM lower(trim(v_email_sharma)) THEN
            RAISE EXCEPTION 'PROFILE EMAIL DRIFT: Profile for % has email "%". Refusing overwrite.',
                v_email_sharma, v_prof_email_sharma;
        END IF;
        IF v_prof_active_sharma IS NOT TRUE THEN
            RAISE EXCEPTION 'PROFILE INACTIVE: Profile for % exists but is inactive.', v_email_sharma;
        END IF;
        RAISE NOTICE 'Existing profile verified for Dr. Anita Sharma.';
    ELSE
        RAISE EXCEPTION 'DATA CORRUPTION: Duplicate profiles found for ID %', v_auth_id_sharma;
    END IF;

    -- Assign 'doctor' role in public.user_roles (column is profile_id)
    INSERT INTO public.user_roles (profile_id, role_id)
    VALUES (v_auth_id_sharma, v_doctor_role_id)
    ON CONFLICT (profile_id, role_id) DO NOTHING;

    -- Check Doctor Record
    SELECT count(*), (array_agg(id ORDER BY id))[1], min(professional_title), min(is_active::int)::boolean
    INTO v_doc_count_sharma, v_doc_id_sharma, v_doc_title_sharma, v_doc_active_sharma
    FROM public.doctors
    WHERE profile_id = v_auth_id_sharma;

    IF v_doc_count_sharma = 0 THEN
        INSERT INTO public.doctors (
            profile_id,
            professional_title,
            bio,
            is_active
        ) VALUES (
            v_auth_id_sharma,
            'Consultant Cardiologist',
            'Consultant Interventional Cardiologist specializing in adult cardiac care and preventive cardiology. (Synthetic demo doctor profile for automated verification).',
            true
        ) RETURNING id INTO v_doc_id_sharma;
        RAISE NOTICE 'Provisioned doctor record for Dr. Anita Sharma (doctor_id: %)', v_doc_id_sharma;
    ELSIF v_doc_count_sharma = 1 THEN
        IF v_doc_title_sharma IS DISTINCT FROM 'Consultant Cardiologist' THEN
            RAISE EXCEPTION 'DOCTOR DRIFT DETECTED: Doctor record for % has title "%", expected "Consultant Cardiologist"',
                v_email_sharma, v_doc_title_sharma;
        END IF;
        IF v_doc_active_sharma IS NOT TRUE THEN
            RAISE EXCEPTION 'DOCTOR INACTIVE: Doctor record for % exists but is inactive.', v_email_sharma;
        END IF;
        RAISE NOTICE 'Existing doctor record verified for Dr. Anita Sharma (id: %)', v_doc_id_sharma;
    ELSE
        RAISE EXCEPTION 'DATA CORRUPTION: Duplicate doctor records found for profile %', v_auth_id_sharma;
    END IF;

    -- ------------------------------------------------------------------------
    -- 5. Provision Dr. Rajesh Patel Profile, Role & Doctor Record
    -- ------------------------------------------------------------------------
    SELECT count(*), min(full_name), min(email), min(is_active::int)::boolean
    INTO v_prof_count_patel, v_prof_name_patel, v_prof_email_patel, v_prof_active_patel
    FROM public.profiles
    WHERE id = v_auth_id_patel;

    IF v_prof_count_patel = 0 THEN
        INSERT INTO public.profiles (id, full_name, email, phone_e164, is_active)
        VALUES (v_auth_id_patel, 'Dr. Rajesh Patel (Demo)', lower(trim(v_email_patel)), null, true);
        RAISE NOTICE 'Provisioned profile for Dr. Rajesh Patel (id: %)', v_auth_id_patel;
    ELSIF v_prof_count_patel = 1 THEN
        IF v_prof_name_patel IS DISTINCT FROM 'Dr. Rajesh Patel (Demo)' THEN
            RAISE EXCEPTION 'PROFILE DRIFT DETECTED: Profile for % exists with unexpected name "%". Refusing overwrite.',
                v_email_patel, v_prof_name_patel;
        END IF;
        IF v_prof_email_patel IS DISTINCT FROM lower(trim(v_email_patel)) THEN
            RAISE EXCEPTION 'PROFILE EMAIL DRIFT: Profile for % has email "%". Refusing overwrite.',
                v_email_patel, v_prof_email_patel;
        END IF;
        IF v_prof_active_patel IS NOT TRUE THEN
            RAISE EXCEPTION 'PROFILE INACTIVE: Profile for % exists but is inactive.', v_email_patel;
        END IF;
        RAISE NOTICE 'Existing profile verified for Dr. Rajesh Patel.';
    ELSE
        RAISE EXCEPTION 'DATA CORRUPTION: Duplicate profiles found for ID %', v_auth_id_patel;
    END IF;

    -- Assign 'doctor' role in public.user_roles (column is profile_id)
    INSERT INTO public.user_roles (profile_id, role_id)
    VALUES (v_auth_id_patel, v_doctor_role_id)
    ON CONFLICT (profile_id, role_id) DO NOTHING;

    -- Check Doctor Record
    SELECT count(*), (array_agg(id ORDER BY id))[1], min(professional_title), min(is_active::int)::boolean
    INTO v_doc_count_patel, v_doc_id_patel, v_doc_title_patel, v_doc_active_patel
    FROM public.doctors
    WHERE profile_id = v_auth_id_patel;

    IF v_doc_count_patel = 0 THEN
        INSERT INTO public.doctors (
            profile_id,
            professional_title,
            bio,
            is_active
        ) VALUES (
            v_auth_id_patel,
            'Pediatric Specialist',
            'Dedicated Pediatrician focused on infant nutrition, adolescent health, and childhood immunizations. (Synthetic demo doctor profile for automated verification).',
            true
        ) RETURNING id INTO v_doc_id_patel;
        RAISE NOTICE 'Provisioned doctor record for Dr. Rajesh Patel (doctor_id: %)', v_doc_id_patel;
    ELSIF v_doc_count_patel = 1 THEN
        IF v_doc_title_patel IS DISTINCT FROM 'Pediatric Specialist' THEN
            RAISE EXCEPTION 'DOCTOR DRIFT DETECTED: Doctor record for % has title "%", expected "Pediatric Specialist"',
                v_email_patel, v_doc_title_patel;
        END IF;
        IF v_doc_active_patel IS NOT TRUE THEN
            RAISE EXCEPTION 'DOCTOR INACTIVE: Doctor record for % exists but is inactive.', v_email_patel;
        END IF;
        RAISE NOTICE 'Existing doctor record verified for Dr. Rajesh Patel (id: %)', v_doc_id_patel;
    ELSE
        RAISE EXCEPTION 'DATA CORRUPTION: Duplicate doctor records found for profile %', v_auth_id_patel;
    END IF;

    -- ------------------------------------------------------------------------
    -- 6. Comprehensive Post-Provisioning Assertions
    -- ------------------------------------------------------------------------
    -- Exactly 2 profiles
    SELECT count(*) INTO v_post_prof_count
    FROM public.profiles
    WHERE id IN (v_auth_id_sharma, v_auth_id_patel);

    IF v_post_prof_count <> 2 THEN
        RAISE EXCEPTION 'POST-ASSERTION FAILED: Expected 2 profiles, found %', v_post_prof_count;
    END IF;

    -- Exactly 2 doctors
    SELECT count(*) INTO v_post_doc_count
    FROM public.doctors
    WHERE profile_id IN (v_auth_id_sharma, v_auth_id_patel);

    IF v_post_doc_count <> 2 THEN
        RAISE EXCEPTION 'POST-ASSERTION FAILED: Expected 2 doctor records, found %', v_post_doc_count;
    END IF;

    -- Exactly 2 role assignments in user_roles (profile_id)
    SELECT count(*) INTO v_post_role_count
    FROM public.user_roles
    WHERE profile_id IN (v_auth_id_sharma, v_auth_id_patel) AND role_id = v_doctor_role_id;

    IF v_post_role_count <> 2 THEN
        RAISE EXCEPTION 'POST-ASSERTION FAILED: Expected 2 doctor role assignments, found %', v_post_role_count;
    END IF;

    -- Verify Dr. Sharma exact attributes
    SELECT p.full_name, p.email, p.is_active AS prof_active, d.professional_title, d.is_active AS doc_active
    INTO v_post_check_sharma
    FROM public.profiles p
    JOIN public.doctors d ON d.profile_id = p.id
    WHERE p.id = v_auth_id_sharma;

    IF v_post_check_sharma.full_name IS DISTINCT FROM 'Dr. Anita Sharma (Demo)' OR
       v_post_check_sharma.email IS DISTINCT FROM lower(trim(v_email_sharma)) OR
       v_post_check_sharma.prof_active IS NOT TRUE OR
       v_post_check_sharma.professional_title IS DISTINCT FROM 'Consultant Cardiologist' OR
       v_post_check_sharma.doc_active IS NOT TRUE THEN
        RAISE EXCEPTION 'POST-ASSERTION FAILED: Dr. Anita Sharma identity verification failed: %', row_to_json(v_post_check_sharma);
    END IF;

    -- Verify Dr. Patel exact attributes
    SELECT p.full_name, p.email, p.is_active AS prof_active, d.professional_title, d.is_active AS doc_active
    INTO v_post_check_patel
    FROM public.profiles p
    JOIN public.doctors d ON d.profile_id = p.id
    WHERE p.id = v_auth_id_patel;

    IF v_post_check_patel.full_name IS DISTINCT FROM 'Dr. Rajesh Patel (Demo)' OR
       v_post_check_patel.email IS DISTINCT FROM lower(trim(v_email_patel)) OR
       v_post_check_patel.prof_active IS NOT TRUE OR
       v_post_check_patel.professional_title IS DISTINCT FROM 'Pediatric Specialist' OR
       v_post_check_patel.doc_active IS NOT TRUE THEN
        RAISE EXCEPTION 'POST-ASSERTION FAILED: Dr. Rajesh Patel identity verification failed: %', row_to_json(v_post_check_patel);
    END IF;

    RAISE NOTICE '>>> Section 2 Provisioning Succeeded with Full Post-Assertions.';
END $$;
```

---

## 3. Section 3: Phase 2 Catalog Seed SQL Package

This script seeds the canonical Phase 2 dataset: Dr. Sharma and Dr. Patel, Metro Health Center and Sunrise Specialty Clinic, 3 affiliations, 4 services (`public.doctor_clinic_services`), and 11 schedules (`public.doctor_schedules`).

> ### Stored Procedure Implementation Note: Slot Availability & Booking Behavior
> Inspection of `public.get_service_availability(p_service_id, p_local_date)` and `public.create_appointment` demonstrates that:
> 1. Candidate slots are generated from active doctor working sessions intersecting active clinic operating sessions on the clinic's local date.
> 2. Candidate slots are filtered against `public.doctor_booking_claims` where `claim.doctor_id = i.doctor_id AND claim.claim_status = 'active'`.
> 3. An appointment claim creates a buffered window `[claim_start_at, claim_end_at] = [start - buffer_before, end + buffer_after]`.
> 4. A candidate slot $i$ of a peer service is blocked if and only if its buffered window intersects the claim window:  
>    `(i.starts_at - buffer_before) < claim.claim_end_at AND (i.ends_at + buffer_after) > claim.claim_start_at`.
> 5. Consequently, during Dr. Sharma's Wednesday overlap (Metro 09:00–13:00 vs Sunrise 10:00–14:00), an appointment booked at Metro Health from 10:00–10:30 blocks only the overlapping Sunrise slot (10:00–10:45). Subsequent slots (e.g., 10:45–11:30, 11:30–12:15, 12:15–13:00, 13:00–13:45) remain available.

```sql
-- ============================================================================
-- MEDISLOT PHASE 2: SECTION 3 — CANONICAL CATALOG SEED
-- Status: NOT EXECUTED — PENDING USER APPROVAL
-- Mode: TRANSACTIONAL SEED (Approach B: Dynamic Resolution)
-- ============================================================================

DO $$
DECLARE
    -- Resolved Doctor IDs
    v_doc_sharma_count integer;
    v_doc_sharma_id uuid;
    v_doc_patel_count integer;
    v_doc_patel_id uuid;

    -- Canonical Specialization IDs (Phase 1 Seed)
    v_spec_genmed_id constant uuid := 'e1111111-0000-4000-8000-000000000001';
    v_spec_pedia_id  constant uuid := 'e1111111-0000-4000-8000-000000000002';
    v_spec_cardio_id constant uuid := 'e1111111-0000-4000-8000-000000000003';

    -- Canonical Clinic IDs (Phase 1 Seed)
    v_clinic_metro_id   constant uuid := 'c1111111-0000-4000-8000-000000000001';
    v_clinic_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';

    -- Canonical Affiliation IDs
    v_aff_sharma_metro   constant uuid := 'a1111111-0000-4000-8000-000000000001';
    v_aff_sharma_sunrise constant uuid := 'a1111111-0000-4000-8000-000000000002';
    v_aff_patel_metro    constant uuid := 'a2222222-0000-4000-8000-000000000001';

    -- Loop Records and Variables
    rec_aff record;
    v_existing_aff record;
    rec_srv record;
    v_s_id uuid;
    v_s_name text;
    v_s_desc text;
    v_s_fee numeric(10,2);
    v_s_dur integer;
    v_s_intvl integer;
    v_s_b_bef integer;
    v_s_b_aft integer;
    v_s_act boolean;
    v_s_conflict_count integer;
    rec_sched record;
    v_existing_sched record;
    v_sched_overlap_count integer;
    v_sched_conflict_id uuid;

    -- Post-Assertion Validation Counters
    v_post_aff_count integer;
    v_post_srv_count integer;
    v_post_sched_count integer;
BEGIN
    RAISE NOTICE '>>> Beginning Canonical Phase 2 Seeding...';

    -- ------------------------------------------------------------------------
    -- 1. Assert Exactly One Doctor Resolution per Email
    -- ------------------------------------------------------------------------
    SELECT count(*), (array_agg(d.id ORDER BY d.id))[1]
    INTO v_doc_sharma_count, v_doc_sharma_id
    FROM auth.users au
    JOIN public.profiles p ON p.id = au.id
    JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.sharma@example.medislot.test';

    IF v_doc_sharma_count <> 1 OR v_doc_sharma_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 doctor record for Dr. Sharma, found %', v_doc_sharma_count;
    END IF;

    SELECT count(*), (array_agg(d.id ORDER BY d.id))[1]
    INTO v_doc_patel_count, v_doc_patel_id
    FROM auth.users au
    JOIN public.profiles p ON p.id = au.id
    JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.patel@example.medislot.test';

    IF v_doc_patel_count <> 1 OR v_doc_patel_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 doctor record for Dr. Patel, found %', v_doc_patel_count;
    END IF;

    RAISE NOTICE 'Resolved Dr. Sharma ID: %', v_doc_sharma_id;
    RAISE NOTICE 'Resolved Dr. Patel ID: %', v_doc_patel_id;

    -- ------------------------------------------------------------------------
    -- 2. Doctor Specializations (Junction)
    -- ------------------------------------------------------------------------
    INSERT INTO public.doctor_specializations (doctor_id, specialization_id)
    VALUES (v_doc_sharma_id, v_spec_genmed_id)
    ON CONFLICT (doctor_id, specialization_id) DO NOTHING;

    INSERT INTO public.doctor_specializations (doctor_id, specialization_id)
    VALUES (v_doc_sharma_id, v_spec_cardio_id)
    ON CONFLICT (doctor_id, specialization_id) DO NOTHING;

    INSERT INTO public.doctor_specializations (doctor_id, specialization_id)
    VALUES (v_doc_patel_id, v_spec_pedia_id)
    ON CONFLICT (doctor_id, specialization_id) DO NOTHING;

    -- ------------------------------------------------------------------------
    -- 3. Doctor-Clinic Affiliations (3 Rows)
    -- ------------------------------------------------------------------------
    FOR rec_aff IN
        SELECT v_aff_sharma_metro AS aff_id, v_doc_sharma_id AS doc_id, v_clinic_metro_id AS clinic_id, 30 AS dur, 30 AS intvl, 0 AS b_bef, 0 AS b_aft, 'Metro Health Center' AS clinic_name
        UNION ALL
        SELECT v_aff_sharma_sunrise, v_doc_sharma_id, v_clinic_sunrise_id, 45, 45, 10, 10, 'Sunrise Specialty Clinic'
        UNION ALL
        SELECT v_aff_patel_metro, v_doc_patel_id, v_clinic_metro_id, 30, 30, 5, 5, 'Metro Health Center'
    LOOP
        -- Check if deterministic ID is taken by an unrelated pair
        SELECT id, doctor_id, clinic_id INTO v_existing_aff
        FROM public.doctor_clinics
        WHERE id = rec_aff.aff_id;

        IF v_existing_aff.id IS NOT NULL AND (v_existing_aff.doctor_id IS DISTINCT FROM rec_aff.doc_id OR v_existing_aff.clinic_id IS DISTINCT FROM rec_aff.clinic_id) THEN
            RAISE EXCEPTION 'AFFILIATION COLLISION: Deterministic ID % is occupied by doctor %, clinic %',
                rec_aff.aff_id, v_existing_aff.doctor_id, v_existing_aff.clinic_id;
        END IF;

        -- Check natural key match
        SELECT id, verification_status, is_active, 
               default_duration_minutes, default_slot_interval_minutes,
               default_buffer_before_minutes, default_buffer_after_minutes
        INTO v_existing_aff
        FROM public.doctor_clinics
        WHERE doctor_id = rec_aff.doc_id AND clinic_id = rec_aff.clinic_id;

        IF v_existing_aff.id IS NULL THEN
            INSERT INTO public.doctor_clinics (
                id,
                doctor_id,
                clinic_id,
                verification_status,
                is_active,
                default_duration_minutes,
                default_slot_interval_minutes,
                default_buffer_before_minutes,
                default_buffer_after_minutes
            ) VALUES (
                rec_aff.aff_id,
                rec_aff.doc_id,
                rec_aff.clinic_id,
                'approved',
                true,
                rec_aff.dur,
                rec_aff.intvl,
                rec_aff.b_bef,
                rec_aff.b_aft
            );
            RAISE NOTICE 'Created affiliation % (doctor % -> %)', rec_aff.aff_id, rec_aff.doc_id, rec_aff.clinic_name;
        ELSE
            -- Enforce deterministic ID identity
            IF v_existing_aff.id IS DISTINCT FROM rec_aff.aff_id THEN
                RAISE EXCEPTION 'AFFILIATION ID MISMATCH: Affiliation for doctor % and clinic % has ID %, expected %',
                    rec_aff.doc_id, rec_aff.clinic_name, v_existing_aff.id, rec_aff.aff_id;
            END IF;

            -- Administrative status preservation
            IF v_existing_aff.verification_status IS DISTINCT FROM 'approved' OR v_existing_aff.is_active IS NOT TRUE THEN
                RAISE EXCEPTION 'AFFILIATION STATUS CONFLICT: Affiliation % status is "%", active=%. Refusing silent overwrite.',
                    v_existing_aff.id, v_existing_aff.verification_status, v_existing_aff.is_active;
            END IF;

            -- Scheduling defaults drift check
            IF v_existing_aff.default_duration_minutes IS DISTINCT FROM rec_aff.dur OR
               v_existing_aff.default_slot_interval_minutes IS DISTINCT FROM rec_aff.intvl OR
               v_existing_aff.default_buffer_before_minutes IS DISTINCT FROM rec_aff.b_bef OR
               v_existing_aff.default_buffer_after_minutes IS DISTINCT FROM rec_aff.b_aft THEN
                RAISE EXCEPTION 'AFFILIATION DEFAULTS DRIFT: Affiliation % scheduling defaults differ from planned parameters. Refusing silent overwrite.',
                    v_existing_aff.id;
            END IF;

            RAISE NOTICE 'Affiliation % verified and aligned.', v_existing_aff.id;
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 4. Doctor Consultation Services in public.doctor_clinic_services (4 Rows)
    -- ------------------------------------------------------------------------
    FOR rec_srv IN
        SELECT 
            'f1111111-0000-4000-8000-000000000001'::uuid AS srv_id,
            v_aff_sharma_metro AS aff_id,
            v_spec_genmed_id AS spec_id,
            'General Physician Consultation'::text AS name,
            'Routine consultation and diagnosis for general symptoms'::text AS descrip,
            500.00::numeric(10,2) AS fee,
            null::integer AS dur, null::integer AS intvl, null::integer AS b_bef, null::integer AS b_aft
        UNION ALL
        SELECT 
            'f1111111-0000-4000-8000-000000000002'::uuid,
            v_aff_sharma_metro,
            v_spec_cardio_id,
            'Comprehensive Cardiac Evaluation',
            'Detailed cardiovascular assessment and preventive screening',
            1200.00::numeric(10,2),
            60, 60, 10, 10
        UNION ALL
        SELECT 
            'f1111111-0000-4000-8000-000000000003'::uuid,
            v_aff_sharma_sunrise,
            v_spec_genmed_id,
            'Specialty Medical Review',
            'Second opinion and ongoing chronic disease management',
            800.00::numeric(10,2),
            null, null, null, null
        UNION ALL
        SELECT 
            'f2222222-0000-4000-8000-000000000001'::uuid,
            v_aff_patel_metro,
            v_spec_pedia_id,
            'Pediatric Consultation & Wellness',
            'Child health checkups, immunization review, and growth assessment',
            600.00::numeric(10,2),
            null, null, null, null
    LOOP
        -- Check if deterministic service ID is taken by an unrelated pair
        SELECT count(*) INTO v_s_conflict_count
        FROM public.doctor_clinic_services
        WHERE id = rec_srv.srv_id
          AND (doctor_clinic_id IS DISTINCT FROM rec_srv.aff_id OR specialization_id IS DISTINCT FROM rec_srv.spec_id);

        IF v_s_conflict_count > 0 THEN
            RAISE EXCEPTION 'SERVICE ID COLLISION: Service ID % is already occupied by an unrelated doctor_clinic/specialization.', rec_srv.srv_id;
        END IF;

        -- Query existing natural mapping
        SELECT id, display_name, description, consultation_fee, 
               duration_minutes, slot_interval_minutes, buffer_before_minutes, buffer_after_minutes, is_active
        INTO v_s_id, v_s_name, v_s_desc, v_s_fee, 
             v_s_dur, v_s_intvl, v_s_b_bef, v_s_b_aft, v_s_act
        FROM public.doctor_clinic_services
        WHERE doctor_clinic_id = rec_srv.aff_id 
          AND specialization_id = rec_srv.spec_id;

        IF v_s_id IS NULL THEN
            INSERT INTO public.doctor_clinic_services (
                id,
                doctor_clinic_id,
                specialization_id,
                display_name,
                description,
                consultation_fee,
                duration_minutes,
                slot_interval_minutes,
                buffer_before_minutes,
                buffer_after_minutes,
                is_active
            ) VALUES (
                rec_srv.srv_id,
                rec_srv.aff_id,
                rec_srv.spec_id,
                rec_srv.name,
                rec_srv.descrip,
                rec_srv.fee,
                rec_srv.dur,
                rec_srv.intvl,
                rec_srv.b_bef,
                rec_srv.b_aft,
                true
            );
            RAISE NOTICE 'Created service % ("%")', rec_srv.srv_id, rec_srv.name;
        ELSE
            -- Enforce deterministic ID identity
            IF v_s_id IS DISTINCT FROM rec_srv.srv_id THEN
                RAISE EXCEPTION 'SERVICE ID MISMATCH: Natural service (% / %) has ID %, expected %',
                    rec_srv.aff_id, rec_srv.spec_id, v_s_id, rec_srv.srv_id;
            END IF;

            -- Verify complete configuration fields match planned values exactly
            IF v_s_name IS DISTINCT FROM rec_srv.name OR
               v_s_desc IS DISTINCT FROM rec_srv.descrip OR
               v_s_fee IS DISTINCT FROM rec_srv.fee OR
               v_s_dur IS DISTINCT FROM rec_srv.dur OR
               v_s_intvl IS DISTINCT FROM rec_srv.intvl OR
               v_s_b_bef IS DISTINCT FROM rec_srv.b_bef OR
               v_s_b_aft IS DISTINCT FROM rec_srv.b_aft OR
               v_s_act IS NOT TRUE THEN
                RAISE EXCEPTION 'SERVICE CONFIGURATION DRIFT: Service % ("%") has drifting configuration parameters. Refusing silent overwrite.',
                    v_s_id, rec_srv.name;
            END IF;

            RAISE NOTICE 'Service % ("%") verified and aligned.', v_s_id, rec_srv.name;
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 5. Doctor Working Schedules in public.doctor_schedules (11 Rows)
    -- ------------------------------------------------------------------------
    FOR rec_sched IN
        -- Dr. Sharma @ Metro Health (Monday, Wednesday, Friday 09:00 - 13:00)
        SELECT 'b1111111-0000-4000-8000-000000000001'::uuid AS sched_id, v_aff_sharma_metro AS aff_id, 1 AS wd, '09:00:00'::time AS s_time, '13:00:00'::time AS e_time, '2025-01-01'::date AS eff_from, null::date AS eff_to UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        -- Dr. Sharma @ Sunrise Specialty (Tuesday, Thursday 10:00 - 16:00, Wednesday 10:00 - 14:00)
        SELECT 'b1111111-0000-4000-8000-000000000004'::uuid, v_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000005'::uuid, v_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000006'::uuid, v_aff_sharma_sunrise, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        -- Dr. Patel @ Metro Health (Monday through Friday 14:00 - 18:00)
        SELECT 'b2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000002'::uuid, v_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000003'::uuid, v_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000004'::uuid, v_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000005'::uuid, v_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date
    LOOP
        -- Unconditional check for intra-affiliation schedule collision with effective date range filtering
        SELECT count(*), (array_agg(id ORDER BY id))[1] INTO v_sched_overlap_count, v_sched_conflict_id
        FROM public.doctor_schedules
        WHERE doctor_clinic_id = rec_sched.aff_id
          AND weekday = rec_sched.wd
          AND is_active = true
          AND id IS DISTINCT FROM rec_sched.sched_id
          AND starts_at_local < rec_sched.e_time
          AND ends_at_local > rec_sched.s_time
          AND effective_from <= coalesce(rec_sched.eff_to, 'infinity'::date)
          AND coalesce(effective_to, 'infinity'::date) >= rec_sched.eff_from;

        IF v_sched_overlap_count > 0 THEN
            RAISE EXCEPTION 'FATAL SCHEDULE COLLISION: An active schedule (%) collides with proposed schedule % (Affiliation %, Weekday %, %-%, effective from %)',
                v_sched_conflict_id, rec_sched.sched_id, rec_sched.aff_id, rec_sched.wd, rec_sched.s_time, rec_sched.e_time, rec_sched.eff_from;
        END IF;

        -- Check if exact schedule ID exists
        SELECT id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, effective_to, is_active
        INTO v_existing_sched
        FROM public.doctor_schedules
        WHERE id = rec_sched.sched_id;

        IF v_existing_sched.id IS NULL THEN
            INSERT INTO public.doctor_schedules (
                id,
                doctor_clinic_id,
                weekday,
                starts_at_local,
                ends_at_local,
                effective_from,
                effective_to,
                is_active
            ) VALUES (
                rec_sched.sched_id,
                rec_sched.aff_id,
                rec_sched.wd,
                rec_sched.s_time,
                rec_sched.e_time,
                rec_sched.eff_from,
                rec_sched.eff_to,
                true
            );
            RAISE NOTICE 'Created schedule % (Affiliation %, Weekday %, %-%)',
                rec_sched.sched_id, rec_sched.aff_id, rec_sched.wd, rec_sched.s_time, rec_sched.e_time;
        ELSE
            -- Enforce exact schedule configuration
            IF v_existing_sched.doctor_clinic_id IS DISTINCT FROM rec_sched.aff_id OR
               v_existing_sched.weekday IS DISTINCT FROM rec_sched.wd OR
               v_existing_sched.starts_at_local IS DISTINCT FROM rec_sched.s_time OR
               v_existing_sched.ends_at_local IS DISTINCT FROM rec_sched.e_time OR
               v_existing_sched.effective_from IS DISTINCT FROM rec_sched.eff_from OR
               v_existing_sched.effective_to IS DISTINCT FROM rec_sched.eff_to OR
               v_existing_sched.is_active IS NOT TRUE THEN
                RAISE EXCEPTION 'SCHEDULE CONFIGURATION DRIFT: Schedule % exists with drifting configuration. Refusing silent overwrite.',
                    v_existing_sched.id;
            END IF;
            RAISE NOTICE 'Schedule % verified and aligned.', v_existing_sched.id;
        END IF;
    END LOOP;

    -- ------------------------------------------------------------------------
    -- 6. Strict Post-Seed Integrity Assertions
    -- ------------------------------------------------------------------------
    -- Assert exactly 3 affiliations for demo doctors
    SELECT count(*) INTO v_post_aff_count
    FROM public.doctor_clinics
    WHERE id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
      AND doctor_id IN (v_doc_sharma_id, v_doc_patel_id)
      AND verification_status = 'approved'
      AND is_active = true;

    IF v_post_aff_count <> 3 THEN
        RAISE EXCEPTION 'POST-SEED ASSERTION FAILED: Expected 3 demo affiliations, found %', v_post_aff_count;
    END IF;

    -- Assert exactly 4 services across demo affiliations
    SELECT count(*) INTO v_post_srv_count
    FROM public.doctor_clinic_services
    WHERE doctor_clinic_id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
      AND is_active = true;

    IF v_post_srv_count <> 4 THEN
        RAISE EXCEPTION 'POST-SEED ASSERTION FAILED: Expected 4 active services, found %', v_post_srv_count;
    END IF;

    -- Assert exactly 11 active schedules across demo affiliations
    SELECT count(*) INTO v_post_sched_count
    FROM public.doctor_schedules
    WHERE doctor_clinic_id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
      AND is_active = true;

    IF v_post_sched_count <> 11 THEN
        RAISE EXCEPTION 'POST-SEED ASSERTION FAILED: Expected 11 active schedules, found %', v_post_sched_count;
    END IF;

    RAISE NOTICE '>>> Section 3 Catalog Seed Completed and Verified Successfully.';
END $$;
```

---

## 4. Section 4: Rollback Safety Policy & Architectural Assessment

> ### Non-Executable Architectural Policy Document
> **Operational Status**: Hard deletion (`DELETE FROM ...`) is architecturally forbidden.  
> **Reversal Policy**: Section 5 (Forward-Only Deactivation) is the sole approved rollback procedure.

### 4.1 Schema Constraints Preventing Hard-Delete Rollback

PostgreSQL foreign-key constraints defined in migrations 01 through 17 strictly enforce referential integrity and block deletion of any parent entity once appointments, holds, or claims are referenced:

1. **`public.appointments` (`20261107170000_week01_core_schema.sql`)**:
   - `appointments_doctor_clinic_service_id_fkey`: `FOREIGN KEY (doctor_clinic_service_id) REFERENCES public.doctor_clinic_services(id) ON DELETE RESTRICT`.
   - `appointments_doctor_clinic_id_fkey`: `FOREIGN KEY (doctor_clinic_id) REFERENCES public.doctor_clinics(id) ON DELETE RESTRICT`.
   - Any attempt to delete an affiliation or service linked to an appointment throws `foreign_key_violation` (`23503`).

2. **`public.doctor_booking_claims` (`20261107210000_create_appointment_command.sql`)**:
   - `doctor_booking_claims_doctor_id_fkey`: `FOREIGN KEY (doctor_id) REFERENCES public.doctors(id) ON DELETE RESTRICT`.
   - `doctor_booking_claims_clinic_id_fkey`: `FOREIGN KEY (clinic_id) REFERENCES public.clinics(id) ON DELETE RESTRICT`.
   - Active, completed, or no-show claims hold strict references to `doctors` and `clinics`.

3. **`public.slot_reservations` (`20261107170000_week01_core_schema.sql`)**:
   - `slot_reservations_doctor_clinic_service_id_fkey`: `FOREIGN KEY (doctor_clinic_service_id) REFERENCES public.doctor_clinic_services(id) ON DELETE RESTRICT`.
   - Temporary patient holds block service row deletion.

4. **Financial and Audit Traceability**:
   - Hard deletion wipes out historical consultation logs, billing snapshots, and dispute resolution records.
   - Forward-only deactivation (`is_active = false`) maintains database consistency, leaves historical records intact, and instantly removes entities from discovery and availability engines.

---

## 5. Section 5: Forward-Only Deactivation SQL Package

This script deactivates the 11 schedules, 4 services, and 3 affiliations only after asserting that every single record exactly matches its complete planned configuration, parent foreign keys, and active status. It requires exact affected row counts to proceed.

```sql
-- ============================================================================
-- MEDISLOT PHASE 2: SECTION 5 — FORWARD-ONLY DEACTIVATION
-- Status: NOT EXECUTED — PENDING USER APPROVAL
-- Mode: SAFE TRANSACTIONAL DEACTIVATION (Forward-Only State Mutation)
-- ============================================================================

DO $$
DECLARE
    v_chk_sched_count integer;
    v_chk_srv_count integer;
    v_chk_aff_count integer;

    v_sched_deactivated integer;
    v_srv_deactivated integer;
    v_aff_deactivated integer;

    v_aff_sharma_metro   constant uuid := 'a1111111-0000-4000-8000-000000000001';
    v_aff_sharma_sunrise constant uuid := 'a1111111-0000-4000-8000-000000000002';
    v_aff_patel_metro    constant uuid := 'a2222222-0000-4000-8000-000000000001';

    v_doc_sharma_id uuid;
    v_doc_patel_id  uuid;
    v_clinic_metro_id constant uuid := 'c1111111-0000-4000-8000-000000000001';
    v_clinic_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';

    v_spec_genmed_id constant uuid := 'e1111111-0000-4000-8000-000000000001';
    v_spec_pedia_id  constant uuid := 'e1111111-0000-4000-8000-000000000002';
    v_spec_cardio_id constant uuid := 'e1111111-0000-4000-8000-000000000003';
BEGIN
    RAISE NOTICE '>>> Beginning Targeted Forward-Only Deactivation...';

    -- Resolve dynamic doctor IDs
    SELECT d.id INTO v_doc_sharma_id
    FROM auth.users au JOIN public.profiles p ON p.id = au.id JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.sharma@example.medislot.test';

    SELECT d.id INTO v_doc_patel_id
    FROM auth.users au JOIN public.profiles p ON p.id = au.id JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.patel@example.medislot.test';

    IF v_doc_sharma_id IS NULL OR v_doc_patel_id IS NULL THEN
        RAISE EXCEPTION 'DEACTIVATION HALTED: Could not resolve demo doctor IDs.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 1. Deactivate Schedules (Validate Complete Configuration Preconditions)
    -- ------------------------------------------------------------------------
    WITH target_schedules AS (
        SELECT 'b1111111-0000-4000-8000-000000000001'::uuid AS id, v_aff_sharma_metro AS aff_id, 1 AS wd, '09:00:00'::time AS s_time, '13:00:00'::time AS e_time, '2025-01-01'::date AS eff_from UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000004'::uuid, v_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000005'::uuid, v_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000006'::uuid, v_aff_sharma_sunrise, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000002'::uuid, v_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000003'::uuid, v_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000004'::uuid, v_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000005'::uuid, v_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date
    )
    SELECT count(*) INTO v_chk_sched_count
    FROM target_schedules ts
    JOIN public.doctor_schedules ds ON ds.id = ts.id
    WHERE ds.doctor_clinic_id = ts.aff_id
      AND ds.weekday = ts.wd
      AND ds.starts_at_local = ts.s_time
      AND ds.ends_at_local = ts.e_time
      AND ds.effective_from = ts.eff_from
      AND ds.effective_to IS NULL
      AND ds.is_active = true;

    IF v_chk_sched_count <> 11 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 11 active schedules matching exact configuration before deactivation, found %', v_chk_sched_count;
    END IF;

    WITH target_schedules AS (
        SELECT 'b1111111-0000-4000-8000-000000000001'::uuid AS id, v_aff_sharma_metro AS aff_id, 1 AS wd, '09:00:00'::time AS s_time, '13:00:00'::time AS e_time, '2025-01-01'::date AS eff_from UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000004'::uuid, v_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000005'::uuid, v_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b1111111-0000-4000-8000-000000000006'::uuid, v_aff_sharma_sunrise, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000002'::uuid, v_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000003'::uuid, v_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000004'::uuid, v_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date UNION ALL
        SELECT 'b2222222-0000-4000-8000-000000000005'::uuid, v_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date
    ),
    deactivated_schedules AS (
        UPDATE public.doctor_schedules ds
        SET is_active = false,
            updated_at = now()
        FROM target_schedules ts
        WHERE ds.id = ts.id
          AND ds.doctor_clinic_id = ts.aff_id
          AND ds.weekday = ts.wd
          AND ds.starts_at_local = ts.s_time
          AND ds.ends_at_local = ts.e_time
          AND ds.effective_from = ts.eff_from
          AND ds.effective_to IS NULL
          AND ds.is_active = true
        RETURNING ds.id
    )
    SELECT count(*) INTO v_sched_deactivated FROM deactivated_schedules;

    IF v_sched_deactivated <> 11 THEN
        RAISE EXCEPTION 'DEACTIVATION ASSERTION FAILED: Expected to deactivate exactly 11 schedules, deactivated %', v_sched_deactivated;
    END IF;
    RAISE NOTICE 'Successfully deactivated % doctor schedules.', v_sched_deactivated;

    -- ------------------------------------------------------------------------
    -- 2. Deactivate Services (Validate Complete Configuration Preconditions)
    -- ------------------------------------------------------------------------
    WITH target_services AS (
        SELECT 'f1111111-0000-4000-8000-000000000001'::uuid AS id, v_aff_sharma_metro AS aff_id, v_spec_genmed_id AS spec_id, 'General Physician Consultation'::text AS name, 'Routine consultation and diagnosis for general symptoms'::text AS descrip, 500.00::numeric(10,2) AS fee, null::integer AS dur, null::integer AS intvl, null::integer AS b_bef, null::integer AS b_aft UNION ALL
        SELECT 'f1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, v_spec_cardio_id, 'Comprehensive Cardiac Evaluation', 'Detailed cardiovascular assessment and preventive screening', 1200.00::numeric(10,2), 60, 60, 10, 10 UNION ALL
        SELECT 'f1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_sunrise, v_spec_genmed_id, 'Specialty Medical Review', 'Second opinion and ongoing chronic disease management', 800.00::numeric(10,2), null, null, null, null UNION ALL
        SELECT 'f2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, v_spec_pedia_id, 'Pediatric Consultation & Wellness', 'Child health checkups, immunization review, and growth assessment', 600.00::numeric(10,2), null, null, null, null
    )
    SELECT count(*) INTO v_chk_srv_count
    FROM target_services ts
    JOIN public.doctor_clinic_services s ON s.id = ts.id
    WHERE s.doctor_clinic_id = ts.aff_id
      AND s.specialization_id = ts.spec_id
      AND s.display_name = ts.name
      AND s.description = ts.descrip
      AND s.consultation_fee = ts.fee
      AND s.duration_minutes IS NOT DISTINCT FROM ts.dur
      AND s.slot_interval_minutes IS NOT DISTINCT FROM ts.intvl
      AND s.buffer_before_minutes IS NOT DISTINCT FROM ts.b_bef
      AND s.buffer_after_minutes IS NOT DISTINCT FROM ts.b_aft
      AND s.is_active = true;

    IF v_chk_srv_count <> 4 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 4 active services matching exact configuration before deactivation, found %', v_chk_srv_count;
    END IF;

    WITH target_services AS (
        SELECT 'f1111111-0000-4000-8000-000000000001'::uuid AS id, v_aff_sharma_metro AS aff_id, v_spec_genmed_id AS spec_id, 'General Physician Consultation'::text AS name, 'Routine consultation and diagnosis for general symptoms'::text AS descrip, 500.00::numeric(10,2) AS fee, null::integer AS dur, null::integer AS intvl, null::integer AS b_bef, null::integer AS b_aft UNION ALL
        SELECT 'f1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, v_spec_cardio_id, 'Comprehensive Cardiac Evaluation', 'Detailed cardiovascular assessment and preventive screening', 1200.00::numeric(10,2), 60, 60, 10, 10 UNION ALL
        SELECT 'f1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_sunrise, v_spec_genmed_id, 'Specialty Medical Review', 'Second opinion and ongoing chronic disease management', 800.00::numeric(10,2), null, null, null, null UNION ALL
        SELECT 'f2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, v_spec_pedia_id, 'Pediatric Consultation & Wellness', 'Child health checkups, immunization review, and growth assessment', 600.00::numeric(10,2), null, null, null, null
    ),
    deactivated_services AS (
        UPDATE public.doctor_clinic_services s
        SET is_active = false,
            updated_at = now()
        FROM target_services ts
        WHERE s.id = ts.id
          AND s.doctor_clinic_id = ts.aff_id
          AND s.specialization_id = ts.spec_id
          AND s.display_name = ts.name
          AND s.description = ts.descrip
          AND s.consultation_fee = ts.fee
          AND s.duration_minutes IS NOT DISTINCT FROM ts.dur
          AND s.slot_interval_minutes IS NOT DISTINCT FROM ts.intvl
          AND s.buffer_before_minutes IS NOT DISTINCT FROM ts.b_bef
          AND s.buffer_after_minutes IS NOT DISTINCT FROM ts.b_aft
          AND s.is_active = true
        RETURNING s.id
    )
    SELECT count(*) INTO v_srv_deactivated FROM deactivated_services;

    IF v_srv_deactivated <> 4 THEN
        RAISE EXCEPTION 'DEACTIVATION ASSERTION FAILED: Expected to deactivate exactly 4 services, deactivated %', v_srv_deactivated;
    END IF;
    RAISE NOTICE 'Successfully deactivated % doctor clinic services.', v_srv_deactivated;

    -- ------------------------------------------------------------------------
    -- 3. Deactivate Affiliations (Validate Doctor, Clinic & Defaults Preconditions)
    -- ------------------------------------------------------------------------
    WITH target_affiliations AS (
        SELECT v_aff_sharma_metro AS id, v_doc_sharma_id AS doc_id, v_clinic_metro_id AS clinic_id, 30 AS dur, 30 AS intvl, 0 AS b_bef, 0 AS b_aft UNION ALL
        SELECT v_aff_sharma_sunrise, v_doc_sharma_id, v_clinic_sunrise_id, 45, 45, 10, 10 UNION ALL
        SELECT v_aff_patel_metro, v_doc_patel_id, v_clinic_metro_id, 30, 30, 5, 5
    )
    SELECT count(*) INTO v_chk_aff_count
    FROM target_affiliations ta
    JOIN public.doctor_clinics dc ON dc.id = ta.id
    WHERE dc.doctor_id = ta.doc_id
      AND dc.clinic_id = ta.clinic_id
      AND dc.verification_status = 'approved'
      AND dc.default_duration_minutes = ta.dur
      AND dc.default_slot_interval_minutes = ta.intvl
      AND dc.default_buffer_before_minutes = ta.b_bef
      AND dc.default_buffer_after_minutes = ta.b_aft
      AND dc.is_active = true;

    IF v_chk_aff_count <> 3 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 3 active affiliations matching exact configuration before deactivation, found %', v_chk_aff_count;
    END IF;

    WITH target_affiliations AS (
        SELECT v_aff_sharma_metro AS id, v_doc_sharma_id AS doc_id, v_clinic_metro_id AS clinic_id, 30 AS dur, 30 AS intvl, 0 AS b_bef, 0 AS b_aft UNION ALL
        SELECT v_aff_sharma_sunrise, v_doc_sharma_id, v_clinic_sunrise_id, 45, 45, 10, 10 UNION ALL
        SELECT v_aff_patel_metro, v_doc_patel_id, v_clinic_metro_id, 30, 30, 5, 5
    ),
    deactivated_affiliations AS (
        UPDATE public.doctor_clinics dc
        SET is_active = false,
            updated_at = now()
        FROM target_affiliations ta
        WHERE dc.id = ta.id
          AND dc.doctor_id = ta.doc_id
          AND dc.clinic_id = ta.clinic_id
          AND dc.verification_status = 'approved'
          AND dc.default_duration_minutes = ta.dur
          AND dc.default_slot_interval_minutes = ta.intvl
          AND dc.default_buffer_before_minutes = ta.b_bef
          AND dc.default_buffer_after_minutes = ta.b_aft
          AND dc.is_active = true
        RETURNING dc.id
    )
    SELECT count(*) INTO v_aff_deactivated FROM deactivated_affiliations;

    IF v_aff_deactivated <> 3 THEN
        RAISE EXCEPTION 'DEACTIVATION ASSERTION FAILED: Expected to deactivate exactly 3 affiliations, deactivated %', v_aff_deactivated;
    END IF;
    RAISE NOTICE 'Successfully deactivated % affiliations.', v_aff_deactivated;

    RAISE NOTICE '>>> Section 5 Forward-Only Deactivation Completed and Verified Successfully.';
END $$;
```

---

## 6. Section 6: Demo-Scoped Verification SQL Package

This script verifies every expected affiliation, service, and schedule against its exact parent and complete expected configuration. It detects unexpected records under demo doctors and affiliations, clearly distinguishing active and inactive records.

```sql
-- ============================================================================
-- MEDISLOT PHASE 2: SECTION 6 — DEMO-SCOPED POST-EXECUTION VERIFICATION
-- Status: NOT EXECUTED — PENDING USER APPROVAL
-- Mode: READ-ONLY VALIDATION & INTEGRITY ASSERTION
-- ============================================================================

DO $$
DECLARE
    v_doc_sharma_id uuid;
    v_doc_patel_id uuid;

    -- Canonical IDs
    v_aff_sharma_metro   constant uuid := 'a1111111-0000-4000-8000-000000000001';
    v_aff_sharma_sunrise constant uuid := 'a1111111-0000-4000-8000-000000000002';
    v_aff_patel_metro    constant uuid := 'a2222222-0000-4000-8000-000000000001';

    -- Unexpected Counts
    v_unexp_aff_active integer;
    v_unexp_aff_inactive integer;
    v_unexp_srv_active integer;
    v_unexp_srv_inactive integer;
    v_unexp_sched_active integer;
    v_unexp_sched_inactive integer;

    -- Integrity Validation Counters
    v_verified_aff_count integer;
    v_verified_srv_count integer;
    v_verified_sched_count integer;
BEGIN
    -- 1. Resolve Demo Doctor IDs
    SELECT d.id INTO v_doc_sharma_id
    FROM auth.users au JOIN public.profiles p ON p.id = au.id JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.sharma@example.medislot.test';

    SELECT d.id INTO v_doc_patel_id
    FROM auth.users au JOIN public.profiles p ON p.id = au.id JOIN public.doctors d ON d.profile_id = p.id
    WHERE lower(trim(au.email)) = 'dr.patel@example.medislot.test';

    IF v_doc_sharma_id IS NULL OR v_doc_patel_id IS NULL THEN
        RAISE EXCEPTION 'VERIFICATION FAILED: Could not resolve demo doctor IDs.';
    END IF;

    -- 2. Verify Exact Expected Affiliations and Configurations
    WITH expected_affiliations (aff_id, doc_id, clinic_id, dur, intvl, b_bef, b_aft) AS (
        VALUES
            (v_aff_sharma_metro, v_doc_sharma_id, 'c1111111-0000-4000-8000-000000000001'::uuid, 30, 30, 0, 0),
            (v_aff_sharma_sunrise, v_doc_sharma_id, 'c2222222-0000-4000-8000-000000000002'::uuid, 45, 45, 10, 10),
            (v_aff_patel_metro, v_doc_patel_id, 'c1111111-0000-4000-8000-000000000001'::uuid, 30, 30, 5, 5)
    )
    SELECT count(*) INTO v_verified_aff_count
    FROM expected_affiliations ea
    JOIN public.doctor_clinics dc ON dc.id = ea.aff_id
    WHERE dc.doctor_id = ea.doc_id
      AND dc.clinic_id = ea.clinic_id
      AND dc.verification_status = 'approved'
      AND dc.default_duration_minutes = ea.dur
      AND dc.default_slot_interval_minutes = ea.intvl
      AND dc.default_buffer_before_minutes = ea.b_bef
      AND dc.default_buffer_after_minutes = ea.b_aft
      AND dc.is_active = true;

    IF v_verified_aff_count <> 3 THEN
        RAISE EXCEPTION 'VERIFICATION FAILED: Expected exactly 3 fully aligned demo affiliations, verified %', v_verified_aff_count;
    END IF;

    -- 3. Detect Unexpected Affiliations under Demo Doctors
    SELECT 
        count(*) FILTER (WHERE is_active = true),
        count(*) FILTER (WHERE is_active = false)
    INTO v_unexp_aff_active, v_unexp_aff_inactive
    FROM public.doctor_clinics
    WHERE doctor_id IN (v_doc_sharma_id, v_doc_patel_id)
      AND id NOT IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro);

    IF v_unexp_aff_active > 0 OR v_unexp_aff_inactive > 0 THEN
        RAISE EXCEPTION 'UNEXPECTED AFFILIATIONS FOUND: Active: %, Inactive: %', v_unexp_aff_active, v_unexp_aff_inactive;
    END IF;

    -- 4. Verify Exact Expected Services and Configurations (Preserves Inherited NULL Defaults)
    WITH expected_services (srv_id, aff_id, spec_id, name, descrip, fee, dur, intvl, b_bef, b_aft) AS (
        VALUES
            ('f1111111-0000-4000-8000-000000000001'::uuid, v_aff_sharma_metro, 'e1111111-0000-4000-8000-000000000001'::uuid, 'General Physician Consultation'::text, 'Routine consultation and diagnosis for general symptoms'::text, 500.00::numeric(10,2), null::integer, null::integer, null::integer, null::integer),
            ('f1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, 'e1111111-0000-4000-8000-000000000003'::uuid, 'Comprehensive Cardiac Evaluation'::text, 'Detailed cardiovascular assessment and preventive screening'::text, 1200.00::numeric(10,2), 60, 60, 10, 10),
            ('f1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_sunrise, 'e1111111-0000-4000-8000-000000000001'::uuid, 'Specialty Medical Review'::text, 'Second opinion and ongoing chronic disease management'::text, 800.00::numeric(10,2), null, null, null, null),
            ('f2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, 'e1111111-0000-4000-8000-000000000002'::uuid, 'Pediatric Consultation & Wellness'::text, 'Child health checkups, immunization review, and growth assessment'::text, 600.00::numeric(10,2), null, null, null, null)
    )
    SELECT count(*) INTO v_verified_srv_count
    FROM expected_services es
    JOIN public.doctor_clinic_services s ON s.id = es.srv_id
    WHERE s.doctor_clinic_id = es.aff_id
      AND s.specialization_id = es.spec_id
      AND s.display_name = es.name
      AND s.description = es.descrip
      AND s.consultation_fee = es.fee
      AND s.duration_minutes IS NOT DISTINCT FROM es.dur
      AND s.slot_interval_minutes IS NOT DISTINCT FROM es.intvl
      AND s.buffer_before_minutes IS NOT DISTINCT FROM es.b_bef
      AND s.buffer_after_minutes IS NOT DISTINCT FROM es.b_aft
      AND s.is_active = true;

    IF v_verified_srv_count <> 4 THEN
        RAISE EXCEPTION 'VERIFICATION FAILED: Expected exactly 4 active, fully verified demo services matching all exact configuration parameters, verified %', v_verified_srv_count;
    END IF;

    -- 5. Detect Unexpected Services under Demo Affiliations
    SELECT 
        count(*) FILTER (WHERE is_active = true),
        count(*) FILTER (WHERE is_active = false)
    INTO v_unexp_srv_active, v_unexp_srv_inactive
    FROM public.doctor_clinic_services
    WHERE doctor_clinic_id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
      AND id NOT IN (
        'f1111111-0000-4000-8000-000000000001',
        'f1111111-0000-4000-8000-000000000002',
        'f1111111-0000-4000-8000-000000000003',
        'f2222222-0000-4000-8000-000000000001'
      );

    IF v_unexp_srv_active > 0 OR v_unexp_srv_inactive > 0 THEN
        RAISE EXCEPTION 'UNEXPECTED SERVICES FOUND: Active: %, Inactive: %', v_unexp_srv_active, v_unexp_srv_inactive;
    END IF;

    -- 6. Verify Exact Expected Schedules and Configurations
    WITH expected_schedules (sched_id, aff_id, wd, s_time, e_time, eff_from) AS (
        VALUES
            ('b1111111-0000-4000-8000-000000000001'::uuid, v_aff_sharma_metro, 1, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date),
            ('b1111111-0000-4000-8000-000000000002'::uuid, v_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date),
            ('b1111111-0000-4000-8000-000000000003'::uuid, v_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date),
            ('b1111111-0000-4000-8000-000000000004'::uuid, v_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date),
            ('b1111111-0000-4000-8000-000000000005'::uuid, v_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date),
            ('b1111111-0000-4000-8000-000000000006'::uuid, v_aff_sharma_sunrise, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date),
            ('b2222222-0000-4000-8000-000000000001'::uuid, v_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date),
            ('b2222222-0000-4000-8000-000000000002'::uuid, v_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date),
            ('b2222222-0000-4000-8000-000000000003'::uuid, v_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date),
            ('b2222222-0000-4000-8000-000000000004'::uuid, v_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date),
            ('b2222222-0000-4000-8000-000000000005'::uuid, v_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date)
    )
    SELECT count(*) INTO v_verified_sched_count
    FROM expected_schedules es
    JOIN public.doctor_schedules ds ON ds.id = es.sched_id
    WHERE ds.doctor_clinic_id = es.aff_id
      AND ds.weekday = es.wd
      AND ds.starts_at_local = es.s_time
      AND ds.ends_at_local = es.e_time
      AND ds.effective_from = es.eff_from
      AND ds.effective_to IS NULL
      AND ds.is_active = true;

    IF v_verified_sched_count <> 11 THEN
        RAISE EXCEPTION 'VERIFICATION FAILED: Expected exactly 11 active, fully verified demo schedules matching all exact configuration parameters, verified %', v_verified_sched_count;
    END IF;

    -- 7. Detect Unexpected Schedules under Demo Affiliations
    SELECT 
        count(*) FILTER (WHERE is_active = true),
        count(*) FILTER (WHERE is_active = false)
    INTO v_unexp_sched_active, v_unexp_sched_inactive
    FROM public.doctor_schedules
    WHERE doctor_clinic_id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
      AND id NOT IN (
        'b1111111-0000-4000-8000-000000000001',
        'b1111111-0000-4000-8000-000000000002',
        'b1111111-0000-4000-8000-000000000003',
        'b1111111-0000-4000-8000-000000000004',
        'b1111111-0000-4000-8000-000000000005',
        'b1111111-0000-4000-8000-000000000006',
        'b2222222-0000-4000-8000-000000000001',
        'b2222222-0000-4000-8000-000000000002',
        'b2222222-0000-4000-8000-000000000003',
        'b2222222-0000-4000-8000-000000000004',
        'b2222222-0000-4000-8000-000000000005'
      );

    IF v_unexp_sched_active > 0 OR v_unexp_sched_inactive > 0 THEN
        RAISE EXCEPTION 'UNEXPECTED SCHEDULES FOUND: Active: %, Inactive: %', v_unexp_sched_active, v_unexp_sched_inactive;
    END IF;

    RAISE NOTICE '>>> PL/pgSQL Assertions Passed: Full Demo Identity, Affiliation, Service, and Schedule Topology Verified with Zero Unexpected Records.';
END $$;

-- ----------------------------------------------------------------------------
-- Detailed Read-Only Output Grids
-- ----------------------------------------------------------------------------
-- Grid 1: Demo Doctor Identity & Role Alignment
SELECT 
    au.email AS auth_email,
    p.full_name AS profile_name,
    p.email AS profile_email,
    p.is_active AS profile_active,
    d.id AS doctor_id,
    d.professional_title,
    d.is_active AS doctor_active,
    r.name AS assigned_role
FROM auth.users au
JOIN public.profiles p ON p.id = au.id
JOIN public.doctors d ON d.profile_id = p.id
JOIN public.user_roles ur ON ur.profile_id = p.id
JOIN public.roles r ON r.id = ur.role_id
WHERE lower(trim(au.email)) IN ('dr.sharma@example.medislot.test', 'dr.patel@example.medislot.test')
ORDER BY au.email;

-- Grid 2: Affiliations and Scheduling Defaults Alignment
SELECT 
    dc.id AS affiliation_id,
    p.full_name AS doctor_name,
    c.name AS clinic_name,
    dc.verification_status,
    dc.is_active,
    dc.default_duration_minutes AS duration,
    dc.default_slot_interval_minutes AS interval,
    dc.default_buffer_before_minutes AS buf_before,
    dc.default_buffer_after_minutes AS buf_after
FROM public.doctor_clinics dc
JOIN public.doctors d ON d.id = dc.doctor_id
JOIN public.profiles p ON p.id = d.profile_id
JOIN public.clinics c ON c.id = dc.clinic_id
WHERE dc.id IN (
    'a1111111-0000-4000-8000-000000000001',
    'a1111111-0000-4000-8000-000000000002',
    'a2222222-0000-4000-8000-000000000001'
)
ORDER BY dc.id;

-- Grid 3: Services Configuration Alignment
SELECT 
    s.id AS service_id,
    c.name AS clinic_name,
    sp.name AS specialization,
    s.display_name,
    s.consultation_fee,
    s.duration_minutes,
    s.slot_interval_minutes,
    s.buffer_before_minutes,
    s.buffer_after_minutes,
    s.is_active
FROM public.doctor_clinic_services s
JOIN public.doctor_clinics dc ON dc.id = s.doctor_clinic_id
JOIN public.clinics c ON c.id = dc.clinic_id
JOIN public.specializations sp ON sp.id = s.specialization_id
WHERE s.id IN (
    'f1111111-0000-4000-8000-000000000001',
    'f1111111-0000-4000-8000-000000000002',
    'f1111111-0000-4000-8000-000000000003',
    'f2222222-0000-4000-8000-000000000001'
)
ORDER BY s.id;

-- Grid 4: Active Schedules Distribution by Affiliation
SELECT 
    dc.id AS affiliation_id,
    c.name AS clinic_name,
    count(ds.id) AS active_schedules_count,
    min(ds.starts_at_local) AS earliest_start,
    max(ds.ends_at_local) AS latest_end
FROM public.doctor_clinics dc
JOIN public.clinics c ON c.id = dc.clinic_id
JOIN public.doctor_schedules ds ON ds.doctor_clinic_id = dc.id
WHERE dc.id IN (
    'a1111111-0000-4000-8000-000000000001',
    'a1111111-0000-4000-8000-000000000002',
    'a2222222-0000-4000-8000-000000000001'
)
  AND ds.is_active = true
GROUP BY dc.id, c.name
ORDER BY dc.id;
```

---

## 7. Exact Change Report

| Component | Defect in Previous Draft | Applied Targeted Correction |
| :--- | :--- | :--- |
| **Catalog Scope** | Erroneously introduced a 3rd clinic (*HealthFirst Family Clinic* `c333...`) and fabricated service/affiliation IDs (`s111...`, `s222...`, `a222...3`). | **Restored exact Phase 2 dataset**: 2 clinics (*Metro Health Center* `c111...1`, *Sunrise Specialty Clinic* `c222...2`), 3 affiliations (`a1...1`, `a1...2`, `a2...1`), 4 services in `public.doctor_clinic_services` (`f1...1`, `f1...2`, `f1...3`, `f2...1`), and 11 schedules (`b1...1`–`b1...6`, `b2...1`–`b2...5`). Verified against `supabase/hosted-catalog-seed-phase2.sql`. |
| **Schema Accuracy (Profiles, Doctors & User Roles)** | Query 1.1, Section 2, and Section 6 previously referenced nonexistent columns `user_roles.user_id`, `profiles.phone_number`, and `doctors.medical_registration_number`. | **Aligned to exact schema definition**: `public.user_roles` references `profile_id`, `public.profiles` contains `(id, full_name, email, phone_e164, is_active)`, and `public.doctors` contains `(id, profile_id, professional_title, bio, is_active)`. Corrected all queries, inserts, joins, and assertions accordingly. |
| **Section 1 (Preflight)** | 1. Query 1.2 referenced invalid alias `target.email`.<br>2. Missing vs duplicate mappings were collapsed. | 1. Fixed Query 1.2 to reference `pa.doctor_email` cleanly.<br>2. Rewrote Query 1.1 with window aggregates to explicitly detect and separate `MISSING_*` from `DUPLICATE_*` mappings across Auth, profiles, doctors, and roles. |
| **Section 2 (Provisioning)** | 1. Treated NULL profile name as missing profile.<br>2. Lacked post-assertions for doctor-profile mapping and active states. | 1. Profile existence is determined by `id` existence, never by name nullability. Existing records are preserved and validated without overwrite.<br>2. Added comprehensive post-provisioning assertions validating professional titles, email matches, active flags, and 1:1 identity relationships. |
| **Section 3 (Seed)** | 1. Record assignments into uninitialized fields caused PL/pgSQL runtime errors.<br>2. Schedule re-runs bypassed collision checks. | 1. Replaced record field assignments with declared scalar variables.<br>2. Intra-affiliation collisions are evaluated unconditionally before deterministic insertion.<br>3. Verified complete configuration fields (including descriptions and effective dates). |
| **Section 4 (Rollback)** | Previously contained an executable `DO` block that raised a deliberate exception. | Retained as a pure non-executable architectural policy explaining why `ON DELETE RESTRICT` constraints block hard deletion and establishing Section 5 as the sole reversal procedure. |
| **Section 5 (Deactivation)** | Broad updates failed to validate complete configuration preconditions. | Rewrote all updates to assert complete configuration parameters (times, fees, buffers, weekdays, effective dates, parent IDs) and required exact row counts (11 schedules, 4 services, 3 affiliations). |
| **Section 6 (Verification)** | Simple counts without configuration or unexpected entity validation. | Asserted complete configuration parameters and parent relationships in PL/pgSQL, and added detection for active vs inactive unexpected entities under demo doctors and affiliations. |

---

## 8. Confirmation of Seed IDs and Values Against Repository Files

Every seed entity was verified against `supabase/hosted-catalog-seed-phase1.sql` and `supabase/hosted-catalog-seed-phase2.sql`:

1. **Clinics**:
   - `c1111111-0000-4000-8000-000000000001`: Metro Health Center (Phase 1, line 41)
   - `c2222222-0000-4000-8000-000000000002`: Sunrise Specialty Clinic (Phase 1, line 67)
2. **Specializations**:
   - `e1111111-0000-4000-8000-000000000001`: General Medicine (Phase 1, line 26)
   - `e1111111-0000-4000-8000-000000000002`: Pediatrics (Phase 1, line 27)
   - `e1111111-0000-4000-8000-000000000003`: Cardiology (Phase 1, line 28)
3. **Affiliations**:
   - `a1111111-0000-4000-8000-000000000001`: Dr. Sharma @ Metro (Phase 2, line 51)
   - `a1111111-0000-4000-8000-000000000002`: Dr. Sharma @ Sunrise (Phase 2, line 54)
   - `a2222222-0000-4000-8000-000000000001`: Dr. Patel @ Metro (Phase 2, line 57)
4. **Services**:
   - `f1111111-0000-4000-8000-000000000001`: General Physician Consultation, ₹500 (Phase 2, lines 74–79)
   - `f1111111-0000-4000-8000-000000000002`: Comprehensive Cardiac Evaluation, ₹1200, 60m/60m/10m/10m (Phase 2, lines 82–87)
   - `f1111111-0000-4000-8000-000000000003`: Specialty Medical Review, ₹800 (Phase 2, lines 90–95)
   - `f2222222-0000-4000-8000-000000000001`: Pediatric Consultation & Wellness, ₹600 (Phase 2, lines 98–103)
5. **Schedules**:
   - `b1111111-0000-4000-8000-000000000001` to `...0003`: Dr. Sharma @ Metro, Mon/Wed/Fri 09:00–13:00 (Phase 2, lines 121–123)
   - `b1111111-0000-4000-8000-000000000004` to `...0006`: Dr. Sharma @ Sunrise, Tue/Thu 10:00–16:00, Wed 10:00–14:00 (Phase 2, lines 127–129)
   - `b2222222-0000-4000-8000-000000000001` to `...0005`: Dr. Patel @ Metro, Mon–Fri 14:00–18:00 (Phase 2, lines 132–136)

---

## 9. Schema References Checked Against Migrations

All tables, column types, and constraints were validated against `MEDISLOT/supabase/migrations/`:

1. **`public.profiles`** (`20261107170000_week01_core_schema.sql`):
   - `id uuid primary key references auth.users(id) on delete restrict`
   - `full_name text not null check (length(trim(full_name)) between 1 and 120)`
   - `email text not null check (email = lower(trim(email)))`
   - `phone_e164 text`
   - `avatar_path text`
   - `is_active boolean not null default true`
2. **`public.doctors`** (`20261107170000_week01_core_schema.sql`):
   - `id uuid primary key default gen_random_uuid()`
   - `profile_id uuid not null unique references public.profiles(id) on delete restrict`
   - `professional_title text`
   - `bio text check (bio is null or length(bio) <= 4000)`
   - `is_active boolean not null default true`
3. **`public.user_roles`** (`20261107170000_week01_core_schema.sql`):
   - `id uuid primary key default gen_random_uuid()`
   - `profile_id uuid not null references public.profiles(id) on delete restrict`
   - `role_id uuid not null references public.roles(id) on delete restrict`
   - `unique (profile_id, role_id)`
4. **`public.doctor_clinics`** (`20261107170000_week01_core_schema.sql` & `20261108080000_doctor_clinic_scheduling_defaults.sql`):
   - Constraint `check (verification_status in ('pending', 'approved', 'rejected', 'suspended'))`.
   - Defaults: `default_duration_minutes` (default 30), `default_slot_interval_minutes` (default 30), `default_buffer_before_minutes` (default 0), `default_buffer_after_minutes` (default 0).
   - Natural key: `UNIQUE (doctor_id, clinic_id)`.
5. **`public.doctor_clinic_services`** (`20261107170000_week01_core_schema.sql`):
   - Columns: `id`, `doctor_clinic_id`, `specialization_id`, `display_name`, `description`, `consultation_fee`, `duration_minutes`, `slot_interval_minutes`, `buffer_before_minutes`, `buffer_after_minutes`, `is_active`.
   - Natural key: `UNIQUE (doctor_clinic_id, specialization_id)`.
6. **`public.doctor_schedules`** (`20261107170000_week01_core_schema.sql`):
   - Columns: `id`, `doctor_clinic_id`, `weekday` (smallint 1–7), `starts_at_local` (time), `ends_at_local` (time), `effective_from` (date), `effective_to` (date), `is_active` (boolean).
   - Constraints: `starts_at_local < ends_at_local`, `effective_to is null or effective_to >= effective_from`.

---

## 10. Availability and Booking Behavior Checked Against Implementation

The availability generation and locking logic was traced through migrations 04, 05, and 17:

1. **Availability Query** (`public.get_service_availability` in `20261108080000_doctor_clinic_scheduling_defaults.sql`):
   - Generates prospective slots via `generate_series` using `slot_interval_minutes` and `duration_minutes` (coalesced with `doctor_clinics` defaults).
   - Filters prospective slots against active doctor schedule exceptions, schedule breaks, and doctor unavailability.
   - Filters candidate slots against `public.doctor_booking_claims`:
     ```sql
     where claim.doctor_id = i.doctor_id
       and claim.claim_status = 'active'
       and (a.status in ('confirmed', 'completed', 'no_show') or (a.status = 'pending' and a.pending_expires_at > now()))
       and (i.starts_at - pg_catalog.make_interval(mins => i.buffer_before_minutes)) < claim.claim_end_at
       and (i.ends_at + pg_catalog.make_interval(mins => i.buffer_after_minutes)) > claim.claim_start_at
     ```
2. **Booking Atomicity & Advisory Lock** (`public.create_appointment` in `20261108080000_doctor_clinic_scheduling_defaults.sql`):
   - Takes `pg_advisory_xact_lock(1296387405, hashtext(v_doctor_id::text))` ensuring total serialization across clinics for any individual doctor.
   - Sweeps stale pending appointments (`status = 'pending' AND pending_expires_at <= now()`) and marks their claims as `'expired'`.
   - Inserts into `public.doctor_booking_claims` covering `[requested_start - buffer_before, requested_end + buffer_after]`.
3. **Cross-Clinic Overlap Behavior Confirmed**:
   - When Dr. Sharma has concurrent schedules on Wednesday (Metro 09:00–13:00 vs Sunrise 10:00–14:00), the availability engine offers slots at both facilities.
   - If a 10:00–10:30 appointment is booked at Metro, its claim covers `[10:00, 10:30]`.
   - Sunrise's candidate slot for 10:00–10:45 (with 10m buffers, covering 09:50–10:55) overlaps this claim and is filtered out.
   - Subsequent Sunrise slots (10:45–11:30, 11:30–12:15, 12:15–13:00, 13:00–13:45) do not intersect the claim and remain available.

---

## 11. Remaining Unresolved Risks

1. **Supabase Auth Dashboard Prerequisite**:
   - The Auth accounts `dr.sharma@example.medislot.test` and `dr.patel@example.medislot.test` must exist in `auth.users` with `email_confirmed_at IS NOT NULL` before Section 2 can be run. If missing, Section 1 Query 1.1 reports `MISSING_AUTH_USER` and Section 2 halts immediately.
2. **Pre-Existing Unrelated Claims/Appointments**:
   - If manual testing created appointments under demo doctor IDs prior to this seed, Section 5 deactivation will succeed, but hard deletion (Section 4) will remain blocked by `ON DELETE RESTRICT`.

---

## 12. Final Confirmation Statement

**No SQL statements were executed against the hosted Supabase database.**  
**No Supabase Auth accounts were created or altered.**  
**No application code, database migrations, or Git branches were modified.**  

The complete SQL package in Sections 1, 2, 3, 5, and 6 and the architectural policy in Section 4 are verified and remain:

**NOT EXECUTED — PENDING USER APPROVAL**
