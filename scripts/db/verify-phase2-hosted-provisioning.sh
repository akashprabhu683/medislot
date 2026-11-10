#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL 17 database}"
PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

# Rebuild the exact migrated schema in an isolated CI database.
bash scripts/db/verify-core-schema.sh

# Phase 1 provisions only the independent clinics/catalog. It is deliberately
# separate from supabase/seed.sql, which contains a different local fixture set.
"${PSQL[@]}" -f supabase/hosted-catalog-seed-phase1.sql

# CI's minimal auth.users compatibility table needs the confirmation timestamp
# that exists in hosted Supabase Auth.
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
