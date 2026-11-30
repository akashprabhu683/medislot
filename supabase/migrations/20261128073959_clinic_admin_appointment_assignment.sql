-- MEDISLOT: Clinic-Admin Appointment Assignment & Reassignment
-- Enables authorized clinic administrators to assign or reassign an existing appointment
-- to an eligible doctor affiliated with the clinic.
--
-- Constraints & Rules:
-- 1. Caller must be an authorized clinic administrator for the appointment's clinic.
-- 2. Target doctor must have an approved, active affiliation with the clinic.
-- 3. Target doctor must offer the service corresponding to the appointment (or target service).
-- 4. Appointment lifecycle state must permit assignment/reassignment ('pending', 'confirmed').
-- 5. Atomically releases prior doctor booking claim and claims slot for new doctor.
-- 6. Validates doctor availability (respecting schedules, breaks, unavailable dates, and existing claims).
-- 7. Records appointment history and audit log.

begin;

create or replace function public.reassign_appointment(
  p_appointment_id uuid,
  p_target_doctor_id uuid,
  p_reason text,
  p_target_service_id uuid default null
)
returns table (
  appointment_id uuid,
  booking_reference text,
  previous_doctor_id uuid,
  new_doctor_id uuid,
  clinic_id uuid,
  doctor_clinic_service_id uuid,
  scheduled_start_at timestamptz,
  scheduled_end_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_profile_id uuid := auth.uid();
  v_appointment record;
  v_old_doctor_id uuid;
  v_old_service_id uuid;
  v_new_service_id uuid;
  v_specialization_id uuid;
  v_clinic_id uuid;
  v_timezone text;
  v_new_buffer_before integer;
  v_new_buffer_after integer;
  v_new_duration integer;
  v_slot_available boolean;
begin
  if v_actor_profile_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;

  if not public.current_user_has_role('clinic_admin') then
    raise exception 'Clinic administrator role is required' using errcode = '42501';
  end if;

  if p_appointment_id is null or p_target_doctor_id is null then
    raise exception 'Appointment ID and target doctor ID are required' using errcode = '22023';
  end if;

  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'A reason is required for administrative appointment assignment' using errcode = '22023';
  end if;

  if length(p_reason) > 1000 then
    raise exception 'Reason cannot exceed 1000 characters' using errcode = '22023';
  end if;

  -- 1. Fetch appointment details with row lock
  select
    a.id,
    a.booking_reference,
    a.patient_id,
    a.doctor_clinic_service_id,
    a.scheduled_start_at,
    a.scheduled_end_at,
    a.clinic_timezone,
    a.status,
    s.specialization_id,
    dc.clinic_id,
    dc.doctor_id
  into v_appointment
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where a.id = p_appointment_id
  for update of a;

  if v_appointment.id is null then
    raise exception 'Appointment not found' using errcode = 'P0002';
  end if;

  v_clinic_id := v_appointment.clinic_id;
  v_old_doctor_id := v_appointment.doctor_id;
  v_old_service_id := v_appointment.doctor_clinic_service_id;
  v_specialization_id := v_appointment.specialization_id;
  v_timezone := v_appointment.clinic_timezone;

  -- 2. Authorization check: administrator must administer this clinic
  if not public.is_clinic_admin_for(v_clinic_id) then
    raise exception 'You do not administer the clinic for this appointment' using errcode = '42501';
  end if;

  -- 3. State check: only pending or confirmed appointments can be reassigned
  if v_appointment.status not in ('pending', 'confirmed') then
    raise exception 'Only pending or confirmed appointments can be reassigned' using errcode = '55000';
  end if;

  -- 4. Check if already assigned to this doctor
  if v_old_doctor_id = p_target_doctor_id and (p_target_service_id is null or p_target_service_id = v_old_service_id) then
    return query
    select
      v_appointment.id,
      v_appointment.booking_reference,
      v_old_doctor_id,
      v_old_doctor_id,
      v_clinic_id,
      v_old_service_id,
      v_appointment.scheduled_start_at,
      v_appointment.scheduled_end_at,
      v_appointment.status;
    return;
  end if;

  -- 5. Validate target doctor affiliation and service eligibility
  if p_target_service_id is not null then
    select
      s.id,
      coalesce(s.duration_minutes, dc.default_duration_minutes, 30),
      coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes, 0),
      coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes, 0)
    into
      v_new_service_id,
      v_new_duration,
      v_new_buffer_before,
      v_new_buffer_after
    from public.doctor_clinic_services s
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    join public.doctors d on d.id = dc.doctor_id
    where s.id = p_target_service_id
      and dc.doctor_id = p_target_doctor_id
      and dc.clinic_id = v_clinic_id
      and s.specialization_id = v_specialization_id
      and s.is_active
      and dc.is_active
      and dc.verification_status = 'approved'
      and d.is_active;

    if v_new_service_id is null then
      raise exception 'The selected target service is not active, does not match the appointment specialization, or is not offered by the doctor at this clinic'
        using errcode = '22023';
    end if;
  else
    -- Match by specialization for target doctor at this clinic
    select
      s.id,
      coalesce(s.duration_minutes, dc.default_duration_minutes, 30),
      coalesce(s.buffer_before_minutes, dc.default_buffer_before_minutes, 0),
      coalesce(s.buffer_after_minutes, dc.default_buffer_after_minutes, 0)
    into
      v_new_service_id,
      v_new_duration,
      v_new_buffer_before,
      v_new_buffer_after
    from public.doctor_clinic_services s
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    join public.doctors d on d.id = dc.doctor_id
    where dc.doctor_id = p_target_doctor_id
      and dc.clinic_id = v_clinic_id
      and s.specialization_id = v_specialization_id
      and s.is_active
      and dc.is_active
      and dc.verification_status = 'approved'
      and d.is_active
    order by s.created_at asc
    limit 1;

    if v_new_service_id is null then
      raise exception 'The target doctor does not have an active approved affiliation or compatible service for this specialization at this clinic'
        using errcode = '22023';
    end if;
  end if;

  -- 6. Lock doctor advisory lock for target doctor to prevent race conditions
  perform pg_catalog.pg_advisory_xact_lock(
    1296387405,
    pg_catalog.hashtext(p_target_doctor_id::text)
  );

  -- 7. Release existing doctor booking claim temporarily if reassigning for same doctor
  -- to avoid self-collision in get_service_availability
  if v_old_doctor_id = p_target_doctor_id then
    update public.doctor_booking_claims
       set claim_status = 'released',
           released_at = now()
     where appointment_id = p_appointment_id
       and claim_status = 'active';
  end if;

  -- 8. Check availability for target doctor and service at requested appointment time
  select exists (
    select 1
    from public.get_service_availability(
      v_new_service_id,
      (v_appointment.scheduled_start_at at time zone v_timezone)::date
    ) av
    where av.slot_start_at = v_appointment.scheduled_start_at
  ) into v_slot_available;

  if not v_slot_available then
    raise exception 'The target doctor is not available for this appointment slot'
      using errcode = '23P01';
  end if;

  -- 9. Release existing doctor booking claim if different doctor
  if v_old_doctor_id <> p_target_doctor_id then
    update public.doctor_booking_claims
       set claim_status = 'released',
           released_at = now()
     where appointment_id = p_appointment_id
       and claim_status = 'active';
  end if;

  -- 9. Update appointment with new service and end time
  update public.appointments
     set doctor_clinic_service_id = v_new_service_id,
         scheduled_end_at = v_appointment.scheduled_start_at + pg_catalog.make_interval(mins => v_new_duration),
         updated_at = now()
   where id = p_appointment_id;

  -- 10. Insert new doctor booking claim for target doctor
  insert into public.doctor_booking_claims (
    doctor_id, clinic_id, appointment_id,
    claim_start_at, claim_end_at, claim_status
  ) values (
    p_target_doctor_id, v_clinic_id, p_appointment_id,
    v_appointment.scheduled_start_at - pg_catalog.make_interval(mins => v_new_buffer_before),
    v_appointment.scheduled_start_at + pg_catalog.make_interval(mins => v_new_duration + v_new_buffer_after),
    'active'
  );

  -- 11. Record appointment history
  insert into public.appointment_history (
    appointment_id, actor_profile_id, actor_role,
    event_type, from_status, to_status, reason, metadata
  ) values (
    p_appointment_id, v_actor_profile_id, 'clinic_admin',
    'doctor_reassigned', v_appointment.status, v_appointment.status,
    trim(p_reason),
    pg_catalog.jsonb_build_object(
      'previous_doctor_id', v_old_doctor_id,
      'new_doctor_id', p_target_doctor_id,
      'previous_service_id', v_old_service_id,
      'new_service_id', v_new_service_id,
      'clinic_id', v_clinic_id
    )
  );

  -- 12. Record audit log
  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, reason, metadata
  ) values (
    v_actor_profile_id, v_clinic_id, 'appointment.reassigned',
    'appointment', p_appointment_id, 'success',
    trim(p_reason),
    pg_catalog.jsonb_build_object(
      'previous_doctor_id', v_old_doctor_id,
      'new_doctor_id', p_target_doctor_id,
      'service_id', v_new_service_id
    )
  );

  -- 13. Return updated details
  return query
  select
    p_appointment_id,
    v_appointment.booking_reference,
    v_old_doctor_id,
    p_target_doctor_id,
    v_clinic_id,
    v_new_service_id,
    v_appointment.scheduled_start_at,
    v_appointment.scheduled_start_at + pg_catalog.make_interval(mins => v_new_duration),
    v_appointment.status;
end;
$$;

revoke all on function public.reassign_appointment(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.reassign_appointment(uuid, uuid, text, uuid) to authenticated;

comment on function public.reassign_appointment(uuid, uuid, text, uuid)
  is 'Allows clinic administrators to assign or reassign an appointment to an eligible doctor at the clinic.';

commit;;
