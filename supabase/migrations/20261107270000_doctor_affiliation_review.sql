-- Clinic-admin review of doctor clinic affiliations.
-- Doctor self-registration never activates a public/bookable affiliation.

begin;

create or replace function public.review_doctor_affiliation(
  p_doctor_clinic_id uuid,
  p_decision text,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$$
declare
  v_actor_id uuid := auth.uid();
  v_doctor_id uuid;
  v_doctor_profile_id uuid;
  v_clinic_id uuid;
  v_status text;
begin
  if v_actor_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if not public.current_user_has_role('clinic_admin') then
    raise exception 'Clinic administrator role is required' using errcode = '42501';
  end if;
  if p_doctor_clinic_id is null
     or p_decision is null
     or p_decision not in ('approved', 'rejected')
     or (p_reason is not null and length(p_reason) > 1000) then
    raise exception 'A valid affiliation and approved/rejected decision are required'
      using errcode = '22023';
  end if;

  select dc.doctor_id, d.profile_id, dc.clinic_id, dc.verification_status
    into v_doctor_id, v_doctor_profile_id, v_clinic_id, v_status
  from public.doctor_clinics dc
  join public.doctors d on d.id = dc.doctor_id
  where dc.id = p_doctor_clinic_id
  for update of dc;

  if v_clinic_id is null then
    raise exception 'Doctor affiliation not found' using errcode = 'P0002';
  end if;
  if not public.is_clinic_admin_for(v_clinic_id) then
    raise exception 'You cannot review affiliations for this clinic'
      using errcode = '42501';
  end if;
  if v_doctor_profile_id = v_actor_id then
    raise exception 'A doctor cannot approve their own clinic affiliation'
      using errcode = '42501';
  end if;

  if v_status in ('approved', 'rejected') then
    if v_status = p_decision then
      return p_doctor_clinic_id;
    end if;
    raise exception 'This affiliation has already been reviewed'
      using errcode = '55000';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only pending affiliations can be reviewed'
      using errcode = '55000';
  end if;

  update public.doctor_clinics
     set verification_status = p_decision,
         is_active = (p_decision = 'approved'),
         approved_by_profile_id = case when p_decision = 'approved' then v_actor_id else null end,
         approved_at = case when p_decision = 'approved' then now() else null end,
         updated_at = now()
   where id = p_doctor_clinic_id;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, reason, metadata
  ) values (
    v_actor_id, v_clinic_id,
    case when p_decision = 'approved'
      then 'doctor_affiliation.approved'
      else 'doctor_affiliation.rejected' end,
    'doctor_clinic', p_doctor_clinic_id, 'success',
    nullif(trim(coalesce(p_reason, '')), ''),
    jsonb_build_object('doctor_id', v_doctor_id, 'decision', p_decision)
  );

  return p_doctor_clinic_id;
end;
$$;

revoke all on function public.review_doctor_affiliation(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.review_doctor_affiliation(uuid,text,text)
  to authenticated;

comment on function public.review_doctor_affiliation(uuid,text,text)
  is 'Clinic-admin-only review of a doctor affiliation in the caller clinic; doctors cannot approve their own affiliation.';

create or replace function public.list_pending_doctor_affiliations()
returns table (
  affiliation_id uuid,
  doctor_id uuid,
  clinic_id uuid,
  clinic_name text,
  doctor_full_name text,
  professional_title text,
  bio text,
  requested_at timestamptz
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

  return query
  select
    dc.id,
    d.id,
    c.id,
    c.name,
    p.full_name,
    d.professional_title,
    d.bio,
    dc.created_at
  from public.doctor_clinics dc
  join public.doctors d on d.id = dc.doctor_id
  join public.profiles p on p.id = d.profile_id
  join public.clinics c on c.id = dc.clinic_id
  where dc.verification_status = 'pending'
    and not dc.is_active
    and public.is_clinic_admin_for(dc.clinic_id)
  order by dc.created_at asc
  limit 100;
end;
$$;

revoke all on function public.list_pending_doctor_affiliations()
  from public, anon, authenticated;
grant execute on function public.list_pending_doctor_affiliations()
  to authenticated;

comment on function public.list_pending_doctor_affiliations()
  is 'Returns pending doctor affiliations only for clinics administered by the authenticated caller.';

commit;
