-- MEDISLOT Week 01 core relational schema.
-- Design source: docs/database/12-19. This migration has NOT been run against
-- PostgreSQL yet. Review and disposable-database validation are required.
-- It intentionally does not install RLS policies or lifecycle RPCs; those
-- belong in later migrations and must pass negative/concurrency tests.

BEGIN;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (length(email) <= 254),
  phone_e164 text,
  avatar_path text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (name IN ('patient', 'doctor', 'clinic_admin')),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_roles_profile_role_key UNIQUE (profile_id, role_id)
);

CREATE TABLE public.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (length(email) <= 254),
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  professional_title text CHECK (length(professional_title) <= 160),
  bio text CHECK (length(bio) <= 4000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.clinics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 180),
  description text,
  address_line1 text NOT NULL,
  address_line2 text,
  locality text,
  city text NOT NULL,
  state text NOT NULL,
  postal_code text,
  country_code char(2) NOT NULL,
  contact_phone text NOT NULL,
  contact_email text NOT NULL,
  timezone text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.clinic_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX clinic_admins_one_active_membership
  ON public.clinic_admins(profile_id, clinic_id) WHERE is_active;

CREATE TABLE public.specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.clinic_specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  specialization_id uuid NOT NULL REFERENCES public.specializations(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_specializations_owner_key UNIQUE (clinic_id, specialization_id)
);

CREATE TABLE public.doctor_specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  specialization_id uuid NOT NULL REFERENCES public.specializations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_specializations_owner_key UNIQUE (doctor_id, specialization_id)
);

CREATE TABLE public.doctor_clinics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  is_active boolean NOT NULL DEFAULT false,
  approved_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_clinics_doctor_clinic_key UNIQUE (doctor_id, clinic_id),
  CONSTRAINT doctor_clinics_approval_consistency CHECK (
    (verification_status = 'approved' AND approved_at IS NOT NULL AND approved_by_profile_id IS NOT NULL)
    OR verification_status <> 'approved'
  )
);

CREATE TABLE public.doctor_clinic_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_clinic_id uuid NOT NULL REFERENCES public.doctor_clinics(id) ON DELETE RESTRICT,
  specialization_id uuid NOT NULL REFERENCES public.specializations(id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 160),
  description text,
  consultation_fee numeric(10,2) CHECK (consultation_fee IS NULL OR consultation_fee >= 0),
  duration_minutes integer NOT NULL DEFAULT 30 CHECK (duration_minutes BETWEEN 5 AND 240),
  slot_interval_minutes integer NOT NULL DEFAULT 30 CHECK (slot_interval_minutes BETWEEN 5 AND 240),
  buffer_before_minutes integer NOT NULL DEFAULT 0 CHECK (buffer_before_minutes BETWEEN 0 AND 120),
  buffer_after_minutes integer NOT NULL DEFAULT 0 CHECK (buffer_after_minutes BETWEEN 0 AND 120),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_clinic_services_affiliation_specialty_key UNIQUE (doctor_clinic_id, specialization_id)
);

CREATE TABLE public.clinic_operating_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE public.clinic_operating_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  exception_date date NOT NULL,
  exception_type text NOT NULL CHECK (exception_type IN ('closed', 'altered_hours')),
  reason text,
  created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_operating_exceptions_clinic_date_key UNIQUE (clinic_id, exception_date)
);

CREATE TABLE public.clinic_operating_exception_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exception_id uuid NOT NULL REFERENCES public.clinic_operating_exceptions(id) ON DELETE CASCADE,
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local)
);

CREATE TABLE public.doctor_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_clinic_id uuid NOT NULL REFERENCES public.doctor_clinics(id) ON DELETE RESTRICT,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE public.doctor_schedule_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_schedule_id uuid NOT NULL REFERENCES public.doctor_schedules(id) ON DELETE CASCADE,
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local)
);

CREATE TABLE public.doctor_schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_clinic_id uuid NOT NULL REFERENCES public.doctor_clinics(id) ON DELETE RESTRICT,
  exception_date date NOT NULL,
  exception_type text NOT NULL CHECK (exception_type IN ('unavailable', 'altered_hours')),
  reason text,
  created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_schedule_exceptions_affiliation_date_key UNIQUE (doctor_clinic_id, exception_date)
);

CREATE TABLE public.doctor_schedule_exception_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exception_id uuid NOT NULL REFERENCES public.doctor_schedule_exceptions(id) ON DELETE CASCADE,
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local)
);

CREATE TABLE public.doctor_schedule_exception_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exception_session_id uuid NOT NULL REFERENCES public.doctor_schedule_exception_sessions(id) ON DELETE CASCADE,
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at_local < ends_at_local)
);

CREATE TABLE public.doctor_unavailability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  doctor_clinic_id uuid REFERENCES public.doctor_clinics(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE public.clinic_booking_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL UNIQUE REFERENCES public.clinics(id) ON DELETE RESTRICT,
  confirmation_mode text NOT NULL DEFAULT 'instant'
    CHECK (confirmation_mode IN ('instant', 'doctor_approval')),
  patient_cancellation_cutoff_minutes integer NOT NULL DEFAULT 120
    CHECK (patient_cancellation_cutoff_minutes BETWEEN 0 AND 10080),
  pending_hold_minutes integer NOT NULL DEFAULT 30 CHECK (pending_hold_minutes = 30),
  policy_version integer NOT NULL DEFAULT 1 CHECK (policy_version > 0),
  updated_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  doctor_clinic_service_id uuid NOT NULL REFERENCES public.doctor_clinic_services(id) ON DELETE RESTRICT,
  rescheduled_from_appointment_id uuid REFERENCES public.appointments(id) ON DELETE RESTRICT,
  booking_reference text NOT NULL UNIQUE,
  scheduled_start_at timestamptz NOT NULL,
  scheduled_end_at timestamptz NOT NULL,
  clinic_timezone text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled', 'rejected', 'expired', 'rescheduled', 'completed', 'no_show')),
  confirmation_mode_snapshot text NOT NULL CHECK (confirmation_mode_snapshot IN ('instant', 'doctor_approval')),
  booking_policy_version integer NOT NULL CHECK (booking_policy_version > 0),
  pending_expires_at timestamptz,
  completed_at timestamptz,
  no_show_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scheduled_end_at > scheduled_start_at),
  CHECK ((status = 'pending' AND pending_expires_at IS NOT NULL) OR (status <> 'pending' AND pending_expires_at IS NULL)),
  CHECK (rescheduled_from_appointment_id IS NULL OR rescheduled_from_appointment_id <> id)
);

CREATE TABLE public.appointment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.appointment_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
  cancelled_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  reason text,
  cancellation_source text NOT NULL CHECK (cancellation_source IN ('patient', 'clinic_admin', 'system')),
  cutoff_minutes_snapshot integer NOT NULL CHECK (cutoff_minutes_snapshot BETWEEN 0 AND 10080),
  cancelled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.slot_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
  slot_start_at timestamptz NOT NULL,
  slot_end_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'consumed', 'released', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  CHECK (slot_end_at > slot_start_at)
);

CREATE TABLE public.doctor_booking_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  appointment_id uuid NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
  claim_start_at timestamptz NOT NULL,
  claim_end_at timestamptz NOT NULL,
  claim_status text NOT NULL CHECK (claim_status IN ('active', 'released', 'consumed', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  CHECK (claim_end_at > claim_start_at)
);

CREATE TABLE public.idempotency_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  operation text NOT NULL,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128 AND idempotency_key !~ '\s'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  resource_type text NOT NULL,
  resource_id uuid,
  response_status integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT idempotency_requests_scope_key UNIQUE (patient_id, operation, idempotency_key),
  CHECK (expires_at > created_at)
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  clinic_id uuid REFERENCES public.clinics(id) ON DELETE RESTRICT,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('success', 'failure')),
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Lookup indexes used by the current API and the planned availability engine.
CREATE INDEX profiles_email_lower_idx ON public.profiles (lower(email));
CREATE INDEX user_roles_profile_idx ON public.user_roles (profile_id);
CREATE INDEX clinic_admins_clinic_profile_idx ON public.clinic_admins (clinic_id, profile_id) WHERE is_active;
CREATE INDEX doctor_clinics_public_lookup_idx ON public.doctor_clinics (clinic_id, is_active, verification_status);
CREATE INDEX doctor_services_affiliation_active_idx ON public.doctor_clinic_services (doctor_clinic_id, is_active);
CREATE INDEX clinic_sessions_lookup_idx ON public.clinic_operating_sessions (clinic_id, weekday, effective_from, effective_to) WHERE is_active;
CREATE INDEX doctor_schedules_lookup_idx ON public.doctor_schedules (doctor_clinic_id, weekday, effective_from, effective_to) WHERE is_active;
CREATE INDEX doctor_unavailability_lookup_idx ON public.doctor_unavailability (doctor_id, starts_at, ends_at);
CREATE INDEX appointments_patient_time_idx ON public.appointments (patient_id, scheduled_start_at DESC);
CREATE INDEX appointments_service_time_idx ON public.appointments (doctor_clinic_service_id, scheduled_start_at);
CREATE INDEX appointments_pending_expiry_idx ON public.appointments (pending_expires_at) WHERE status = 'pending';
CREATE INDEX appointments_rescheduled_from_idx ON public.appointments (rescheduled_from_appointment_id) WHERE rescheduled_from_appointment_id IS NOT NULL;
CREATE INDEX appointment_history_appointment_time_idx ON public.appointment_history (appointment_id, created_at);
CREATE INDEX slot_reservations_active_expiry_idx ON public.slot_reservations (expires_at) WHERE status = 'active';
CREATE INDEX doctor_claims_active_overlap_idx ON public.doctor_booking_claims (doctor_id, claim_start_at, claim_end_at) WHERE claim_status = 'active';
CREATE INDEX idempotency_expiry_idx ON public.idempotency_requests (expires_at);
CREATE INDEX audit_logs_clinic_time_idx ON public.audit_logs (clinic_id, created_at DESC);
CREATE INDEX audit_logs_actor_time_idx ON public.audit_logs (actor_profile_id, created_at DESC);

-- Maintain updated_at consistently on mutable tables.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'profiles', 'patients', 'doctors', 'clinics', 'specializations',
    'doctor_clinics', 'doctor_clinic_services', 'clinic_operating_sessions',
    'clinic_operating_exceptions', 'doctor_schedules',
    'doctor_schedule_exceptions', 'doctor_unavailability',
    'clinic_booking_policies', 'appointments'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      table_name || '_set_updated_at',
      table_name
    );
  END LOOP;
END;
$$;

INSERT INTO public.roles (name, description)
VALUES
  ('patient', 'Authenticated patient account'),
  ('doctor', 'Verified doctor account'),
  ('clinic_admin', 'Clinic-scoped administrator')
ON CONFLICT (name) DO NOTHING;


-- Fail closed while the later reviewed policy migration is being developed.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specializations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_specializations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_specializations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_clinic_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_operating_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_operating_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_operating_exception_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedule_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedule_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedule_exception_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedule_exception_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_unavailability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_booking_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slot_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_booking_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Do not inherit broad Supabase default table/function privileges.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

COMMIT;
