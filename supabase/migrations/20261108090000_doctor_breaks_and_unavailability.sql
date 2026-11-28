-- MEDISLOT: Doctor Break Interval & Unavailable Date Management
-- Extends schedule management to support:
-- 1. Breaks within doctor weekly sessions (doctor_schedule_breaks)
-- 2. Doctor unavailable dates (doctor_schedule_exceptions with type = 'unavailable')
-- 3. Caller-scoped target retrieval for breaks and unavailable dates

begin;

-- 1. replace_doctor_schedules supporting session breaks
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
  v_session jsonb;
  v_new_schedule_id uuid;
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

  -- Validate breaks within each session
  if exists (
    select 1
    from jsonb_array_elements(p_sessions) as s,
         jsonb_array_elements(coalesce(s->'breaks', '[]'::jsonb)) as b
    where (b->>'starts_at_local')::time is null
       or (b->>'ends_at_local')::time is null
       or (b->>'starts_at_local')::time >= (b->>'ends_at_local')::time
       or (b->>'starts_at_local')::time < (s->>'starts_at_local')::time
       or (b->>'ends_at_local')::time > (s->>'ends_at_local')::time
  ) then
    raise exception 'One or more session breaks are invalid or fall outside working hours'
      using errcode = '22023';
  end if;

  -- Validate breaks do not overlap within each session
  if exists (
    select 1
    from jsonb_array_elements(p_sessions) as s,
         jsonb_array_elements(coalesce(s->'breaks', '[]'::jsonb)) with ordinality as b1(val, ord1),
         jsonb_array_elements(coalesce(s->'breaks', '[]'::jsonb)) with ordinality as b2(val, ord2)
    where b1.ord1 < b2.ord2
      and (b1.val->>'starts_at_local')::time < (b2.val->>'ends_at_local')::time
      and (b1.val->>'ends_at_local')::time > (b2.val->>'starts_at_local')::time
  ) then
    raise exception 'Breaks within a session must not overlap'
      using errcode = '22023';
  end if;

  -- Detect appointments outside proposed hours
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

  -- Detect appointments overlapping with proposed breaks
  select coalesce(v_conflicts || jsonb_agg(jsonb_build_object(
    'appointment_id', a.id,
    'booking_reference', a.booking_reference,
    'scheduled_start_at', a.scheduled_start_at,
    'scheduled_end_at', a.scheduled_end_at,
    'local_date', (a.scheduled_start_at at time zone v_timezone)::date,
    'reason', 'inside_proposed_doctor_break'
  ) order by a.scheduled_start_at), v_conflicts)
  into v_conflicts
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  where s.doctor_clinic_id = p_doctor_clinic_id
    and (a.status = 'confirmed' or (a.status = 'pending' and a.pending_expires_at > now()))
    and a.scheduled_end_at > now()
    and exists (
      select 1
      from jsonb_array_elements(p_sessions) as sess,
           jsonb_array_elements(coalesce(sess->'breaks', '[]'::jsonb)) as brk
      where (sess->>'weekday')::smallint = extract(isodow from (a.scheduled_start_at at time zone v_timezone))::smallint
        and (a.scheduled_start_at at time zone v_timezone)::date >= (sess->>'effective_from')::date
        and (sess->>'effective_to' is null or (a.scheduled_start_at at time zone v_timezone)::date <= (sess->>'effective_to')::date)
        and (a.scheduled_start_at at time zone v_timezone)::time < (brk->>'ends_at_local')::time
        and (a.scheduled_end_at at time zone v_timezone)::time > (brk->>'starts_at_local')::time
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

  for v_session in select * from jsonb_array_elements(p_sessions)
  loop
    insert into public.doctor_schedules (
      doctor_clinic_id, weekday, starts_at_local, ends_at_local,
      effective_from, effective_to
    ) values (
      p_doctor_clinic_id,
      (v_session->>'weekday')::smallint,
      (v_session->>'starts_at_local')::time,
      (v_session->>'ends_at_local')::time,
      (v_session->>'effective_from')::date,
      case when (v_session->>'effective_to') is not null and (v_session->>'effective_to') <> ''
           then (v_session->>'effective_to')::date
           else null
      end
    )
    returning id into v_new_schedule_id;

    if v_session ? 'breaks' and jsonb_typeof(v_session->'breaks') = 'array' then
      insert into public.doctor_schedule_breaks (
        doctor_schedule_id, starts_at_local, ends_at_local, label
      )
      select
        v_new_schedule_id,
        (b->>'starts_at_local')::time,
        (b->>'ends_at_local')::time,
        nullif(trim(b->>'label'), '')
      from jsonb_array_elements(v_session->'breaks') as b;
    end if;
  end loop;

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


-- 2. add_doctor_unavailable_date RPC
create or replace function public.add_doctor_unavailable_date(
  p_doctor_clinic_id uuid,
  p_date date,
  p_reason text default null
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
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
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

  v_local_today := (now() at time zone v_timezone)::date;

  if p_date is null or p_date < v_local_today then
    raise exception 'Unavailable date must not be in the past'
      using errcode = '22023';
  end if;

  -- Detect any conflicting active appointments on that date
  select coalesce(jsonb_agg(jsonb_build_object(
    'appointment_id', a.id,
    'booking_reference', a.booking_reference,
    'scheduled_start_at', a.scheduled_start_at,
    'scheduled_end_at', a.scheduled_end_at,
    'local_date', (a.scheduled_start_at at time zone v_timezone)::date,
    'reason', 'appointment_on_unavailable_date'
  ) order by a.scheduled_start_at), '[]'::jsonb)
  into v_conflicts
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  where s.doctor_clinic_id = p_doctor_clinic_id
    and (a.status = 'confirmed' or (a.status = 'pending' and a.pending_expires_at > now()))
    and a.scheduled_end_at > now()
    and (a.scheduled_start_at at time zone v_timezone)::date = p_date;

  insert into public.doctor_schedule_exceptions (
    doctor_clinic_id,
    exception_date,
    exception_type,
    reason,
    created_by_profile_id
  ) values (
    p_doctor_clinic_id,
    p_date,
    'unavailable',
    nullif(trim(p_reason), ''),
    auth.uid()
  )
  on conflict (doctor_clinic_id, exception_date)
  do update set
    exception_type = 'unavailable',
    reason = excluded.reason,
    updated_at = now();

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    auth.uid(), v_clinic_id, 'doctor_schedule_exception.created',
    'doctor_clinic', p_doctor_clinic_id, 'success',
    jsonb_build_object('exception_date', p_date, 'reason', p_reason, 'conflict_count', jsonb_array_length(v_conflicts))
  );

  return jsonb_build_object(
    'doctor_clinic_id', p_doctor_clinic_id,
    'exception_date', p_date,
    'reason', p_reason,
    'saved', true,
    'conflicts', v_conflicts,
    'conflict_count', jsonb_array_length(v_conflicts)
  );
end;
$$;


-- 3. remove_doctor_unavailable_date RPC
create or replace function public.remove_doctor_unavailable_date(
  p_doctor_clinic_id uuid,
  p_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor_id uuid;
  v_clinic_id uuid;
  v_deleted integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select dc.doctor_id, dc.clinic_id
    into v_doctor_id, v_clinic_id
  from public.doctor_clinics dc
  join public.doctors d on d.id = dc.doctor_id
  where dc.id = p_doctor_clinic_id
    and dc.is_active
    and dc.verification_status = 'approved'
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

  delete from public.doctor_schedule_exceptions
  where doctor_clinic_id = p_doctor_clinic_id
    and exception_date = p_date
    and exception_type = 'unavailable';

  get diagnostics v_deleted = row_count;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    auth.uid(), v_clinic_id, 'doctor_schedule_exception.removed',
    'doctor_clinic', p_doctor_clinic_id, 'success',
    jsonb_build_object('exception_date', p_date, 'deleted', v_deleted > 0)
  );

  return jsonb_build_object(
    'doctor_clinic_id', p_doctor_clinic_id,
    'exception_date', p_date,
    'removed', v_deleted > 0
  );
end;
$$;


-- 4. list_my_schedule_targets returning breaks and unavailable dates
create or replace function public.list_my_schedule_targets()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'clinics',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'clinic_id', c.id,
        'clinic_name', c.name,
        'timezone', c.timezone,
        'local_today', (now() at time zone c.timezone)::date,
        'confirmation_mode', coalesce((
          select bp.confirmation_mode
          from public.clinic_booking_policies bp
          where bp.clinic_id = c.id
        ), 'instant'),
        'patient_cancellation_cutoff_minutes', coalesce((
          select bp.patient_cancellation_cutoff_minutes
          from public.clinic_booking_policies bp
          where bp.clinic_id = c.id
        ), 120),
        'policy_version', coalesce((
          select bp.policy_version
          from public.clinic_booking_policies bp
          where bp.clinic_id = c.id
        ), 1),
        'sessions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id,
            'weekday', s.weekday,
            'starts_at_local', to_char(s.starts_at_local, 'HH24:MI'),
            'ends_at_local', to_char(s.ends_at_local, 'HH24:MI'),
            'effective_from', s.effective_from,
            'effective_to', s.effective_to
          ) order by s.weekday, s.starts_at_local)
          from public.clinic_operating_sessions s
          where s.clinic_id = c.id
            and s.is_active
            and (s.effective_to is null or s.effective_to >= (now() at time zone c.timezone)::date)
        ), '[]'::jsonb)
      ) order by c.name)
      from public.clinics c
      join public.clinic_admins ca on ca.clinic_id = c.id
      where ca.profile_id = auth.uid()
        and ca.is_active
        and c.is_active
    ), '[]'::jsonb),
    'doctor_affiliations',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'doctor_clinic_id', dc.id,
        'clinic_id', c.id,
        'clinic_name', c.name,
        'doctor_name', p.full_name,
        'timezone', c.timezone,
        'local_today', (now() at time zone c.timezone)::date,
        'sessions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id,
            'weekday', s.weekday,
            'starts_at_local', to_char(s.starts_at_local, 'HH24:MI'),
            'ends_at_local', to_char(s.ends_at_local, 'HH24:MI'),
            'effective_from', s.effective_from,
            'effective_to', s.effective_to,
            'breaks', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', b.id,
                'starts_at_local', to_char(b.starts_at_local, 'HH24:MI'),
                'ends_at_local', to_char(b.ends_at_local, 'HH24:MI'),
                'label', b.label
              ) order by b.starts_at_local)
              from public.doctor_schedule_breaks b
              where b.doctor_schedule_id = s.id
            ), '[]'::jsonb)
          ) order by s.weekday, s.starts_at_local)
          from public.doctor_schedules s
          where s.doctor_clinic_id = dc.id
            and s.is_active
            and (s.effective_to is null or s.effective_to >= (now() at time zone c.timezone)::date)
        ), '[]'::jsonb),
        'unavailable_dates', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', e.id,
            'exception_date', to_char(e.exception_date, 'YYYY-MM-DD'),
            'reason', e.reason,
            'created_at', e.created_at
          ) order by e.exception_date)
          from public.doctor_schedule_exceptions e
          where e.doctor_clinic_id = dc.id
            and e.exception_type = 'unavailable'
            and e.exception_date >= (now() at time zone c.timezone)::date
        ), '[]'::jsonb)
      ) order by c.name)
      from public.doctor_clinics dc
      join public.doctors d on d.id = dc.doctor_id
      join public.profiles p on p.id = d.profile_id
      join public.clinics c on c.id = dc.clinic_id
      where dc.is_active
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
        )
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.replace_doctor_schedules(uuid, jsonb) from public;
grant execute on function public.replace_doctor_schedules(uuid, jsonb) to authenticated;

revoke all on function public.add_doctor_unavailable_date(uuid, date, text) from public;
grant execute on function public.add_doctor_unavailable_date(uuid, date, text) to authenticated;

revoke all on function public.remove_doctor_unavailable_date(uuid, date) from public;
grant execute on function public.remove_doctor_unavailable_date(uuid, date) to authenticated;

revoke all on function public.list_my_schedule_targets() from public;
grant execute on function public.list_my_schedule_targets() to authenticated;

commit;
