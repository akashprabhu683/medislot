-- MEDISLOT Synthetic Demo Seed Data
-- =============================================================================
-- NOTICE: Synthetic demo data for local development, integration testing, and CI only.
-- - Contains NO real personal information, real patient records, or medical history.
-- - All email addresses use the reserved RFC 2606/6761 .example.medislot.test domain.
-- - All phone numbers use dummy RFC 3966 / synthetic E.164 formats.
-- - For production deployments, provisioning of real users MUST be performed via
--   Supabase Auth registration and trusted RPCs (e.g. bootstrap_patient_profile,
--   bootstrap_doctor_profile, review_doctor_affiliation).
-- =============================================================================

begin;

-- 1. Specializations
insert into public.specializations (id, name, description, is_active) values
  ('e1111111-0000-4000-8000-000000000001', 'General Medicine', 'Primary care and general medical consultations', true),
  ('e1111111-0000-4000-8000-000000000002', 'Pediatrics', 'Comprehensive healthcare for infants, children, and adolescents', true),
  ('e1111111-0000-4000-8000-000000000003', 'Cardiology', 'Heart health and cardiovascular system care', true),
  ('e1111111-0000-4000-8000-000000000004', 'Dermatology', 'Skin, hair, and nail health consultations', true)
on conflict (id) do update
  set name = excluded.name, description = excluded.description, is_active = excluded.is_active;

-- 2. Synthetic Clinics
-- Clinic 1: Instant booking mode
insert into public.clinics (
  id, name, description, address_line1, locality, city, state,
  postal_code, country_code, contact_phone, contact_email, timezone, is_active
) values (
  'c1111111-0000-4000-8000-000000000001',
  'Metro Health Center',
  'Multispecialty family clinic in central Bangalore',
  '100 Innovation Boulevard', 'Indiranagar', 'Bengaluru', 'Karnataka',
  '560038', 'IN', '+918020000001', 'contact@metro.example.medislot.test',
  'Asia/Kolkata', true
) on conflict (id) do update
  set name = excluded.name, timezone = excluded.timezone, is_active = excluded.is_active;

-- Clinic 2: Doctor-approval booking mode
insert into public.clinics (
  id, name, description, address_line1, locality, city, state,
  postal_code, country_code, contact_phone, contact_email, timezone, is_active
) values (
  'c2222222-0000-4000-8000-000000000002',
  'Sunrise Specialty Clinic',
  'Advanced consultation and specialty care in Chennai',
  '45 Marina Beach Road', 'Mylapore', 'Chennai', 'Tamil Nadu',
  '600004', 'IN', '+914420000002', 'contact@sunrise.example.medislot.test',
  'Asia/Kolkata', true
) on conflict (id) do update
  set name = excluded.name, timezone = excluded.timezone, is_active = excluded.is_active;

-- 3. Clinic Booking Policies
-- Clinic 1: Instant confirmation, 120-minute patient cancellation cutoff
insert into public.clinic_booking_policies (
  clinic_id, confirmation_mode, patient_cancellation_cutoff_minutes,
  pending_hold_minutes, policy_version
) values (
  'c1111111-0000-4000-8000-000000000001', 'instant', 120, 30, 1
) on conflict (clinic_id) do update
  set confirmation_mode = excluded.confirmation_mode,
      patient_cancellation_cutoff_minutes = excluded.patient_cancellation_cutoff_minutes;

-- Clinic 2: Doctor approval required, 60-minute patient cancellation cutoff
insert into public.clinic_booking_policies (
  clinic_id, confirmation_mode, patient_cancellation_cutoff_minutes,
  pending_hold_minutes, policy_version
) values (
  'c2222222-0000-4000-8000-000000000002', 'doctor_approval', 60, 30, 1
) on conflict (clinic_id) do update
  set confirmation_mode = excluded.confirmation_mode,
      patient_cancellation_cutoff_minutes = excluded.patient_cancellation_cutoff_minutes;

-- 4. Clinic Specializations
insert into public.clinic_specializations (clinic_id, specialization_id, is_active) values
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000001', true),
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000002', true),
  ('c1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000003', true),
  ('c2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000001', true),
  ('c2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000004', true)
on conflict (clinic_id, specialization_id) do nothing;

-- 5. Clinic Operating Sessions (Monday through Saturday, 09:00 to 18:00 local time)
insert into public.clinic_operating_sessions (
  id, clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  ('c1010000-0000-4000-8000-000000000001', 'c1111111-0000-4000-8000-000000000001', 1, '09:00', '18:00', current_date - interval '30 days', true),
  ('c1010000-0000-4000-8000-000000000002', 'c1111111-0000-4000-8000-000000000001', 2, '09:00', '18:00', current_date - interval '30 days', true),
  ('c1010000-0000-4000-8000-000000000003', 'c1111111-0000-4000-8000-000000000001', 3, '09:00', '18:00', current_date - interval '30 days', true),
  ('c1010000-0000-4000-8000-000000000004', 'c1111111-0000-4000-8000-000000000001', 4, '09:00', '18:00', current_date - interval '30 days', true),
  ('c1010000-0000-4000-8000-000000000005', 'c1111111-0000-4000-8000-000000000001', 5, '09:00', '18:00', current_date - interval '30 days', true),
  ('c1010000-0000-4000-8000-000000000006', 'c1111111-0000-4000-8000-000000000001', 6, '09:00', '18:00', current_date - interval '30 days', true),

  ('c2020000-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002', 1, '09:00', '18:00', current_date - interval '30 days', true),
  ('c2020000-0000-4000-8000-000000000002', 'c2222222-0000-4000-8000-000000000002', 2, '09:00', '18:00', current_date - interval '30 days', true),
  ('c2020000-0000-4000-8000-000000000003', 'c2222222-0000-4000-8000-000000000002', 3, '09:00', '18:00', current_date - interval '30 days', true),
  ('c2020000-0000-4000-8000-000000000004', 'c2222222-0000-4000-8000-000000000002', 4, '09:00', '18:00', current_date - interval '30 days', true),
  ('c2020000-0000-4000-8000-000000000005', 'c2222222-0000-4000-8000-000000000002', 5, '09:00', '18:00', current_date - interval '30 days', true),
  ('c2020000-0000-4000-8000-000000000006', 'c2222222-0000-4000-8000-000000000002', 6, '09:00', '18:00', current_date - interval '30 days', true)
on conflict (id) do update
  set starts_at_local = excluded.starts_at_local, ends_at_local = excluded.ends_at_local;

-- 6. Synthetic Auth Users (auth.users)
-- These accounts allow testing authentication-bound RLS flows in local/CI environments.
insert into auth.users (id, email, raw_user_meta_data) values
  ('d1111111-0000-4000-8000-000000000001', 'dr.sharma@example.medislot.test', '{"full_name":"Dr. Synthetic Sharma"}'::jsonb),
  ('d2222222-0000-4000-8000-000000000002', 'dr.patel@example.medislot.test', '{"full_name":"Dr. Synthetic Patel"}'::jsonb),
  ('ca111111-0000-4000-8000-000000000001', 'admin.metro@example.medislot.test', '{"full_name":"Admin Metro Clinic"}'::jsonb),
  ('ca222222-0000-4000-8000-000000000002', 'admin.sunrise@example.medislot.test', '{"full_name":"Admin Sunrise Clinic"}'::jsonb),
  ('ba111111-0000-4000-8000-000000000001', 'patient.alpha@example.medislot.test', '{"full_name":"Synthetic Patient Alpha"}'::jsonb),
  ('ba222222-0000-4000-8000-000000000002', 'patient.beta@example.medislot.test', '{"full_name":"Synthetic Patient Beta"}'::jsonb)
on conflict (id) do update
  set email = excluded.email;

-- 7. Identity Profiles
insert into public.profiles (id, full_name, email, phone_e164, is_active) values
  ('d1111111-0000-4000-8000-000000000001', 'Dr. Synthetic Sharma', 'dr.sharma@example.medislot.test', '+919876543210', true),
  ('d2222222-0000-4000-8000-000000000002', 'Dr. Synthetic Patel', 'dr.patel@example.medislot.test', '+919876543211', true),
  ('ca111111-0000-4000-8000-000000000001', 'Admin Metro Clinic', 'admin.metro@example.medislot.test', '+919876543201', true),
  ('ca222222-0000-4000-8000-000000000002', 'Admin Sunrise Clinic', 'admin.sunrise@example.medislot.test', '+919876543202', true),
  ('ba111111-0000-4000-8000-000000000001', 'Synthetic Patient Alpha', 'patient.alpha@example.medislot.test', '+919123456789', true),
  ('ba222222-0000-4000-8000-000000000002', 'Synthetic Patient Beta', 'patient.beta@example.medislot.test', '+919123456780', true)
on conflict (id) do update
  set full_name = excluded.full_name, email = excluded.email, phone_e164 = excluded.phone_e164, is_active = true;

-- 8. Assign Application Roles
insert into public.user_roles (profile_id, role_id)
select p.profile_id, r.id
from (values
  ('d1111111-0000-4000-8000-000000000001'::uuid, 'doctor'),
  ('d2222222-0000-4000-8000-000000000002'::uuid, 'doctor'),
  ('ca111111-0000-4000-8000-000000000001'::uuid, 'clinic_admin'),
  ('ca222222-0000-4000-8000-000000000002'::uuid, 'clinic_admin'),
  ('ba111111-0000-4000-8000-000000000001'::uuid, 'patient'),
  ('ba222222-0000-4000-8000-000000000002'::uuid, 'patient')
) as p(profile_id, role_name)
join public.roles r on r.name = p.role_name
on conflict (profile_id, role_id) do nothing;

-- 9. Clinic Administrators
insert into public.clinic_admins (id, profile_id, clinic_id, is_active) values
  ('ca010000-0000-4000-8000-000000000001', 'ca111111-0000-4000-8000-000000000001', 'c1111111-0000-4000-8000-000000000001', true),
  ('ca020000-0000-4000-8000-000000000002', 'ca222222-0000-4000-8000-000000000002', 'c2222222-0000-4000-8000-000000000002', true)
on conflict (id) do update
  set is_active = excluded.is_active;

-- 10. Patients
insert into public.patients (id, profile_id, full_name, email, phone_e164, is_active) values
  ('ba111111-0000-4000-8000-000000000001', 'ba111111-0000-4000-8000-000000000001', 'Synthetic Patient Alpha', 'patient.alpha@example.medislot.test', '+919123456789', true),
  ('ba222222-0000-4000-8000-000000000002', 'ba222222-0000-4000-8000-000000000002', 'Synthetic Patient Beta', 'patient.beta@example.medislot.test', '+919123456780', true)
on conflict (profile_id) do update
  set full_name = excluded.full_name, email = excluded.email, phone_e164 = excluded.phone_e164;

-- 11. Doctors
insert into public.doctors (id, profile_id, professional_title, bio, is_active) values
  ('d1111111-0000-4000-8000-000000000001', 'd1111111-0000-4000-8000-000000000001', 'MD, Senior Physician', 'Practicing internal and preventive medicine across Metro and Sunrise clinics.', true),
  ('d2222222-0000-4000-8000-000000000002', 'd2222222-0000-4000-8000-000000000002', 'MD, Consultant Pediatrician', 'Specialist in pediatric care, developmental milestones, and child wellness.', true)
on conflict (profile_id) do update
  set professional_title = excluded.professional_title, bio = excluded.bio, is_active = true;

-- 12. Doctor Specializations
insert into public.doctor_specializations (doctor_id, specialization_id) values
  ('d1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000001'),
  ('d1111111-0000-4000-8000-000000000001', 'e1111111-0000-4000-8000-000000000003'),
  ('d2222222-0000-4000-8000-000000000002', 'e1111111-0000-4000-8000-000000000002')
on conflict (doctor_id, specialization_id) do nothing;

-- 13. Doctor-Clinic Affiliations
-- Dr. Sharma is affiliated with BOTH Clinic 1 and Clinic 2 (proves cross-clinic scheduling defaults)
insert into public.doctor_clinics (
  id, doctor_id, clinic_id, verification_status, is_active,
  default_duration_minutes, default_slot_interval_minutes,
  default_buffer_before_minutes, default_buffer_after_minutes
) values
  -- Dr. Sharma @ Metro Health (standard 30m / 30m / 0m / 0m defaults)
  ('a1111111-0000-4000-8000-000000000001', 'd1111111-0000-4000-8000-000000000001', 'c1111111-0000-4000-8000-000000000001', 'approved', true, 30, 30, 0, 0),
  -- Dr. Sharma @ Sunrise Specialty (45m / 45m / 10m / 10m defaults)
  ('a1111111-0000-4000-8000-000000000002', 'd1111111-0000-4000-8000-000000000001', 'c2222222-0000-4000-8000-000000000002', 'approved', true, 45, 45, 10, 10),
  -- Dr. Patel @ Metro Health (30m / 30m / 5m / 5m defaults)
  ('a2222222-0000-4000-8000-000000000001', 'd2222222-0000-4000-8000-000000000002', 'c1111111-0000-4000-8000-000000000001', 'approved', true, 30, 30, 5, 5)
on conflict (id) do update
  set verification_status = excluded.verification_status,
      is_active = excluded.is_active,
      default_duration_minutes = excluded.default_duration_minutes,
      default_slot_interval_minutes = excluded.default_slot_interval_minutes,
      default_buffer_before_minutes = excluded.default_buffer_before_minutes,
      default_buffer_after_minutes = excluded.default_buffer_after_minutes;

-- 14. Doctor Services
-- Demonstrates inheritance (NULL columns) and service-specific overrides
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
on conflict (id) do update
  set display_name = excluded.display_name,
      consultation_fee = excluded.consultation_fee,
      duration_minutes = excluded.duration_minutes,
      slot_interval_minutes = excluded.slot_interval_minutes,
      buffer_before_minutes = excluded.buffer_before_minutes,
      buffer_after_minutes = excluded.buffer_after_minutes,
      is_active = excluded.is_active;

-- 15. Doctor Working Schedules
-- Dr. Sharma at Metro Health (Monday, Wednesday, Friday 09:00 - 13:00)
insert into public.doctor_schedules (
  id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  ('b1111111-0000-4000-8000-000000000001', 'a1111111-0000-4000-8000-000000000001', 1, '09:00', '13:00', current_date - interval '30 days', true),
  ('b1111111-0000-4000-8000-000000000002', 'a1111111-0000-4000-8000-000000000001', 3, '09:00', '13:00', current_date - interval '30 days', true),
  ('b1111111-0000-4000-8000-000000000003', 'a1111111-0000-4000-8000-000000000001', 5, '09:00', '13:00', current_date - interval '30 days', true)
on conflict (id) do update
  set starts_at_local = excluded.starts_at_local, ends_at_local = excluded.ends_at_local;

-- Dr. Sharma at Sunrise Specialty (Tuesday, Wednesday, Thursday 10:00 - 16:00)
-- Note: Wednesday 10:00-14:00 intentionally overlaps with Metro Health schedule to prove cross-clinic booking exclusion.
insert into public.doctor_schedules (
  id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  ('b1111111-0000-4000-8000-000000000004', 'a1111111-0000-4000-8000-000000000002', 2, '10:00', '16:00', current_date - interval '30 days', true),
  ('b1111111-0000-4000-8000-000000000005', 'a1111111-0000-4000-8000-000000000002', 4, '10:00', '16:00', current_date - interval '30 days', true),
  ('b1111111-0000-4000-8000-000000000006', 'a1111111-0000-4000-8000-000000000002', 3, '10:00', '14:00', current_date - interval '30 days', true)
on conflict (id) do update
  set starts_at_local = excluded.starts_at_local, ends_at_local = excluded.ends_at_local;

-- Dr. Patel at Metro Health (Monday through Friday 14:00 - 18:00)
insert into public.doctor_schedules (
  id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, is_active
) values
  ('b2222222-0000-4000-8000-000000000001', 'a2222222-0000-4000-8000-000000000001', 1, '14:00', '18:00', current_date - interval '30 days', true),
  ('b2222222-0000-4000-8000-000000000002', 'a2222222-0000-4000-8000-000000000001', 2, '14:00', '18:00', current_date - interval '30 days', true),
  ('b2222222-0000-4000-8000-000000000003', 'a2222222-0000-4000-8000-000000000001', 3, '14:00', '18:00', current_date - interval '30 days', true),
  ('b2222222-0000-4000-8000-000000000004', 'a2222222-0000-4000-8000-000000000001', 4, '14:00', '18:00', current_date - interval '30 days', true),
  ('b2222222-0000-4000-8000-000000000005', 'a2222222-0000-4000-8000-000000000001', 5, '14:00', '18:00', current_date - interval '30 days', true)
on conflict (id) do update
  set starts_at_local = excluded.starts_at_local, ends_at_local = excluded.ends_at_local;

commit;
