-- MEDISLOT Week 01 core relational schema.
-- This migration is intentionally fail-closed: RLS is enabled and browser roles
-- receive no table privileges until the dedicated security migration grants them.
-- Apply only to a disposable/local Supabase database during this phase.

begin;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 1. Identity and roles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  email text not null check (email = lower(trim(email))),
  phone_e164 text,
  avatar_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index profiles_email_lower_uq on public.profiles (lower(email));

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name in ('patient', 'doctor', 'clinic_admin')),
  description text,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  role_id uuid not null references public.roles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (profile_id, role_id)
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  email text not null check (email = lower(trim(email))),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.doctors (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete restrict,
  professional_title text,
  bio text check (bio is null or length(bio) <= 4000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Clinics, catalogue and affiliations
create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 180),
  description text check (description is null or length(description) <= 4000),
  address_line1 text not null,
  address_line2 text,
  locality text,
  city text not null,
  state text not null,
  postal_code text,
  country_code char(2) not null,
  contact_phone text not null,
  contact_email text not null,
  timezone text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.clinic_admins (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index clinic_admins_active_membership_uq
  on public.clinic_admins (profile_id, clinic_id) where is_active;

create table public.specializations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 100),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.clinic_specializations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  specialization_id uuid not null references public.specializations(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (clinic_id, specialization_id)
);

create table public.doctor_specializations (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  specialization_id uuid not null references public.specializations(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (doctor_id, specialization_id)
);

create table public.doctor_clinics (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected', 'suspended')),
  is_active boolean not null default false,
  approved_by_profile_id uuid references public.profiles(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_id, clinic_id),
  unique (id, doctor_id)
);

create table public.doctor_clinic_services (
  id uuid primary key default gen_random_uuid(),
  doctor_clinic_id uuid not null references public.doctor_clinics(id) on delete restrict,
  specialization_id uuid not null references public.specializations(id) on delete restrict,
  display_name text not null check (length(trim(display_name)) between 2 and 160),
  description text,
  consultation_fee numeric(10,2) check (consultation_fee is null or consultation_fee >= 0),
  duration_minutes integer not null default 30 check (duration_minutes between 5 and 240),
  slot_interval_minutes integer not null default 30 check (slot_interval_minutes between 5 and 240),
  buffer_before_minutes integer not null default 0 check (buffer_before_minutes between 0 and 120),
  buffer_after_minutes integer not null default 0 check (buffer_after_minutes between 0 and 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_clinic_id, specialization_id),
  unique (id, doctor_clinic_id)
);

-- 3. Clinic hours and exceptions
create table public.clinic_operating_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  weekday smallint not null check (weekday between 1 and 7),
  starts_at_local time not null,
  ends_at_local time not null,
  effective_from date not null,
  effective_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.clinic_operating_exceptions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  exception_date date not null,
  exception_type text not null check (exception_type in ('closed', 'altered_hours')),
  reason text,
  created_by_profile_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, exception_date)
);

create table public.clinic_operating_exception_sessions (
  id uuid primary key default gen_random_uuid(),
  exception_id uuid not null references public.clinic_operating_exceptions(id) on delete cascade,
  starts_at_local time not null,
  ends_at_local time not null,
  created_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local)
);

-- 4. Doctor schedules and unavailability
create table public.doctor_schedules (
  id uuid primary key default gen_random_uuid(),
  doctor_clinic_id uuid not null references public.doctor_clinics(id) on delete restrict,
  weekday smallint not null check (weekday between 1 and 7),
  starts_at_local time not null,
  ends_at_local time not null,
  effective_from date not null,
  effective_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.doctor_schedule_breaks (
  id uuid primary key default gen_random_uuid(),
  doctor_schedule_id uuid not null references public.doctor_schedules(id) on delete cascade,
  starts_at_local time not null,
  ends_at_local time not null,
  label text,
  created_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local)
);

create table public.doctor_schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  doctor_clinic_id uuid not null references public.doctor_clinics(id) on delete restrict,
  exception_date date not null,
  exception_type text not null check (exception_type in ('unavailable', 'altered_hours')),
  reason text,
  created_by_profile_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_clinic_id, exception_date)
);

create table public.doctor_schedule_exception_sessions (
  id uuid primary key default gen_random_uuid(),
  exception_id uuid not null references public.doctor_schedule_exceptions(id) on delete cascade,
  starts_at_local time not null,
  ends_at_local time not null,
  created_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local)
);

create table public.doctor_schedule_exception_breaks (
  id uuid primary key default gen_random_uuid(),
  exception_session_id uuid not null references public.doctor_schedule_exception_sessions(id) on delete cascade,
  starts_at_local time not null,
  ends_at_local time not null,
  label text,
  created_at timestamptz not null default now(),
  check (starts_at_local < ends_at_local)
);

create table public.doctor_unavailability (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  doctor_clinic_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (doctor_clinic_id, doctor_id)
    references public.doctor_clinics(id, doctor_id) on delete restrict
);

-- 5. Booking policy and appointment records
create table public.clinic_booking_policies (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null unique references public.clinics(id) on delete restrict,
  confirmation_mode text not null default 'instant'
    check (confirmation_mode in ('instant', 'doctor_approval')),
  patient_cancellation_cutoff_minutes integer not null default 120
    check (patient_cancellation_cutoff_minutes between 0 and 10080),
  pending_hold_minutes integer not null default 30 check (pending_hold_minutes = 30),
  policy_version integer not null default 1 check (policy_version > 0),
  updated_by_profile_id uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  doctor_clinic_service_id uuid not null references public.doctor_clinic_services(id) on delete restrict,
  rescheduled_from_appointment_id uuid references public.appointments(id) on delete restrict,
  booking_reference text not null unique,
  scheduled_start_at timestamptz not null,
  scheduled_end_at timestamptz not null,
  clinic_timezone text not null,
  status text not null check (status in ('pending', 'confirmed', 'cancelled', 'rejected', 'expired', 'rescheduled', 'completed', 'no_show')),
  confirmation_mode_snapshot text not null check (confirmation_mode_snapshot in ('instant', 'doctor_approval')),
  booking_policy_version integer not null check (booking_policy_version > 0),
  pending_expires_at timestamptz,
  completed_at timestamptz,
  no_show_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scheduled_end_at > scheduled_start_at),
  check (rescheduled_from_appointment_id is null or rescheduled_from_appointment_id <> id),
  check ((status = 'pending') = (pending_expires_at is not null)),
  check (status <> 'pending' or confirmation_mode_snapshot = 'doctor_approval'),
  check (status <> 'confirmed' or confirmation_mode_snapshot = 'instant' or pending_expires_at is not null or confirmation_mode_snapshot = 'doctor_approval')
);

create index appointments_patient_start_idx
  on public.appointments (patient_id, scheduled_start_at desc);
create index appointments_service_start_idx
  on public.appointments (doctor_clinic_service_id, scheduled_start_at);
create index appointments_pending_expiry_idx
  on public.appointments (pending_expires_at) where status = 'pending';
create index appointments_rescheduled_from_idx
  on public.appointments (rescheduled_from_appointment_id)
  where rescheduled_from_appointment_id is not null;

create table public.appointment_history (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete restrict,
  actor_profile_id uuid references public.profiles(id) on delete restrict,
  actor_role text,
  event_type text not null,
  from_status text,
  to_status text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index appointment_history_appointment_created_idx
  on public.appointment_history (appointment_id, created_at);

create table public.appointment_cancellations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete restrict,
  cancelled_by_profile_id uuid references public.profiles(id) on delete restrict,
  actor_role text not null,
  reason text,
  cancellation_source text not null check (cancellation_source in ('patient', 'doctor', 'clinic_admin', 'system')),
  cutoff_minutes_snapshot integer not null check (cutoff_minutes_snapshot between 0 and 10080),
  cancelled_at timestamptz not null default now(),
  check (cancellation_source <> 'clinic_admin' or length(trim(coalesce(reason, ''))) > 0)
);

create table public.slot_reservations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete restrict,
  slot_start_at timestamptz not null,
  slot_end_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null check (status in ('active', 'consumed', 'released', 'expired')),
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  check (slot_end_at > slot_start_at),
  check ((status = 'consumed') = (consumed_at is not null))
);

create table public.doctor_booking_claims (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  appointment_id uuid not null unique references public.appointments(id) on delete restrict,
  claim_start_at timestamptz not null,
  claim_end_at timestamptz not null,
  claim_status text not null check (claim_status in ('active', 'released', 'consumed', 'expired')),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  check (claim_end_at > claim_start_at),
  check ((claim_status in ('released', 'expired')) = (released_at is not null))
);
create index doctor_booking_claims_active_doctor_idx
  on public.doctor_booking_claims (doctor_id, claim_start_at, claim_end_at)
  where claim_status = 'active';

create table public.idempotency_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  operation text not null check (operation in ('booking', 'reschedule', 'cancellation')),
  idempotency_key text not null check (length(idempotency_key) between 16 and 128 and idempotency_key !~ '[[:space:]]'),
  request_hash char(64) not null check (request_hash ~ '^[0-9a-f]{64}$'),
  resource_type text not null,
  resource_id uuid,
  response_status integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (patient_id, operation, idempotency_key),
  check (expires_at > created_at),
  check (response_status is null or response_status between 100 and 599)
);
create index idempotency_requests_expiry_idx on public.idempotency_requests (expires_at);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_profile_id uuid references public.profiles(id) on delete restrict,
  clinic_id uuid references public.clinics(id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  outcome text not null check (outcome in ('success', 'denied', 'failure')),
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_logs_clinic_created_idx on public.audit_logs (clinic_id, created_at desc);
create index audit_logs_actor_created_idx on public.audit_logs (actor_profile_id, created_at desc);

-- Updated-at triggers
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'patients', 'doctors', 'clinics', 'specializations',
    'doctor_clinics', 'doctor_clinic_services', 'clinic_operating_sessions',
    'clinic_operating_exceptions', 'doctor_schedules',
    'doctor_schedule_exceptions', 'doctor_unavailability',
    'clinic_booking_policies', 'appointments'
  ] loop
    execute format(
      'create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      table_name, table_name
    );
  end loop;
end;
$$;

-- Seed only the three approved application roles.
insert into public.roles (name, description) values
  ('patient', 'Authenticated patient account'),
  ('doctor', 'Verified doctor account'),
  ('clinic_admin', 'Administrator scoped to assigned clinics');

-- Fail-closed access until the next migration defines explicit policies/grants.
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.patients enable row level security;
alter table public.doctors enable row level security;
alter table public.clinics enable row level security;
alter table public.clinic_admins enable row level security;
alter table public.specializations enable row level security;
alter table public.clinic_specializations enable row level security;
alter table public.doctor_specializations enable row level security;
alter table public.doctor_clinics enable row level security;
alter table public.doctor_clinic_services enable row level security;
alter table public.clinic_operating_sessions enable row level security;
alter table public.clinic_operating_exceptions enable row level security;
alter table public.clinic_operating_exception_sessions enable row level security;
alter table public.doctor_schedules enable row level security;
alter table public.doctor_schedule_breaks enable row level security;
alter table public.doctor_schedule_exceptions enable row level security;
alter table public.doctor_schedule_exception_sessions enable row level security;
alter table public.doctor_schedule_exception_breaks enable row level security;
alter table public.doctor_unavailability enable row level security;
alter table public.clinic_booking_policies enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_history enable row level security;
alter table public.appointment_cancellations enable row level security;
alter table public.slot_reservations enable row level security;
alter table public.doctor_booking_claims enable row level security;
alter table public.idempotency_requests enable row level security;
alter table public.audit_logs enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;

commit;
