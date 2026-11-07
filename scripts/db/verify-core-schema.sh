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
language sql stable as $$ select null::uuid $$;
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
end
$$;
SQL

echo "MEDISLOT core schema verification passed."
