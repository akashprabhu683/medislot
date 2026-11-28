-- ============================================================================
-- MEDISLOT PHASE 2: SCRIPT 2 — STRICT FAIL-CLOSED CATALOG SEEDING
-- File: supabase/hosted-catalog-seed-phase2.sql
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Mode: SAFE TRANSACTIONAL SEED (Precondition Validated, Zero Fees, 10 Schedules)
-- Dependencies: Script 1 (phase2-identity-provisioning.sql) executed successfully.
-- ============================================================================

DO $$
DECLARE
    -- Resolved Doctor IDs
    v_doc_sharma_id      uuid;
    v_doc_patel_id       uuid;
    v_sharma_doc_count   integer;
    v_patel_doc_count    integer;

    -- Canonical Specialization IDs (Phase 1 Baseline)
    v_spec_genmed_id constant uuid := 'e1111111-0000-4000-8000-000000000001';
    v_spec_pedia_id  constant uuid := 'e1111111-0000-4000-8000-000000000002';
    v_spec_cardio_id constant uuid := 'e1111111-0000-4000-8000-000000000003';

    -- Canonical Clinic IDs (Phase 1 Baseline)
    v_clinic_metro_id   constant uuid := 'c1111111-0000-4000-8000-000000000001';
    v_clinic_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';

    -- Deterministic Affiliation IDs
    v_aff_sharma_metro   constant uuid := 'a1111111-0000-4000-8000-000000000001';
    v_aff_sharma_sunrise constant uuid := 'a1111111-0000-4000-8000-000000000002';
    v_aff_patel_metro    constant uuid := 'a2222222-0000-4000-8000-000000000001';

    -- Deterministic Service IDs
    v_srv_sharma_genmed  constant uuid := 'f1111111-0000-4000-8000-000000000001';
    v_srv_sharma_cardio  constant uuid := 'f1111111-0000-4000-8000-000000000002';
    v_srv_sharma_sunrise constant uuid := 'f1111111-0000-4000-8000-000000000003';
    v_srv_patel_pedia    constant uuid := 'f2222222-0000-4000-8000-000000000001';

    -- Diagnostic & Postcondition Counters
    v_count              integer;
    v_metro_active       boolean;
    v_sunrise_active     boolean;
    v_spec_count         integer;
    v_aff_count          integer;
    v_srv_count          integer;
    v_sched_count        integer;
BEGIN
    RAISE NOTICE '>>> [SCRIPT 2] Stage 1: Validating Base Entities and Specializations...';

    -- ------------------------------------------------------------------------
    -- 1. Precondition: Verify Both Target Clinics Exist and are Active
    -- ------------------------------------------------------------------------
    SELECT is_active INTO v_metro_active FROM public.clinics WHERE id = v_clinic_metro_id;
    SELECT is_active INTO v_sunrise_active FROM public.clinics WHERE id = v_clinic_sunrise_id;

    IF v_metro_active IS NULL OR NOT v_metro_active THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Metro Health Center (%) is absent or inactive.', v_clinic_metro_id
            USING ERRCODE = 'P0001';
    END IF;

    IF v_sunrise_active IS NULL OR NOT v_sunrise_active THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Sunrise Specialty Clinic (%) is absent or inactive.', v_clinic_sunrise_id
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 2. Precondition: Verify All Three Canonical Specializations Exist & Active
    -- ------------------------------------------------------------------------
    SELECT count(*) INTO v_spec_count
      FROM public.specializations
     WHERE is_active
       AND (
           (id = v_spec_genmed_id AND name = 'General Medicine') OR
           (id = v_spec_pedia_id  AND name = 'Pediatrics') OR
           (id = v_spec_cardio_id AND name = 'Cardiology')
       );

    IF v_spec_count <> 3 THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 3 canonical active specializations, found %', v_spec_count
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 3. Precondition: Dynamically Resolve Doctors from Confirmed Auth Emails
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 2] Stage 2: Resolving Active Doctor Records...';

    SELECT count(*), (array_agg(d.id ORDER BY d.id))[1]
      INTO v_sharma_doc_count, v_doc_sharma_id
      FROM auth.users au
      JOIN public.profiles p ON p.id = au.id
      JOIN public.doctors d ON d.profile_id = p.id
     WHERE lower(trim(au.email)) = 'dr.sharma@example.medislot.test'
       AND d.is_active;

    SELECT count(*), (array_agg(d.id ORDER BY d.id))[1]
      INTO v_patel_doc_count, v_doc_patel_id
      FROM auth.users au
      JOIN public.profiles p ON p.id = au.id
      JOIN public.doctors d ON d.profile_id = p.id
     WHERE lower(trim(au.email)) = 'dr.patel@example.medislot.test'
       AND d.is_active;

    IF v_sharma_doc_count <> 1 OR v_doc_sharma_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 active doctor record for Dr. Sharma, found %', v_sharma_doc_count
            USING ERRCODE = 'P0001';
    END IF;

    IF v_patel_doc_count <> 1 OR v_doc_patel_id IS NULL THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Expected exactly 1 active doctor record for Dr. Patel, found %', v_patel_doc_count
            USING ERRCODE = 'P0001';
    END IF;

    -- ------------------------------------------------------------------------
    -- 4. Precondition: Absence of Doctor Specializations
    -- ------------------------------------------------------------------------
    IF EXISTS (
        SELECT 1 FROM public.doctor_specializations
         WHERE (doctor_id = v_doc_sharma_id AND specialization_id IN (v_spec_genmed_id, v_spec_cardio_id))
            OR (doctor_id = v_doc_patel_id  AND specialization_id IN (v_spec_genmed_id, v_spec_pedia_id))
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Conflicting doctor_specializations rows already exist.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 5. Precondition: Absence of Affiliation IDs and Doctor-Clinic Natural Keys
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 2] Stage 3: Checking Absence of Affiliations, Services, and Schedules...';

    IF EXISTS (
        SELECT 1 FROM public.doctor_clinics
         WHERE id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
            OR (doctor_id = v_doc_sharma_id AND clinic_id IN (v_clinic_metro_id, v_clinic_sunrise_id))
            OR (doctor_id = v_doc_patel_id  AND clinic_id = v_clinic_metro_id)
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Target affiliation UUID or natural key already exists in public.doctor_clinics.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 6. Precondition: Absence of Service IDs and Service Natural Keys
    -- ------------------------------------------------------------------------
    IF EXISTS (
        SELECT 1 FROM public.doctor_clinic_services
         WHERE id IN (v_srv_sharma_genmed, v_srv_sharma_cardio, v_srv_sharma_sunrise, v_srv_patel_pedia)
            OR (doctor_clinic_id = v_aff_sharma_metro   AND specialization_id IN (v_spec_genmed_id, v_spec_cardio_id))
            OR (doctor_clinic_id = v_aff_sharma_sunrise AND specialization_id = v_spec_genmed_id)
            OR (doctor_clinic_id = v_aff_patel_metro    AND specialization_id = v_spec_pedia_id)
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Target service UUID or natural key already exists in public.doctor_clinic_services.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 7. Precondition: Absence of Schedule IDs
    -- ------------------------------------------------------------------------
    IF EXISTS (
        SELECT 1 FROM public.doctor_schedules
         WHERE id IN (
             'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
             'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
             'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
             'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
             'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
         )
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: One or more target schedule UUIDs already exist in public.doctor_schedules.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 8. Precondition: Cross-Clinic Doctor Schedule Collision Preflight
    -- ------------------------------------------------------------------------
    -- Validates that NO existing active doctor schedule collides with any of the
    -- 10 proposed recurring weekly sessions across weekdays, times, and dates.
    IF EXISTS (
        WITH proposed_sessions(doc_id, weekday, starts_at_local, ends_at_local, effective_from, effective_to) AS (
            VALUES
                -- Dr. Sharma proposed sessions
                (v_doc_sharma_id, 1::smallint, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_sharma_id, 3::smallint, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_sharma_id, 5::smallint, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_sharma_id, 2::smallint, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_sharma_id, 4::smallint, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date),
                -- Dr. Patel proposed sessions
                (v_doc_patel_id,  1::smallint, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_patel_id,  2::smallint, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_patel_id,  3::smallint, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_patel_id,  4::smallint, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date),
                (v_doc_patel_id,  5::smallint, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date)
        )
        SELECT 1
          FROM public.doctor_schedules existing
          JOIN public.doctor_clinics dc ON dc.id = existing.doctor_clinic_id
          JOIN proposed_sessions p ON p.doc_id = dc.doctor_id
         WHERE existing.is_active
           AND existing.weekday = p.weekday
           AND (existing.effective_to IS NULL OR p.effective_from <= existing.effective_to)
           AND (p.effective_to IS NULL OR existing.effective_from <= p.effective_to)
           AND existing.starts_at_local < p.ends_at_local
           AND existing.ends_at_local > p.starts_at_local
    ) THEN
        RAISE EXCEPTION 'PRECONDITION FAILED: Schedule collision detected with pre-existing active doctor schedule.'
            USING ERRCODE = 'P0004';
    END IF;

    -- ------------------------------------------------------------------------
    -- 9. Plain Ingestion: Doctor Specialization Junctions (4 Rows)
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 2] Stage 4: Executing Plain INSERTs for Catalog Entities...';

    INSERT INTO public.doctor_specializations (doctor_id, specialization_id)
    VALUES
        (v_doc_sharma_id, v_spec_genmed_id),
        (v_doc_sharma_id, v_spec_cardio_id),
        (v_doc_patel_id,  v_spec_genmed_id),
        (v_doc_patel_id,  v_spec_pedia_id);

    -- ------------------------------------------------------------------------
    -- 10. Plain Ingestion: Doctor-Clinic Affiliations (3 Affiliations)
    -- Schema columns from migration 17: default_duration_minutes,
    -- default_slot_interval_minutes, default_buffer_before_minutes, default_buffer_after_minutes
    -- ------------------------------------------------------------------------
    INSERT INTO public.doctor_clinics (
        id, doctor_id, clinic_id, verification_status, is_active,
        default_duration_minutes, default_slot_interval_minutes,
        default_buffer_before_minutes, default_buffer_after_minutes
    ) VALUES
        (v_aff_sharma_metro,   v_doc_sharma_id, v_clinic_metro_id,   'approved', true, 30, 30,  0,  0),
        (v_aff_sharma_sunrise, v_doc_sharma_id, v_clinic_sunrise_id, 'approved', true, 45, 45, 10, 10),
        (v_aff_patel_metro,    v_doc_patel_id,  v_clinic_metro_id,   'approved', true, 30, 30,  0,  0);

    -- ------------------------------------------------------------------------
    -- 11. Plain Ingestion: Doctor Services (4 Services — consultation_fee = NULL)
    -- ------------------------------------------------------------------------
    INSERT INTO public.doctor_clinic_services (
        id, doctor_clinic_id, specialization_id, display_name, description,
        consultation_fee, duration_minutes, slot_interval_minutes,
        buffer_before_minutes, buffer_after_minutes, is_active
    ) VALUES
        -- Service 1: Dr. Sharma @ Metro (General Medicine, 30m, fee=NULL)
        (v_srv_sharma_genmed, v_aff_sharma_metro, v_spec_genmed_id,
         'General Medical Consultation [Demo]', 'Synthetic consultation service for appointment booking demonstration.',
         null, 30, 30, 0, 0, true),

        -- Service 2: Dr. Sharma @ Metro (Cardiology, 45m, fee=NULL)
        (v_srv_sharma_cardio, v_aff_sharma_metro, v_spec_cardio_id,
         'Cardiology Consultation [Demo]', 'Synthetic specialty consultation service for appointment booking demonstration.',
         null, 45, 45, 0, 0, true),

        -- Service 3: Dr. Sharma @ Sunrise (Specialist Review, 45m, fee=NULL)
        (v_srv_sharma_sunrise, v_aff_sharma_sunrise, v_spec_genmed_id,
         'Specialist Review [Demo]', 'Synthetic consultation service for appointment booking demonstration.',
         null, 45, 45, 10, 10, true),

        -- Service 4: Dr. Patel @ Metro (Pediatric Wellness, 30m, fee=NULL)
        (v_srv_patel_pedia, v_aff_patel_metro, v_spec_pedia_id,
         'Pediatric Wellness Consultation [Demo]', 'Synthetic consultation service for appointment booking demonstration.',
         null, 30, 30, 0, 0, true);

    -- ------------------------------------------------------------------------
    -- 12. Plain Ingestion: Recurring Weekly Doctor Schedules (10 Sessions)
    -- Canonical matrix: ISO DOW 1–5, strictly non-overlapping
    -- Conflicting Wednesday Sunrise session (b111...0006) permanently omitted.
    -- ------------------------------------------------------------------------
    INSERT INTO public.doctor_schedules (
        id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, effective_to, is_active
    ) VALUES
        -- Dr. Sharma @ Metro (BLR): Mon (1), Wed (3), Fri (5) 09:00 - 13:00
        ('b1111111-0000-4000-8000-000000000001', v_aff_sharma_metro, 1, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null, true),
        ('b1111111-0000-4000-8000-000000000002', v_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null, true),
        ('b1111111-0000-4000-8000-000000000003', v_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null, true),

        -- Dr. Sharma @ Sunrise (MAA): Tue (2), Thu (4) 10:00 - 16:00
        ('b1111111-0000-4000-8000-000000000004', v_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null, true),
        ('b1111111-0000-4000-8000-000000000005', v_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null, true),

        -- Dr. Patel @ Metro (BLR): Mon (1) through Fri (5) 14:00 - 18:00
        ('b2222222-0000-4000-8000-000000000001', v_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null, true),
        ('b2222222-0000-4000-8000-000000000002', v_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null, true),
        ('b2222222-0000-4000-8000-000000000003', v_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null, true),
        ('b2222222-0000-4000-8000-000000000004', v_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null, true),
        ('b2222222-0000-4000-8000-000000000005', v_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null, true);

    -- ------------------------------------------------------------------------
    -- 13. Rigorous Postcondition Verifications (Values & Exact Counts)
    -- ------------------------------------------------------------------------
    RAISE NOTICE '>>> [SCRIPT 2] Stage 5: Verifying Postconditions on Inserted Records...';

    -- 13A. Doctor Specializations: Exactly 4 rows with matching pairs
    SELECT count(*) INTO v_count
      FROM public.doctor_specializations
     WHERE (
           (doctor_id = v_doc_sharma_id AND specialization_id IN (v_spec_genmed_id, v_spec_cardio_id)) OR
           (doctor_id = v_doc_patel_id  AND specialization_id IN (v_spec_genmed_id, v_spec_pedia_id))
       );

    IF v_count <> 4 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected 4 verified doctor_specializations rows, found %', v_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 13B. Affiliations: Exactly 3 approved affiliations
    SELECT count(*) INTO v_aff_count
      FROM public.doctor_clinics
     WHERE id IN (v_aff_sharma_metro, v_aff_sharma_sunrise, v_aff_patel_metro)
       AND is_active
       AND verification_status = 'approved'
       AND (
           (id = v_aff_sharma_metro   AND doctor_id = v_doc_sharma_id AND clinic_id = v_clinic_metro_id   AND default_duration_minutes = 30) OR
           (id = v_aff_sharma_sunrise AND doctor_id = v_doc_sharma_id AND clinic_id = v_clinic_sunrise_id AND default_duration_minutes = 45) OR
           (id = v_aff_patel_metro    AND doctor_id = v_doc_patel_id  AND clinic_id = v_clinic_metro_id   AND default_duration_minutes = 30)
       );

    IF v_aff_count <> 3 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected 3 verified approved doctor_clinics rows, found %', v_aff_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 13C. Services: Exactly 4 active services with consultation_fee IS NULL
    SELECT count(*) INTO v_srv_count
      FROM public.doctor_clinic_services
     WHERE id IN (v_srv_sharma_genmed, v_srv_sharma_cardio, v_srv_sharma_sunrise, v_srv_patel_pedia)
       AND is_active
       AND consultation_fee IS NULL
       AND (
           (id = v_srv_sharma_genmed  AND doctor_clinic_id = v_aff_sharma_metro   AND duration_minutes = 30) OR
           (id = v_srv_sharma_cardio  AND doctor_clinic_id = v_aff_sharma_metro   AND duration_minutes = 45) OR
           (id = v_srv_sharma_sunrise AND doctor_clinic_id = v_aff_sharma_sunrise AND duration_minutes = 45) OR
           (id = v_srv_patel_pedia    AND doctor_clinic_id = v_aff_patel_metro    AND duration_minutes = 30)
       );

    IF v_srv_count <> 4 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected 4 verified doctor_clinic_services rows (with fee=NULL), found %', v_srv_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 13D. Schedules: Exactly 10 active recurring weekly sessions
    SELECT count(*) INTO v_sched_count
      FROM public.doctor_schedules
     WHERE id IN (
         'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
         'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
         'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
         'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
         'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
     )
       AND is_active;

    IF v_sched_count <> 10 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: Expected 10 verified doctor_schedules rows, found %', v_sched_count
            USING ERRCODE = 'P0003';
    END IF;

    -- 13E. Verify all 10 schedules are within clinic operating hours (09:00–18:00)
    SELECT count(*) INTO v_count
      FROM public.doctor_schedules ds
      JOIN public.doctor_clinics dc ON dc.id = ds.doctor_clinic_id
     WHERE ds.id IN (
         'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
         'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
         'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
         'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
         'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
     )
       AND ds.starts_at_local >= '09:00:00'::time
       AND ds.ends_at_local <= '18:00:00'::time;

    IF v_count <> 10 THEN
        RAISE EXCEPTION 'POSTCONDITION FAILED: One or more schedules violate clinic operating hours.'
            USING ERRCODE = 'P0003';
    END IF;

    RAISE NOTICE '>>> [SCRIPT 2 COMPLETE] Catalog seeding succeeded: 4 Specialization Links, 3 Affiliations, 4 Services (fee=NULL), 10 Disjoint Schedules.';
END;
$$;
