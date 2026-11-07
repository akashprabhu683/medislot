-- MEDISLOT trusted schedule management commands.
-- Weekly schedules are replaced as a future configuration; existing bookings
-- remain immutable and are returned as conflicts for explicit resolution.

begin;

create or replace function public.replace_clinic_operating_sessions(
  p_clinic_id uuid,
  p_sessions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_local_today date;
  v_conflicts jsonb;
  v_count integer;
  v_doctor_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_sessions is null or jsonb_typeof(p_sessions) <> 'array' or jsonb_array_length(p_sessions) > 70 then
    raise exception 'Sessions must be an array containing at most 70 entries'
      using errcode = '22023';
  end if;

  select c.timezone into v_timezone
  from public.clinics c
  where c.id = p_clinic_id and c.is_active
    and exists (
      select 1 from public.clinic_admins ca
      where ca.clinic_id = c.id
        and ca.profile_id = auth.uid()
        and ca.is_active
    );

  if v_timezone is null then
    raise exception 'Active clinic administrator membership required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_timezone) then
    raise exception 'Clinic timezone is not a valid IANA timezone'
      using errcode = '22023';
  end if;

  v_local_today := (now() at time zone v_timezone)::date;

  select count(*) into v_count
  from jsonb_to_recordset(p_sessions) as s(
    weekday smallint,
    starts_at_local time,
    ends_at_local time,
    effective_from date,
    effective_to date
  );

  if v_count > 70 or exists (
    select 1
    from jsonb_to_recordset(p_sessions) as s(
      weekday smallint,
      starts_at_local time,
      ends_at_local time,
      effective_from date,
      effective_to date
    )
    where s.weekday is null
       or s.weekday not between 1 and 7
       or s.starts_at_local is null
       or s.ends_at_local is null
       or s.starts_at_local >= s.ends_at_local
       or s.effective_from is null
       or s.effective_from < v_local_today
       or (s.effective_to is not null and s.effective_to < s.effective_from)
  ) then
    raise exception 'One or more clinic sessions have invalid weekday, time or effective dates'
      using errcode = '22023';
  end if;

  if exists (
    with parsed_sessions as (
      select e.ordinality, s.*
      from jsonb_array_elements(p_sessions) with ordinality as e(value, ordinality)
      cross join lateral jsonb_to_record(e.value) as s(
        weekday smallint,
        starts_at_local time,
        ends_at_local time,
        effective_from date,
        effective_to date
      )
    )
    select 1
    from parsed_sessions a
    join parsed_sessions b on a.ordinality < b.ordinality
      and a.weekday = b.weekday
      and (a.effective_to is null or b.effective_from <= a.effective_to)
      and (b.effective_to is null or a.effective_from <= b.effective_to)
      and a.starts_at_local < b.ends_at_local
      and a.ends_at_local > b.starts_at_local
  ) then
    raise exception 'Clinic sessions must not overlap for the same weekday and effective date range'
      using errcode = '22023';
  end if;

  -- Serialize this edit with booking writers for every doctor at this clinic.
  -- Lock doctors in stable UUID order to avoid deadlocks.
  for v_doctor_id in
    select distinct dc.doctor_id
    from public.doctor_clinics dc
    where dc.clinic_id = p_clinic_id
    order by dc.doctor_id
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      1296387405,
      pg_catalog.hashtext(v_doctor_id::text)
    );
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'appointment_id', a.id,
    'booking_reference', a.booking_reference,
    'scheduled_start_at', a.scheduled_start_at,
    'scheduled_end_at', a.scheduled_end_at,
    'local_date', (a.scheduled_start_at at time zone v_timezone)::date,
    'reason', 'outside_proposed_clinic_hours'
  ) order by a.scheduled_start_at), '[]'::jsonb)
  into v_conflicts
  from public.appointments a
  where a.status in ('pending', 'confirmed')
    and a.scheduled_end_at > now()
    and exists (
      select 1
      from public.doctor_clinic_services s
      join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
      where s.id = a.doctor_clinic_service_id
        and dc.clinic_id = p_clinic_id
    )
    and not exists (
      select 1 from public.clinic_operating_exceptions e
      where e.clinic_id = p_clinic_id
        and e.exception_date = (a.scheduled_start_at at time zone v_timezone)::date
    )
    and not exists (
      select 1
      from jsonb_to_recordset(p_sessions) as proposed(
        weekday smallint,
        starts_at_local time,
        ends_at_local time,
        effective_from date,
        effective_to date
      )
      where proposed.weekday = extract(isodow from (a.scheduled_start_at at time zone v_timezone))::smallint
        and (a.scheduled_start_at at time zone v_timezone)::date >= proposed.effective_from
        and (proposed.effective_to is null
             or (a.scheduled_start_at at time zone v_timezone)::date <= proposed.effective_to)
        and (a.scheduled_start_at at time zone v_timezone)::time >= proposed.starts_at_local
        and (a.scheduled_end_at at time zone v_timezone)::time <= proposed.ends_at_local
    );

  -- Preserve ended schedule rows. Future rows are deactivated rather than
  -- deleted so audit/history remains available.
  update public.clinic_operating_sessions
     set is_active = false,
         effective_to = case
           when effective_from < v_local_today then v_local_today - 1
           else effective_to
         end
   where clinic_id = p_clinic_id
     and is_active
     and (effective_to is null or effective_to >= v_local_today);

  insert into public.clinic_operating_sessions (
    clinic_id, weekday, starts_at_local, ends_at_local, effective_from, effective_to
  )
  select p_clinic_id, s.weekday, s.starts_at_local, s.ends_at_local,
         s.effective_from, s.effective_to
  from jsonb_to_recordset(p_sessions) as s(
    weekday smallint,
    starts_at_local time,
    ends_at_local time,
    effective_from date,
    effective_to date
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    auth.uid(), p_clinic_id, 'clinic_schedule.replaced',
    'clinic', p_clinic_id, 'success',
    jsonb_build_object('session_count', v_count, 'conflict_count', jsonb_array_length(v_conflicts))
  );

  return jsonb_build_object(
    'clinic_id', p_clinic_id,
    'saved', true,
    'conflicts', v_conflicts,
    'conflict_count', jsonb_array_length(v_conflicts)
  );
end;
$$;

create or replace function public.replace_doctor_schedules(
  p_doctor_clinic_id uuid,
  p_sessions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_timezone text;
  v_local_today date;
  v_conflicts jsonb;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_sessions is null or jsonb_typeof(p_sessions) <> 'array' or jsonb_array_length(p_sessions) > 70 then
    raise exception 'Sessions must be an array containing at most 70 entries'
      using errcode = '22023';
  end if;

  select dc.doctor_id, dc.clinic_id, c.timezone
    into v_doctor_id, v_clinic_id, v_timezone
  from public.doctor_clinics dc
  join public.clinics c on c.id = dc.clinic_id
  join public.doctors d on d.id = dc.doctor_id
  where dc.id = p_doctor_clinic_id
    and dc.is_active
    and dc.verification_status = 'approved'
    and c.is_active
    and d.is_active
    and (
      d.profile_id = auth.uid()
      or exists (
        select 1 from public.clinic_admins ca
        where ca.clinic_id = dc.clinic_id
          and ca.profile_id = auth.uid()
          and ca.is_active
      )
    );

  if v_doctor_id is null then
    raise exception 'Assigned doctor or clinic administrator access required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_timezone) then
    raise exception 'Clinic timezone is not a valid IANA timezone'
      using errcode = '22023';
  end if;

  v_local_today := (now() at time zone v_timezone)::date;

  -- Use the exact doctor-wide lock shared by booking transactions.
  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  select count(*) into v_count
  from jsonb_to_recordset(p_sessions) as s(
    weekday smallint,
    starts_at_local time,
    ends_at_local time,
    effective_from date,
    effective_to date
  );

  if exists (
    select 1
    from jsonb_to_recordset(p_sessions) as s(
      weekday smallint,
      starts_at_local time,
      ends_at_local time,
      effective_from date,
      effective_to date
    )
    where s.weekday is null
       or s.weekday not between 1 and 7
       or s.starts_at_local is null
       or s.ends_at_local is null
       or s.starts_at_local >= s.ends_at_local
       or s.effective_from is null
       or s.effective_from < v_local_today
       or (s.effective_to is not null and s.effective_to < s.effective_from)
  ) then
    raise exception 'One or more doctor sessions have invalid weekday, time or effective dates'
      using errcode = '22023';
  end if;

  if exists (
    with parsed_sessions as (
      select e.ordinality, s.*
      from jsonb_array_elements(p_sessions) with ordinality as e(value, ordinality)
      cross join lateral jsonb_to_record(e.value) as s(
        weekday smallint,
        starts_at_local time,
        ends_at_local time,
        effective_from date,
        effective_to date
      )
    )
    select 1
    from parsed_sessions a
    join parsed_sessions b on a.ordinality < b.ordinality
      and a.weekday = b.weekday
      and (a.effective_to is null or b.effective_from <= a.effective_to)
      and (b.effective_to is null or a.effective_from <= b.effective_to)
      and a.starts_at_local < b.ends_at_local
      and a.ends_at_local > b.starts_at_local
  ) then
    raise exception 'Doctor sessions must not overlap for the same weekday and effective date range'
      using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'appointment_id', a.id,
    'booking_reference', a.booking_reference,
    'scheduled_start_at', a.scheduled_start_at,
    'scheduled_end_at', a.scheduled_end_at,
    'local_date', (a.scheduled_start_at at time zone v_timezone)::date,
    'reason', 'outside_proposed_doctor_hours'
  ) order by a.scheduled_start_at), '[]'::jsonb)
  into v_conflicts
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  where s.doctor_clinic_id = p_doctor_clinic_id
    and (a.status = 'confirmed' or (a.status = 'pending' and a.pending_expires_at > now()))
    and a.scheduled_end_at > now()
    and not exists (
      select 1 from public.doctor_schedule_exceptions e
      where e.doctor_clinic_id = p_doctor_clinic_id
        and e.exception_date = (a.scheduled_start_at at time zone v_timezone)::date
    )
    and not exists (
      select 1
      from jsonb_to_recordset(p_sessions) as proposed(
        weekday smallint,
        starts_at_local time,
        ends_at_local time,
        effective_from date,
        effective_to date
      )
      where proposed.weekday = extract(isodow from (a.scheduled_start_at at time zone v_timezone))::smallint
        and (a.scheduled_start_at at time zone v_timezone)::date >= proposed.effective_from
        and (proposed.effective_to is null
             or (a.scheduled_start_at at time zone v_timezone)::date <= proposed.effective_to)
        and (a.scheduled_start_at at time zone v_timezone)::time >= proposed.starts_at_local
        and (a.scheduled_end_at at time zone v_timezone)::time <= proposed.ends_at_local
    );

  update public.doctor_schedules
     set is_active = false,
         effective_to = case
           when effective_from < v_local_today then v_local_today - 1
           else effective_to
         end
   where doctor_clinic_id = p_doctor_clinic_id
     and is_active
     and (effective_to is null or effective_to >= v_local_today);

  insert into public.doctor_schedules (
    doctor_clinic_id, weekday, starts_at_local, ends_at_local,
    effective_from, effective_to
  )
  select p_doctor_clinic_id, s.weekday, s.starts_at_local, s.ends_at_local,
         s.effective_from, s.effective_to
  from jsonb_to_recordset(p_sessions) as s(
    weekday smallint,
    starts_at_local time,
    ends_at_local time,
    effective_from date,
    effective_to date
  );

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    auth.uid(), v_clinic_id, 'doctor_schedule.replaced',
    'doctor_clinic', p_doctor_clinic_id, 'success',
    jsonb_build_object('session_count', v_count, 'conflict_count', jsonb_array_length(v_conflicts))
  );

  return jsonb_build_object(
    'doctor_clinic_id', p_doctor_clinic_id,
    'saved', true,
    'conflicts', v_conflicts,
    'conflict_count', jsonb_array_length(v_conflicts)
  );
end;
$$;

revoke all on function public.replace_clinic_operating_sessions(uuid, jsonb) from public;
revoke all on function public.replace_doctor_schedules(uuid, jsonb) from public;
grant execute on function public.replace_clinic_operating_sessions(uuid, jsonb) to authenticated;
grant execute on function public.replace_doctor_schedules(uuid, jsonb) to authenticated;

comment on function public.replace_clinic_operating_sessions(uuid, jsonb)
  is 'Clinic-admin-only weekly hours replacement. Returns future appointment conflicts without changing existing appointments.';
comment on function public.replace_doctor_schedules(uuid, jsonb)
  is 'Assigned-doctor or clinic-admin weekly schedule replacement. Returns future appointment conflicts without changing existing appointments.';

commit;
