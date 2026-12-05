#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the disposable PostgreSQL CI database}"
PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

"${PSQL[@]}" <<'SQL'
begin;

do $schedule_test$
begin
  if has_function_privilege('anon', 'public.list_my_schedule_targets()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.list_my_schedule_targets()', 'EXECUTE')
     or has_function_privilege('anon', 'public.replace_clinic_operating_sessions(uuid,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.replace_clinic_operating_sessions(uuid,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.replace_doctor_schedules(uuid,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.replace_doctor_schedules(uuid,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.update_clinic_booking_policy(uuid,text,integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.update_clinic_booking_policy(uuid,text,integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_clinic_admin_analytics(date,date,uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_clinic_admin_analytics(date,date,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.add_doctor_unavailable_date(uuid,date,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.add_doctor_unavailable_date(uuid,date,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.remove_doctor_unavailable_date(uuid,date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.remove_doctor_unavailable_date(uuid,date)', 'EXECUTE')
     or has_table_privilege('anon', 'public.notifications', 'SELECT')
     or not has_table_privilege('authenticated', 'public.notifications', 'SELECT') then
    raise exception 'Schedule context and mutation RPCs must be authenticated-only';
  end if;
end
$schedule_test$;

insert into auth.users (id, email) values
  ('41000000-0000-4000-8000-000000000001', 'schedule.admin@example.test'),
  ('41000000-0000-4000-8000-000000000002', 'schedule.doctor@example.test'),
  ('41000000-0000-4000-8000-000000000003', 'schedule.patient@example.test');

insert into public.profiles (id, full_name, email) values
  ('41000000-0000-4000-8000-000000000001', 'Schedule CI Admin', 'schedule.admin@example.test'),
  ('41000000-0000-4000-8000-000000000002', 'Schedule CI Doctor', 'schedule.doctor@example.test'),
  ('41000000-0000-4000-8000-000000000003', 'Schedule CI Patient', 'schedule.patient@example.test');

insert into public.patients (profile_id, full_name, email, phone_e164)
values ('41000000-0000-4000-8000-000000000003', 'Schedule CI Patient', 'schedule.patient@example.test', '+14155550123');

insert into public.clinics (
  id, name, address_line1, city, state, country_code,
  contact_phone, contact_email, timezone
) values (
  '42000000-0000-4000-8000-000000000001',
  'Schedule CI Clinic', '1 Schedule Test Road', 'Chennai', 'Tamil Nadu',
  'IN', '+914400000101', 'schedule.clinic@example.test', 'Asia/Kolkata'
);

insert into public.user_roles (profile_id, role_id)
select '41000000-0000-4000-8000-000000000001', id
from public.roles where name = 'clinic_admin';

insert into public.user_roles (profile_id, role_id)
select '41000000-0000-4000-8000-000000000002', id
from public.roles where name = 'doctor';

insert into public.clinic_admins (profile_id, clinic_id, is_active)
values ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', true);

insert into public.specializations (id, name)
values ('43000000-0000-4000-8000-000000000001', 'Schedule CI Specialty');

insert into public.doctors (id, profile_id, professional_title)
values ('44000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000002', 'Consultant');

insert into public.doctor_clinics (
  id, doctor_id, clinic_id, verification_status, is_active
) values (
  '45000000-0000-4000-8000-000000000001',
  '44000000-0000-4000-8000-000000000001',
  '42000000-0000-4000-8000-000000000001',
  'approved', true
);

insert into public.doctor_clinic_services (
  id, doctor_clinic_id, specialization_id, display_name
) values (
  '46000000-0000-4000-8000-000000000001',
  '45000000-0000-4000-8000-000000000001',
  '43000000-0000-4000-8000-000000000001',
  'Schedule CI Consultation'
);

insert into public.appointments (
  id, patient_id, doctor_clinic_service_id, booking_reference,
  scheduled_start_at, scheduled_end_at, clinic_timezone, status,
  confirmation_mode_snapshot, booking_policy_version
) values (
  '47000000-0000-4000-8000-000000000001',
  (select id from public.patients where profile_id = '41000000-0000-4000-8000-000000000003'),
  '46000000-0000-4000-8000-000000000001',
  'SCHEDULE-CI-CONFLICT',
  (((now() at time zone 'Asia/Kolkata')::date + 1) + time '09:00') at time zone 'Asia/Kolkata',
  (((now() at time zone 'Asia/Kolkata')::date + 1) + time '09:30') at time zone 'Asia/Kolkata',
  'Asia/Kolkata', 'confirmed', 'instant', 1
);

-- A clinic administrator can replace clinic hours and receives conflicts.
set local request.jwt.claim.sub = '41000000-0000-4000-8000-000000000001';
set local role authenticated;

do $$
declare
  v_date date := (now() at time zone 'Asia/Kolkata')::date + 1;
  v_weekday smallint;
  v_result jsonb;
  v_targets jsonb;
  v_policy jsonb;
  v_analytics jsonb;
begin
  v_weekday := extract(isodow from v_date)::smallint;

  begin
    perform public.replace_clinic_operating_sessions(
      '42000000-0000-4000-8000-000000000001',
      jsonb_build_array(
        jsonb_build_object(
          'weekday', v_weekday,
          'starts_at_local', '09:00',
          'ends_at_local', '12:00',
          'effective_from', v_date,
          'effective_to', null
        ),
        jsonb_build_object(
          'weekday', v_weekday,
          'starts_at_local', '09:00',
          'ends_at_local', '11:00',
          'effective_from', v_date,
          'effective_to', null
        )
      )
    );
    raise exception 'Overlapping clinic sessions must be rejected';
  exception when invalid_parameter_value then
    null;
  end;

  v_result := public.replace_clinic_operating_sessions(
    '42000000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'weekday', v_weekday,
      'starts_at_local', '10:00',
      'ends_at_local', '17:00',
      'effective_from', v_date,
      'effective_to', null
    ))
  );

  if (v_result->>'saved')::boolean is not true
     or (v_result->>'conflict_count')::integer <> 1
     or v_result->'conflicts'->0->>'appointment_id' <> '47000000-0000-4000-8000-000000000001' then
    raise exception 'Clinic schedule command must save and return the affected appointment conflict';
  end if;

  v_targets := public.list_my_schedule_targets();
  if jsonb_array_length(v_targets->'clinics') <> 1
     or jsonb_array_length(v_targets->'doctor_affiliations') <> 1 then
    raise exception 'Schedule context must return only the clinic and approved affiliation managed by this caller';
  end if;

  v_policy := public.update_clinic_booking_policy(
    '42000000-0000-4000-8000-000000000001',
    'doctor_approval',
    180
  );
  if v_policy->>'confirmation_mode' <> 'doctor_approval'
     or (v_policy->>'patient_cancellation_cutoff_minutes')::integer <> 180
     or (v_policy->>'policy_version')::integer <> 1 then
    raise exception 'Clinic admin policy update must persist values and start at version 1';
  end if;

  v_policy := public.update_clinic_booking_policy(
    '42000000-0000-4000-8000-000000000001',
    'instant',
    240
  );
  if (v_policy->>'policy_version')::integer <> 2
     or not exists (
       select 1 from public.appointments
       where id = '47000000-0000-4000-8000-000000000001'
         and confirmation_mode_snapshot = 'instant'
         and booking_policy_version = 1
     ) then
    raise exception 'Policy changes must version forward without rewriting existing appointment snapshots';
  end if;

  v_analytics := public.get_clinic_admin_analytics(v_date, v_date);
  if jsonb_array_length(v_analytics->'clinics') <> 1
     or (v_analytics->'clinics'->0->>'total_appointments')::integer <> 1
     or (v_analytics->'clinics'->0->>'confirmed')::integer <> 1
     or v_analytics->'clinics'->0->>'clinic_id' <> '42000000-0000-4000-8000-000000000001'
     or (v_analytics->'overview'->>'total_appointments')::integer <> 1
     or (v_analytics->'overview'->>'confirmed_appointments')::integer <> 1 then
    raise exception 'Clinic analytics must return counts only for the administrator managed clinic';
  end if;

  begin
    perform public.get_clinic_admin_analytics(
      v_date,
      v_date,
      '42000000-0000-4000-8000-000000000099'::uuid
    );
    raise exception 'An administrator must not read analytics for an unadministered clinic';
  exception when insufficient_privilege then
    null;
  end;

  -- The doctor can manage their own approved clinic affiliation without admin membership.
  perform pg_catalog.set_config(
    'request.jwt.claim.sub',
    '41000000-0000-4000-8000-000000000002',
    true
  );

  v_result := public.replace_doctor_schedules(
    '45000000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'weekday', v_weekday,
      'starts_at_local', '10:00',
      'ends_at_local', '17:00',
      'effective_from', v_date,
      'effective_to', null
    ))
  );

  if (v_result->>'saved')::boolean is not true
     or (v_result->>'conflict_count')::integer <> 1 then
    raise exception 'Doctor schedule command must return the affected appointment conflict';
  end if;
end
$$;

reset role;
set local request.jwt.claim.sub = '41000000-0000-4000-8000-000000000003';
set local role authenticated;

do $schedule_test$
declare
  v_denied boolean := false;
begin
  begin
    perform public.get_clinic_admin_analytics(
      (now() at time zone 'Asia/Kolkata')::date - 1,
      (now() at time zone 'Asia/Kolkata')::date
    );
    raise exception 'A patient must not read clinic-admin analytics';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.update_clinic_booking_policy(
      '42000000-0000-4000-8000-000000000001',
      'instant',
      120
    );
    raise exception 'A patient must not update clinic booking policy';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.replace_clinic_operating_sessions(
      '42000000-0000-4000-8000-000000000001',
      '[]'::jsonb
    );
  exception when insufficient_privilege then
    v_denied := true;
  end;

  if not v_denied then
    raise exception 'A patient must not modify clinic operating hours';
  end if;
end
$schedule_test$;

rollback;
SQL

echo "MEDISLOT schedule management authorization and conflict tests passed."
