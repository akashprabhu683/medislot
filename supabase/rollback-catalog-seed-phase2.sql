-- ============================================================================
-- MEDISLOT PHASE 2: CATALOG ROLLBACK SPECIFICATION
-- File: supabase/rollback-catalog-seed-phase2.sql
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Mode: TARGETED RECOVERY (Manual Execution Only — Deactivates Catalog Seed)
-- Dependency: Must be executed BEFORE Identity Rollback!
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: READ-ONLY PREVIEW QUERY (Run before executing recovery transaction)
-- Inspects exact target records without making any database mutations.
-- ----------------------------------------------------------------------------
SELECT 'doctor_schedules' AS entity, id::text AS entity_id, doctor_clinic_id::text AS parent_id,
       weekday::text AS property_1, starts_at_local::text AS property_2, is_active
  FROM public.doctor_schedules
 WHERE id IN (
     'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
     'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
     'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
     'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
     'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
 )
UNION ALL
SELECT 'doctor_clinic_services', id::text, doctor_clinic_id::text, display_name, specialization_id::text, is_active
  FROM public.doctor_clinic_services
 WHERE id IN (
     'f1111111-0000-4000-8000-000000000001', 'f1111111-0000-4000-8000-000000000002',
     'f1111111-0000-4000-8000-000000000003', 'f2222222-0000-4000-8000-000000000001'
 )
UNION ALL
SELECT 'doctor_clinics', id::text, clinic_id::text, verification_status, doctor_id::text, is_active
  FROM public.doctor_clinics
 WHERE id IN (
     'a1111111-0000-4000-8000-000000000001',
     'a1111111-0000-4000-8000-000000000002',
     'a2222222-0000-4000-8000-000000000001'
 )
UNION ALL
SELECT 'doctor_specializations', ds.id::text, ds.doctor_id::text, s.name, ds.specialization_id::text, true AS is_active
  FROM public.doctor_specializations ds
  JOIN public.specializations s ON s.id = ds.specialization_id
  JOIN public.doctors d ON d.id = ds.doctor_id
  JOIN public.profiles p ON p.id = d.profile_id
 WHERE (
       (p.email = 'dr.sharma@example.medislot.test' AND ds.specialization_id IN ('e1111111-0000-4000-8000-000000000001'::uuid, 'e1111111-0000-4000-8000-000000000003'::uuid)) OR
       (p.email = 'dr.patel@example.medislot.test'  AND ds.specialization_id IN ('e1111111-0000-4000-8000-000000000001'::uuid, 'e1111111-0000-4000-8000-000000000002'::uuid))
 )
 ORDER BY entity, entity_id;

-- ----------------------------------------------------------------------------
-- STEP 2: TRANSACTIONAL ROLLBACK MUTATION
-- Executes atomic deactivation scoped strictly to exact deterministic UUIDs.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    -- Canonical Specialization IDs (Phase 1 Baseline)
    v_spec_genmed_id constant uuid := 'e1111111-0000-4000-8000-000000000001';
    v_spec_pedia_id  constant uuid := 'e1111111-0000-4000-8000-000000000002';
    v_spec_cardio_id constant uuid := 'e1111111-0000-4000-8000-000000000003';

    v_sched_updated integer;
    v_srv_updated   integer;
    v_aff_updated   integer;
    v_spec_deleted  integer;
    v_doc_sharma_id uuid;
    v_doc_patel_id  uuid;
BEGIN
    RAISE NOTICE '>>> [CATALOG ROLLBACK] Stage 1: Resolving Doctor Identities for Specializations...';

    SELECT d.id INTO v_doc_sharma_id
      FROM auth.users au
      JOIN public.profiles p ON p.id = au.id
      JOIN public.doctors d ON d.profile_id = p.id
     WHERE lower(trim(au.email)) = 'dr.sharma@example.medislot.test';

    SELECT d.id INTO v_doc_patel_id
      FROM auth.users au
      JOIN public.profiles p ON p.id = au.id
      JOIN public.doctors d ON d.profile_id = p.id
     WHERE lower(trim(au.email)) = 'dr.patel@example.medislot.test';

    -- 1. Deactivate Schedules (10 rows)
    WITH updated AS (
        UPDATE public.doctor_schedules
           SET is_active = false, updated_at = now()
         WHERE id IN (
             'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
             'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
             'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
             'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
             'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
         )
         RETURNING 1
    )
    SELECT count(*) INTO v_sched_updated FROM updated;
    RAISE NOTICE 'Schedules deactivated: %', v_sched_updated;

    -- 2. Deactivate Services (4 rows)
    WITH updated AS (
        UPDATE public.doctor_clinic_services
           SET is_active = false, updated_at = now()
         WHERE id IN (
             'f1111111-0000-4000-8000-000000000001', 'f1111111-0000-4000-8000-000000000002',
             'f1111111-0000-4000-8000-000000000003', 'f2222222-0000-4000-8000-000000000001'
         )
         RETURNING 1
    )
    SELECT count(*) INTO v_srv_updated FROM updated;
    RAISE NOTICE 'Services deactivated: %', v_srv_updated;

    -- 3. Deactivate Affiliations (3 rows)
    WITH updated AS (
        UPDATE public.doctor_clinics
           SET is_active = false, verification_status = 'rejected', updated_at = now()
         WHERE id IN (
             'a1111111-0000-4000-8000-000000000001',
             'a1111111-0000-4000-8000-000000000002',
             'a2222222-0000-4000-8000-000000000001'
         )
         RETURNING 1
    )
    SELECT count(*) INTO v_aff_updated FROM updated;
    RAISE NOTICE 'Affiliations deactivated: %', v_aff_updated;

    -- 4. Delete Doctor Specialization Junctions (Scoped strictly to Phase 2 pairs)
    IF v_doc_sharma_id IS NOT NULL OR v_doc_patel_id IS NOT NULL THEN
        WITH deleted AS (
            DELETE FROM public.doctor_specializations
             WHERE (v_doc_sharma_id IS NOT NULL AND doctor_id = v_doc_sharma_id AND specialization_id IN (v_spec_genmed_id, v_spec_cardio_id))
                OR (v_doc_patel_id  IS NOT NULL AND doctor_id = v_doc_patel_id  AND specialization_id IN (v_spec_genmed_id, v_spec_pedia_id))
             RETURNING 1
        )
        SELECT count(*) INTO v_spec_deleted FROM deleted;
        RAISE NOTICE 'Doctor specialization links deleted: %', v_spec_deleted;
    END IF;

    RAISE NOTICE '>>> [CATALOG ROLLBACK COMPLETE] Intended recovery state reached: Seeded catalog entities deactivated.';
END;
$$;
