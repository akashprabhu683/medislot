-- =============================================================================
-- MEDISLOT Hosted Catalog Seed — Phase 1: Independent Facilities & Catalog
-- =============================================================================
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Dependencies: Schema Migrations 01–17 applied. ZERO external auth/doctor prerequisites.
-- Environment: Controlled Educational Demonstration Seed (NOT for production use)
--
-- Contents:
--   1. Medical Specializations (4 rows)
--   2. Demonstration Clinics (2 rows)
--   3. Clinic Booking Policies (2 rows)
--   4. Clinic-Specialization Offerings (5 rows)
--   5. Clinic Operating Sessions (12 rows)
-- Total Records: 25 rows
--
-- Safety & Idempotency Rules:
-- 1. NO direct inserts into auth.users.
-- 2. Fixed deterministic effective dates ('2025-01-01') preserving existing values on conflict.
-- 3. Correct conflict targets covering natural keys and all inserted payload columns.
-- =============================================================================

begin;

-- 1. Medical Specializations (4 rows)
insert into public.specializations (id, name, description, is_active) values
  ('e1111111-0000-4000-8000-000000000001', 'General Medicine', 'Primary care and general medical consultations', true),
  ('e1111111-0000-4000-8000-000000000002', 'Pediatrics', 'Comprehensive healthcare for infants, children, and adolescents', true),
  ('e1111111-0000-4000-8000-000000000003', 'Cardiology', 'Heart health and cardiovascular system care', true),
  ('e1111111-0000-4000-8000-000000000004', 'Dermatology', 'Skin, hair, and nail health consultations', true)
on conflict (id) do update
  set name = excluded.name,
      description = excluded.description,
      is_active = excluded.is_active;

-- 2. Demonstration Clinics (2 rows)
-- Clinic 1: Instant booking mode
insert into public.clinics (
  id, name, description, address_line1, address_line2, locality, city, state,
  postal_code, country_code, contact_phone, contact_email, timezone, is_active
) values (
  'c1111111-0000-4000-8000-000000000001',
  'Metro Health Center',
  'Multispecialty family clinic in central Bangalore',
  '100 Innovation Boulevard', null, 'Indiranagar', 'Bengaluru', 'Karnataka',
  '560038', 'IN', '+918020000001', 'contact@metro.example.medislot.test',
  'Asia/Kolkata', true
) on conflict (id) do update
  set name = excluded.name,
      description = excluded.description,
      address_line1 = excluded.address_line1,
      address_line2 = excluded.address_line2,
      locality = excluded.locality,
      city = excluded.city,
      state = excluded.state,
      postal_code = excluded.postal_code,
      country_code = excluded.country_code,
      contact_phone = excluded.contact_phone,
      contact_email = excluded.contact_email,
      timezone = excluded.timezone,
      is_active = excluded.is_active;

-- Clinic 2: Doctor-approval booking mode
insert into public.clinics (
  id, name, description, address_line1, address_line2, locality, city, state,
  postal_code, country_code, contact_phone, contact_email, timezone, is_active
) values (
  'c2222222-0000-4000-8000-000000000002',
  'Sunrise Specialty Clinic',
  'Advanced consultation and specialty care in Chennai',
  '45 Marina Beach Road', null, 'Mylapore', 'Chennai', 'Tamil Nadu',
  '600004', 'IN', '+914420000002', 'contact@sunrise.example.medislot.test',
  'Asia/Kolkata', true
) on conflict (id) do update
  set name = excluded.name,
      description = excluded.description,
      address_line1 = excluded.address_line1,
      address_line2 = excluded.address_line2,
      locality = excluded.locality,
      city = excluded.city,
      state = excluded.state,
      postal_code = excluded.postal_code,
      country_code = excluded.country_code,
      contact_phone = excluded.contact_phone,
      contact_email = excluded.contact_email,
      timezone = excluded.timezone,
      is_active = excluded.is_active;

-- 3. Clinic Booking Policies (2 rows)
-- Clinic 1: Instant confirmation, 120-minute patient cancellation cutoff
insert into public.clinic_booking_policies (
  clinic_id, confirmation_mode, patient_cancellation_cutoff_minutes,
  pending_hold_minutes, policy_version
) values (
  'c1111111-0000-4000-8000-000000000001', 'instant', 120, 30, 1
) on conflict (clinic_id) do update
  set confirmation_mode = excluded.confirmation_mode,
      patient_cancellation_cutoff_minutes = excluded.patient_cancellation_cutoff_minutes,
      pending_hold_minutes = excluded.pending_hold_minutes,
      policy_version = excluded.policy_version;

-- Clinic 2: Doctor approval required, 60-minute patient cancellation cutoff
insert into public.clinic_booking_policies (
  clinic_id, confirmation_mode, patient_cancellation_cutoff_minutes,
  pending_hold_minutes, policy_version
) values (
  'c2222222-0000-4000-8000-000000000002', 'doctor_approval', 60, 30, 1
) on conflict (clinic_id) do update
  set confirmation_mode = excluded.confirmation_mode,
      patient_cancellation_cutoff_minutes = excluded.patient_cancellation_cutoff_minutes,
      pending_hold_minutes = excluded.pending_hold_minutes,
      policy_version = excluded.policy_version;

-- 4. Clinic Specialization Offerings (5 rows)
insert into public.clinic_specializations (clinic_id, specialization_id, is_active) values
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000001', true),
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000002', true),
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000003', true),
  ('c2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000001', true),
  ('c2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000004', true)
on conflict (clinic_id, specialization_id) do update
  set is_active = excluded.is_active;

-- 5. Clinic Operating Sessions (12 rows: Monday through Saturday, 09:00 to 18:00 local time)
-- Uses deterministic effective_from ('2025-01-01'); preserves existing effective_from on conflict.
insert into public.clinic_operating_sessions (
  id, clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  -- Metro Health Center (c1)
  ('c1010000-0000-4000-8000-000000000001', 'c1111111-0000-4000-8000-000000000001', 1, '09:00', '18:00', '2025-01-01'::date, true),
  ('c1010000-0000-4000-8000-000000000002', 'c1111111-0000-4000-8000-000000000001', 2, '09:00', '18:00', '2025-01-01'::date, true),
  ('c1010000-0000-4000-8000-000000000003', 'c1111111-0000-4000-8000-000000000001', 3, '09:00', '18:00', '2025-01-01'::date, true),
  ('c1010000-0000-4000-8000-000000000004', 'c1111111-0000-4000-8000-000000000001', 4, '09:00', '18:00', '2025-01-01'::date, true),
  ('c1010000-0000-4000-8000-000000000005', 'c1111111-0000-4000-8000-000000000001', 5, '09:00', '18:00', '2025-01-01'::date, true),
  ('c1010000-0000-4000-8000-000000000006', 'c1111111-0000-4000-8000-000000000001', 6, '09:00', '18:00', '2025-01-01'::date, true),

  -- Sunrise Specialty Clinic (c2)
  ('c2020000-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002', 1, '09:00', '18:00', '2025-01-01'::date, true),
  ('c2020000-0000-4000-8000-000000000002', 'c2222222-0000-4000-8000-000000000002', 2, '09:00', '18:00', '2025-01-01'::date, true),
  ('c2020000-0000-4000-8000-000000000003', 'c2222222-0000-4000-8000-000000000002', 3, '09:00', '18:00', '2025-01-01'::date, true),
  ('c2020000-0000-4000-8000-000000000004', 'c2222222-0000-4000-8000-000000000002', 4, '09:00', '18:00', '2025-01-01'::date, true),
  ('c2020000-0000-4000-8000-000000000005', 'c2222222-0000-4000-8000-000000000002', 5, '09:00', '18:00', '2025-01-01'::date, true),
  ('c2020000-0000-4000-8000-000000000006', 'c2222222-0000-4000-8000-000000000002', 6, '09:00', '18:00', '2025-01-01'::date, true)
on conflict (id) do update
  set clinic_id = excluded.clinic_id,
      weekday = excluded.weekday,
      starts_at_local = excluded.starts_at_local,
      ends_at_local = excluded.ends_at_local,
      effective_from = coalesce(public.clinic_operating_sessions.effective_from, excluded.effective_from),
      effective_to = excluded.effective_to,
      is_active = excluded.is_active;

commit;
