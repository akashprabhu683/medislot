-- Patient cancellation and clinic-admin cutoff override.
-- All cancellation writes are atomic and idempotent.

begin;

create or replace function public.cancel_appointment(
  p_appointment_id uuid,
  p_idempotency_key text,
  p_reason text default null
)
returns table (
  appointment_id uuid,
  appointment_status text,
  cancelled_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_profile_id uuid := auth.uid();
  v_patient_id uuid;
  v_owner_profile_id uuid;
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_status text;
  v_pending_expires_at timestamptz;
  v_start_at timestamptz;
  v_cutoff integer;
  v_actor_role text;
  v_source text;
  v_is_owner boolean;
  v_is_admin boolean;
  v_request_hash text;
  v_existing_hash text;
  v_existing_resource_id uuid;
  v_cancelled_at timestamptz;
begin
  if v_actor_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if p_appointment_id is null then
    raise exception 'Appointment ID is required' using errcode = '22023';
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

  select a.patient_id, p.profile_id, dc.doctor_id, dc.clinic_id
    into v_patient_id, v_owner_profile_id, v_doctor_id, v_clinic_id
  from public.appointments a
  join public.patients p on p.id = a.patient_id
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where a.id = p_appointment_id;

  if v_patient_id is null then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;

  v_is_owner := v_owner_profile_id = v_actor_profile_id;
  v_is_admin := public.is_clinic_admin_for(v_clinic_id);

  if v_is_owner then
    v_actor_role := 'patient';
    v_source := 'patient';
  elsif v_is_admin then
    v_actor_role := 'clinic_admin';
    v_source := 'clinic_admin';
    if p_reason is null or length(trim(p_reason)) = 0 then
      raise exception 'Clinic administrator cancellation requires a reason'
        using errcode = '22023';
    end if;
  else
    raise exception 'Only the owning patient or an administrator of this clinic may cancel this appointment'
      using errcode = '42501';
  end if;

  v_request_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'appointment_id', p_appointment_id,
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
    and ir.operation = 'cancellation'
    and ir.idempotency_key = p_idempotency_key
    and ir.expires_at <= now();

  insert into public.idempotency_requests (
    patient_id, operation, idempotency_key, request_hash,
    resource_type, expires_at
  ) values (
    v_patient_id, 'cancellation', p_idempotency_key, v_request_hash,
    'appointment', now() + interval '24 hours'
  )
  on conflict (patient_id, operation, idempotency_key) do nothing;

  select ir.request_hash, ir.resource_id
    into v_existing_hash, v_existing_resource_id
  from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'cancellation'
    and ir.idempotency_key = p_idempotency_key
  for update;

  if v_existing_hash is distinct from v_request_hash then
    raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '23505';
  end if;

  if v_existing_resource_id is not null then
    return query
    select a.id, a.status, a.cancelled_at
    from public.appointments a
    where a.id = v_existing_resource_id;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  select a.status, a.pending_expires_at, a.scheduled_start_at
    into v_status, v_pending_expires_at, v_start_at
  from public.appointments a
  where a.id = p_appointment_id
  for update;

  if (v_actor_role = 'clinic_admin' and not public.is_clinic_admin_for(v_clinic_id))
     or (v_actor_role = 'patient' and not exists (
       select 1 from public.patients p
       join public.profiles pr on pr.id = p.profile_id
       where p.id = v_patient_id and p.profile_id = v_actor_profile_id
         and p.is_active and pr.is_active
     )) then
    raise exception 'Cancellation authorization changed during the request'
      using errcode = '42501';
  end if;

  if v_status not in ('pending', 'confirmed') then
    raise exception 'Only pending or confirmed appointments may be cancelled'
      using errcode = '55000';
  end if;

  select coalesce(p.patient_cancellation_cutoff_minutes, 120)
    into v_cutoff
  from (select 1) seed
  left join public.clinic_booking_policies p on p.clinic_id = v_clinic_id;

  if v_actor_role = 'patient'
     and now() > v_start_at - pg_catalog.make_interval(mins => v_cutoff) then
    raise exception 'CANCELLATION_CUTOFF_PASSED' using errcode = '55000';
  end if;

  if v_status = 'pending' and v_pending_expires_at <= now() then
    update public.appointments
       set status = 'expired',
           pending_expires_at = null
     where id = p_appointment_id;

    update public.doctor_booking_claims
       set claim_status = 'expired',
           released_at = now()
     where doctor_booking_claims.appointment_id = p_appointment_id
       and claim_status = 'active';

    update public.slot_reservations
       set status = 'expired'
     where slot_reservations.appointment_id = p_appointment_id
       and status = 'active';

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason
    ) values (
      p_appointment_id, v_actor_profile_id, v_actor_role,
      'approval_expired', 'pending', 'expired', 'Approval hold elapsed'
    );

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
    ) values (
      v_actor_profile_id, v_clinic_id, 'appointment.expired',
      'appointment', p_appointment_id, 'success', 'Approval hold elapsed'
    );

    update public.idempotency_requests
       set resource_id = p_appointment_id, response_status = 200
     where patient_id = v_patient_id
       and operation = 'cancellation'
       and idempotency_key = p_idempotency_key;

    return query select p_appointment_id, 'expired'::text, null::timestamptz;
    return;
  end if;

  v_cancelled_at := now();

  update public.appointments
     set status = 'cancelled',
         pending_expires_at = null,
         cancelled_at = v_cancelled_at
   where id = p_appointment_id;

  update public.doctor_booking_claims
     set claim_status = 'released',
         released_at = v_cancelled_at
   where doctor_booking_claims.appointment_id = p_appointment_id
     and claim_status = 'active';

  update public.slot_reservations
     set status = 'released'
   where slot_reservations.appointment_id = p_appointment_id
     and status = 'active';

  insert into public.appointment_cancellations (
    appointment_id, cancelled_by_profile_id, actor_role, reason,
    cancellation_source, cutoff_minutes_snapshot, cancelled_at
  ) values (
    p_appointment_id, v_actor_profile_id, v_actor_role, p_reason,
    v_source, v_cutoff, v_cancelled_at
  );

  insert into public.appointment_history (
    appointment_id, actor_profile_id, actor_role, event_type,
    from_status, to_status, reason, metadata
  ) values (
    p_appointment_id, v_actor_profile_id, v_actor_role,
    'appointment_cancelled', v_status, 'cancelled', p_reason,
    pg_catalog.jsonb_build_object('cutoff_minutes_snapshot', v_cutoff)
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
  ) values (
    v_actor_profile_id, v_clinic_id, 'appointment.cancelled',
    'appointment', p_appointment_id, 'success', p_reason
  );

  update public.idempotency_requests
     set resource_id = p_appointment_id, response_status = 200
   where patient_id = v_patient_id
     and operation = 'cancellation'
     and idempotency_key = p_idempotency_key;

  return query select p_appointment_id, 'cancelled'::text, v_cancelled_at;
end;
$$;

revoke all on function public.cancel_appointment(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.cancel_appointment(uuid, text, text)
  to authenticated;

comment on function public.cancel_appointment(uuid, text, text)
  is 'Idempotent patient cancellation subject to the clinic cutoff, or clinic-admin cancellation with a required reason and cutoff override; atomically releases the doctor claim and records cancellation/history/audit.';

commit;
