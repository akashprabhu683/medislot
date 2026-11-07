-- MEDISLOT trusted doctor onboarding and clinic-admin provisioning.
-- Doctors may request an affiliation, but cannot approve themselves or become
-- discoverable/bookable until a clinic administrator approves that affiliation.

begin;

create or replace function public.bootstrap_doctor_profile(
  p_full_name text,
  p_phone_e164 text,
  p_professional_title text,
  p_bio text,
  p_clinic_id uuid,
  p_specialization_id uuid,
  p_service_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_doctor_id uuid;
  v_affiliation_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;

  if p_full_name is null or length(trim(p_full_name)) not between 1 and 120 then
    raise exception 'Full name must contain 1 to 120 characters' using errcode = '22023';
  end if;
  if p_phone_e164 is null or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Phone number must be a valid E.164 number' using errcode = '22023';
  end if;
  if p_clinic_id is null or p_specialization_id is null then
    raise exception 'Clinic and specialization are required' using errcode = '22023';
  end if;
  if p_service_name is null or length(trim(p_service_name)) not between 2 and 160 then
    raise exception 'Service name must contain 2 to 160 characters' using errcode = '22023';
  end if;

  select lower(trim(u.email)) into v_email
  from auth.users u where u.id = v_user_id;
  if v_email is null then
    raise exception 'Authenticated account email is unavailable' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.clinics c
    where c.id = p_clinic_id and c.is_active
  ) then
    raise exception 'Selected clinic is unavailable' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.specializations s
    join public.clinic_specializations cs
      on cs.specialization_id = s.id and cs.clinic_id = p_clinic_id
    where s.id = p_specialization_id and s.is_active and cs.is_active
  ) then
    raise exception 'Specialization is not offered by the selected clinic' using errcode = '23514';
  end if;

  insert into public.profiles (id, full_name, email, phone_e164, is_active)
  values (v_user_id, trim(p_full_name), v_email, p_phone_e164, true)
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone_e164 = excluded.phone_e164,
        is_active = true,
        updated_at = now();

  insert into public.doctors (
    profile_id, professional_title, bio, is_active
  ) values (
    v_user_id, nullif(trim(coalesce(p_professional_title, '')), ''),
    nullif(trim(coalesce(p_bio, '')), ''), true
  )
  on conflict (profile_id) do update
    set professional_title = excluded.professional_title,
        bio = excluded.bio,
        is_active = true,
        updated_at = now()
  returning id into v_doctor_id;

  insert into public.user_roles (profile_id, role_id)
  select v_user_id, r.id from public.roles r where r.name = 'doctor'
  on conflict (profile_id, role_id) do nothing;

  insert into public.doctor_specializations (doctor_id, specialization_id)
  values (v_doctor_id, p_specialization_id)
  on conflict (doctor_id, specialization_id) do nothing;

  insert into public.doctor_clinics (
    doctor_id, clinic_id, verification_status, is_active
  ) values (
    v_doctor_id, p_clinic_id, 'pending', false
  )
  on conflict (doctor_id, clinic_id) do nothing
  returning id into v_affiliation_id;

  if v_affiliation_id is null then
    select dc.id into v_affiliation_id
    from public.doctor_clinics dc
    where dc.doctor_id = v_doctor_id and dc.clinic_id = p_clinic_id;
  end if;

  insert into public.doctor_clinic_services (
    doctor_clinic_id, specialization_id, display_name
  ) values (
    v_affiliation_id, p_specialization_id, trim(p_service_name)
  )
  on conflict (doctor_clinic_id, specialization_id) do update
    set display_name = excluded.display_name,
        is_active = true;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, metadata
  ) values (
    v_user_id, p_clinic_id, 'doctor.onboarding_requested',
    'doctor', v_doctor_id, 'success',
    jsonb_build_object(
      'affiliation_status', 'pending',
      'specialization_id', p_specialization_id
    )
  );

  return v_doctor_id;
end;
$$;

revoke all on function public.bootstrap_doctor_profile(
  text, text, text, text, uuid, uuid, text
) from public, anon, authenticated;
grant execute on function public.bootstrap_doctor_profile(
  text, text, text, text, uuid, uuid, text
) to authenticated;

-- Trusted operator-only provisioning: the target account must already have a
-- profile. No authenticated browser user can grant clinic_admin to themselves.
create or replace function public.provision_clinic_admin(
  p_profile_id uuid,
  p_clinic_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membership_id uuid;
begin
  if p_profile_id is null or p_clinic_id is null then
    raise exception 'Profile and clinic are required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_profile_id and p.is_active) then
    raise exception 'Active target profile not found' using errcode = '23503';
  end if;
  if not exists (select 1 from public.clinics c where c.id = p_clinic_id and c.is_active) then
    raise exception 'Active clinic not found' using errcode = '23503';
  end if;

  insert into public.user_roles (profile_id, role_id)
  select p_profile_id, r.id from public.roles r where r.name = 'clinic_admin'
  on conflict (profile_id, role_id) do nothing;

  insert into public.clinic_admins (profile_id, clinic_id, is_active)
  values (p_profile_id, p_clinic_id, true)
  on conflict (profile_id, clinic_id) where is_active do nothing
  returning id into v_membership_id;

  if v_membership_id is null then
    select ca.id into v_membership_id
    from public.clinic_admins ca
    where ca.profile_id = p_profile_id and ca.clinic_id = p_clinic_id
      and ca.is_active;
  end if;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id, outcome, metadata
  ) values (
    null, p_clinic_id, 'clinic_admin.provisioned',
    'clinic_admin_membership', v_membership_id, 'success',
    jsonb_build_object('target_profile_id', p_profile_id, 'source', 'trusted_operator')
  );

  return v_membership_id;
end;
$$;

revoke all on function public.provision_clinic_admin(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.provision_clinic_admin(uuid, uuid)
  to service_role;

comment on function public.bootstrap_doctor_profile(text, text, text, text, uuid, uuid, text)
  is 'Creates a doctor profile and pending clinic affiliation for the authenticated caller; clinic approval is required before discovery or booking.';
comment on function public.provision_clinic_admin(uuid, uuid)
  is 'Trusted operator-only clinic administrator provisioning; never executable by anon or authenticated browser roles.';

commit;
