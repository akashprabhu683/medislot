#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL database}"

PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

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
  expected_count constant integer := 29;
begin
  select count(*) into actual_count
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';

  if actual_count <> expected_count then
    raise exception 'Expected % core tables, found %', expected_count, actual_count;
  end if;

  select count(*) into rls_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity;

  if rls_count <> expected_count then
    raise exception 'Expected RLS on % tables, found %', expected_count, rls_count;
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'organizations', 'organization_admins', 'clinic_contacts',
        'clinic_facilities', 'doctor_documents',
        'doctor_verification_requests', 'doctor_clinic_service_schedules',
        'notifications', 'notification_logs', 'clinic_reminder_settings',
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

  if not has_function_privilege('anon', 'public.get_service_availability(uuid,date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_service_availability(uuid,date)', 'EXECUTE') then
    raise exception 'Service availability must be callable by anon and authenticated users';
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

