-- Linked rescheduling: same service/doctor in Week 01, with atomic instant-mode
-- replacement or approval-mode hold while the original remains confirmed.

begin;

create unique index if not exists appointments_one_active_replacement_uq
  on public.appointments (rescheduled_from_appointment_id)
  where rescheduled_from_appointment_id is not null
    and status in ('pending', 'confirmed');

create or replace function public.finalize_approved_reschedule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_original_status text;
  v_original_patient_id uuid;
  v_clinic_id uuid;
  v_actor_role text;
begin
  if old.status = 'pending'
     and new.status = 'confirmed'
     and new.rescheduled_from_appointment_id is not null then

    select original.status, original.patient_id, dc.clinic_id
      into v_original_status, v_original_patient_id, v_clinic_id
    from public.appointments original
    join public.doctor_clinic_services s on s.id = original.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where original.id = new.rescheduled_from_appointment_id
    for update of original;

    if v_original_status is distinct from 'confirmed'
       or v_original_patient_id is distinct from new.patient_id then
      raise exception 'The original appointment is no longer eligible for replacement'
        using errcode = '55000';
    end if;

    update public.appointments
       set status = 'rescheduled'
     where id = new.rescheduled_from_appointment_id
       and status = 'confirmed';

    update public.doctor_booking_claims
       set claim_status = 'released',
           released_at = now()
     where appointment_id = new.rescheduled_from_appointment_id
       and claim_status = 'active';

    if not found then
      raise exception 'The original appointment has no active doctor claim'
        using errcode = '23514';
    end if;

    if public.is_clinic_admin_for(v_clinic_id) then
      v_actor_role := 'clinic_admin';
    else
      v_actor_role := 'doctor';
    end if;

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason, metadata
    ) values (
      new.rescheduled_from_appointment_id, auth.uid(), v_actor_role,
      'appointment_rescheduled', 'confirmed', 'rescheduled', null,
      pg_catalog.jsonb_build_object('replacement_appointment_id', new.id)
    );

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, metadata
    ) values (
      auth.uid(), v_clinic_id, 'appointment.rescheduled',
      'appointment', new.rescheduled_from_appointment_id, 'success',
      pg_catalog.jsonb_build_object('replacement_appointment_id', new.id)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists appointments_finalize_reschedule on public.appointments;
create trigger appointments_finalize_reschedule
after update of status on public.appointments
for each row execute function public.finalize_approved_reschedule();

revoke all on function public.finalize_approved_reschedule()
  from public, anon, authenticated;

create or replace function public.reschedule_appointment(
  p_original_appointment_id uuid,
  p_requested_start_at timestamptz,
  p_idempotency_key text,
  p_reason text default null
)
returns table (
  appointment_id uuid,
  original_appointment_id uuid,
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
  v_actor_profile_id uuid := auth.uid();
  v_patient_id uuid;
  v_owner_profile_id uuid;
  v_service_id uuid;
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_timezone text;
  v_original_start timestamptz;
  v_original_status text;
  v_confirmation_mode text;
  v_policy_version integer;
  v_cutoff integer;
  v_duration integer;
  v_buffer_before integer;
  v_buffer_after integer;
  v_status text;
  v_pending_expires_at timestamptz;
  v_start_at timestamptz;
  v_end_at timestamptz;
  v_replacement_id uuid;
  v_booking_reference text;
  v_request_hash text;
  v_existing_hash text;
  v_existing_resource_id uuid;
  v_expired_ids uuid[];
  v_actor_role text;
begin
  if v_actor_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if p_original_appointment_id is null or p_requested_start_at is null then
    raise exception 'Original appointment and requested start time are required'
      using errcode = '22023';
  end if;
  if p_idempotency_key is null
     or length(p_idempotency_key) not between 16 and 128
     or p_idempotency_key ~ '[[:space:]]' then
    raise exception 'A 16-128 character idempotency key without whitespace is required'
      using errcode = '22023';
  end if;
  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason cannot exceed 1000 characters' using errcode = '22023';
  end if;

  select
    a.patient_id, p.profile_id, a.doctor_clinic_service_id,
    dc.doctor_id, dc.clinic_id, c.timezone, a.scheduled_start_at
  into
    v_patient_id, v_owner_profile_id, v_service_id,
    v_doctor_id, v_clinic_id, v_timezone, v_original_start
  from public.appointments a
  join public.patients p on p.id = a.patient_id
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  where a.id = p_original_appointment_id;

  if v_patient_id is null then
    raise exception 'Original appointment not found' using errcode = 'P0002';
  end if;

  if v_owner_profile_id = v_actor_profile_id then
    v_actor_role := 'patient';
  elsif public.is_clinic_admin_for(v_clinic_id) then
    v_actor_role := 'clinic_admin';
    if p_reason is null or length(trim(p_reason)) = 0 then
      raise exception 'Clinic administrator rescheduling requires an audit reason'
        using errcode = '22023';
    end if;
  else
    raise exception 'Only the owning patient or an administrator of this clinic may reschedule'
      using errcode = '42501';
  end if;

  v_request_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'original_appointment_id', p_original_appointment_id,
          'requested_start_epoch', extract(epoch from p_requested_start_at),
          'actor_profile_id', v_actor_profile_id,
          'reason', p_reason
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  delete from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'reschedule'
    and ir.idempotency_key = p_idempotency_key
    and ir.expires_at <= now();

  insert into public.idempotency_requests (
    patient_id, operation, idempotency_key, request_hash,
    resource_type, expires_at
  ) values (
    v_patient_id, 'reschedule', p_idempotency_key, v_request_hash,
    'appointment', now() + interval '24 hours'
  )
  on conflict (patient_id, operation, idempotency_key) do nothing;

  select ir.request_hash, ir.resource_id
    into v_existing_hash, v_existing_resource_id
  from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'reschedule'
    and ir.idempotency_key = p_idempotency_key
  for update;

  if v_existing_hash is distinct from v_request_hash then
    raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '23505';
  end if;

  if v_existing_resource_id is not null then
    return query
    select a.id, a.rescheduled_from_appointment_id, a.booking_reference,
           a.status, a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
    from public.appointments a where a.id = v_existing_resource_id;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  select a.status, a.scheduled_start_at
    into v_original_status, v_original_start
  from public.appointments a
  where a.id = p_original_appointment_id
  for update;

  if v_original_status <> 'confirmed' then
    raise exception 'Only a confirmed appointment may be rescheduled'
      using errcode = '55000';
  end if;

  if (v_actor_role = 'clinic_admin' and not public.is_clinic_admin_for(v_clinic_id))
     or (v_actor_role = 'patient' and not exists (
       select 1 from public.patients p
       join public.profiles pr on pr.id = p.profile_id
       where p.id = v_patient_id and p.profile_id = v_actor_profile_id
         and p.is_active and pr.is_active
     )) then
    raise exception 'Reschedule authorization changed during the request'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.doctor_booking_claims c
    where c.appointment_id = p_original_appointment_id
      and c.doctor_id = v_doctor_id
      and c.claim_status = 'active'
  ) then
    raise exception 'Original appointment has no active doctor claim'
      using errcode = '23514';
  end if;

  select coalesce(p.patient_cancellation_cutoff_minutes, 120),
         coalesce(p.confirmation_mode, 'instant'),
         coalesce(p.policy_version, 1)
    into v_cutoff, v_confirmation_mode, v_policy_version
  from (select 1) seed
  left join public.clinic_booking_policies p on p.clinic_id = v_clinic_id;

  if v_actor_role = 'patient'
     and now() > v_original_start - pg_catalog.make_interval(mins => v_cutoff) then
    raise exception 'RESCHEDULE_CUTOFF_PASSED' using errcode = '55000';
  end if;

  if exists (
    select 1 from public.appointments a
    where a.rescheduled_from_appointment_id = p_original_appointment_id
      and a.status in ('pending', 'confirmed')
  ) then
    raise exception 'An active replacement request already exists'
      using errcode = '55000';
  end if;

  select
    s.duration_minutes, s.buffer_before_minutes, s.buffer_after_minutes
    into v_duration, v_buffer_before, v_buffer_after
  from public.doctor_clinic_services s
  where s.id = v_service_id and s.is_active;

  if v_duration is null then
    raise exception 'The original service is no longer bookable' using errcode = '22023';
  end if;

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
       set status = 'expired', pending_expires_at = null
     where a.id = any(v_expired_ids);

    update public.doctor_booking_claims c
       set claim_status = 'expired', released_at = now()
     where c.appointment_id = any(v_expired_ids) and c.claim_status = 'active';

    update public.slot_reservations r
       set status = 'expired'
     where r.appointment_id = any(v_expired_ids) and r.status = 'active';

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason
    )
    select a.id, v_actor_profile_id, v_actor_role, 'approval_expired',
           'pending', 'expired', 'Approval hold elapsed'
    from public.appointments a where a.id = any(v_expired_ids);

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
    )
    select v_actor_profile_id, dc.clinic_id, 'appointment.expired',
           'appointment', a.id, 'success', 'Approval hold elapsed'
    from public.appointments a
    join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where a.id = any(v_expired_ids);
  end if;

  select av.slot_start_at, av.slot_end_at
    into v_start_at, v_end_at
  from public.get_service_availability(
    v_service_id, (p_requested_start_at at time zone v_timezone)::date
  ) av
  where av.slot_start_at = p_requested_start_at;

  if v_start_at is null then
    raise exception 'The requested replacement slot is no longer available'
      using errcode = '23P01';
  end if;

  if v_confirmation_mode = 'doctor_approval' then
    v_status := 'pending';
    v_pending_expires_at := now() + interval '30 minutes';
  else
    v_status := 'confirmed';
    v_pending_expires_at := null;
  end if;

  v_booking_reference := 'MED-' || pg_catalog.upper(
    pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12)
  );

  insert into public.appointments (
    patient_id, doctor_clinic_service_id, rescheduled_from_appointment_id,
    booking_reference, scheduled_start_at, scheduled_end_at, clinic_timezone,
    status, confirmation_mode_snapshot, booking_policy_version, pending_expires_at
  ) values (
    v_patient_id, v_service_id, p_original_appointment_id,
    v_booking_reference, v_start_at, v_end_at, v_timezone,
    v_status, v_confirmation_mode, v_policy_version, v_pending_expires_at
  )
  returning id into v_replacement_id;

  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id, claim_start_at, claim_end_at, claim_status
  ) values (
    v_doctor_id, v_clinic_id, v_replacement_id,
    v_start_at - pg_catalog.make_interval(mins => v_buffer_before),
    v_end_at + pg_catalog.make_interval(mins => v_buffer_after),
    'active'
  );

  if v_status = 'pending' then
    insert into public.slot_reservations (
      appointment_id, slot_start_at, slot_end_at, expires_at, status
    ) values (
      v_replacement_id, v_start_at, v_end_at, v_pending_expires_at, 'active'
    );

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason, metadata
    ) values (
      p_original_appointment_id, v_actor_profile_id, v_actor_role,
      'reschedule_requested', 'confirmed', 'confirmed', p_reason,
      pg_catalog.jsonb_build_object('replacement_appointment_id', v_replacement_id)
    );

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason, metadata
    ) values (
      v_replacement_id, v_actor_profile_id, v_actor_role,
      'reschedule_booking_requested', null, 'pending', p_reason,
      pg_catalog.jsonb_build_object('original_appointment_id', p_original_appointment_id)
    );
  else
    update public.appointments
       set status = 'rescheduled'
     where id = p_original_appointment_id and status = 'confirmed';

    update public.doctor_booking_claims
       set claim_status = 'released', released_at = now()
     where appointment_id = p_original_appointment_id and claim_status = 'active';

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason, metadata
    ) values (
      p_original_appointment_id, v_actor_profile_id, v_actor_role,
      'appointment_rescheduled', 'confirmed', 'rescheduled', p_reason,
      pg_catalog.jsonb_build_object('replacement_appointment_id', v_replacement_id)
    );

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason, metadata
    ) values (
      v_replacement_id, v_actor_profile_id, v_actor_role,
      'appointment_created_by_reschedule', null, 'confirmed', p_reason,
      pg_catalog.jsonb_build_object('original_appointment_id', p_original_appointment_id)
    );
  end if;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason, metadata
  ) values (
    v_actor_profile_id, v_clinic_id, 'appointment.reschedule_requested',
    'appointment', p_original_appointment_id, 'success', p_reason,
    pg_catalog.jsonb_build_object(
      'replacement_appointment_id', v_replacement_id,
      'confirmation_mode', v_confirmation_mode
    )
  );

  update public.idempotency_requests
     set resource_id = v_replacement_id, response_status = 201
   where patient_id = v_patient_id
     and operation = 'reschedule'
     and idempotency_key = p_idempotency_key;

  return query
  select a.id, a.rescheduled_from_appointment_id, a.booking_reference,
         a.status, a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
  from public.appointments a where a.id = v_replacement_id;
end;
$$;

revoke all on function public.reschedule_appointment(uuid, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.reschedule_appointment(uuid, timestamptz, text, text)
  to authenticated;

comment on function public.reschedule_appointment(uuid, timestamptz, text, text)
  is 'Idempotently reschedules an owned appointment or clinic-admin operational reschedule to another slot for the same service/doctor. Instant mode atomically switches claims; approval mode keeps the original confirmed until replacement approval.';

commit;
