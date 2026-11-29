-- Migration: 20261108120000_clinic_admin_comprehensive_analytics.sql
-- Description: Extends get_clinic_admin_analytics with comprehensive metrics:
--   1. Patients with appointment history (distinct patients booked/seen across administered clinics)
--   2. Total active doctors (distinct, deduplicated across clinics)
--   3. Today's appointments (in each clinic's local timezone)
--   4. Upcoming appointments (future, excluding cancelled, rejected, expired, completed, no-show, rescheduled)
--   5. Cancelled appointments
--   6. Completed appointments
--   7. Daily appointment statistics (local calendar day)
--   8. Weekly appointment statistics (local calendar week)
--   9. Doctor-wise appointment counts (with doctor name, title, clinic, specialization, breakdown)
-- Preserves existing per-clinic status aggregation and clinic authorization boundaries.

begin;

drop function if exists public.get_clinic_admin_analytics(date, date);
drop function if exists public.get_clinic_admin_analytics(date, date, uuid);

create or replace function public.get_clinic_admin_analytics(
  p_from_local_date date,
  p_to_local_date date,
  p_clinic_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinics jsonb;
  v_overview jsonb;
  v_daily jsonb;
  v_weekly jsonb;
  v_doctors jsonb;
  v_total_registered_patients integer;
  v_total_active_doctors integer;
  v_today_appointments integer;
  v_upcoming_appointments integer;
  v_cancelled_appointments integer;
  v_completed_appointments integer;
  v_total_appointments integer;
  v_confirmed_appointments integer;
  v_pending_appointments integer;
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

  if p_clinic_id is not null and not exists (
    select 1
    from public.clinic_admins ca
    where ca.profile_id = auth.uid()
      and ca.clinic_id = p_clinic_id
      and ca.is_active
  ) then
    raise exception 'Unauthorized clinic access' using errcode = '42501';
  end if;

  -- 1. Per-clinic summaries (backward-compatible)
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
  into v_clinics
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
      and (p_clinic_id is null or c.id = p_clinic_id)
    group by c.id, c.name, c.timezone
  ) summary;

  -- 2. Overview metrics across administered clinics (or filtered clinic)
  select count(distinct a.patient_id)::integer
  into v_total_registered_patients
  from public.appointments a
  join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  join public.clinic_admins ca on ca.clinic_id = c.id
  where ca.profile_id = auth.uid()
    and ca.is_active
    and c.is_active
    and (p_clinic_id is null or c.id = p_clinic_id);

  select count(distinct dc.doctor_id)::integer
  into v_total_active_doctors
  from public.doctor_clinics dc
  join public.doctors d on d.id = dc.doctor_id
  join public.clinics c on c.id = dc.clinic_id
  join public.clinic_admins ca on ca.clinic_id = c.id
  where ca.profile_id = auth.uid()
    and ca.is_active
    and c.is_active
    and dc.is_active
    and dc.verification_status = 'approved'
    and d.is_active
    and (p_clinic_id is null or c.id = p_clinic_id);

  select count(a.id)::integer
  into v_today_appointments
  from public.appointments a
  join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  join public.clinic_admins ca on ca.clinic_id = c.id
  where ca.profile_id = auth.uid()
    and ca.is_active
    and c.is_active
    and (p_clinic_id is null or c.id = p_clinic_id)
    and (a.scheduled_start_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date;

  select count(a.id)::integer
  into v_upcoming_appointments
  from public.appointments a
  join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  join public.clinic_admins ca on ca.clinic_id = c.id
  where ca.profile_id = auth.uid()
    and ca.is_active
    and c.is_active
    and (p_clinic_id is null or c.id = p_clinic_id)
    and a.scheduled_start_at > now()
    and a.status in ('confirmed', 'pending')
    and (a.status <> 'pending' or a.pending_expires_at > now());

  select
    count(a.id)::integer,
    count(a.id) filter (where a.status = 'confirmed')::integer,
    count(a.id) filter (where a.status = 'completed')::integer,
    count(a.id) filter (where a.status = 'cancelled')::integer,
    count(a.id) filter (where a.status = 'pending' and a.pending_expires_at > now())::integer
  into
    v_total_appointments,
    v_confirmed_appointments,
    v_completed_appointments,
    v_cancelled_appointments,
    v_pending_appointments
  from public.appointments a
  join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
  join public.clinics c on c.id = dc.clinic_id
  join public.clinic_admins ca on ca.clinic_id = c.id
  where ca.profile_id = auth.uid()
    and ca.is_active
    and c.is_active
    and (p_clinic_id is null or c.id = p_clinic_id)
    and (a.scheduled_start_at at time zone c.timezone)::date between p_from_local_date and p_to_local_date;

  v_overview := jsonb_build_object(
    'patients_with_appointment_history', coalesce(v_total_registered_patients, 0),
    'total_active_doctors', coalesce(v_total_active_doctors, 0),
    'today_appointments', coalesce(v_today_appointments, 0),
    'upcoming_appointments', coalesce(v_upcoming_appointments, 0),
    'cancelled_appointments', coalesce(v_cancelled_appointments, 0),
    'completed_appointments', coalesce(v_completed_appointments, 0),
    'total_appointments', coalesce(v_total_appointments, 0),
    'confirmed_appointments', coalesce(v_confirmed_appointments, 0),
    'pending_appointments', coalesce(v_pending_appointments, 0)
  );

  -- 3. Daily statistics
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(daily_sub.stat_date, 'YYYY-MM-DD'),
    'total', daily_sub.total_appointments,
    'confirmed', daily_sub.confirmed,
    'completed', daily_sub.completed,
    'cancelled', daily_sub.cancelled,
    'pending', daily_sub.pending_approvals,
    'no_show', daily_sub.no_show
  ) order by daily_sub.stat_date asc), '[]'::jsonb)
  into v_daily
  from (
    select
      (a.scheduled_start_at at time zone c.timezone)::date as stat_date,
      count(a.id)::integer as total_appointments,
      count(a.id) filter (where a.status = 'confirmed')::integer as confirmed,
      count(a.id) filter (where a.status = 'completed')::integer as completed,
      count(a.id) filter (where a.status = 'cancelled')::integer as cancelled,
      count(a.id) filter (where a.status = 'pending' and a.pending_expires_at > now())::integer as pending_approvals,
      count(a.id) filter (where a.status = 'no_show')::integer as no_show
    from public.appointments a
    join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
    join public.clinics c on c.id = dc.clinic_id
    join public.clinic_admins ca on ca.clinic_id = c.id
    where ca.profile_id = auth.uid()
      and ca.is_active
      and c.is_active
      and (p_clinic_id is null or c.id = p_clinic_id)
      and (a.scheduled_start_at at time zone c.timezone)::date between p_from_local_date and p_to_local_date
    group by (a.scheduled_start_at at time zone c.timezone)::date
  ) daily_sub;

  -- 4. Weekly statistics
  select coalesce(jsonb_agg(jsonb_build_object(
    'week_start', weekly_sub.stat_week_start,
    'total', weekly_sub.total_appointments,
    'confirmed', weekly_sub.confirmed,
    'completed', weekly_sub.completed,
    'cancelled', weekly_sub.cancelled,
    'pending', weekly_sub.pending_approvals,
    'no_show', weekly_sub.no_show
  ) order by weekly_sub.stat_week_start asc), '[]'::jsonb)
  into v_weekly
  from (
    select
      to_char(date_trunc('week', (a.scheduled_start_at at time zone c.timezone)::date), 'YYYY-MM-DD') as stat_week_start,
      count(a.id)::integer as total_appointments,
      count(a.id) filter (where a.status = 'confirmed')::integer as confirmed,
      count(a.id) filter (where a.status = 'completed')::integer as completed,
      count(a.id) filter (where a.status = 'cancelled')::integer as cancelled,
      count(a.id) filter (where a.status = 'pending' and a.pending_expires_at > now())::integer as pending_approvals,
      count(a.id) filter (where a.status = 'no_show')::integer as no_show
    from public.appointments a
    join public.doctor_clinic_services dcs on dcs.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = dcs.doctor_clinic_id
    join public.clinics c on c.id = dc.clinic_id
    join public.clinic_admins ca on ca.clinic_id = c.id
    where ca.profile_id = auth.uid()
      and ca.is_active
      and c.is_active
      and (p_clinic_id is null or c.id = p_clinic_id)
      and (a.scheduled_start_at at time zone c.timezone)::date between p_from_local_date and p_to_local_date
    group by to_char(date_trunc('week', (a.scheduled_start_at at time zone c.timezone)::date), 'YYYY-MM-DD')
  ) weekly_sub;

  -- 5. Doctor-wise breakdown
  select coalesce(jsonb_agg(jsonb_build_object(
    'doctor_id', doc_agg.doctor_id,
    'doctor_name', doc_agg.doctor_name,
    'professional_title', doc_agg.professional_title,
    'clinic_id', doc_agg.clinic_id,
    'clinic_name', doc_agg.clinic_name,
    'specialization_name', doc_agg.specialization_name,
    'total_appointments', doc_agg.total_appointments,
    'confirmed', doc_agg.confirmed,
    'completed', doc_agg.completed,
    'cancelled', doc_agg.cancelled,
    'pending', doc_agg.pending_approvals,
    'no_show', doc_agg.no_show
  ) order by doc_agg.total_appointments desc, doc_agg.doctor_name asc), '[]'::jsonb)
  into v_doctors
  from (
    select
      d.id as doctor_id,
      p.full_name as doctor_name,
      d.professional_title,
      c.id as clinic_id,
      c.name as clinic_name,
      coalesce((
        select spec.name
        from public.doctor_specializations dsp
        join public.specializations spec on spec.id = dsp.specialization_id
        where dsp.doctor_id = d.id
        limit 1
      ), (
        select spec.name
        from public.doctor_clinic_services dcs2
        join public.specializations spec on spec.id = dcs2.specialization_id
        where dcs2.doctor_clinic_id = dc.id
        limit 1
      ), 'General Medicine') as specialization_name,
      count(a.id)::integer as total_appointments,
      count(a.id) filter (where a.status = 'confirmed')::integer as confirmed,
      count(a.id) filter (where a.status = 'completed')::integer as completed,
      count(a.id) filter (where a.status = 'cancelled')::integer as cancelled,
      count(a.id) filter (where a.status = 'pending' and a.pending_expires_at > now())::integer as pending_approvals,
      count(a.id) filter (where a.status = 'no_show')::integer as no_show
    from public.clinics c
    join public.clinic_admins ca
      on ca.clinic_id = c.id
     and ca.profile_id = auth.uid()
     and ca.is_active
    join public.doctor_clinics dc
      on dc.clinic_id = c.id
     and dc.is_active
     and dc.verification_status = 'approved'
    join public.doctors d
      on d.id = dc.doctor_id
     and d.is_active
    join public.profiles p
      on p.id = d.profile_id
    left join public.doctor_clinic_services s
      on s.doctor_clinic_id = dc.id
    left join public.appointments a
      on a.doctor_clinic_service_id = s.id
     and (a.scheduled_start_at at time zone c.timezone)::date
         between p_from_local_date and p_to_local_date
    where c.is_active
      and (p_clinic_id is null or c.id = p_clinic_id)
    group by d.id, p.full_name, d.professional_title, c.id, c.name, dc.id
  ) doc_agg;

  return jsonb_build_object(
    'clinics', v_clinics,
    'overview', v_overview,
    'daily', v_daily,
    'weekly', v_weekly,
    'doctors', v_doctors
  );
end;
$$;

revoke all on function public.get_clinic_admin_analytics(date, date, uuid) from public;
grant execute on function public.get_clinic_admin_analytics(date, date, uuid) to authenticated;

comment on function public.get_clinic_admin_analytics(date, date, uuid)
  is 'Returns comprehensive clinic analytics including overview, daily stats, weekly stats, clinic breakdown, and doctor metrics scoped to caller clinic administration rights.';

commit;
