#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL 17 database}"
PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

# Build only the migrated schema and minimal Supabase Auth compatibility
# surface. Do not call verify-core-schema.sh here: its final concurrency fixture
# intentionally leaves extra rows for a different CI job.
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

# Phase 1 provisions only the independent clinics/catalog.
"${PSQL[@]}" -f supabase/hosted-catalog-seed-phase1.sql

# Hosted Supabase Auth exposes this column; add it to the minimal CI fixture.
"${PSQL[@]}" <<'SQL'
alter table auth.users add column if not exists email_confirmed_at timestamptz;
insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
  ('71000000-0000-4000-8000-000000000001','dr.sharma@example.medislot.test',now(),'{"synthetic":true}'::jsonb),
  ('71000000-0000-4000-8000-000000000002','dr.patel@example.medislot.test',now(),'{"synthetic":true}'::jsonb),
  ('71000000-0000-4000-8000-000000000003','admin.metro@example.medislot.test',now(),'{"synthetic":true}'::jsonb),
  ('71000000-0000-4000-8000-000000000004','admin.sunrise@example.medislot.test',now(),'{"synthetic":true}'::jsonb),
  ('71000000-0000-4000-8000-000000000005','patient.demo@example.medislot.test',now(),'{"synthetic":true}'::jsonb);
SQL

"${PSQL[@]}" -f supabase/phase2-identity-provisioning.sql
"${PSQL[@]}" -f supabase/hosted-catalog-seed-phase2.sql
"${PSQL[@]}" -f supabase/verify-phase2-provisioning.sql

# Both rollback files must be safely previewable; v_execute remains false.
"${PSQL[@]}" -f supabase/rollback-catalog-seed-phase2.sql
"${PSQL[@]}" -f supabase/rollback-identity-provisioning.sql

echo "MEDISLOT Phase 2 hosted provisioning fixture validation passed."
