-- ============================================================================
-- MEDISLOT PHASE 2: COMPREHENSIVE POST-PROVISIONING VERIFICATION SUITE
-- File: supabase/verify-phase2-provisioning.sql
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Mode: STRICT READ-ONLY VERIFICATION (Executes Zero Mutations)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- CHECK 1: Exactly 5 Confirmed Auth Accounts
-- ----------------------------------------------------------------------------
SELECT 'CHECK 1: 5 Confirmed Auth Accounts' AS test_name,
       count(*) = 5 AS passed,
       jsonb_agg(jsonb_build_object('email', email, 'confirmed_at', email_confirmed_at)) AS evidence
  FROM auth.users
 WHERE lower(trim(email)) IN (
   'dr.sharma@example.medislot.test',
   'dr.patel@example.medislot.test',
   'admin.metro@example.medislot.test',
   'admin.sunrise@example.medislot.test',
   'patient.demo@example.medislot.test'
 )
   AND email_confirmed_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- CHECK 2: Exact Profile-to-Role Mappings
-- ----------------------------------------------------------------------------
SELECT 'CHECK 2: Exact Profile-to-Role Mappings' AS test_name,
       count(*) = 5 AS passed,
       jsonb_agg(jsonb_build_object('email', p.email, 'full_name', p.full_name, 'role', r.name)) AS evidence
  FROM auth.users au
  JOIN public.profiles p ON p.id = au.id
  JOIN public.user_roles ur ON ur.profile_id = p.id
  JOIN public.roles r ON r.id = ur.role_id
 WHERE p.is_active
   AND (
       (lower(trim(au.email)) = 'dr.sharma@example.medislot.test'     AND r.name = 'doctor') OR
       (lower(trim(au.email)) = 'dr.patel@example.medislot.test'      AND r.name = 'doctor') OR
       (lower(trim(au.email)) = 'admin.metro@example.medislot.test'   AND r.name = 'clinic_admin') OR
       (lower(trim(au.email)) = 'admin.sunrise@example.medislot.test' AND r.name = 'clinic_admin') OR
       (lower(trim(au.email)) = 'patient.demo@example.medislot.test' AND r.name = 'patient')
   );

-- ----------------------------------------------------------------------------
-- CHECK 3: Exactly Two Expected Doctors
-- ----------------------------------------------------------------------------
SELECT 'CHECK 3: 2 Expected Active Doctors' AS test_name,
       count(*) = 2 AS passed,
       jsonb_agg(jsonb_build_object('doctor_id', d.id, 'title', d.professional_title, 'email', p.email)) AS evidence
  FROM public.doctors d
  JOIN public.profiles p ON p.id = d.profile_id
 WHERE d.is_active
   AND p.email IN ('dr.sharma@example.medislot.test', 'dr.patel@example.medislot.test');

-- ----------------------------------------------------------------------------
-- CHECK 4: Exactly One Expected Patient
-- ----------------------------------------------------------------------------
SELECT 'CHECK 4: 1 Expected Active Patient' AS test_name,
       count(*) = 1 AS passed,
       jsonb_agg(jsonb_build_object('patient_id', pt.id, 'name', pt.full_name, 'phone', pt.phone_e164)) AS evidence
  FROM public.patients pt
  JOIN public.profiles p ON p.id = pt.profile_id
 WHERE pt.is_active
   AND pt.email = 'patient.demo@example.medislot.test';

-- ----------------------------------------------------------------------------
-- CHECK 5: Exactly Two Expected Clinic-Admin Memberships
-- ----------------------------------------------------------------------------
SELECT 'CHECK 5: 2 Expected Clinic Admins' AS test_name,
       count(*) = 2 AS passed,
       jsonb_agg(jsonb_build_object('admin_id', ca.id, 'email', p.email, 'clinic_name', c.name)) AS evidence
  FROM public.clinic_admins ca
  JOIN public.profiles p ON p.id = ca.profile_id
  JOIN public.clinics c ON c.id = ca.clinic_id
 WHERE ca.is_active
   AND (
       (p.email = 'admin.metro@example.medislot.test'   AND ca.clinic_id = 'c1111111-0000-4000-8000-000000000001') OR
       (p.email = 'admin.sunrise@example.medislot.test' AND ca.clinic_id = 'c2222222-0000-4000-8000-000000000002')
   );

-- ----------------------------------------------------------------------------
-- CHECK 6: Exactly Four Target Services (All with consultation_fee IS NULL)
-- ----------------------------------------------------------------------------
SELECT 'CHECK 6: 4 Services with Fee NULL' AS test_name,
       count(*) = 4 AS passed,
       jsonb_agg(jsonb_build_object(
           'service_id', s.id,
           'display_name', s.display_name,
           'fee', s.consultation_fee,
           'duration', s.duration_minutes
       )) AS evidence
  FROM public.doctor_clinic_services s
 WHERE s.is_active
   AND s.id IN (
       'f1111111-0000-4000-8000-000000000001',
       'f1111111-0000-4000-8000-000000000002',
       'f1111111-0000-4000-8000-000000000003',
       'f2222222-0000-4000-8000-000000000001'
   )
   AND s.consultation_fee IS NULL;

-- ----------------------------------------------------------------------------
-- CHECK 7: Exactly Three Target Affiliations (Approved Status)
-- ----------------------------------------------------------------------------
SELECT 'CHECK 7: 3 Approved Affiliations' AS test_name,
       count(*) = 3 AS passed,
       jsonb_agg(jsonb_build_object(
           'affiliation_id', dc.id,
           'clinic_id', dc.clinic_id,
           'verification_status', dc.verification_status,
           'default_duration', dc.default_duration_minutes
       )) AS evidence
  FROM public.doctor_clinics dc
 WHERE dc.is_active
   AND dc.verification_status = 'approved'
   AND dc.id IN (
       'a1111111-0000-4000-8000-000000000001',
       'a1111111-0000-4000-8000-000000000002',
       'a2222222-0000-4000-8000-000000000001'
   );

-- ----------------------------------------------------------------------------
-- CHECK 8: Exactly Four Doctor-Specialization Associations
-- ----------------------------------------------------------------------------
SELECT 'CHECK 8: 4 Doctor Specializations' AS test_name,
       count(*) = 4 AS passed,
       jsonb_agg(jsonb_build_object('doctor_id', ds.doctor_id, 'spec_name', s.name)) AS evidence
  FROM public.doctor_specializations ds
  JOIN public.specializations s ON s.id = ds.specialization_id
  JOIN public.doctors d ON d.id = ds.doctor_id
  JOIN public.profiles p ON p.id = d.profile_id
 WHERE (
       (p.email = 'dr.sharma@example.medislot.test' AND s.name IN ('General Medicine', 'Cardiology')) OR
       (p.email = 'dr.patel@example.medislot.test'  AND s.name IN ('General Medicine', 'Pediatrics'))
   );

-- ----------------------------------------------------------------------------
-- CHECK 9: Exactly Ten Active Recurring Weekly Schedules
-- ----------------------------------------------------------------------------
SELECT 'CHECK 9: 10 Target Active Schedules' AS test_name,
       count(*) = 10 AS passed,
       jsonb_agg(jsonb_build_object('schedule_id', id, 'weekday', weekday, 'start', starts_at_local, 'end', ends_at_local)) AS evidence
  FROM public.doctor_schedules
 WHERE is_active
   AND id IN (
       'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
       'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
       'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
       'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
       'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
   );

-- ----------------------------------------------------------------------------
-- CHECK 10: All 10 Schedules Fall Within Clinic Operating Hours (09:00 - 18:00)
-- ----------------------------------------------------------------------------
SELECT 'CHECK 10: Schedules Within Clinic Hours' AS test_name,
       count(*) = 10 AS passed,
       count(CASE WHEN starts_at_local < '09:00:00'::time OR ends_at_local > '18:00:00'::time THEN 1 END) = 0 AS zero_out_of_bounds
  FROM public.doctor_schedules
 WHERE is_active
   AND id IN (
       'b1111111-0000-4000-8000-000000000001', 'b1111111-0000-4000-8000-000000000002',
       'b1111111-0000-4000-8000-000000000003', 'b1111111-0000-4000-8000-000000000004',
       'b1111111-0000-4000-8000-000000000005', 'b2222222-0000-4000-8000-000000000001',
       'b2222222-0000-4000-8000-000000000002', 'b2222222-0000-4000-8000-000000000003',
       'b2222222-0000-4000-8000-000000000004', 'b2222222-0000-4000-8000-000000000005'
   );

-- ----------------------------------------------------------------------------
-- CHECK 11: Availability RPC Check 1 — Dr. Sharma @ Metro (General Medicine, 30m)
-- Target Date: Next upcoming Monday. Expected: 8 discrete 30-minute slots between 09:00 and 13:00.
-- ----------------------------------------------------------------------------
WITH test_date AS (
  SELECT (CURRENT_DATE + ((1 - EXTRACT(isodow FROM CURRENT_DATE)::int + 7) % 7 + 7))::date AS next_monday
),
slots AS (
  SELECT slot_start_at, slot_end_at
    FROM test_date td,
         public.get_service_availability('f1111111-0000-4000-8000-000000000001'::uuid, td.next_monday)
)
SELECT 'CHECK 11: RPC Slots Dr. Sharma @ Metro (Monday)' AS test_name,
       count(*) = 8 AS count_is_8,
       count(slot_start_at) = count(distinct slot_start_at) AS no_duplicates,
       bool_and(slot_end_at = slot_start_at + interval '30 minutes') AS exact_30m_duration
  FROM slots;

-- ----------------------------------------------------------------------------
-- CHECK 12: Availability RPC Check 2 — Negative Test: Wednesday @ Sunrise
-- Target Date: Next upcoming Wednesday. Expected: EXACTLY 0 SLOTS (Collision eliminated).
-- ----------------------------------------------------------------------------
WITH test_date AS (
  SELECT (CURRENT_DATE + ((3 - EXTRACT(isodow FROM CURRENT_DATE)::int + 7) % 7 + 7))::date AS next_wednesday
),
slots AS (
  SELECT slot_start_at, slot_end_at
    FROM test_date td,
         public.get_service_availability('f1111111-0000-4000-8000-000000000003'::uuid, td.next_wednesday)
)
SELECT 'CHECK 12: Negative Test Wednesday @ Sunrise' AS test_name,
       count(*) = 0 AS zero_slots_passed
  FROM slots;

-- ----------------------------------------------------------------------------
-- CHECK 13: Availability RPC Check 3 — Negative Test: Sunday @ Metro
-- Target Date: Next upcoming Sunday. Expected: EXACTLY 0 SLOTS.
-- ----------------------------------------------------------------------------
WITH test_date AS (
  SELECT (CURRENT_DATE + ((7 - EXTRACT(isodow FROM CURRENT_DATE)::int + 7) % 7 + 7))::date AS next_sunday
),
slots AS (
  SELECT slot_start_at, slot_end_at
    FROM test_date td,
         public.get_service_availability('f2222222-0000-4000-8000-000000000001'::uuid, td.next_sunday)
)
SELECT 'CHECK 13: Negative Test Sunday @ Metro' AS test_name,
       count(*) = 0 AS zero_slots_passed
  FROM slots;
