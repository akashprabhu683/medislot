#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL database}"

PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

# Minimal Supabase Auth compatibility surface for schema-only CI validation.
"${PSQL[@]}" <<'SQL'
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
-- Test-only compatibility stub for Supabase's managed event-trigger function
-- referenced by 20261115144718_harden_anonymous_rpc_execution.sql.
create or replace function public.rls_auto_enable() returns event_trigger
language plpgsql as $$
begin
  null;
end;
$$;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;
SQL

for migration in supabase/migrations/*.sql; do
  echo "Applying $migration"
  "${PSQL[@]}" -f "$migration"
done

"${PSQL[@]}" <<'SQL'
do $$
declare
  actual_count integer;
  rls_count integer;
  -- 29 core schema tables + public.notifications = 30 public base tables
  expected_count constant integer := 30;
begin
  select count(*) into actual_count
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';

  if actual_count <> expected_count then
    raise exception 'Expected % public base tables, found %', expected_count, actual_count;
  end if;

  select count(*) into rls_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity;

  if rls_count <> expected_count then
    raise exception 'Expected RLS on % tables, found %', expected_count, rls_count;
  end if;

  -- Remaining deferred tables (notifications was implemented in 20261130170000_persistent_notifications.sql)
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'organizations', 'organization_admins', 'clinic_contacts',
        'clinic_facilities', 'doctor_documents',
        'doctor_verification_requests', 'doctor_clinic_service_schedules',
        'notification_logs', 'clinic_reminder_settings',
        'clinic_reminder_intervals', 'appointment_waitlist',
        'waitlist_offers', 'doctor_reviews', 'clinic_reviews'
      )
  ) then
    raise exception 'A deferred table was created in the Week 01 core schema';
  end if;

  if (select count(*) from public.roles) <> 3 then
    raise exception 'Expected exactly the three approved application roles';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'patients'
      and column_name = 'profile_id' and is_nullable = 'NO'
  ) then
    raise exception 'patients.profile_id must be NOT NULL';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'doctor_booking_claims'
      and indexdef ilike '%UNIQUE%' and indexdef ilike '%appointment_id%'
  ) then
    raise exception 'doctor_booking_claims must have a unique appointment_id';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'slot_reservations'
      and indexdef ilike '%UNIQUE%' and indexdef ilike '%appointment_id%'
  ) then
    raise exception 'slot_reservations must have a unique appointment_id';
  end if;

  if has_table_privilege('anon', 'public.appointments', 'SELECT')
     or has_table_privilege('anon', 'public.clinics', 'SELECT')
     or has_table_privilege('authenticated', 'public.appointments', 'INSERT')
     or has_table_privilege('authenticated', 'public.doctor_booking_claims', 'UPDATE') then
    raise exception 'Browser roles must not receive direct appointment/claim or anonymous base-table privileges';
  end if;

  if not has_table_privilege('anon', 'public.public_clinics', 'SELECT')
     or not has_table_privilege('authenticated', 'public.public_doctor_services', 'SELECT') then
    raise exception 'Safe public discovery views must be readable by anon/authenticated';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE') then
    raise exception 'Profile updates must be restricted to approved non-credential columns';
  end if;

  if (select count(*) from pg_policies where schemaname = 'public') < 20 then
    raise exception 'Expected explicit RLS policies for user-scoped reads';
  end if;

  if has_function_privilege('anon', 'public.bootstrap_patient_profile(text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.bootstrap_patient_profile(text,text)', 'EXECUTE') then
    raise exception 'Patient bootstrap must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.bootstrap_doctor_profile(text,text,text,text,uuid,uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.bootstrap_doctor_profile(text,text,text,text,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'Doctor bootstrap must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.review_doctor_affiliation(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.review_doctor_affiliation(uuid,text,text)', 'EXECUTE') then
    raise exception 'Doctor affiliation review must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.list_pending_doctor_affiliations()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.list_pending_doctor_affiliations()', 'EXECUTE') then
    raise exception 'Pending affiliation listing must be callable only by authenticated users';
  end if;

  if not has_function_privilege('anon', 'public.get_service_availability(uuid,date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_service_availability(uuid,date)', 'EXECUTE') then
    raise exception 'Service availability must be callable by anon and authenticated users';
  end if;

  if has_function_privilege('anon', 'public.create_appointment(uuid,timestamptz,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.create_appointment(uuid,timestamptz,text)', 'EXECUTE') then
    raise exception 'Appointment creation must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.approve_appointment(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.approve_appointment(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.reject_appointment(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.reject_appointment(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._resolve_pending_appointment(uuid,text,text)', 'EXECUTE') then
    raise exception 'Approval/rejection commands must be authenticated-only; internal resolver must remain private';
  end if;

  if has_function_privilege('anon', 'public.cancel_appointment(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.cancel_appointment(uuid,text,text)', 'EXECUTE') then
    raise exception 'Appointment cancellation must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.reschedule_appointment(uuid,timestamptz,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.reschedule_appointment(uuid,timestamptz,text,text)', 'EXECUTE') then
    raise exception 'Appointment rescheduling must be callable only by authenticated users';
  end if;

  if has_function_privilege('anon', 'public.expire_pending_appointments(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.expire_pending_appointments(integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.expire_pending_appointments(integer)', 'EXECUTE') then
    raise exception 'Pending expiry worker must be executable only by service_role';
  end if;

  if has_function_privilege('anon', 'public.complete_appointment(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.complete_appointment(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._mark_appointment_outcome(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_appointment_no_show(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mark_appointment_no_show(uuid)', 'EXECUTE') then
    raise exception 'Completion/no-show commands must be authenticated-only; internal resolver must remain private';
  end if;

  if has_function_privilege('anon', 'public.provision_clinic_admin(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.provision_clinic_admin(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.provision_clinic_admin(uuid,uuid)', 'EXECUTE') then
    raise exception 'Clinic-admin provisioning must be executable only by service_role';
  end if;
end
$$;
SQL

echo "MEDISLOT core schema verification passed."


# Exercise trusted patient bootstrap with a synthetic Auth identity. This uses
# a transaction-local JWT subject and rolls all fixture data back afterward.
"${PSQL[@]}" <<'SQL'
insert into auth.users (id, email)
values ('10000000-0000-4000-8000-000000000001', 'ci.patient@example.test');

begin;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
set local role authenticated;
select public.bootstrap_patient_profile('CI Synthetic Patient', '+14155552671');
select public.bootstrap_patient_profile('CI Synthetic Patient Updated', '+14155552672');
reset role;

do $$
begin
  if (select count(*) from public.patients
      where profile_id = '10000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Patient bootstrap must be idempotent';
  end if;
  if not exists (
    select 1 from public.patients
    where profile_id = '10000000-0000-4000-8000-000000000001'
      and full_name = 'CI Synthetic Patient Updated'
      and phone_e164 = '+14155552672'
  ) then
    raise exception 'Patient bootstrap must update only the authenticated patient profile';
  end if;
  if not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.profile_id = '10000000-0000-4000-8000-000000000001'
      and r.name = 'patient'
  ) then
    raise exception 'Patient bootstrap must assign the patient role';
  end if;
end
$$;
rollback;
delete from auth.users where id = '10000000-0000-4000-8000-000000000001';
SQL



# Exercise availability precedence and doctor-wide cross-clinic claim exclusion.
# All fixture rows are synthetic and rolled back.
"${PSQL[@]}" <<'SQL'
begin;

do $$
declare
  v_date date := (now() at time zone 'Asia/Kolkata')::date + 1;
  v_weekday smallint;
  v_before integer;
  v_after_claim integer;
  v_after_closure integer;
  v_schedule_id uuid;
  v_booking_id uuid;
  v_replay_id uuid;
  v_rebook_id uuid;
  v_reject_id uuid;
  v_expire_id uuid;
  v_expired_count integer;
  v_cancel_id uuid;
  v_cancel_status text;
  v_complete_id uuid;
  v_no_show_id uuid;
  v_affiliation_id uuid := '24000000-0000-4000-8000-000000000002';
  v_reviewed_affiliation_id uuid;
  v_pending_affiliation_count integer;
  v_affiliation_unauthorized boolean := false;
  v_initial_status text;
  v_review_status text;
  v_different_payload_rejected boolean := false;
begin
  v_weekday := extract(isodow from v_date)::smallint;

  insert into auth.users (id, email) values
    ('20000000-0000-4000-8000-000000000001', 'ci.doctor@example.test'),
    ('20000000-0000-4000-8000-000000000002', 'ci.patient2@example.test'),
    ('20000000-0000-4000-8000-000000000003', 'ci.admin@example.test'),
    ('20000000-0000-4000-8000-000000000004', 'ci.pendingdoctor@example.test');

  insert into public.profiles (id, full_name, email, phone_e164) values
    ('20000000-0000-4000-8000-000000000001', 'CI Synthetic Doctor', 'ci.doctor@example.test', '+14155552673'),
    ('20000000-0000-4000-8000-000000000002', 'CI Synthetic Patient', 'ci.patient2@example.test', '+14155552674'),
    ('20000000-0000-4000-8000-000000000003', 'CI Synthetic Admin', 'ci.admin@example.test', '+14155552675'),
    ('20000000-0000-4000-8000-000000000004', 'CI Pending Doctor', 'ci.pendingdoctor@example.test', '+14155552676');

  insert into public.patients (profile_id, full_name, email, phone_e164)
  values ('20000000-0000-4000-8000-000000000002', 'CI Synthetic Patient', 'ci.patient2@example.test', '+14155552674');

  insert into public.clinics (
    id, name, address_line1, city, state, country_code,
    contact_phone, contact_email, timezone
  ) values
    ('21000000-0000-4000-8000-000000000001', 'CI Clinic One', '1 Test Road', 'Chennai', 'Tamil Nadu', 'IN', '+914400000001', 'clinic1@example.test', 'Asia/Kolkata'),
    ('21000000-0000-4000-8000-000000000002', 'CI Clinic Two', '2 Test Road', 'Chennai', 'Tamil Nadu', 'IN', '+914400000002', 'clinic2@example.test', 'Asia/Kolkata');

  insert into public.specializations (id, name)
  values ('22000000-0000-4000-8000-000000000001', 'CI General Medicine');
  insert into public.clinic_specializations (clinic_id, specialization_id)
  values ('21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001');

  insert into public.doctors (id, profile_id, professional_title)
  values ('23000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'MD');
  insert into public.doctor_clinics (
    id, doctor_id, clinic_id, verification_status, is_active
  ) values (
    '24000000-0000-4000-8000-000000000001',
    '23000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000001',
    'approved', true
  );

  insert into public.doctors (id, profile_id, professional_title)
  values ('23000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004', 'CI Pending Consultant');

  insert into public.doctor_clinics (
    id, doctor_id, clinic_id, verification_status, is_active
  ) values (
    '24000000-0000-4000-8000-000000000002',
    '23000000-0000-4000-8000-000000000002',
    '21000000-0000-4000-8000-000000000001',
    'pending', false
  );

  insert into public.user_roles (profile_id, role_id)
  select '20000000-0000-4000-8000-000000000003', r.id
  from public.roles r where r.name = 'clinic_admin'
  on conflict (profile_id, role_id) do nothing;

  insert into public.clinic_admins (profile_id, clinic_id, is_active)
  values ('20000000-0000-4000-8000-000000000003',
          '21000000-0000-4000-8000-000000000001', true);

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000003',
    true
  );

  select count(*) into v_pending_affiliation_count
  from public.list_pending_doctor_affiliations()
  where affiliation_id = v_affiliation_id
    and doctor_full_name = 'CI Pending Doctor'
    and clinic_name = 'CI Clinic One';

  if v_pending_affiliation_count <> 1 then
    raise exception 'Clinic admin should see only the pending affiliation in their clinic';
  end if;

  select public.review_doctor_affiliation(
    v_affiliation_id, 'approved', 'CI synthetic clinic review'
  ) into v_reviewed_affiliation_id;

  if v_reviewed_affiliation_id <> v_affiliation_id
     or not exists (
       select 1 from public.doctor_clinics
       where id = v_affiliation_id
         and verification_status = 'approved'
         and is_active
         and approved_by_profile_id = '20000000-0000-4000-8000-000000000003'
     )
     or not exists (
       select 1 from public.audit_logs
       where entity_id = v_affiliation_id
         and action = 'doctor_affiliation.approved'
     ) then
    raise exception 'Clinic admin review must activate the affiliation and record an audit event';
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  begin
    perform public.review_doctor_affiliation(v_affiliation_id, 'rejected', null);
  exception when insufficient_privilege then
    v_affiliation_unauthorized := true;
  end;

  if not v_affiliation_unauthorized then
    raise exception 'A patient must not be able to review a doctor affiliation';
  end if;
  insert into public.doctor_clinic_services (
    id, doctor_clinic_id, specialization_id, display_name,
    duration_minutes, slot_interval_minutes
  ) values (
    '25000000-0000-4000-8000-000000000001',
    '24000000-0000-4000-8000-000000000001',
    '22000000-0000-4000-8000-000000000001',
    'CI Consultation', 30, 30
  );

  insert into public.clinic_operating_sessions (
    clinic_id, weekday, starts_at_local, ends_at_local, effective_from
  ) values (
    '21000000-0000-4000-8000-000000000001',
    v_weekday, '09:00', '12:00', v_date - 1
  );

  insert into public.doctor_schedules (
    id, doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from
  ) values (
    '26000000-0000-4000-8000-000000000001',
    '24000000-0000-4000-8000-000000000001',
    v_weekday, '09:00', '12:00', v_date - 1
  );
  v_schedule_id := '26000000-0000-4000-8000-000000000001';

  insert into public.doctor_schedule_breaks (
    doctor_schedule_id, starts_at_local, ends_at_local, label
  ) values (v_schedule_id, '10:00', '10:30', 'CI break');

  insert into public.clinic_booking_policies (clinic_id, confirmation_mode)
  values ('21000000-0000-4000-8000-000000000001', 'doctor_approval');

  select count(*) into v_before
  from public.get_service_availability(
    '25000000-0000-4000-8000-000000000001', v_date
  );
  if v_before <> 5 then
    raise exception 'Expected 5 slots after subtracting one 30-minute break, found %', v_before;
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  select b.appointment_id into v_booking_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '09:00') at time zone 'Asia/Kolkata',
    'ci-booking-idempotency-0001'
  ) b;

  select a.status into v_initial_status
  from public.appointments a where a.id = v_booking_id;

  if v_initial_status <> 'pending'
     or not exists (
       select 1 from public.slot_reservations r
       where r.appointment_id = v_booking_id and r.status = 'active'
         and r.expires_at > now()
     ) then
    raise exception 'Doctor-approval policy must create a pending appointment and active hold';
  end if;

  select b.appointment_id into v_replay_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '09:00') at time zone 'Asia/Kolkata',
    'ci-booking-idempotency-0001'
  ) b;

  if v_booking_id is null or v_replay_id is distinct from v_booking_id then
    raise exception 'Same-payload booking retry must return the original appointment';
  end if;

  begin
    perform * from public.create_appointment(
      '25000000-0000-4000-8000-000000000001',
      (v_date + time '09:30') at time zone 'Asia/Kolkata',
      'ci-booking-idempotency-0001'
    );
  exception when unique_violation then
    v_different_payload_rejected := true;
  end;

  if not v_different_payload_rejected then
    raise exception 'Reusing a booking idempotency key with a different payload must fail';
  end if;

  -- Force the first hold stale, then retry the same slot with a new key.
  update public.appointments
     set pending_expires_at = now() - interval '1 second'
   where id = v_booking_id;

  select b.appointment_id into v_rebook_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '09:00') at time zone 'Asia/Kolkata',
    'ci-booking-idempotency-0002'
  ) b;

  if v_rebook_id is null or v_rebook_id = v_booking_id
     or not exists (select 1 from public.appointments where id = v_booking_id and status = 'expired')
     or not exists (select 1 from public.doctor_booking_claims where appointment_id = v_booking_id and claim_status = 'expired')
     or not exists (select 1 from public.slot_reservations where appointment_id = v_booking_id and status = 'expired') then
    raise exception 'A stale pending hold must expire and release its reservation and claim before rebooking';
  end if;

  -- Assigned doctor approves the replacement; the reservation is consumed.
  insert into public.user_roles (profile_id, role_id)
  select '20000000-0000-4000-8000-000000000001', r.id
  from public.roles r where r.name = 'doctor'
  on conflict (profile_id, role_id) do nothing;

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000001',
    true
  );

  select a.appointment_status into v_review_status
  from public.approve_appointment(v_rebook_id) a;

  if v_review_status <> 'confirmed'
     or not exists (
       select 1 from public.slot_reservations
       where appointment_id = v_rebook_id and status = 'consumed'
         and consumed_at is not null
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_rebook_id and claim_status = 'active'
     ) then
    raise exception 'Assigned doctor approval must confirm the appointment and consume its hold';
  end if;

  -- Patient requests a replacement in doctor-approval mode. The original
  -- remains confirmed and keeps its claim until the replacement is approved.
  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  select r.appointment_id into v_reject_id
  from public.reschedule_appointment(
    v_rebook_id,
    (v_date + time '10:30') at time zone 'Asia/Kolkata',
    'ci-reschedule-request-0001',
    null
  ) r;

  if not exists (
       select 1 from public.appointments
       where id = v_rebook_id and status = 'confirmed'
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_rebook_id and claim_status = 'active'
     )
     or not exists (
       select 1 from public.appointments
       where id = v_reject_id and status = 'pending'
         and rescheduled_from_appointment_id = v_rebook_id
     ) then
    raise exception 'Approval-mode reschedule must preserve the original until replacement approval';
  end if;

  -- The assigned doctor may reject the replacement; the original remains confirmed.
  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000001',
    true
  );

  select a.appointment_status into v_review_status
  from public.reject_appointment(v_reject_id, 'CI replacement rejected') a;

  if v_review_status <> 'rejected'
     or not exists (
       select 1 from public.appointments
       where id = v_rebook_id and status = 'confirmed'
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_rebook_id and claim_status = 'active'
     ) then
    raise exception 'Rejecting a replacement must preserve the original appointment and claim';
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  select r.appointment_id into v_cancel_id
  from public.reschedule_appointment(
    v_rebook_id,
    (v_date + time '10:30') at time zone 'Asia/Kolkata',
    'ci-reschedule-request-0002',
    null
  ) r;

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000001',
    true
  );

  select a.appointment_status into v_review_status
  from public.approve_appointment(v_cancel_id) a;

  if v_review_status <> 'confirmed'
     or not exists (
       select 1 from public.appointments
       where id = v_rebook_id and status = 'rescheduled'
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_rebook_id and claim_status = 'released'
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_cancel_id and claim_status = 'active'
     ) then
    raise exception 'Approving a replacement must atomically switch the original and replacement claims';
  end if;

  -- The trusted expiry worker processes elapsed holds independently of a
  -- subsequent booking request.
  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  select b.appointment_id into v_expire_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '09:30') at time zone 'Asia/Kolkata',
    'ci-booking-expiry-worker-001'
  ) b;

  update public.appointments
     set pending_expires_at = now() - interval '1 second'
   where id = v_expire_id;

  select public.expire_pending_appointments(10) into v_expired_count;

  if v_expired_count < 1
     or not exists (select 1 from public.appointments where id = v_expire_id and status = 'expired')
     or not exists (select 1 from public.doctor_booking_claims where appointment_id = v_expire_id and claim_status = 'expired')
     or not exists (select 1 from public.slot_reservations where appointment_id = v_expire_id and status = 'expired') then
    raise exception 'Trusted expiry worker must expire the appointment and release its claim and reservation';
  end if;

  -- Clinic administrator rejects a different pending booking with a reason.
  insert into public.user_roles (profile_id, role_id)
  select '20000000-0000-4000-8000-000000000002', r.id
  from public.roles r where r.name = 'clinic_admin'
  on conflict (profile_id, role_id) do nothing;

  insert into public.clinic_admins (profile_id, clinic_id, is_active)
  values (
    '20000000-0000-4000-8000-000000000002',
    '21000000-0000-4000-8000-000000000001',
    true
  );

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );

  select b.appointment_id into v_reject_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '09:30') at time zone 'Asia/Kolkata',
    'ci-booking-reject-0000001'
  ) b;

  select a.appointment_status into v_review_status
  from public.reject_appointment(v_reject_id, 'CI synthetic rejection') a;

  if v_review_status <> 'rejected'
     or not exists (
       select 1 from public.slot_reservations
       where appointment_id = v_reject_id and status = 'released'
     )
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_reject_id and claim_status = 'released'
     )
     or not exists (
       select 1 from public.appointment_history
       where appointment_id = v_reject_id
         and event_type = 'appointment_rejected'
         and reason = 'CI synthetic rejection'
     ) then
    raise exception 'Clinic-admin rejection must release the slot and record the reason';
  end if;

  -- Patient cancellation is allowed before the default 120-minute cutoff
  -- and must be idempotent, release the claim, and write one cancellation row.
  select b.appointment_id into v_cancel_id
  from public.create_appointment(
    '25000000-0000-4000-8000-000000000001',
    (v_date + time '11:30') at time zone 'Asia/Kolkata',
    'ci-booking-cancel-000001'
  ) b;

  select c.appointment_status into v_cancel_status
  from public.cancel_appointment(
    v_cancel_id, 'ci-cancellation-request-0001', null
  ) c;

  if v_cancel_status <> 'cancelled'
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = v_cancel_id and claim_status = 'released'
     )
     or (select count(*) from public.appointment_cancellations
         where appointment_id = v_cancel_id) <> 1 then
    raise exception 'Patient cancellation must release its claim and create one cancellation record';
  end if;

  select c.appointment_status into v_cancel_status
  from public.cancel_appointment(
    v_cancel_id, 'ci-cancellation-request-0001', null
  ) c;

  if v_cancel_status <> 'cancelled'
     or (select count(*) from public.appointment_cancellations
         where appointment_id = v_cancel_id) <> 1 then
    raise exception 'Cancellation retry must return the original result without duplicating the record';
  end if;

  -- Completion is assigned-doctor-only and retains the doctor claim.
  insert into public.appointments (
    id, patient_id, doctor_clinic_service_id, booking_reference,
    scheduled_start_at, scheduled_end_at, clinic_timezone, status,
    confirmation_mode_snapshot, booking_policy_version
  ) values (
    '28000000-0000-4000-8000-000000000001',
    (select id from public.patients where profile_id = '20000000-0000-4000-8000-000000000002'),
    '25000000-0000-4000-8000-000000000001',
    'CI-COMPLETION-TEST',
    now() - interval '1 minute', now() + interval '29 minutes',
    'Asia/Kolkata', 'confirmed', 'instant', 1
  );
  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id, claim_start_at, claim_end_at, claim_status
  ) values (
    '23000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000001',
    '28000000-0000-4000-8000-000000000001',
    now() - interval '1 minute', now() + interval '29 minutes', 'active'
  );

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000001',
    true
  );
  select c.appointment_status into v_review_status
  from public.complete_appointment('28000000-0000-4000-8000-000000000001') c;

  if v_review_status <> 'completed'
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = '28000000-0000-4000-8000-000000000001'
         and claim_status = 'active'
     ) then
    raise exception 'Assigned doctor completion must retain the historical doctor claim';
  end if;

  -- No-show is available to the clinic administrator only after 15 minutes.
  insert into public.appointments (
    id, patient_id, doctor_clinic_service_id, booking_reference,
    scheduled_start_at, scheduled_end_at, clinic_timezone, status,
    confirmation_mode_snapshot, booking_policy_version
  ) values (
    '29000000-0000-4000-8000-000000000001',
    (select id from public.patients where profile_id = '20000000-0000-4000-8000-000000000002'),
    '25000000-0000-4000-8000-000000000001',
    'CI-NO-SHOW-TEST',
    now() - interval '16 minutes', now() + interval '14 minutes',
    'Asia/Kolkata', 'confirmed', 'instant', 1
  );
  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id, claim_start_at, claim_end_at, claim_status
  ) values (
    '23000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000001',
    '29000000-0000-4000-8000-000000000001',
    now() - interval '16 minutes', now() + interval '14 minutes', 'active'
  );

  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '20000000-0000-4000-8000-000000000002',
    true
  );
  select n.appointment_status into v_review_status
  from public.mark_appointment_no_show('29000000-0000-4000-8000-000000000001') n;

  if v_review_status <> 'no_show'
     or not exists (
       select 1 from public.doctor_booking_claims
       where appointment_id = '29000000-0000-4000-8000-000000000001'
         and claim_status = 'active'
     ) then
    raise exception 'Clinic-admin no-show after 15 minutes must retain the doctor claim';
  end if;

  select count(*) into v_after_claim
  from public.get_service_availability(
    '25000000-0000-4000-8000-000000000001', v_date
  );
  if v_after_claim <> 4 then
    raise exception 'New booking claim must remove one slot; found %', v_after_claim;
  end if;

  insert into public.appointments (
    id, patient_id, doctor_clinic_service_id, booking_reference,
    scheduled_start_at, scheduled_end_at, clinic_timezone, status,
    confirmation_mode_snapshot, booking_policy_version
  ) values (
    '27000000-0000-4000-8000-000000000001',
    (select id from public.patients where profile_id = '20000000-0000-4000-8000-000000000002'),
    '25000000-0000-4000-8000-000000000001',
    'CI-CROSS-CLINIC-CLAIM',
    (v_date + time '11:00') at time zone 'Asia/Kolkata',
    (v_date + time '11:30') at time zone 'Asia/Kolkata',
    'Asia/Kolkata', 'confirmed', 'instant', 1
  );

  -- Deliberately attach the same doctor's active claim to another clinic.
  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id, claim_start_at, claim_end_at, claim_status
  ) values (
    '23000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000002',
    '27000000-0000-4000-8000-000000000001',
    (v_date + time '11:00') at time zone 'Asia/Kolkata',
    (v_date + time '11:30') at time zone 'Asia/Kolkata',
    'active'
  );

  select count(*) into v_after_claim
  from public.get_service_availability(
    '25000000-0000-4000-8000-000000000001', v_date
  );
  if v_after_claim <> 3 then
    raise exception 'Expected booking plus cross-clinic doctor claim to remove two slots; found %', v_after_claim;
  end if;

  insert into public.clinic_operating_exceptions (
    clinic_id, exception_date, exception_type, reason, created_by_profile_id
  ) values (
    '21000000-0000-4000-8000-000000000001',
    v_date, 'closed', 'CI closure precedence test',
    '20000000-0000-4000-8000-000000000001'
  );

  select count(*) into v_after_closure
  from public.get_service_availability(
    '25000000-0000-4000-8000-000000000001', v_date
  );
  if v_after_closure <> 0 then
    raise exception 'Clinic closure must override regular hours; found % slots', v_after_closure;
  end if;
end
$$;

rollback;
SQL


# Real parallel-request test: two authenticated patients race for one instant-mode slot.
# Exactly one transaction must acquire the doctor lock and create the claim.
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" <<'SQL'
do $$
declare
  v_date date := (now() at time zone 'Asia/Kolkata')::date + 1;
  v_weekday smallint;
begin
  v_weekday := extract(isodow from v_date)::smallint;

  insert into auth.users (id, email) values
    ('30000000-0000-4000-8000-000000000001', 'race.doctor@example.test'),
    ('30000000-0000-4000-8000-000000000002', 'race.patient1@example.test'),
    ('30000000-0000-4000-8000-000000000003', 'race.patient2@example.test');

  insert into public.profiles (id, full_name, email) values
    ('30000000-0000-4000-8000-000000000001', 'Race Test Doctor', 'race.doctor@example.test'),
    ('30000000-0000-4000-8000-000000000002', 'Race Patient One', 'race.patient1@example.test'),
    ('30000000-0000-4000-8000-000000000003', 'Race Patient Two', 'race.patient2@example.test');

  insert into public.patients (profile_id, full_name, email, phone_e164) values
    ('30000000-0000-4000-8000-000000000002', 'Race Patient One', 'race.patient1@example.test', '+14155552675'),
    ('30000000-0000-4000-8000-000000000003', 'Race Patient Two', 'race.patient2@example.test', '+14155552676');

  insert into public.clinics (
    id, name, address_line1, city, state, country_code,
    contact_phone, contact_email, timezone
  ) values (
    '31000000-0000-4000-8000-000000000001',
    'CI Concurrency Clinic', '3 Test Road', 'Chennai', 'Tamil Nadu',
    'IN', '+914400000003', 'race.clinic@example.test', 'Asia/Kolkata'
  );

  insert into public.specializations (id, name)
  values ('32000000-0000-4000-8000-000000000001', 'CI Concurrency Specialty');

  insert into public.doctors (id, profile_id, professional_title)
  values (
    '33000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'MD'
  );

  insert into public.doctor_clinics (
    id, doctor_id, clinic_id, verification_status, is_active
  ) values (
    '34000000-0000-4000-8000-000000000001',
    '33000000-0000-4000-8000-000000000001',
    '31000000-0000-4000-8000-000000000001',
    'approved', true
  );

  insert into public.doctor_clinic_services (
    id, doctor_clinic_id, specialization_id, display_name,
    duration_minutes, slot_interval_minutes
  ) values (
    '35000000-0000-4000-8000-000000000001',
    '34000000-0000-4000-8000-000000000001',
    '32000000-0000-4000-8000-000000000001',
    'Race Test Consultation', 30, 30
  );

  insert into public.clinic_operating_sessions (
    clinic_id, weekday, starts_at_local, ends_at_local, effective_from
  ) values (
    '31000000-0000-4000-8000-000000000001',
    v_weekday, '09:00', '10:00', v_date
  );

  insert into public.doctor_schedules (
    doctor_clinic_id, weekday, starts_at_local, ends_at_local, effective_from
  ) values (
    '34000000-0000-4000-8000-000000000001',
    v_weekday, '09:00', '10:00', v_date
  );
end
$$;
SQL

race_log_1="$(mktemp)"
race_log_2="$(mktemp)"
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "set request.jwt.claim.sub = '30000000-0000-4000-8000-000000000002'; select * from public.create_appointment('35000000-0000-4000-8000-000000000001', (((now() at time zone 'Asia/Kolkata')::date + 1) + time '09:00') at time zone 'Asia/Kolkata', 'ci-race-patient-one-0001');" >"$race_log_1" 2>&1 &
race_pid_1=$!
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "set request.jwt.claim.sub = '30000000-0000-4000-8000-000000000003'; select * from public.create_appointment('35000000-0000-4000-8000-000000000001', (((now() at time zone 'Asia/Kolkata')::date + 1) + time '09:00') at time zone 'Asia/Kolkata', 'ci-race-patient-two-0001');" >"$race_log_2" 2>&1 &
race_pid_2=$!

set +e
wait "$race_pid_1"; race_status_1=$?
wait "$race_pid_2"; race_status_2=$?
set -e

if [[ "$race_status_1" -eq "$race_status_2" ]]; then
  echo "Expected exactly one successful concurrent booking request."
  cat "$race_log_1" "$race_log_2"
  exit 1
fi

if [[ "$race_status_1" -ne 0 ]] && ! grep -q "requested slot is no longer available" "$race_log_1"; then
  echo "First request failed for an unexpected reason."
  cat "$race_log_1"
  exit 1
fi
if [[ "$race_status_2" -ne 0 ]] && ! grep -q "requested slot is no longer available" "$race_log_2"; then
  echo "Second request failed for an unexpected reason."
  cat "$race_log_2"
  exit 1
fi

psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" <<'SQL'
do $$
begin
  if (
    select count(*)
    from public.appointments a
    where a.doctor_clinic_service_id = '35000000-0000-4000-8000-000000000001'
      and a.scheduled_start_at = (
        (((now() at time zone 'Asia/Kolkata')::date + 1) + time '09:00')
        at time zone 'Asia/Kolkata'
      )
      and a.status = 'confirmed'
  ) <> 1 then
    raise exception 'Concurrent booking race must produce exactly one confirmed appointment';
  end if;
end
$$;
SQL

rm -f "$race_log_1" "$race_log_2"
echo "MEDISLOT concurrent booking race test passed."
