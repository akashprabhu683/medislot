-- MEDISLOT Clinic-Admin Doctor Roster, Affiliation Status, and Service Management.
-- Enables clinic administrators to:
-- 1. Query affiliated doctor roster for clinics they administer (list_clinic_doctor_roster).
-- 2. Deactivate and reactivate approved doctor affiliations without modifying auth accounts (set_doctor_affiliation_active_status).
-- 3. Manage doctor-clinic service fees, duration, and active status for administered clinics (manage_doctor_clinic_service).

begin;

-- 1. Doctor roster for clinic administrators
create or replace function public.list_clinic_doctor_roster(p_clinic_id uuid default null)
returns table (
  affiliation_id uuid,
  clinic_id uuid,
  clinic_name text,
  doctor_id uuid,
  doctor_full_name text,
  professional_title text,
  email text,
  phone_e164 text,
  verification_status text,
  is_active boolean,
  approved_at timestamptz,
  created_at timestamptz,
  services jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if not public.current_user_has_role('clinic_admin') then
    raise exception 'Clinic administrator role is required' using errcode = '42501';
  end if;

  if p_clinic_id is not null and not public.is_clinic_admin_for(p_clinic_id) then
    raise exception 'You do not administer this clinic' using errcode = '42501';
  end if;

  return query
  select
    dc.id as affiliation_id,
    c.id as clinic_id,
    c.name as clinic_name,
    d.id as doctor_id,
    p.full_name as doctor_full_name,
    d.professional_title,
    p.email,
    p.phone_e164,
    dc.verification_status,
    dc.is_active,
    dc.approved_at,
    dc.created_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', dcs.id,
            'display_name', dcs.display_name,
            'specialization_id', dcs.specialization_id,
            'specialization_name', s.name,
            'consultation_fee', dcs.consultation_fee,
            'duration_minutes', coalesce(dcs.duration_minutes, dc.default_duration_minutes, 30),
            'effective_duration_minutes', coalesce(dcs.duration_minutes, dc.default_duration_minutes, 30),
            'slot_interval_minutes', coalesce(dcs.slot_interval_minutes, dc.default_slot_interval_minutes, 30),
            'buffer_before_minutes', coalesce(dcs.buffer_before_minutes, dc.default_buffer_before_minutes, 0),
            'buffer_after_minutes', coalesce(dcs.buffer_after_minutes, dc.default_buffer_after_minutes, 0),
            'is_active', dcs.is_active
          ) order by dcs.created_at asc
        )
        from public.doctor_clinic_services dcs
        left join public.specializations s on s.id = dcs.specialization_id
        where dcs.doctor_clinic_id = dc.id
      ),
      '[]'::jsonb
    ) as services
  from public.doctor_clinics dc
  join public.clinics c on c.id = dc.clinic_id
  join public.doctors d on d.id = dc.doctor_id
  join public.profiles p on p.id = d.profile_id
  where public.is_clinic_admin_for(dc.clinic_id)
    and (p_clinic_id is null or dc.clinic_id = p_clinic_id)
  order by c.name asc, p.full_name asc;
end;
$$;

revoke all on function public.list_clinic_doctor_roster(uuid) from public, anon, authenticated;
grant execute on function public.list_clinic_doctor_roster(uuid) to authenticated;

comment on function public.list_clinic_doctor_roster(uuid)
  is 'Returns doctor roster with contact details, affiliation status, and services for clinics administered by the caller.';


-- 2. Activate or deactivate an approved doctor affiliation
create or replace function public.set_doctor_affiliation_active_status(
  p_doctor_clinic_id uuid,
  p_is_active boolean,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_clinic_id uuid;
  v_doctor_id uuid;
  v_verification_status text;
  v_current_active boolean;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if not public.current_user_has_role('clinic_admin') then
    raise exception 'Clinic administrator role is required' using errcode = '42501';
  end if;
  if p_doctor_clinic_id is null or p_is_active is null then
    raise exception 'Affiliation ID and active status are required' using errcode = '22023';
  end if;
  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Reason cannot exceed 1000 characters' using errcode = '22023';
  end if;

  select dc.clinic_id, dc.doctor_id, dc.verification_status, dc.is_active
    into v_clinic_id, v_doctor_id, v_verification_status, v_current_active
  from public.doctor_clinics dc
  where dc.id = p_doctor_clinic_id
  for update of dc;

  if v_clinic_id is null then
    raise exception 'Doctor affiliation not found' using errcode = 'P0002';
  end if;

  if not public.is_clinic_admin_for(v_clinic_id) then
    raise exception 'You do not administer this clinic' using errcode = '42501';
  end if;

  -- Cannot activate or deactivate pending or rejected affiliations without review
  if v_verification_status <> 'approved' then
    raise exception 'Only approved doctor affiliations can have their active status toggled'
      using errcode = '55000';
  end if;

  if v_current_active = p_is_active then
    return p_doctor_clinic_id;
  end if;

  update public.doctor_clinics
     set is_active = p_is_active,
         updated_at = now()
   where id = p_doctor_clinic_id;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, reason, metadata
  ) values (
    v_actor_id, v_clinic_id,
    case when p_is_active then 'doctor_affiliation.activated' else 'doctor_affiliation.deactivated' end,
    'doctor_clinic', p_doctor_clinic_id, 'success',
    nullif(trim(coalesce(p_reason, '')), ''),
    jsonb_build_object(
      'doctor_id', v_doctor_id,
      'is_active', p_is_active,
      'previous_is_active', v_current_active
    )
  );

  return p_doctor_clinic_id;
end;
$$;

revoke all on function public.set_doctor_affiliation_active_status(uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.set_doctor_affiliation_active_status(uuid,boolean,text) to authenticated;

comment on function public.set_doctor_affiliation_active_status(uuid,boolean,text)
  is 'Allows clinic administrators to activate or deactivate approved doctor affiliations for their clinic.';


-- 3. Manage doctor-clinic service fees, duration, interval, buffers, and active status
create or replace function public.manage_doctor_clinic_service(
  p_service_id uuid,
  p_consultation_fee numeric default null,
  p_duration_minutes integer default null,
  p_slot_interval_minutes integer default null,
  p_is_active boolean default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_clinic_id uuid;
  v_doctor_clinic_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if not public.current_user_has_role('clinic_admin') then
    raise exception 'Clinic administrator role is required' using errcode = '42501';
  end if;
  if p_service_id is null then
    raise exception 'Service ID is required' using errcode = '22023';
  end if;

  if p_consultation_fee is not null and p_consultation_fee < 0 then
    raise exception 'Consultation fee cannot be negative' using errcode = '22023';
  end if;

  if p_duration_minutes is not null and (p_duration_minutes < 5 or p_duration_minutes > 240) then
    raise exception 'Duration must be between 5 and 240 minutes' using errcode = '22023';
  end if;

  if p_slot_interval_minutes is not null and (p_slot_interval_minutes < 5 or p_slot_interval_minutes > 240) then
    raise exception 'Slot interval must be between 5 and 240 minutes' using errcode = '22023';
  end if;

  select dc.clinic_id, dcs.doctor_clinic_id
    into v_clinic_id, v_doctor_clinic_id
  from public.doctor_clinic_services dcs
  join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
  where dcs.id = p_service_id
  for update of dcs;

  if v_clinic_id is null then
    raise exception 'Doctor clinic service not found' using errcode = 'P0002';
  end if;

  if not public.is_clinic_admin_for(v_clinic_id) then
    raise exception 'You do not administer this clinic' using errcode = '42501';
  end if;

  update public.doctor_clinic_services
     set consultation_fee = coalesce(p_consultation_fee, consultation_fee),
         duration_minutes = coalesce(p_duration_minutes, duration_minutes),
         slot_interval_minutes = coalesce(p_slot_interval_minutes, slot_interval_minutes),
         is_active = coalesce(p_is_active, is_active),
         updated_at = now()
   where id = p_service_id;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    v_actor_id, v_clinic_id, 'doctor_clinic_service.updated',
    'doctor_clinic_service', p_service_id, 'success',
    jsonb_build_object(
      'doctor_clinic_id', v_doctor_clinic_id,
      'consultation_fee', p_consultation_fee,
      'duration_minutes', p_duration_minutes,
      'slot_interval_minutes', p_slot_interval_minutes,
      'is_active', p_is_active
    )
  );

  return p_service_id;
end;
$$;

revoke all on function public.manage_doctor_clinic_service(uuid,numeric,integer,integer,boolean) from public, anon, authenticated;
grant execute on function public.manage_doctor_clinic_service(uuid,numeric,integer,integer,boolean) to authenticated;

comment on function public.manage_doctor_clinic_service(uuid,numeric,integer,integer,boolean)
  is 'Allows clinic administrators to update fee, duration, slot interval, and active status for doctor services in their clinics.';

commit;;
