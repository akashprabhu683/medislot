-- Trusted batch expiry worker for doctor-approval holds.
-- The worker takes doctor locks before appointment row locks, matching booking
-- and review command lock order to avoid deadlocks.

begin;

create or replace function public.expire_pending_appointments(
  p_batch_size integer default 100
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor_id uuid;
  v_expired_ids uuid[];
  v_total integer := 0;
  v_remaining integer;
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 1000 then
    raise exception 'Batch size must be between 1 and 1000' using errcode = '22023';
  end if;

  for v_doctor_id in
    select distinct c.doctor_id
    from public.appointments a
    join public.doctor_booking_claims c on c.appointment_id = a.id
    where a.status = 'pending'
      and a.pending_expires_at <= now()
      and c.claim_status = 'active'
    order by c.doctor_id
  loop
    exit when v_total >= p_batch_size;

    perform pg_catalog.pg_advisory_xact_lock(
      1296387405,
      pg_catalog.hashtext(v_doctor_id::text)
    );

    v_remaining := p_batch_size - v_total;

    select coalesce(pg_catalog.array_agg(stale.id), array[]::uuid[])
      into v_expired_ids
    from (
      select a.id
      from public.appointments a
      join public.doctor_booking_claims c on c.appointment_id = a.id
      where c.doctor_id = v_doctor_id
        and c.claim_status = 'active'
        and a.status = 'pending'
        and a.pending_expires_at <= now()
      order by a.pending_expires_at, a.id
      limit v_remaining
      for update of a skip locked
    ) stale;

    if pg_catalog.cardinality(v_expired_ids) = 0 then
      continue;
    end if;

    update public.appointments a
       set status = 'expired',
           pending_expires_at = null
     where a.id = any(v_expired_ids)
       and a.status = 'pending';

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
    select
      a.id, null, 'system', 'approval_expired',
      'pending', 'expired', 'Approval hold elapsed'
    from public.appointments a
    where a.id = any(v_expired_ids);

    insert into public.audit_logs (
      actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, reason
    )
    select
      null, dc.clinic_id, 'appointment.expired',
      'appointment', a.id, 'success', 'Approval hold elapsed'
    from public.appointments a
    join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where a.id = any(v_expired_ids);

    v_total := v_total + pg_catalog.cardinality(v_expired_ids);
  end loop;

  return v_total;
end;
$$;

revoke all on function public.expire_pending_appointments(integer)
  from public, anon, authenticated;
grant execute on function public.expire_pending_appointments(integer)
  to service_role;

comment on function public.expire_pending_appointments(integer)
  is 'Trusted batch worker that expires elapsed doctor-approval holds, releases claims/reservations and writes history/audit. Executable only by service_role; booking/review commands also enforce expiry inline.';

commit;
