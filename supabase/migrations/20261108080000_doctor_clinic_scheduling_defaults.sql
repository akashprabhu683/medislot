-- MEDISLOT doctor-clinic scheduling defaults migration.
-- Aligns schema with approved specification:
-- - Doctor-clinics define default duration (30m), interval (30m), pre-buffer (0m), post-buffer (0m).
-- - Services optionally override individual scheduling defaults; NULL means inherit from affiliation.
-- - Public views, availability calculations, booking commands, and rescheduling commands resolve effective values.

begin;

-- 1. Doctor-clinic default scheduling configuration
alter table public.doctor_clinics
  add column if not exists default_duration_minutes integer not null default 30
    check (default_duration_minutes between 5 and 240),
  add column if not exists default_slot_interval_minutes integer not null default 30
    check (default_slot_interval_minutes between 5 and 240),
  add column if not exists default_buffer_before_minutes integer not null default 0
    check (default_buffer_before_minutes between 0 and 120),
  add column if not exists default_buffer_after_minutes integer not null default 0
    check (default_buffer_after_minutes between 0 and 120);

comment on column public.doctor_clinics.default_duration_minutes is
  'Doctor-clinic default consultation duration in minutes (5-240, default 30). Overridden by doctor_clinic_services.duration_minutes when non-null.';
comment on column public.doctor_clinics.default_slot_interval_minutes is
  'Doctor-clinic default slot interval in minutes (5-240, default 30). Overridden by doctor_clinic_services.slot_interval_minutes when non-null.';
comment on column public.doctor_clinics.default_buffer_before_minutes is
  'Doctor-clinic default buffer before consultation in minutes (0-120, default 0). Overridden by doctor_clinic_services.buffer_before_minutes when non-null.';
comment on column public.doctor_clinics.default_buffer_after_minutes is
  'Doctor-clinic default buffer after consultation in minutes (0-120, default 0). Overridden by doctor_clinic_services.buffer_after_minutes when non-null.';

-- 2. Make service-level scheduling columns nullable and remove defaults so NULL indicates inheritance
alter table public.doctor_clinic_services
  alter column duration_minutes drop default,
  alter column duration_minutes drop not null,
  alter column slot_interval_minutes drop default,
  alter column slot_interval_minutes drop not null,
  alter column buffer_before_minutes drop default,
  alter column buffer_before_minutes drop not null,
  alter column buffer_after_minutes drop default,
  alter column buffer_after_minutes drop not null;

comment on column public.doctor_clinic_services.duration_minutes is
  'Service-level consultation duration in minutes (5-240). NULL inherits doctor_clinics.default_duration_minutes.';
comment on column public.doctor_clinic_services.slot_interval_minutes is
  'Service-level slot interval in minutes (5-240). NULL inherits doctor_clinics.default_slot_interval_minutes.';
comment on column public.doctor_clinic_services.buffer_before_minutes is
  'Service-level buffer before consultation in minutes (0-120). NULL inherits doctor_clinics.default_buffer_before_minutes.';
comment on column public.doctor_clinic_services.buffer_after_minutes is
  'Service-level buffer after consultation in minutes (0-120). NULL inherits doctor_clinics.default_buffer_after_minutes.';

-- 3. Update public discovery view to project resolved effective scheduling values
create or replace view public.public_doctor_services as
select
  s.id,
  s.doctor_clinic_id,
  dc.doctor_id,
  dc.clinic_id,
  s.specialization_id,
  s.display_name,
  s.description,
  s.consultation_fee,
  coalesce(s.duration_minutes, dc.default_duration_minutes) as duration_minutes,
  coalesce(s.slot_interval_minutes, dc.default_slot_interval_minutes) as slot_interval_minutes,
  coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes) as buffer_before_minutes,
  coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes) as buffer_after_minutes
from public.doctor_clinic_services s
join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
join public.doctors d on d.id = dc.doctor_id
join public.clinics c on c.id = dc.clinic_id
where s.is_active
  and dc.is_active
  and dc.verification_status = 'approved'
  and d.is_active
  and c.is_active;

grant select on public.public_doctor_services to anon, authenticated;

-- 4. Update get_service_availability to use resolved effective durations, intervals and buffers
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
      coalesce(s.duration_minutes, dc.default_duration_minutes) as duration_minutes,
      coalesce(s.slot_interval_minutes, dc.default_slot_interval_minutes) as slot_interval_minutes,
      coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes) as buffer_before_minutes,
      coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes) as buffer_after_minutes,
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
  select distinct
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
  is 'Returns future available appointment instants for an approved doctor service on a clinic-local date, applying clinic/doctor schedule precedence, breaks, unavailability, effective buffers and doctor-wide active claims. Booking commands must repeat all checks under the doctor advisory lock.';

-- 5. Update create_appointment to resolve effective duration and buffers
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

  -- Resolve effective duration, pre-buffer and post-buffer via doctor_clinics defaults
  select
    dc.doctor_id,
    dc.clinic_id,
    c.timezone,
    coalesce(s.duration_minutes, dc.default_duration_minutes),
    coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes),
    coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes)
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
    raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '23505';
  end if;

  if v_existing_resource_id is not null then
    return query
    select a.id, a.booking_reference, a.status,
           a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
    from public.appointments a where a.id = v_existing_resource_id;
    return;
  end if;

  -- One lock namespace and one lock key per doctor, independent of clinic.
  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(v_doctor_id::text)
  );

  -- Re-check for concurrent identical request after acquiring the lock.
  select ir.resource_id into v_existing_resource_id
  from public.idempotency_requests ir
  where ir.patient_id = v_patient_id
    and ir.operation = 'booking'
    and ir.idempotency_key = p_idempotency_key;

  if v_existing_resource_id is not null then
    return query
    select a.id, a.booking_reference, a.status,
           a.scheduled_start_at, a.scheduled_end_at, a.pending_expires_at
    from public.appointments a where a.id = v_existing_resource_id;
    return;
  end if;

  -- Expire any stale pending holds for this doctor before re-evaluating availability.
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

  -- Doctor booking claim uses resolved effective pre-buffer and post-buffer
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
  is 'Atomically books an available service slot for auth.uid() patient; enforces doctor-wide advisory locking, stale-hold expiry, server-computed idempotency, resolved effective buffer claims and immutable audit/history.';

-- 6. Update reschedule_appointment to resolve effective duration and buffers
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

  -- Resolve effective duration, pre-buffer and post-buffer via doctor_clinics defaults
  select
    coalesce(s.duration_minutes, dc.default_duration_minutes),
    coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes),
    coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes)
    into v_duration, v_buffer_before, v_buffer_after
  from public.doctor_clinic_services s
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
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

  -- Doctor booking claim uses resolved effective pre-buffer and post-buffer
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
     where doctor_booking_claims.appointment_id = p_original_appointment_id and claim_status = 'active';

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

-- 7. Update list_my_schedule_targets to include affiliation scheduling defaults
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
        'default_duration_minutes', dc.default_duration_minutes,
        'default_slot_interval_minutes', dc.default_slot_interval_minutes,
        'default_buffer_before_minutes', dc.default_buffer_before_minutes,
        'default_buffer_after_minutes', dc.default_buffer_after_minutes,
        'sessions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id,
            'weekday', s.weekday,
            'starts_at_local', to_char(s.starts_at_local, 'HH24:MI'),
            'ends_at_local', to_char(s.ends_at_local, 'HH24:MI'),
            'effective_from', s.effective_from,
            'effective_to', s.effective_to
          ) order by s.weekday, s.starts_at_local)
          from public.doctor_schedules s
          where s.doctor_clinic_id = dc.id
            and s.is_active
            and (s.effective_to is null or s.effective_to >= (now() at time zone c.timezone)::date)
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

revoke all on function public.list_my_schedule_targets() from public;
grant execute on function public.list_my_schedule_targets() to authenticated;

comment on function public.list_my_schedule_targets()
  is 'Returns clinics administered by the caller and affiliations where the caller is the doctor or an active clinic administrator, including default scheduling parameters and weekly sessions.';

commit;
