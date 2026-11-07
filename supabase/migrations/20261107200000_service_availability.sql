-- Database-backed service availability.
-- Applies clinic and doctor exception precedence, breaks, unavailability,
-- service duration/interval/buffers, and doctor-wide active booking claims.

begin;

create or replace function public.get_service_availability(
  p_service_id uuid,
  p_local_date date
)
returns table (
  slot_start_at timestamptz,
  slot_end_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with service_context as (
    select
      s.id as service_id,
      s.duration_minutes,
      s.slot_interval_minutes,
      s.buffer_before_minutes,
      s.buffer_after_minutes,
      dc.id as doctor_clinic_id,
      dc.doctor_id,
      dc.clinic_id,
      c.timezone,
      c.is_active as clinic_active,
      d.is_active as doctor_active,
      dc.is_active as affiliation_active,
      dc.verification_status
    from public.doctor_clinic_services s
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    join public.clinics c on c.id = dc.clinic_id
    join public.doctors d on d.id = dc.doctor_id
    where s.id = p_service_id
      and s.is_active
      and c.is_active
      and d.is_active
      and dc.is_active
      and dc.verification_status = 'approved'
      and p_local_date between (now() at time zone c.timezone)::date
                           and (now() at time zone c.timezone)::date + 90
  ),
  clinic_exception as (
    select e.exception_type, e.id
    from public.clinic_operating_exceptions e
    join service_context sc on sc.clinic_id = e.clinic_id
    where e.exception_date = p_local_date
  ),
  clinic_windows as (
    -- Regular clinic hours apply only when no date-specific exception exists.
    select
      w.starts_at_local,
      w.ends_at_local
    from public.clinic_operating_sessions w
    join service_context sc on sc.clinic_id = w.clinic_id
    where not exists (select 1 from clinic_exception)
      and w.is_active
      and w.weekday = extract(isodow from p_local_date)::smallint
      and p_local_date >= w.effective_from
      and (w.effective_to is null or p_local_date <= w.effective_to)

    union all

    -- An altered-hours exception replaces regular clinic hours.
    select
      es.starts_at_local,
      es.ends_at_local
    from clinic_exception e
    join public.clinic_operating_exception_sessions es on es.exception_id = e.id
    where e.exception_type = 'altered_hours'
  ),
  doctor_exception as (
    select e.exception_type, e.id
    from public.doctor_schedule_exceptions e
    join service_context sc on sc.doctor_clinic_id = e.doctor_clinic_id
    where e.exception_date = p_local_date
  ),
  doctor_windows as (
    -- Regular doctor hours apply only when no date-specific exception exists.
    select
      w.id as schedule_id,
      null::uuid as exception_session_id,
      w.starts_at_local,
      w.ends_at_local
    from public.doctor_schedules w
    join service_context sc on sc.doctor_clinic_id = w.doctor_clinic_id
    where not exists (select 1 from doctor_exception)
      and w.is_active
      and w.weekday = extract(isodow from p_local_date)::smallint
      and p_local_date >= w.effective_from
      and (w.effective_to is null or p_local_date <= w.effective_to)

    union all

    -- Altered doctor sessions replace weekly sessions; unavailable yields none.
    select
      null::uuid as schedule_id,
      es.id as exception_session_id,
      es.starts_at_local,
      es.ends_at_local
    from doctor_exception e
    join public.doctor_schedule_exception_sessions es on es.exception_id = e.id
    where e.exception_type = 'altered_hours'
  ),
  possible_slots as (
    select
      sc.doctor_id,
      sc.clinic_id,
      sc.doctor_clinic_id,
      sc.timezone,
      sc.duration_minutes,
      sc.buffer_before_minutes,
      sc.buffer_after_minutes,
      dw.schedule_id,
      dw.exception_session_id,
      gs.local_start,
      gs.local_start + pg_catalog.make_interval(mins => sc.duration_minutes) as local_end
    from service_context sc
    join doctor_windows dw on true
    join clinic_windows cw
      on dw.starts_at_local < cw.ends_at_local
     and dw.ends_at_local > cw.starts_at_local
    cross join lateral pg_catalog.generate_series(
      (p_local_date + dw.starts_at_local),
      (p_local_date + dw.ends_at_local)
        - pg_catalog.make_interval(mins => sc.duration_minutes),
      pg_catalog.make_interval(mins => sc.slot_interval_minutes)
    ) as gs(local_start)
    where gs.local_start >= (p_local_date + cw.starts_at_local)
      and gs.local_start + pg_catalog.make_interval(mins => sc.duration_minutes)
          <= (p_local_date + cw.ends_at_local)
  ),
  instants as (
    -- Resolve local wall-clock starts to every valid UTC instant. Normal
    -- times yield one row, ambiguous DST folds yield two offset choices,
    -- and nonexistent DST times yield no row.
    select
      ps.*,
      candidate.candidate_start as starts_at,
      candidate.candidate_start
        + pg_catalog.make_interval(mins => ps.duration_minutes) as ends_at
    from possible_slots ps
    cross join lateral pg_catalog.generate_series(
      (ps.local_start at time zone ps.timezone) - interval '3 hours',
      (ps.local_start at time zone ps.timezone) + interval '3 hours',
      interval '1 minute'
    ) as candidate(candidate_start)
    where (candidate.candidate_start at time zone ps.timezone) = ps.local_start
      and (
        candidate.candidate_start
          + pg_catalog.make_interval(mins => ps.duration_minutes)
      ) at time zone ps.timezone = ps.local_end
      -- Recurring-session breaks.
      and not exists (
        select 1
        from public.doctor_schedule_breaks b
        where ps.schedule_id is not null
          and b.doctor_schedule_id = ps.schedule_id
          and ps.local_start::time < b.ends_at_local
          and ps.local_end::time > b.starts_at_local
      )
      -- Altered-session breaks.
      and not exists (
        select 1
        from public.doctor_schedule_exception_breaks b
        where ps.exception_session_id is not null
          and b.exception_session_id = ps.exception_session_id
          and ps.local_start::time < b.ends_at_local
          and ps.local_end::time > b.starts_at_local
      )
  )
  select
    i.starts_at as slot_start_at,
    i.ends_at as slot_end_at
  from instants i
  where
    -- Do not offer past slots using the clinic's own local clock.
    i.starts_at > now()
    -- Global doctor unavailability and affiliation-specific unavailability.
    and not exists (
      select 1
      from public.doctor_unavailability u
      where u.doctor_id = i.doctor_id
        and (u.doctor_clinic_id is null or u.doctor_clinic_id = i.doctor_clinic_id)
        and (i.starts_at - pg_catalog.make_interval(mins => i.buffer_before_minutes)) < u.ends_at
        and (i.ends_at + pg_catalog.make_interval(mins => i.buffer_after_minutes)) > u.starts_at
    )
    -- Doctor-wide claim check prevents cross-clinic double booking.
    -- Stale pending claims are ignored here and expired atomically by booking writers.
    and not exists (
      select 1
      from public.doctor_booking_claims claim
      join public.appointments a on a.id = claim.appointment_id
      where claim.doctor_id = i.doctor_id
        and claim.claim_status = 'active'
        and (
          a.status in ('confirmed', 'completed', 'no_show')
          or (a.status = 'pending' and a.pending_expires_at > now())
        )
        and (i.starts_at - pg_catalog.make_interval(mins => i.buffer_before_minutes))
            < claim.claim_end_at
        and (i.ends_at + pg_catalog.make_interval(mins => i.buffer_after_minutes))
            > claim.claim_start_at
    )
  order by slot_start_at;
$$;

revoke all on function public.get_service_availability(uuid, date)
  from public;
grant execute on function public.get_service_availability(uuid, date)
  to anon, authenticated;

comment on function public.get_service_availability(uuid, date)
  is 'Returns future available appointment instants for an approved doctor service on a clinic-local date, applying clinic/doctor schedule precedence, breaks, unavailability, buffers and doctor-wide active claims. Booking commands must repeat all checks under the doctor advisory lock.';

commit;
