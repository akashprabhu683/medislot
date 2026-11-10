-- MEDISLOT Phase 2 catalog rollback.
-- DEFAULT MODE IS PREVIEW ONLY. No row is changed unless v_execute is set to true
-- after a separate, explicit approval of this exact rollback.
-- Auth users and profiles are never touched by this script.

begin;
do $rollback$
declare
  v_execute boolean := false; -- Change to true only after reviewing the preview and approval.
  v_sharma uuid;
  v_patel uuid;
  v_expected integer;
  v_count integer;
begin
  select count(*), (array_agg(d.id order by d.id))[1] into v_count,v_sharma
    from public.doctors d join public.profiles p on p.id=d.profile_id
    where lower(trim(p.email))='dr.sharma@example.medislot.test';
  if v_count<>1 then raise exception 'Rollback halted: expected exactly one Dr Sharma identity, found %',v_count; end if;
  select count(*), (array_agg(d.id order by d.id))[1] into v_count,v_patel
    from public.doctors d join public.profiles p on p.id=d.profile_id
    where lower(trim(p.email))='dr.patel@example.medislot.test';
  if v_count<>1 then raise exception 'Rollback halted: expected exactly one Dr Patel identity, found %',v_count; end if;

  -- Every deterministic row must still belong to the exact expected entity.
  if (select count(*) from public.doctor_specializations where
      (id,doctor_id,specialization_id) in (
       ('d1111111-0000-4000-8000-000000000001',v_sharma,'e1111111-0000-4000-8000-000000000001'),
       ('d1111111-0000-4000-8000-000000000002',v_sharma,'e1111111-0000-4000-8000-000000000003'),
       ('d2222222-0000-4000-8000-000000000001',v_patel,'e1111111-0000-4000-8000-000000000002'))) <> 3
    then raise exception 'Rollback halted: doctor_specializations ownership mismatch'; end if;

  if (select count(*) from public.doctor_clinics where
      (id,doctor_id,clinic_id,verification_status,is_active,
       default_duration_minutes,default_slot_interval_minutes,
       default_buffer_before_minutes,default_buffer_after_minutes) in (
       ('a1111111-0000-4000-8000-000000000001',v_sharma,'c1111111-0000-4000-8000-000000000001','approved',true,30,30,0,0),
       ('a1111111-0000-4000-8000-000000000002',v_sharma,'c2222222-0000-4000-8000-000000000002','approved',true,45,45,10,10),
       ('a2222222-0000-4000-8000-000000000001',v_patel,'c1111111-0000-4000-8000-000000000001','approved',true,30,30,5,5))) <> 3
    then raise exception 'Rollback halted: affiliation ownership/configuration mismatch'; end if;

  if (select count(*) from public.doctor_clinic_services s
      join (values
       ('f1111111-0000-4000-8000-000000000001'::uuid,'a1111111-0000-4000-8000-000000000001'::uuid,'e1111111-0000-4000-8000-000000000001'::uuid,'General Physician Consultation'::text,30,30,0,0),
       ('f1111111-0000-4000-8000-000000000002'::uuid,'a1111111-0000-4000-8000-000000000001'::uuid,'e1111111-0000-4000-8000-000000000003'::uuid,'Comprehensive Cardiac Evaluation'::text,60,60,10,10),
       ('f1111111-0000-4000-8000-000000000003'::uuid,'a1111111-0000-4000-8000-000000000002'::uuid,'e1111111-0000-4000-8000-000000000001'::uuid,'Specialty Medical Review'::text,30,30,0,0),
       ('f2222222-0000-4000-8000-000000000001'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,'e1111111-0000-4000-8000-000000000002'::uuid,'Pediatric Consultation and Wellness'::text,30,30,0,0)
      ) expected(id,affiliation_id,specialization_id,display_name,duration_minutes,slot_interval_minutes,buffer_before_minutes,buffer_after_minutes)
      on s.id=expected.id and s.doctor_clinic_id=expected.affiliation_id
        and s.specialization_id=expected.specialization_id and s.display_name=expected.display_name
        and s.consultation_fee is null and s.duration_minutes=expected.duration_minutes
        and s.slot_interval_minutes=expected.slot_interval_minutes
        and s.buffer_before_minutes=expected.buffer_before_minutes
        and s.buffer_after_minutes=expected.buffer_after_minutes and s.is_active) <> 4
    then raise exception 'Rollback halted: exact service ID/affiliation/specialization/configuration mismatch'; end if;

  if (select count(*) from public.doctor_schedules s
      join (values
       ('b1111111-0000-4000-8000-000000000001'::uuid,'a1111111-0000-4000-8000-000000000001'::uuid,1::smallint,'09:00'::time,'13:00'::time),
       ('b1111111-0000-4000-8000-000000000002'::uuid,'a1111111-0000-4000-8000-000000000001'::uuid,3::smallint,'09:00'::time,'13:00'::time),
       ('b1111111-0000-4000-8000-000000000003'::uuid,'a1111111-0000-4000-8000-000000000001'::uuid,5::smallint,'09:00'::time,'13:00'::time),
       ('b1111111-0000-4000-8000-000000000004'::uuid,'a1111111-0000-4000-8000-000000000002'::uuid,2::smallint,'10:00'::time,'16:00'::time),
       ('b1111111-0000-4000-8000-000000000005'::uuid,'a1111111-0000-4000-8000-000000000002'::uuid,4::smallint,'10:00'::time,'16:00'::time),
       ('b2222222-0000-4000-8000-000000000001'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,1::smallint,'14:00'::time,'18:00'::time),
       ('b2222222-0000-4000-8000-000000000002'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,2::smallint,'14:00'::time,'18:00'::time),
       ('b2222222-0000-4000-8000-000000000003'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,3::smallint,'14:00'::time,'18:00'::time),
       ('b2222222-0000-4000-8000-000000000004'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,4::smallint,'14:00'::time,'18:00'::time),
       ('b2222222-0000-4000-8000-000000000005'::uuid,'a2222222-0000-4000-8000-000000000001'::uuid,5::smallint,'14:00'::time,'18:00'::time)
      ) expected(id,affiliation_id,weekday,starts_at,ends_at)
      on s.id=expected.id and s.doctor_clinic_id=expected.affiliation_id
        and s.weekday=expected.weekday and s.starts_at_local=expected.starts_at
        and s.ends_at_local=expected.ends_at
        and s.effective_from='2025-01-01'::date and s.effective_to is null and s.is_active) <> 10
    then raise exception 'Rollback halted: exact schedule ownership/configuration mismatch'; end if;

  raise notice 'PREVIEW ONLY: would deactivate 10 schedules, 4 services, 3 affiliations, and delete 3 exact doctor_specializations rows.';
  raise notice 'No clinic, specialization, Auth user, profile, appointment, or unrelated record is in scope.';
  if not v_execute then
    raise notice 'v_execute=false: preview complete; transaction makes no data changes.';
    return;
  end if;

  update public.doctor_schedules set is_active=false
    where id in (
      'b1111111-0000-4000-8000-000000000001','b1111111-0000-4000-8000-000000000002',
      'b1111111-0000-4000-8000-000000000003','b1111111-0000-4000-8000-000000000004',
      'b1111111-0000-4000-8000-000000000005',
      'b2222222-0000-4000-8000-000000000001','b2222222-0000-4000-8000-000000000002',
      'b2222222-0000-4000-8000-000000000003','b2222222-0000-4000-8000-000000000004',
      'b2222222-0000-4000-8000-000000000005');
  get diagnostics v_expected = row_count;
  if v_expected <> 10 then raise exception 'Rollback affected % schedules; expected 10',v_expected; end if;

  update public.doctor_clinic_services set is_active=false
    where id in (
      'f1111111-0000-4000-8000-000000000001','f1111111-0000-4000-8000-000000000002',
      'f1111111-0000-4000-8000-000000000003','f2222222-0000-4000-8000-000000000001');
  get diagnostics v_expected = row_count;
  if v_expected <> 4 then raise exception 'Rollback affected % services; expected 4',v_expected; end if;

  update public.doctor_clinics set is_active=false,verification_status='rejected'
    where id in (
      'a1111111-0000-4000-8000-000000000001',
      'a1111111-0000-4000-8000-000000000002',
      'a2222222-0000-4000-8000-000000000001');
  get diagnostics v_expected = row_count;
  if v_expected <> 3 then raise exception 'Rollback affected % affiliations; expected 3',v_expected; end if;

  delete from public.doctor_specializations where id in (
    'd1111111-0000-4000-8000-000000000001',
    'd1111111-0000-4000-8000-000000000002',
    'd2222222-0000-4000-8000-000000000001');
  get diagnostics v_expected = row_count;
  if v_expected <> 3 then raise exception 'Rollback deleted % doctor_specializations rows; expected 3',v_expected; end if;
end;
$rollback$;
commit;
