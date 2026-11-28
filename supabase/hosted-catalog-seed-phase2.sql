-- MEDISLOT Phase 2 hosted catalog seed.
-- READ THIS FIRST: this file is MUTATING SQL. Do not run without explicit approval.
-- Target: Supabase project wscobdchavyfrwqmagso (PostgreSQL 17), ap-south-1.
-- Prerequisites: migrations 01-17 and Phase 1 catalog seed are already applied.
-- Synthetic demo records only. This script never creates Auth users.
-- All service fees are NULL (no real pricing is represented).
--
-- Fail-closed rules:
-- * Every target identity, clinic and specialization is resolved and asserted.
-- * Every deterministic ID and natural key must be vacant before any insert.
-- * No ON CONFLICT clause, UPDATE, DELETE, or upsert is used.
-- * Existing schedules are checked across ALL affiliations of the same doctor.
-- * Proposed schedules are checked against one another across affiliations.
-- * Transaction rollback protects the entire seed if any assertion fails.

begin;

do $phase2$
declare
  v_sharma uuid;
  v_patel uuid;
  v_metro uuid := 'c1111111-0000-4000-8000-000000000001';
  v_sunrise uuid := 'c2222222-0000-4000-8000-000000000002';
  v_genmed uuid := 'e1111111-0000-4000-8000-000000000001';
  v_peds uuid := 'e1111111-0000-4000-8000-000000000002';
  v_cardio uuid := 'e1111111-0000-4000-8000-000000000003';
  v_aff_sharma_metro uuid := 'a1111111-0000-4000-8000-000000000001';
  v_aff_sharma_sunrise uuid := 'a1111111-0000-4000-8000-000000000002';
  v_aff_patel_metro uuid := 'a2222222-0000-4000-8000-000000000001';
  v_count integer;
  v_lock_doctor uuid;
begin
  -- Identity and reference preflight.
  select count(*), (array_agg(d.id order by d.id))[1] into v_count, v_sharma
  from public.doctors d
  join public.profiles p on p.id=d.profile_id
  join auth.users u on u.id=p.id
  where lower(trim(u.email))='dr.sharma@example.medislot.test' and d.is_active and p.is_active;
  if v_count <> 1 then raise exception 'Expected exactly one active Dr Sharma record; found %',v_count; end if;

  select count(*), (array_agg(d.id order by d.id))[1] into v_count, v_patel
  from public.doctors d
  join public.profiles p on p.id=d.profile_id
  join auth.users u on u.id=p.id
  where lower(trim(u.email))='dr.patel@example.medislot.test' and d.is_active and p.is_active;
  if v_count <> 1 then raise exception 'Expected exactly one active Dr Patel record; found %',v_count; end if;

  -- Share the doctor-wide transaction locks used by schedule replacement and booking.
  for v_lock_doctor in select unnest(array[v_sharma,v_patel]) order by 1 loop
    perform pg_catalog.pg_advisory_xact_lock(1296387405,pg_catalog.hashtext(v_lock_doctor::text));
  end loop;

  if (select count(*) from public.clinics where id in (v_metro,v_sunrise) and is_active) <> 2
    then raise exception 'Both target clinics must exist and be active'; end if;
  if (select count(*) from public.specializations where id in (v_genmed,v_peds,v_cardio) and is_active) <> 3
    then raise exception 'All three target specializations must exist and be active'; end if;
  if (select count(*) from public.specializations where is_active) <> 4
    then raise exception 'Expected exactly four active Phase 1 specializations'; end if;
  if (select count(*) from public.clinics where
      (id='c1111111-0000-4000-8000-000000000001' and timezone='Asia/Kolkata')
      or (id='c2222222-0000-4000-8000-000000000002' and timezone='Asia/Kolkata')) <> 2
    then raise exception 'Both target clinics must use Asia/Kolkata timezone'; end if;
  if (select count(*) from public.clinic_specializations where is_active and
      (clinic_id,specialization_id) in (
        ('c1111111-0000-4000-8000-000000000001','e1111111-0000-4000-8000-000000000001'),
        ('c1111111-0000-4000-8000-000000000001','e1111111-0000-4000-8000-000000000003'),
        ('c2222222-0000-4000-8000-000000000002','e1111111-0000-4000-8000-000000000001'),
        ('c1111111-0000-4000-8000-000000000001','e1111111-0000-4000-8000-000000000002'))) <> 4
    then raise exception 'Required clinic-specialization offerings are missing or inactive'; end if;

  -- All IDs and natural keys must be unused; fail rather than adopting pre-existing rows.
  if exists (select 1 from public.doctor_specializations where id in (
      'd1111111-0000-4000-8000-000000000001','d1111111-0000-4000-8000-000000000002','d2222222-0000-4000-8000-000000000001'))
    then raise exception 'A deterministic doctor_specializations ID is already occupied'; end if;
  if exists (select 1 from public.doctor_specializations where (doctor_id, specialization_id) in
      ((v_sharma,v_genmed),(v_sharma,v_cardio),(v_patel,v_peds)))
    then raise exception 'A target doctor_specializations natural key already exists'; end if;

  if exists (select 1 from public.doctor_clinics where id in (v_aff_sharma_metro,v_aff_sharma_sunrise,v_aff_patel_metro)
      or (doctor_id,clinic_id) in ((v_sharma,v_metro),(v_sharma,v_sunrise),(v_patel,v_metro)))
    then raise exception 'A target affiliation ID or natural key is already occupied'; end if;

  if exists (select 1 from public.doctor_clinic_services where id in (
      'f1111111-0000-4000-8000-000000000001','f1111111-0000-4000-8000-000000000002',
      'f1111111-0000-4000-8000-000000000003','f2222222-0000-4000-8000-000000000001'))
    or exists (select 1 from public.doctor_clinic_services where
      (doctor_clinic_id,specialization_id) in (
        (v_aff_sharma_metro,v_genmed),(v_aff_sharma_metro,v_cardio),
        (v_aff_sharma_sunrise,v_genmed),(v_aff_patel_metro,v_peds)))
    then raise exception 'A target service ID or natural key is already occupied'; end if;

  if exists (select 1 from public.doctor_schedules where id in (
      'b1111111-0000-4000-8000-000000000001','b1111111-0000-4000-8000-000000000002',
      'b1111111-0000-4000-8000-000000000003','b1111111-0000-4000-8000-000000000004',
      'b1111111-0000-4000-8000-000000000005',
      'b2222222-0000-4000-8000-000000000001','b2222222-0000-4000-8000-000000000002',
      'b2222222-0000-4000-8000-000000000003','b2222222-0000-4000-8000-000000000004',
      'b2222222-0000-4000-8000-000000000005'))
    then raise exception 'A deterministic target schedule ID is already occupied'; end if;

  -- Planned schedule table: exactly ten weekly sessions. Sharma's clinic days
  -- are disjoint, and Patel's hours do not overlap Sharma's Metro hours.
  create temporary table phase2_schedule_plan (
    schedule_id uuid primary key, doctor_id uuid not null, affiliation_id uuid not null,
    weekday smallint not null, starts_at time not null, ends_at time not null,
    effective_from date not null, effective_to date
  ) on commit drop;

  insert into phase2_schedule_plan values
    ('b1111111-0000-4000-8000-000000000001',v_sharma,v_aff_sharma_metro,1,'09:00','13:00','2025-01-01',null),
    ('b1111111-0000-4000-8000-000000000002',v_sharma,v_aff_sharma_metro,3,'09:00','13:00','2025-01-01',null),
    ('b1111111-0000-4000-8000-000000000003',v_sharma,v_aff_sharma_metro,5,'09:00','13:00','2025-01-01',null),
    ('b1111111-0000-4000-8000-000000000004',v_sharma,v_aff_sharma_sunrise,2,'10:00','16:00','2025-01-01',null),
    ('b1111111-0000-4000-8000-000000000005',v_sharma,v_aff_sharma_sunrise,4,'10:00','16:00','2025-01-01',null),
    ('b2222222-0000-4000-8000-000000000001',v_patel,v_aff_patel_metro,1,'14:00','18:00','2025-01-01',null),
    ('b2222222-0000-4000-8000-000000000002',v_patel,v_aff_patel_metro,2,'14:00','18:00','2025-01-01',null),
    ('b2222222-0000-4000-8000-000000000003',v_patel,v_aff_patel_metro,3,'14:00','18:00','2025-01-01',null),
    ('b2222222-0000-4000-8000-000000000004',v_patel,v_aff_patel_metro,4,'14:00','18:00','2025-01-01',null),
    ('b2222222-0000-4000-8000-000000000005',v_patel,v_aff_patel_metro,5,'14:00','18:00','2025-01-01',null);

  if (select count(*) from phase2_schedule_plan) <> 10 then raise exception 'Internal plan must contain exactly 10 schedules'; end if;

  -- Reject collisions with existing schedules across every affiliation for a doctor.
  if exists (
    select 1 from phase2_schedule_plan p
    join public.doctor_clinics dc on dc.doctor_id=p.doctor_id
    join public.doctor_schedules s on s.doctor_clinic_id=dc.id
    where s.is_active and s.weekday=p.weekday
      and s.starts_at_local < p.ends_at and s.ends_at_local > p.starts_at
      and s.effective_from <= coalesce(p.effective_to,'infinity'::date)
      and coalesce(s.effective_to,'infinity'::date) >= p.effective_from
  ) then raise exception 'A planned schedule overlaps an existing active schedule for the same doctor'; end if;

  -- Reject collisions within this proposed batch, including across affiliations.
  if exists (
    select 1 from phase2_schedule_plan a
    join phase2_schedule_plan b on a.schedule_id < b.schedule_id
      and a.doctor_id=b.doctor_id and a.weekday=b.weekday
      and a.starts_at < b.ends_at and a.ends_at > b.starts_at
      and a.effective_from <= coalesce(b.effective_to,'infinity'::date)
      and b.effective_from <= coalesce(a.effective_to,'infinity'::date)
  ) then raise exception 'Proposed schedules overlap for the same doctor'; end if;

  -- Exact INSERT-only payload. Four services deliberately have NULL fees.
  insert into public.doctor_specializations(id,doctor_id,specialization_id) values
    ('d1111111-0000-4000-8000-000000000001',v_sharma,v_genmed),
    ('d1111111-0000-4000-8000-000000000002',v_sharma,v_cardio),
    ('d2222222-0000-4000-8000-000000000001',v_patel,v_peds);

  insert into public.doctor_clinics(
    id,doctor_id,clinic_id,verification_status,is_active,
    default_duration_minutes,default_slot_interval_minutes,
    default_buffer_before_minutes,default_buffer_after_minutes
  ) values
    (v_aff_sharma_metro,v_sharma,v_metro,'approved',true,30,30,0,0),
    (v_aff_sharma_sunrise,v_sharma,v_sunrise,'approved',true,45,45,10,10),
    (v_aff_patel_metro,v_patel,v_metro,'approved',true,30,30,5,5);

  insert into public.doctor_clinic_services(
    id,doctor_clinic_id,specialization_id,display_name,description,consultation_fee,
    duration_minutes,slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,is_active
  ) values
    ('f1111111-0000-4000-8000-000000000001',v_aff_sharma_metro,v_genmed,'General Physician Consultation','Synthetic demonstration service',null,30,30,0,0,true),
    ('f1111111-0000-4000-8000-000000000002',v_aff_sharma_metro,v_cardio,'Comprehensive Cardiac Evaluation','Synthetic demonstration service',null,60,60,10,10,true),
    ('f1111111-0000-4000-8000-000000000003',v_aff_sharma_sunrise,v_genmed,'Specialty Medical Review','Synthetic demonstration service',null,30,30,0,0,true),
    ('f2222222-0000-4000-8000-000000000001',v_aff_patel_metro,v_peds,'Pediatric Consultation and Wellness','Synthetic demonstration service',null,30,30,0,0,true);

  insert into public.doctor_schedules(
    id,doctor_clinic_id,weekday,starts_at_local,ends_at_local,effective_from,effective_to,is_active
  )
  select p.schedule_id,p.affiliation_id,p.weekday,p.starts_at,p.ends_at,p.effective_from,p.effective_to,true
  from phase2_schedule_plan p order by p.schedule_id;

  -- Postconditions are asserted before COMMIT; any mismatch rolls back everything.
  if (select count(*) from public.doctor_specializations where
      (doctor_id,specialization_id) in ((v_sharma,v_genmed),(v_sharma,v_cardio),(v_patel,v_peds))) <> 3
    then raise exception 'Postcondition failed: doctor specializations'; end if;
  if (select count(*) from public.doctor_clinics where id in
      (v_aff_sharma_metro,v_aff_sharma_sunrise,v_aff_patel_metro)) <> 3
    then raise exception 'Postcondition failed: affiliations'; end if;
  if (select count(*) from public.doctor_clinic_services where id in (
      'f1111111-0000-4000-8000-000000000001','f1111111-0000-4000-8000-000000000002',
      'f1111111-0000-4000-8000-000000000003','f2222222-0000-4000-8000-000000000001')
      and consultation_fee is null) <> 4
    then raise exception 'Postcondition failed: four NULL-fee services'; end if;
  if (select count(*) from public.doctor_schedules where id in (
      'b1111111-0000-4000-8000-000000000001','b1111111-0000-4000-8000-000000000002',
      'b1111111-0000-4000-8000-000000000003','b1111111-0000-4000-8000-000000000004',
      'b1111111-0000-4000-8000-000000000005',
      'b2222222-0000-4000-8000-000000000001','b2222222-0000-4000-8000-000000000002',
      'b2222222-0000-4000-8000-000000000003','b2222222-0000-4000-8000-000000000004',
      'b2222222-0000-4000-8000-000000000005') and is_active) <> 10
    then raise exception 'Postcondition failed: ten active schedules'; end if;
end;
$phase2$;

commit;
