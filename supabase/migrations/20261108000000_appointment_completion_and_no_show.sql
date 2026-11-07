-- Doctor completion and doctor/admin no-show commands.
-- These terminal transitions intentionally retain the doctor booking claim.

begin;

create or replace function public._mark_appointment_outcome(
  p_appointment_id uuid,
  p_outcome text
)
returns table (
  appointment_id uuid,
  appointment_status text,
  outcome_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_actor_profile_id uuid := auth.uid();
  v_actor_role text;
  v_status text;
  v_start_at timestamptz;
  v_outcome_at timestamptz;
begin
  if v_actor_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if p_appointment_id is null or p_outcome is null
     or p_outcome not in ('completed', 'no_show') then
    raise exception 'A valid appointment and outcome are required' using errcode = '22023';
  end if;

  select dc.doctor_id, dc.clinic_id
    into v_doctor_id, v_clinic_id
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where a.id = p_appointment_id;

  if v_doctor_id is null then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;

  if p_outcome = 'completed' then
    if public.current_user_has_role('doctor')
       and public.current_doctor_id() = v_doctor_id then
      v_actor_role := 'doctor';
    else
      raise exception 'Only the assigned doctor may mark an appointment completed'
        using errcode = '42501';
    end if;
  else
    if public.is_clinic_admin_for(v_clinic_id) then
      v_actor_role := 'clinic_admin';
    elsif public.current_user_has_role('doctor')
          and public.current_doctor_id() = v_doctor_id then
      v_actor_role := 'doctor';
    else
      raise exception 'Only the assigned doctor or an administrator of this clinic may mark no-show'
        using errcode = '42501';
    end if;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  select a.status, a.scheduled_start_at
    into v_status, v_start_at
  from public.appointments a
  where a.id = p_appointment_id
  for update;

  if (v_actor_role = 'clinic_admin' and not public.is_clinic_admin_for(v_clinic_id))
     or (v_actor_role = 'doctor' and (
       not public.current_user_has_role('doctor')
       or public.current_doctor_id() is distinct from v_doctor_id
     )) then
    raise exception 'Appointment outcome authorization changed during the request'
      using errcode = '42501';
  end if;

  if (p_outcome = 'completed' and v_status = 'completed')
     or (p_outcome = 'no_show' and v_status = 'no_show') then
    select case when p_outcome = 'completed' then a.completed_at else a.no_show_at end
      into v_outcome_at
    from public.appointments a where a.id = p_appointment_id;
    return query select p_appointment_id, v_status, v_outcome_at;
    return;
  end if;

  if v_status <> 'confirmed' then
    raise exception 'Only confirmed appointments may be marked completed or no-show'
      using errcode = '55000';
  end if;

  if p_outcome = 'completed' and now() < v_start_at then
    raise exception 'An appointment cannot be completed before its scheduled start'
      using errcode = '55000';
  end if;

  if p_outcome = 'no_show' and now() < v_start_at + interval '15 minutes' then
    raise exception 'NO_SHOW_NOT_YET_ELIGIBLE' using errcode = '55000';
  end if;

  v_outcome_at := now();

  if p_outcome = 'completed' then
    update public.appointments
       set status = 'completed', completed_at = v_outcome_at
     where id = p_appointment_id;
  else
    update public.appointments
       set status = 'no_show', no_show_at = v_outcome_at
     where id = p_appointment_id;
  end if;

  insert into public.appointment_history (
    appointment_id, actor_profile_id, actor_role, event_type,
    from_status, to_status
  ) values (
    p_appointment_id, v_actor_profile_id, v_actor_role,
    case when p_outcome = 'completed' then 'appointment_completed' else 'appointment_no_show' end,
    'confirmed', p_outcome
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome
  ) values (
    v_actor_profile_id, v_clinic_id,
    case when p_outcome = 'completed' then 'appointment.completed' else 'appointment.no_show' end,
    'appointment', p_appointment_id, 'success'
  );

  return query select p_appointment_id, p_outcome, v_outcome_at;
end;
$$;

create or replace function public.complete_appointment(p_appointment_id uuid)
returns table (appointment_id uuid, appointment_status text, completed_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select * from public._mark_appointment_outcome(p_appointment_id, 'completed');
$$;

create or replace function public.mark_appointment_no_show(p_appointment_id uuid)
returns table (appointment_id uuid, appointment_status text, no_show_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select * from public._mark_appointment_outcome(p_appointment_id, 'no_show');
$$;

revoke all on function public._mark_appointment_outcome(uuid, text)
  from public, anon, authenticated;
revoke all on function public.complete_appointment(uuid)
  from public, anon, authenticated;
revoke all on function public.mark_appointment_no_show(uuid)
  from public, anon, authenticated;

grant execute on function public.complete_appointment(uuid) to authenticated;
grant execute on function public.mark_appointment_no_show(uuid) to authenticated;

comment on function public.complete_appointment(uuid)
  is 'Marks a confirmed appointment completed; callable only by its assigned doctor and not before scheduled start.';
comment on function public.mark_appointment_no_show(uuid)
  is 'Marks a confirmed appointment no-show; callable by assigned doctor or clinic admin at least 15 minutes after scheduled start.';

commit;
