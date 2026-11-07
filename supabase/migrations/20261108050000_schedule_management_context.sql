-- Read-only, caller-scoped schedule editor context.
begin;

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
  is 'Returns only clinic hours and approved doctor-affiliation schedules the authenticated caller is authorized to manage.';

commit;
