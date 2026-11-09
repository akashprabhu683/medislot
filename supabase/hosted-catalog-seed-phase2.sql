-- =============================================================================
-- MEDISLOT Hosted Catalog Seed — Phase 2: Doctor Affiliations & Schedules
-- =============================================================================
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Dependencies:
--   1. Schema Migrations 01–17 applied.
--   2. Phase 1 Catalog Seed (hosted-catalog-seed-phase1.sql) applied.
--   3. HARD PREREQUISITE: Doctor records for Dr. Anita Sharma
--      ('d1111111-0000-4000-8000-000000000001') and Dr. Rajesh Patel
--      ('d2222222-0000-4000-8000-000000000002') must exist in public.doctors
--      (linked to valid public.profiles and auth.users via Supabase Auth API).
-- Environment: Controlled Educational Demonstration Seed (NOT for production use)
--
-- Contents:
--   6. Doctor Specializations (3 rows)
--   7. Doctor-Clinic Affiliations & Scheduling Defaults (3 rows)
--   8. Doctor Consultation Services (4 rows)
--   9. Doctor Working Schedules (11 rows)
-- Total Records: 21 rows
--
-- Safety & Idempotency Rules:
-- 1. NO direct inserts into auth.users.
-- 2. Conflict targets aligned to unique business constraints:
--    - doctor_clinics: (doctor_id, clinic_id)
--    - doctor_clinic_services: (doctor_clinic_id, specialization_id)
--    - doctor_specializations: (doctor_id, specialization_id) -> DO NOTHING (no payload)
--    - doctor_schedules: (id) -> preserves existing effective_from
-- 3. Fixed deterministic effective dates ('2025-01-01').
-- =============================================================================

begin;

-- 6. Doctor Specializations (3 rows)
-- Target: (doctor_id, specialization_id) unique constraint.
-- DO NOTHING is justified: junction table has only (id, doctor_id, specialization_id, created_at).
-- No mutable payload columns exist; re-running must not alter created_at audit timestamps.
insert into public.doctor_specializations (doctor_id, specialization_id) values
  ('d1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000001'), -- Dr. Sharma: General Medicine
  ('d1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000003'), -- Dr. Sharma: Cardiology
  ('d2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000002')  -- Dr. Patel: Pediatrics
on conflict (doctor_id, specialization_id) do nothing;

-- 7. Doctor-Clinic Affiliations & Scheduling Defaults (3 rows)
-- Target: (doctor_id, clinic_id) unique constraint prevents duplicate affiliations per doctor/clinic.
insert into public.doctor_clinics (
  id, doctor_id, clinic_id, verification_status, is_active,
  default_duration_minutes, default_slot_interval_minutes,
  default_buffer_before_minutes, default_buffer_after_minutes
) values
  -- Dr. Sharma @ Metro Health (standard 30m duration / 30m interval / 0m buffers)
  ('a1111111-0000-4000-8000-000000000001', 'd1111111-0000-4000-8000-000000000001', 'c1111111-0000-4000-8000-000000000001', 'approved', true, 30, 30, 0, 0),

  -- Dr. Sharma @ Sunrise Specialty (45m duration / 45m interval / 10m buffers)
  ('a1111111-0000-4000-8000-000000000002', 'd1111111-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002', 'approved', true, 45, 45, 10, 10),

  -- Dr. Patel @ Metro Health (30m duration / 30m interval / 5m buffers)
  ('a2222222-0000-4000-8000-000000000001', 'd2222222-0000-4000-8000-000000000002', 'c1111111-0000-4000-8000-000000000001', 'approved', true, 30, 30, 5, 5)
on conflict (doctor_id, clinic_id) do update
  set verification_status = excluded.verification_status,
      is_active = excluded.is_active,
      default_duration_minutes = excluded.default_duration_minutes,
      default_slot_interval_minutes = excluded.default_slot_interval_minutes,
      default_buffer_before_minutes = excluded.default_buffer_before_minutes,
      default_buffer_after_minutes = excluded.default_buffer_after_minutes;

-- 8. Doctor Consultation Services (4 rows)
-- Target: (doctor_clinic_id, specialization_id) unique constraint prevents duplicate services per discipline.
insert into public.doctor_clinic_services (
  id, doctor_clinic_id, specialization_id, display_name, description,
  consultation_fee, duration_minutes, slot_interval_minutes,
  buffer_before_minutes, buffer_after_minutes, is_active
) values
  -- Service 1: Inherits 30m/30m/0m/0m from Dr. Sharma's Metro Health affiliation
  ('f1111111-0000-4000-8000-000000000001',
   'a1111111-0000-4000-8000-000000000001',
   'e1111111-0000-4000-8000-000000000001',
   'General Physician Consultation',
   'Routine consultation and diagnosis for general symptoms',
   500.00, null, null, null, null, true),

  -- Service 2: Explicit override to 60-minute duration / 60-minute interval on same doctor-clinic
  ('f1111111-0000-4000-8000-000000000002',
   'a1111111-0000-4000-8000-000000000001',
   'e1111111-0000-4000-8000-000000000003',
   'Comprehensive Cardiac Evaluation',
   'Detailed cardiovascular assessment and preventive screening',
   1200.00, 60, 60, 10, 10, true),

  -- Service 3: Inherits 45m/45m/10m/10m from Dr. Sharma's Sunrise Clinic affiliation
  ('f1111111-0000-4000-8000-000000000003',
   'a1111111-0000-4000-8000-000000000002',
   'e1111111-0000-4000-8000-000000000001',
   'Specialty Medical Review',
   'Second opinion and ongoing chronic disease management',
   800.00, null, null, null, null, true),

  -- Service 4: Inherits 30m/30m/5m/5m from Dr. Patel's Metro Health affiliation
  ('f2222222-0000-4000-8000-000000000001',
   'a2222222-0000-4000-8000-000000000001',
   'e1111111-0000-4000-8000-000000000002',
   'Pediatric Consultation & Wellness',
   'Child health checkups, immunization review, and growth assessment',
   600.00, null, null, null, null, true)
on conflict (doctor_clinic_id, specialization_id) do update
  set display_name = excluded.display_name,
      description = excluded.description,
      consultation_fee = excluded.consultation_fee,
      duration_minutes = excluded.duration_minutes,
      slot_interval_minutes = excluded.slot_interval_minutes,
      buffer_before_minutes = excluded.buffer_before_minutes,
      buffer_after_minutes = excluded.buffer_after_minutes,
      is_active = excluded.is_active;

-- 9. Doctor Working Schedules (11 rows)
-- Target: (id) primary key.
-- Uses deterministic effective_from ('2025-01-01'); preserves existing effective_from on conflict.
insert into public.doctor_schedules (
  id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  -- Dr. Sharma at Metro Health (Monday, Wednesday, Friday 09:00 - 13:00)
  ('b1111111-0000-4000-8000-000000000001', 'a1111111-0000-4000-8000-000000000001', 1, '09:00', '13:00', '2025-01-01'::date, true),
  ('b1111111-0000-4000-8000-000000000002', 'a1111111-0000-4000-8000-000000000001', 3, '09:00', '13:00', '2025-01-01'::date, true),
  ('b1111111-0000-4000-8000-000000000003', 'a1111111-0000-4000-8000-000000000001', 5, '09:00', '13:00', '2025-01-01'::date, true),

  -- Dr. Sharma at Sunrise Specialty (Tuesday, Wednesday, Thursday 10:00 - 16:00)
  -- Note: Wednesday 10:00-14:00 intentionally overlaps with Metro Health schedule to prove cross-clinic booking exclusion.
  ('b1111111-0000-4000-8000-000000000004', 'a1111111-0000-4000-8000-000000000002', 2, '10:00', '16:00', '2025-01-01'::date, true),
  ('b1111111-0000-4000-8000-000000000005', 'a1111111-0000-4000-8000-000000000002', 4, '10:00', '16:00', '2025-01-01'::date, true),
  ('b1111111-0000-4000-8000-000000000006', 'a1111111-0000-4000-8000-000000000002', 3, '10:00', '14:00', '2025-01-01'::date, true),

  -- Dr. Patel at Metro Health (Monday through Friday 14:00 - 18:00)
  ('b2222222-0000-4000-8000-000000000001', 'a2222222-0000-4000-8000-000000000001', 1, '14:00', '18:00', '2025-01-01'::date, true),
  ('b2222222-0000-4000-8000-000000000002', 'a2222222-0000-4000-8000-000000000001', 2, '14:00', '18:00', '2025-01-01'::date, true),
  ('b2222222-0000-4000-8000-000000000003', 'a2222222-0000-4000-8000-000000000001', 3, '14:00', '18:00', '2025-01-01'::date, true),
  ('b2222222-0000-4000-8000-000000000004', 'a2222222-0000-4000-8000-000000000001', 4, '14:00', '18:00', '2025-01-01'::date, true),
  ('b2222222-0000-4000-8000-000000000005', 'a2222222-0000-4000-8000-000000000001', 5, '14:00', '18:00', '2025-01-01'::date, true)
on conflict (id) do update
  set doctor_clinic_id = excluded.doctor_clinic_id,
      weekday = excluded.weekday,
      starts_at_local = excluded.starts_at_local,
      ends_at_local = excluded.ends_at_local,
      effective_from = coalesce(public.doctor_schedules.effective_from, excluded.effective_from),
      effective_to = excluded.effective_to,
      is_active = excluded.is_active;

commit;
