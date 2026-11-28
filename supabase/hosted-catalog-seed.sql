-- =============================================================================
-- MEDISLOT Hosted Catalog & Scheduling Seed (Combined Phase 1 & Phase 2)
-- =============================================================================
-- Target: Hosted Supabase PostgreSQL 17 (medislot / wscobdchavyfrwqmagso)
-- Environment: Controlled Educational Demonstration Seed (NOT for production use)
-- Purpose: Populates the non-auth catalog, clinic facilities, operating sessions,
--          doctor affiliations, consultation services, and recurring schedules
--          required for public discovery and availability slot calculation.
--
-- STRICT RULES:
-- 1. NO direct inserts into auth.users.
-- 2. NO patient, doctor, or admin Auth user creation through SQL.
-- 3. Idempotent: ON CONFLICT DO UPDATE / DO NOTHING aligned with unique constraints.
-- 4. Independent Transactions: Phase 1 and Phase 2 run in separate transactions.
--    Phase 1 commits independently of Phase 2.
-- 5. Fixed deterministic effective dates ('2025-01-01'); preserves existing dates.
-- 6. Foreign Key Prerequisite:
--    Phase 2 requires that doctor records for Dr. Anita Sharma
--    ('d1111111-0000-4000-8000-000000000001') and Dr. Rajesh Patel
--    ('d2222222-0000-4000-8000-000000000002') exist in public.doctors.
--
-- Individual scripts available at:
--   - Phase 1: supabase/hosted-catalog-seed-phase1.sql
--   - Phase 2: supabase/hosted-catalog-seed-phase2.sql
-- =============================================================================


-- =============================================================================
-- TRANSACTION 1: PHASE 1 CATALOG & FACILITIES (INDEPENDENT)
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


-- =============================================================================
-- TRANSACTION 2: PHASE 2 DOCTOR CATALOG, AFFILIATIONS & SCHEDULES (APPROACH B)
-- =============================================================================
-- PREREQUISITE: Doctor records for Dr. Anita Sharma and Dr. Rajesh Patel must exist
-- in public.doctors (resolved via profiles.email) before this transaction runs.
-- =============================================================================

begin;

do $$
declare
    -- Resolved Doctor IDs
    v_doc_sharma_id uuid;
    v_doc_patel_id  uuid;
    v_count integer;

    -- Canonical Clinic IDs (Phase 1 Seed)
    c_metro_id   constant uuid := 'c1111111-0000-4000-8000-000000000001';
    c_sunrise_id constant uuid := 'c2222222-0000-4000-8000-000000000002';

    -- Canonical Specialization IDs (Phase 1 Seed)
    c_spec_genmed_id constant uuid := 'e1111111-0000-4000-8000-000000000001';
    c_spec_peds_id   constant uuid := 'e1111111-0000-4000-8000-000000000002';
    c_spec_cardio_id constant uuid := 'e1111111-0000-4000-8000-000000000003';

    -- Canonical Affiliation IDs
    c_aff_sharma_metro   constant uuid := 'a1111111-0000-4000-8000-000000000001';
    c_aff_sharma_sunrise constant uuid := 'a1111111-0000-4000-8000-000000000002';
    c_aff_patel_metro    constant uuid := 'a2222222-0000-4000-8000-000000000001';

    -- Inspection & loop variables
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
    v_sched_overlap_count integer;
    v_sched_conflict_id uuid;
    v_existing_sched record;
begin
    -- 1. Dynamic Doctor Identity Resolution
    select count(*), (array_agg(d.id order by d.id))[1] into v_count, v_doc_sharma_id
    from public.doctors d
    join public.profiles p on p.id = d.profile_id
    join auth.users au on au.id = p.id
    where lower(trim(au.email)) = 'dr.sharma@example.medislot.test';

    if v_count <> 1 or v_doc_sharma_id is null then
        raise exception 'SEED HALT: Expected exactly 1 doctor record for Dr. Sharma, found %', v_count;
    end if;

    select count(*), (array_agg(d.id order by d.id))[1] into v_count, v_doc_patel_id
    from public.doctors d
    join public.profiles p on p.id = d.profile_id
    join auth.users au on au.id = p.id
    where lower(trim(au.email)) = 'dr.patel@example.medislot.test';

    if v_count <> 1 or v_doc_patel_id is null then
        raise exception 'SEED HALT: Expected exactly 1 doctor record for Dr. Patel, found %', v_count;
    end if;

    -- 2. Doctor Specializations (3 rows)
    insert into public.doctor_specializations (doctor_id, specialization_id) values
        (v_doc_sharma_id, c_spec_genmed_id),
        (v_doc_sharma_id, c_spec_cardio_id),
        (v_doc_patel_id, c_spec_peds_id)
    on conflict (doctor_id, specialization_id) do nothing;

    -- 3. Doctor-Clinic Affiliations & Scheduling Defaults (3 rows)
    for rec_aff in
        select c_aff_sharma_metro as aff_id, v_doc_sharma_id as doc_id, c_metro_id as clinic_id, 30 as dur, 30 as intvl, 0 as b_bef, 0 as b_aft union all
        select c_aff_sharma_sunrise, v_doc_sharma_id, c_sunrise_id, 45, 45, 10, 10 union all
        select c_aff_patel_metro, v_doc_patel_id, c_metro_id, 30, 30, 5, 5
    loop
        select id, verification_status, is_active,
               default_duration_minutes, default_slot_interval_minutes,
               default_buffer_before_minutes, default_buffer_after_minutes
        into v_existing_aff
        from public.doctor_clinics
        where doctor_id = rec_aff.doc_id and clinic_id = rec_aff.clinic_id;

        if v_existing_aff.id is null then
            insert into public.doctor_clinics (
                id, doctor_id, clinic_id, verification_status, is_active,
                default_duration_minutes, default_slot_interval_minutes,
                default_buffer_before_minutes, default_buffer_after_minutes
            ) values (
                rec_aff.aff_id, rec_aff.doc_id, rec_aff.clinic_id, 'approved', true,
                rec_aff.dur, rec_aff.intvl, rec_aff.b_bef, rec_aff.b_aft
            );
        else
            if v_existing_aff.id is distinct from rec_aff.aff_id then
                raise exception 'AFFILIATION ID MISMATCH: Affiliation for doctor % and clinic % has ID %, expected %',
                    rec_aff.doc_id, rec_aff.clinic_id, v_existing_aff.id, rec_aff.aff_id;
            end if;
            if v_existing_aff.verification_status is distinct from 'approved' or v_existing_aff.is_active is not true then
                raise exception 'AFFILIATION STATUS CONFLICT: Affiliation % status is "%", active=%. Refusing silent overwrite.',
                    v_existing_aff.id, v_existing_aff.verification_status, v_existing_aff.is_active;
            end if;
            if v_existing_aff.default_duration_minutes is distinct from rec_aff.dur or
               v_existing_aff.default_slot_interval_minutes is distinct from rec_aff.intvl or
               v_existing_aff.default_buffer_before_minutes is distinct from rec_aff.b_bef or
               v_existing_aff.default_buffer_after_minutes is distinct from rec_aff.b_aft then
                raise exception 'AFFILIATION DEFAULTS DRIFT: Affiliation % scheduling defaults differ from planned parameters. Refusing silent overwrite.',
                    v_existing_aff.id;
            end if;
        end if;
    end loop;

    -- 4. Doctor Consultation Services (4 rows)
    for rec_srv in
        select 'f1111111-0000-4000-8000-000000000001'::uuid as srv_id, c_aff_sharma_metro as aff_id, c_spec_genmed_id as spec_id, 'General Physician Consultation'::text as name, 'Routine consultation and diagnosis for general symptoms'::text as descrip, 500.00::numeric(10,2) as fee, null::integer as dur, null::integer as intvl, null::integer as b_bef, null::integer as b_aft union all
        select 'f1111111-0000-4000-8000-000000000002'::uuid, c_aff_sharma_metro, c_spec_cardio_id, 'Comprehensive Cardiac Evaluation', 'Detailed cardiovascular assessment and preventive screening', 1200.00::numeric(10,2), 60, 60, 10, 10 union all
        select 'f1111111-0000-4000-8000-000000000003'::uuid, c_aff_sharma_sunrise, c_spec_genmed_id, 'Specialty Medical Review', 'Second opinion and ongoing chronic disease management', 800.00::numeric(10,2), null, null, null, null union all
        select 'f2222222-0000-4000-8000-000000000001'::uuid, c_aff_patel_metro, c_spec_peds_id, 'Pediatric Consultation & Wellness', 'Child health checkups, immunization review, and growth assessment', 600.00::numeric(10,2), null, null, null, null
    loop
        select count(*) into v_s_conflict_count
        from public.doctor_clinic_services
        where id = rec_srv.srv_id
          and (doctor_clinic_id is distinct from rec_srv.aff_id or specialization_id is distinct from rec_srv.spec_id);

        if v_s_conflict_count > 0 then
            raise exception 'SERVICE ID COLLISION: Service ID % is already occupied by an unrelated doctor_clinic/specialization.', rec_srv.srv_id;
        end if;

        select id, display_name, description, consultation_fee,
               duration_minutes, slot_interval_minutes, buffer_before_minutes, buffer_after_minutes, is_active
        into v_s_id, v_s_name, v_s_desc, v_s_fee, v_s_dur, v_s_intvl, v_s_b_bef, v_s_b_aft, v_s_act
        from public.doctor_clinic_services
        where doctor_clinic_id = rec_srv.aff_id and specialization_id = rec_srv.spec_id;

        if v_s_id is null then
            insert into public.doctor_clinic_services (
                id, doctor_clinic_id, specialization_id, display_name, description,
                consultation_fee, duration_minutes, slot_interval_minutes,
                buffer_before_minutes, buffer_after_minutes, is_active
            ) values (
                rec_srv.srv_id, rec_srv.aff_id, rec_srv.spec_id, rec_srv.name, rec_srv.descrip,
                rec_srv.fee, rec_srv.dur, rec_srv.intvl, rec_srv.b_bef, rec_srv.b_aft, true
            );
        else
            if v_s_id is distinct from rec_srv.srv_id then
                raise exception 'SERVICE ID MISMATCH: Natural service (% / %) has ID %, expected %',
                    rec_srv.aff_id, rec_srv.spec_id, v_s_id, rec_srv.srv_id;
            end if;
            if v_s_name is distinct from rec_srv.name or
               v_s_desc is distinct from rec_srv.descrip or
               v_s_fee is distinct from rec_srv.fee or
               v_s_dur is distinct from rec_srv.dur or
               v_s_intvl is distinct from rec_srv.intvl or
               v_s_b_bef is distinct from rec_srv.b_bef or
               v_s_b_aft is distinct from rec_srv.b_aft or
               v_s_act is not true then
                raise exception 'SERVICE CONFIGURATION DRIFT: Service % ("%") has drifting configuration parameters. Refusing silent overwrite.',
                    v_s_id, rec_srv.name;
            end if;
        end if;
    end loop;

    -- 5. Doctor Working Schedules (11 rows)
    for rec_sched in
        select 'b1111111-0000-4000-8000-000000000001'::uuid as sched_id, c_aff_sharma_metro as aff_id, 1 as wd, '09:00:00'::time as s_time, '13:00:00'::time as e_time, '2025-01-01'::date as eff_from, null::date as eff_to union all
        select 'b1111111-0000-4000-8000-000000000002'::uuid, c_aff_sharma_metro, 3, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b1111111-0000-4000-8000-000000000003'::uuid, c_aff_sharma_metro, 5, '09:00:00'::time, '13:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b1111111-0000-4000-8000-000000000004'::uuid, c_aff_sharma_sunrise, 2, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b1111111-0000-4000-8000-000000000005'::uuid, c_aff_sharma_sunrise, 4, '10:00:00'::time, '16:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b1111111-0000-4000-8000-000000000006'::uuid, c_aff_sharma_sunrise, 3, '10:00:00'::time, '14:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b2222222-0000-4000-8000-000000000001'::uuid, c_aff_patel_metro, 1, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b2222222-0000-4000-8000-000000000002'::uuid, c_aff_patel_metro, 2, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b2222222-0000-4000-8000-000000000003'::uuid, c_aff_patel_metro, 3, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b2222222-0000-4000-8000-000000000004'::uuid, c_aff_patel_metro, 4, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date union all
        select 'b2222222-0000-4000-8000-000000000005'::uuid, c_aff_patel_metro, 5, '14:00:00'::time, '18:00:00'::time, '2025-01-01'::date, null::date
    loop
        -- Unconditional check for intra-affiliation schedule collision with effective date range filtering
        select count(*), (array_agg(id order by id))[1] into v_sched_overlap_count, v_sched_conflict_id
        from public.doctor_schedules
        where doctor_clinic_id = rec_sched.aff_id
          and weekday = rec_sched.wd
          and is_active = true
          and id is distinct from rec_sched.sched_id
          and starts_at_local < rec_sched.e_time
          and ends_at_local > rec_sched.s_time
          and effective_from <= coalesce(rec_sched.eff_to, 'infinity'::date)
          and coalesce(effective_to, 'infinity'::date) >= rec_sched.eff_from;

        if v_sched_overlap_count > 0 then
            raise exception 'FATAL SCHEDULE COLLISION: An active schedule (%) collides with proposed schedule % (Affiliation %, Weekday %, %-%, effective from %)',
                v_sched_conflict_id, rec_sched.sched_id, rec_sched.aff_id, rec_sched.wd, rec_sched.s_time, rec_sched.e_time, rec_sched.eff_from;
        end if;

        select id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from, effective_to, is_active
        into v_existing_sched
        from public.doctor_schedules
        where id = rec_sched.sched_id;

        if v_existing_sched.id is null then
            insert into public.doctor_schedules (
                id, doctor_clinic_id, weekday, starts_at_local, ends_at_local,
                effective_from, effective_to, is_active
            ) values (
                rec_sched.sched_id, rec_sched.aff_id, rec_sched.wd, rec_sched.s_time, rec_sched.e_time,
                rec_sched.eff_from, rec_sched.eff_to, true
            );
        else
            if v_existing_sched.doctor_clinic_id is distinct from rec_sched.aff_id or
               v_existing_sched.weekday is distinct from rec_sched.wd or
               v_existing_sched.starts_at_local is distinct from rec_sched.s_time or
               v_existing_sched.ends_at_local is distinct from rec_sched.e_time or
               v_existing_sched.effective_from is distinct from rec_sched.eff_from or
               v_existing_sched.effective_to is distinct from rec_sched.eff_to or
               v_existing_sched.is_active is not true then
                raise exception 'SCHEDULE CONFIGURATION DRIFT: Schedule % exists with drifting configuration. Refusing silent overwrite.',
                    v_existing_sched.id;
            end if;
        end if;
    end loop;
end $$;

commit;
