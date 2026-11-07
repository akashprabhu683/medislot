-- Atomic patient booking command with doctor-wide serialization and idempotency.
-- This is the only Week 01 path for creating appointment lifecycle rows.

begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create or replace function public.create_appointment(
  p_service_id uuid,
  p_requested_start_at timestamptz,
  p_idempotency_key text
)
returns table (
  appointment_id uuid,
  booking_reference text,
  appointment_status text,
  scheduled_start_at timestamptz,
  scheduled_end_at timestamptz,
  pending_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid := auth.uid();
  v_patient_id uuid;
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_timezone text;
  v_duration integer;
  v_buffer_before integer;
  v_buffer_after integer;
  v_confirmation_mode text;
  v_policy_version integer;
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_pending_expires_at timestamptz;
  v_status text;
  v_appointment_id uuid;
  v_booking_reference text;
  v_request_hash text;
  v_existing_hash text;
  v_existing_resource_id uuid;
  v_expired_ids uuid[];
begin
  if v_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if p_service_id is null or p_requested_start_at is null then
    raise exception 'Service and requested start time are required' using errcode = '22023';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 16 and 128
     or p_idempotency_key ~ '[[:space:]]' then
    raise exception 'A 16-128 character idempotency key without whitespace is required'
      using errcode = '22023';
  end if;

  select p.id into v_patient_id
  from public.patients p
  join public.profiles pr on pr.id = p.profile_id
  where p.profile_id = v_profile_id
    and p.is_active
    and pr.is_active;

  if v_patient_id is null then
    raise exception 'An active patient profile is required' using errcode = '42501';
  end if;

  select
    dc.doctor_id,
    dc.clinic_id,
    c.timezone,
    s.duration_minutes,
    s.buffer_before_minutes,
    s.buffer_after_minutes
  into
    v_doctor_id,
    v_clinic_id,
    v_timezone,
    v_duration,
    v_buffer_before,
    v_buffer_after
  from public.doctor_clinic_services s
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  join public.doctors d on d.id = dc.doctor_id
  where s.id = p_service_id
    and s.is_active
    and dc.is_active
    and dc.verification_status = 'approved'
    and c.is_active
    and d.is_active;

  if v_doctor_id is null then
    raise exception 'The selected service is not currently bookable' using errcode = '22023';
  end if;

  -- Hash the canonical request in the database; clients cannot spoof the hash.
  v_request_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'service_id', p_service_id,
          'requested_start_epoch', extract(epoch from p_requested_start_at)
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  -- Expired keys may be reused after the documented 24-hour retention window.
  delete from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'booking'
    and ir.idempotency_key = p_idempotency_key
    and ir.expires_at <= now();

  insert into public.idempotency_requests (
    patient_id, operation, idempotency_key, request_hash,
    resource_type, expires_at
  ) values (
    v_patient_id, 'booking', p_idempotency_key, v_request_hash,
    'appointment', now() + interval '24 hours'
  )
  on conflict (patient_id, operation, idempotency_key) do nothing;

  select ir.request_hash, ir.resource_id
    into v_existing_hash, v_existing_resource_id
  from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'booking'
    and ir.idempotency_key = p_idempotency_key
  for update;

  if v_existing_hash is distinct from v_request_hash then
    raise exception 'IDEMPOTENCY_KEY_REUSED'
      using errcode = '23505';
  end if;

  if v_existing_resource_id is not null then
    return query
    select a.id, a.booking_reference, a.status,
           a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
    from public.appointments a
    where a.id = v_existing_resource_id;
    return;
  end if;

  -- One lock namespace and one lock key per doctor, independent of clinic.
  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  if not exists (
    select 1 from public.patients p
    join public.profiles pr on pr.id = p.profile_id
    where p.id = v_patient_id and p.profile_id = v_profile_id
      and p.is_active and pr.is_active
  ) then
    raise exception 'Patient account is no longer active' using errcode = '42501';
  end if;

  -- Expire stale pending holds for this doctor before testing availability.
  select coalesce(pg_catalog.array_agg(a.id), array[]::uuid[])
    into v_expired_ids
  from public.appointments a
  join public.doctor_booking_claims c on c.appointment_id = a.id
  where c.doctor_id = v_doctor_id
    and c.claim_status = 'active'
    and a.status = 'pending'
    and a.pending_expires_at <= now();

  if pg_catalog.cardinality(v_expired_ids) > 0 then
    update public.appointments a
       set status = 'expired',
           pending_expires_at = null
     where a.id = any(v_expired_ids);

    update public.doctor_booking_claims c
       set claim_status = 'expired',
           released_at = now()
     where c.appointment_id = any(v_expired_ids)
       and c.claim_status = 'active';

    update public.slot_reservations r
       set status = 'expired'
     where r.appointment_id = any(v_expired_ids)
       and r.status = 'active';

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason
    )
    select a.id, v_profile_id, 'patient', 'approval_expired',
           'pending', 'expired', 'Approval hold elapsed'
    from public.appointments a where a.id = any(v_expired_ids);

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
    )
    select v_profile_id, dc.clinic_id, 'appointment.expired',
           'appointment', a.id, 'success', 'Approval hold elapsed'
    from public.appointments a
    join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where a.id = any(v_expired_ids);
  end if;

  select
    coalesce(p.confirmation_mode, 'instant'),
    coalesce(p.policy_version, 1)
  into v_confirmation_mode, v_policy_version
  from (select 1) seed
  left join public.clinic_booking_policies p on p.clinic_id = v_clinic_id;

  if v_confirmation_mode = 'doctor_approval' then
    v_status := 'pending';
    v_pending_expires_at := now() + interval '30 minutes';
  else
    v_status := 'confirmed';
    v_pending_expires_at := null;
  end if;

  -- Availability is re-evaluated after the lock and expiry sweep.
  select av.slot_start_at, av.slot_end_at
    into v_start_at, v_end_at
  from public.get_service_availability(p_service_id, (p_requested_start_at at time zone v_timezone)::date) av
  where av.slot_start_at = p_requested_start_at;

  if v_start_at is null then
    raise exception 'The requested slot is no longer available' using errcode = '23P01';
  end if;

  v_booking_reference := 'MED-' || pg_catalog.upper(
    pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12)
  );

  insert into public.appointments (
    patient_id, doctor_clinic_service_id, booking_reference,
    scheduled_start_at, scheduled_end_at, clinic_timezone, status,
    confirmation_mode_snapshot, booking_policy_version, pending_expires_at
  ) values (
    v_patient_id, p_service_id, v_booking_reference,
    v_start_at, v_end_at, v_timezone, v_status,
    v_confirmation_mode, v_policy_version, v_pending_expires_at
  )
  returning id into v_appointment_id;

  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id,
    claim_start_at, claim_end_at, claim_status
  ) values (
    v_doctor_id, v_clinic_id, v_appointment_id,
    v_start_at - pg_catalog.make_interval(mins => v_buffer_before),
    v_end_at + pg_catalog.make_interval(mins => v_buffer_after),
    'active'
  );

  if v_status = 'pending' then
    insert into public.slot_reservations (
      appointment_id, slot_start_at, slot_end_at, expires_at, status
    ) values (
      v_appointment_id, v_start_at, v_end_at, v_pending_expires_at, 'active'
    );
  end if;

  insert into public.appointment_history (
    appointment_id, actor_profile_id, actor_role,
    event_type, from_status, to_status, metadata
  ) values (
    v_appointment_id, v_profile_id, 'patient',
    case when v_status = 'pending' then 'booking_requested' else 'booked' end,
    null, v_status,
    pg_catalog.jsonb_build_object(
      'confirmation_mode', v_confirmation_mode,
      'policy_version', v_policy_version
    )
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, metadata
  ) values (
    v_profile_id, v_clinic_id, 'appointment.created',
    'appointment', v_appointment_id, 'success',
    pg_catalog.jsonb_build_object(
      'status', v_status,
      'doctor_id', v_doctor_id,
      'service_id', p_service_id
    )
  );

  update public.idempotency_requests
     set resource_id = v_appointment_id,
         response_status = 201
   where patient_id = v_patient_id
     and operation = 'booking'
     and idempotency_key = p_idempotency_key;

  return query
  select a.id, a.booking_reference, a.status,
         a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
  from public.appointments a
  where a.id = v_appointment_id;
end;
$$;

revoke all on function public.create_appointment(uuid, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.create_appointment(uuid, timestamptz, text)
  to authenticated;

comment on function public.create_appointment(uuid, timestamptz, text)
  is 'Atomically books an available service slot for auth.uid() patient; enforces doctor-wide advisory locking, stale-hold expiry, server-computed idempotency, buffered claims and immutable audit/history.';

commit;
