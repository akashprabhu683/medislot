-- Trusted patient bootstrap. The authenticated identity is derived only
-- from auth.uid(); callers cannot choose profile_id or patient_id.

begin;

create or replace function public.bootstrap_patient_profile(
  p_full_name text,
  p_phone_e164 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_patient_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '28000';
  end if;

  if p_full_name is null or length(trim(p_full_name)) not between 1 and 120 then
    raise exception 'Full name must contain 1 to 120 characters'
      using errcode = '22023';
  end if;

  if p_phone_e164 is null or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Phone number must be a valid E.164 number'
      using errcode = '22023';
  end if;

  select lower(trim(u.email))
    into v_email
    from auth.users u
   where u.id = v_user_id;

  if v_email is null then
    raise exception 'Authenticated account email is unavailable'
      using errcode = '23514';
  end if;

  insert into public.profiles (
    id, full_name, email, phone_e164, is_active
  ) values (
    v_user_id, trim(p_full_name), v_email, p_phone_e164, true
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone_e164 = excluded.phone_e164,
        is_active = true,
        updated_at = now();

  insert into public.patients (
    profile_id, full_name, email, phone_e164, is_active
  ) values (
    v_user_id, trim(p_full_name), v_email, p_phone_e164, true
  )
  on conflict (profile_id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone_e164 = excluded.phone_e164,
        is_active = true,
        updated_at = now()
  returning id into v_patient_id;

  insert into public.user_roles (profile_id, role_id)
  select v_user_id, r.id
    from public.roles r
   where r.name = 'patient'
  on conflict (profile_id, role_id) do nothing;

  insert into public.audit_logs (
    actor_profile_id, action, entity_type, entity_id, outcome, metadata
  ) values (
    v_user_id, 'patient.bootstrap', 'patient', v_patient_id, 'success',
    jsonb_build_object('source', 'authenticated_self_service')
  );

  return v_patient_id;
end;
$$;

revoke all on function public.bootstrap_patient_profile(text, text)
  from public, anon, authenticated;
grant execute on function public.bootstrap_patient_profile(text, text)
  to authenticated;

comment on function public.bootstrap_patient_profile(text, text)
  is 'Idempotently creates or updates the caller patient profile using auth.uid(); cannot assign privileged roles or another user identity.';

commit;
