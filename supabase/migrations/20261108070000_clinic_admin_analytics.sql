-- Clinic-admin analytics are aggregated per clinic and scoped to the caller's active memberships.
begin;

create or replace function public.get_clinic_admin_analytics(
  p_from_local_date date,
  p_to_local_date date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_from_local_date is null
     or p_to_local_date is null
     or p_to_local_date < p_from_local_date
     or p_to_local_date - p_from_local_date > 92 then
    raise exception 'Analytics date range must be valid and no longer than 93 days'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.clinic_admins ca
    where ca.profile_id = auth.uid()
      and ca.is_active
  ) then
    raise exception 'Active clinic administrator membership required'
      using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'clinic_id', summary.clinic_id,
    'clinic_name', summary.clinic_name,
    'timezone', summary.timezone,
    'total_appointments', summary.total_appointments,
    'pending_approvals', summary.pending_approvals,
    'confirmed', summary.confirmed,
    'completed', summary.completed,
    'cancelled', summary.cancelled,
    'rejected', summary.rejected,
    'expired', summary.expired,
    'rescheduled', summary.rescheduled,
    'no_show', summary.no_show
  ) order by summary.clinic_name), '[]'::jsonb)
  into v_result
  from (
    select
      c.id as clinic_id,
      c.name as clinic_name,
      c.timezone,
      count(a.id)::integer as total_appointments,
      count(a.id) filter (
        where a.status = 'pending' and a.pending_expires_at > now()
      )::integer as pending_approvals,
      count(a.id) filter (where a.status = 'confirmed')::integer as confirmed,
      count(a.id) filter (where a.status = 'completed')::integer as completed,
      count(a.id) filter (where a.status = 'cancelled')::integer as cancelled,
      count(a.id) filter (where a.status = 'rejected')::integer as rejected,
      count(a.id) filter (where a.status = 'expired')::integer as expired,
      count(a.id) filter (where a.status = 'rescheduled')::integer as rescheduled,
      count(a.id) filter (where a.status = 'no_show')::integer as no_show
    from public.clinics c
    join public.clinic_admins ca
      on ca.clinic_id = c.id
     and ca.profile_id = auth.uid()
     and ca.is_active
    left join public.doctor_clinics dc
      on dc.clinic_id = c.id
    left join public.doctor_clinic_services s
      on s.doctor_clinic_id = dc.id
    left join public.appointments a
      on a.doctor_clinic_service_id = s.id
     and (a.scheduled_start_at at time zone c.timezone)::date
         between p_from_local_date and p_to_local_date
    where c.is_active
    group by c.id, c.name, c.timezone
  ) summary;

  return v_result;
end;
$$;

revoke all on function public.get_clinic_admin_analytics(date, date) from public;
grant execute on function public.get_clinic_admin_analytics(date, date) to authenticated;

comment on function public.get_clinic_admin_analytics(date, date)
  is 'Returns appointment status aggregates for clinics administered by auth.uid(), using each clinic local date and a maximum 93-day range.';

commit;
