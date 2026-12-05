-- Fix list_pending_doctor_affiliations so any pending affiliation is visible to its clinic admin,
-- even if is_active was initialized to true before review.
-- Preserves clinic-level authorization via public.is_clinic_admin_for(dc.clinic_id).

begin;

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
