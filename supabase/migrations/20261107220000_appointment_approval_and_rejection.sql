-- Doctor/clinic-admin decision commands for pending appointments.
-- The common resolver serializes on the doctor lock before locking the appointment row.

begin;

create or replace function public._resolve_pending_appointment(
  p_appointment_id uuid,
  p_decision text,
  p_reason text default null
)
returns table (
  appointment_id uuid,
  appointment_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_patient_id uuid;
  v_status text;
  v_pending_expires_at timestamptz;
  v_actor_profile_id uuid := auth.uid();
  v_actor_role text;
  v_reservation_id uuid;
begin
  if v_actor_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if p_appointment_id is null or p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'A valid appointment and decision are required' using errcode = '22023';
  end if;
  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason cannot exceed 1000 characters' using errcode = '22023';
  end if;

  -- Appointment-to-doctor ownership is immutable; read it before taking the
  -- doctor lock, then lock the appointment only after the doctor lock.
  select dc.doctor_id, dc.clinic_id, a.patient_id
    into v_doctor_id, v_clinic_id, v_patient_id
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where a.id = p_appointment_id;

  if v_doctor_id is null then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;

  if public.is_clinic_admin_for(v_clinic_id) then
    v_actor_role := 'clinic_admin';
  elsif public.current_user_has_role('doctor')
        and public.current_doctor_id() = v_doctor_id then
    v_actor_role := 'doctor';
  else
    raise exception 'Only the assigned doctor or an administrator of this clinic may decide this appointment'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  select a.status, a.pending_expires_at
    into v_status, v_pending_expires_at
  from public.appointments a
  where a.id = p_appointment_id
  for update;

  if v_status is null then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;

  -- Revalidate tenant membership after acquiring the doctor and appointment locks.
  if (v_actor_role = 'clinic_admin' and not public.is_clinic_admin_for(v_clinic_id))
     or (v_actor_role = 'doctor' and (
       not public.current_user_has_role('doctor')
       or public.current_doctor_id() is distinct from v_doctor_id
     )) then
    raise exception 'Appointment review authorization changed during the request'
      using errcode = '42501';
  end if;

  -- Safe retries of the same decision return the already-final result.
  if (p_decision = 'approve' and v_status = 'confirmed')
     or (p_decision = 'reject' and v_status = 'rejected') then
    return query select p_appointment_id, v_status;
    return;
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

    return query select p_appointment_id, 'expired'::text;
    return;
  end if;

  if v_status <> 'pending' then
    raise exception 'Appointment is not awaiting a decision'
      using errcode = '55000';
  end if;

  select r.id into v_reservation_id
  from public.slot_reservations r
  where r.appointment_id = p_appointment_id
    and r.status = 'active'
  for update;

  if v_reservation_id is null then
    raise exception 'Pending appointment has no active slot reservation'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.doctor_booking_claims c
    where c.appointment_id = p_appointment_id
      and c.doctor_id = v_doctor_id
      and c.claim_status = 'active'
  ) then
    raise exception 'Pending appointment has no active doctor claim'
      using errcode = '23514';
  end if;

  if p_decision = 'approve' then
    update public.appointments
       set status = 'confirmed',
           pending_expires_at = null
     where id = p_appointment_id;

    update public.slot_reservations
       set status = 'consumed',
           consumed_at = now()
     where id = v_reservation_id;

    insert into public.appointment_history (
      appointment_id, actor_profile_id, actor_role, event_type,
      from_status, to_status, reason
    ) values (
      p_appointment_id, v_actor_profile_id, v_actor_role,
      'appointment_approved', 'pending', 'confirmed', p_reason
    );

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
    ) values (
      v_actor_profile_id, v_clinic_id, 'appointment.approved',
      'appointment', p_appointment_id, 'success', p_reason
    );

    return query select p_appointment_id, 'confirmed'::text;
    return;
  end if;

  update public.appointments
     set status = 'rejected',
         pending_expires_at = null
   where id = p_appointment_id;

  update public.doctor_booking_claims
     set claim_status = 'released',
         released_at = now()
   where doctor_booking_claims.appointment_id = p_appointment_id
     and claim_status = 'active';

  update public.slot_reservations
     set status = 'released'
   where id = v_reservation_id;

  insert into public.appointment_history (
    appointment_id, actor_profile_id, actor_role, event_type,
    from_status, to_status, reason
  ) values (
    p_appointment_id, v_actor_profile_id, v_actor_role,
    'appointment_rejected', 'pending', 'rejected', p_reason
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
  ) values (
    v_actor_profile_id, v_clinic_id, 'appointment.rejected',
    'appointment', p_appointment_id, 'success', p_reason
  );

  return query select p_appointment_id, 'rejected'::text;
end;
$$;

create or replace function public.approve_appointment(p_appointment_id uuid)
returns table (appointment_id uuid, appointment_status text)
language sql
security definer
set search_path = ''
as $$
  select * from public._resolve_pending_appointment(p_appointment_id, 'approve', null);
$$;

create or replace function public.reject_appointment(
  p_appointment_id uuid,
  p_reason text default null
)
returns table (appointment_id uuid, appointment_status text)
language sql
security definer
set search_path = ''
as $$
  select * from public._resolve_pending_appointment(p_appointment_id, 'reject', p_reason);
$$;

revoke all on function public._resolve_pending_appointment(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.approve_appointment(uuid)
  from public, anon, authenticated;
revoke all on function public.reject_appointment(uuid, text)
  from public, anon, authenticated;

grant execute on function public.approve_appointment(uuid) to authenticated;
grant execute on function public.reject_appointment(uuid, text) to authenticated;

comment on function public.approve_appointment(uuid)
  is 'Approves a pending appointment for the assigned doctor or clinic administrator; consumes the reservation and preserves the active doctor claim.';
comment on function public.reject_appointment(uuid, text)
  is 'Rejects a pending appointment for the assigned doctor or clinic administrator; releases the claim and reservation and records an optional reason.';

commit;
