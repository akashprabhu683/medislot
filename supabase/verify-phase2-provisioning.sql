-- MEDISLOT Phase 2 hosted provisioning verification.
-- READ-ONLY: SELECTs and calls to the stable get_service_availability RPC only.
-- No INSERT, UPDATE, DELETE, DDL, Auth mutation, or hosted record mutation.

do $verify$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_monday date;
  v_wednesday date;
  v_sunday date;
  v_count integer;
  v_distinct integer;
  v_bad integer;
  v_role_doctor uuid;
  v_role_patient uuid;
  v_role_admin uuid;
begin
  v_monday := v_today + case when extract(isodow from v_today)::integer < 1
    then 1 else (8-extract(isodow from v_today)::integer) end;
  if v_monday <= v_today then v_monday := v_monday + 7; end if;
  v_wednesday := v_today + case when extract(isodow from v_today)::integer < 3
    then 3-extract(isodow from v_today)::integer
    else 10-extract(isodow from v_today)::integer end;
  v_sunday := v_today + case when extract(isodow from v_today)::integer < 7
    then 7-extract(isodow from v_today)::integer
    else 7 end;

  if (select count(*) from auth.users where lower(trim(email)) in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test'))<>5
    then raise exception 'FAIL: expected five Auth users'; end if;
  if (select count(distinct lower(trim(email))) from auth.users where lower(trim(email)) in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test') and email_confirmed_at is not null)<>5
    then raise exception 'FAIL: all five Auth users must be confirmed'; end if;

  select (array_agg(id order by id))[1],count(*) into v_role_doctor,v_count
    from public.roles where name='doctor';
  if v_count<>1 then raise exception 'FAIL: doctor role uniqueness'; end if;
  select (array_agg(id order by id))[1],count(*) into v_role_patient,v_count
    from public.roles where name='patient';
  if v_count<>1 then raise exception 'FAIL: patient role uniqueness'; end if;
  select (array_agg(id order by id))[1],count(*) into v_role_admin,v_count
    from public.roles where name='clinic_admin';
  if v_count<>1 then raise exception 'FAIL: clinic_admin role uniqueness'; end if;

  if (select count(*) from public.profiles where email in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test') and is_active)<>5
    then raise exception 'FAIL: expected five active profiles'; end if;
  if (select count(*) from public.user_roles ur join public.profiles p on p.id=ur.profile_id
    where (p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test') and ur.role_id=v_role_doctor)
       or (p.email='patient.demo@example.medislot.test' and ur.role_id=v_role_patient)
       or (p.email in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test') and ur.role_id=v_role_admin))<>5
    then raise exception 'FAIL: exact role assignments'; end if;
  if (select count(*) from public.user_roles ur join public.profiles p on p.id=ur.profile_id
    where p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test'))<>5
    then raise exception 'FAIL: unexpected extra/missing role links'; end if;

  if (select count(*) from public.doctors d join public.profiles p on p.id=d.profile_id
    where p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test') and d.is_active)<>2
    then raise exception 'FAIL: expected two active doctors'; end if;
  if (select count(*) from public.patients p where p.email='patient.demo@example.medislot.test' and p.is_active)<>1
    then raise exception 'FAIL: expected one active patient'; end if;
  if (select count(*) from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
    where (p.email,ca.clinic_id) in (
      ('admin.metro@example.medislot.test','c1111111-0000-4000-8000-000000000001'::uuid),
      ('admin.sunrise@example.medislot.test','c2222222-0000-4000-8000-000000000002'::uuid))
      and ca.is_active)<>2
    then raise exception 'FAIL: expected two correctly scoped active clinic admins'; end if;
  if (select count(*) from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
    where p.email in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test'))<>2
    then raise exception 'FAIL: unexpected extra clinic-admin memberships'; end if;

  if (select count(*) from public.specializations where is_active)<>4
    then raise exception 'FAIL: expected four active specializations'; end if;
  if (select count(*) from public.doctor_specializations where id in (
    'd1111111-0000-4000-8000-000000000001','d1111111-0000-4000-8000-000000000002',
    'd2222222-0000-4000-8000-000000000001'))<>3
    then raise exception 'FAIL: expected three doctor-specialization links'; end if;
  if (select count(*) from public.doctor_clinics where id in (
    'a1111111-0000-4000-8000-000000000001','a1111111-0000-4000-8000-000000000002',
    'a2222222-0000-4000-8000-000000000001') and is_active and verification_status='approved')<>3
    then raise exception 'FAIL: expected three approved active affiliations'; end if;
  if (select count(*) from public.doctor_clinic_services where id in (
    'f1111111-0000-4000-8000-000000000001','f1111111-0000-4000-8000-000000000002',
    'f1111111-0000-4000-8000-000000000003','f2222222-0000-4000-8000-000000000001')
    and is_active and consultation_fee is null)<>4
    then raise exception 'FAIL: expected four active services with NULL fees'; end if;
  if (select count(*) from public.doctor_schedules where id in (
    'b1111111-0000-4000-8000-000000000001','b1111111-0000-4000-8000-000000000002',
    'b1111111-0000-4000-8000-000000000003','b1111111-0000-4000-8000-000000000004',
    'b1111111-0000-4000-8000-000000000005',
    'b2222222-0000-4000-8000-000000000001','b2222222-0000-4000-8000-000000000002',
    'b2222222-0000-4000-8000-000000000003','b2222222-0000-4000-8000-000000000004',
    'b2222222-0000-4000-8000-000000000005') and is_active)<>10
    then raise exception 'FAIL: expected ten active schedules'; end if;
  if exists (
    select 1
    from public.doctor_schedules a
    join public.doctor_clinics da on da.id=a.doctor_clinic_id
    join public.doctors d on d.id=da.doctor_id
    join public.doctor_clinics db on db.doctor_id=d.id
    join public.doctor_schedules b on b.doctor_clinic_id=db.id
    where a.id in (
      'b1111111-0000-4000-8000-000000000001','b1111111-0000-4000-8000-000000000002',
      'b1111111-0000-4000-8000-000000000003','b1111111-0000-4000-8000-000000000004',
      'b1111111-0000-4000-8000-000000000005',
      'b2222222-0000-4000-8000-000000000001','b2222222-0000-4000-8000-000000000002',
      'b2222222-0000-4000-8000-000000000003','b2222222-0000-4000-8000-000000000004',
      'b2222222-0000-4000-8000-000000000005')
      and a.is_active and b.is_active and a.id<>b.id
      and a.weekday=b.weekday
      and a.starts_at_local<b.ends_at_local and a.ends_at_local>b.starts_at_local
      and a.effective_from<=coalesce(b.effective_to,'infinity'::date)
      and b.effective_from<=coalesce(a.effective_to,'infinity'::date)
  ) then raise exception 'FAIL: active schedule overlap exists across one or more doctor affiliations'; end if;

  if (select count(*) from public.clinic_operating_sessions
      where clinic_id in ('c1111111-0000-4000-8000-000000000001','c2222222-0000-4000-8000-000000000002')
      and is_active and starts_at_local='09:00' and ends_at_local='18:00'
      and weekday between 1 and 6)<>12
    then raise exception 'FAIL: expected twelve Mon-Sat clinic operating sessions (09:00-18:00)'; end if;

  -- Metro/Dr Sharma: next Monday has 09:00-13:00, 30-minute interval/duration => 8 slots.
  select count(*),count(distinct slot_start_at),
    count(*) filter(where slot_end_at-slot_start_at<>interval '30 minutes')
    into v_count,v_distinct,v_bad
  from public.get_service_availability(
    'f1111111-0000-4000-8000-000000000001',v_monday);
  if v_count<>8 or v_distinct<>8 or v_bad<>0
    then raise exception 'FAIL: Metro Sharma next Monday expected 8 unique 30-minute slots; got %, distinct %, bad duration %',v_count,v_distinct,v_bad; end if;

  -- Sharma's Sunrise schedule is Tuesday/Thursday only.
  select count(*) into v_count from public.get_service_availability(
    'f1111111-0000-4000-8000-000000000003',v_wednesday);
  if v_count<>0 then raise exception 'FAIL: Sharma Sunrise Wednesday should return zero slots, got %',v_count; end if;

  -- Patel has Monday-Friday schedules only.
  select count(*) into v_count from public.get_service_availability(
    'f2222222-0000-4000-8000-000000000001',v_sunday);
  if v_count<>0 then raise exception 'FAIL: Patel Metro Sunday should return zero slots, got %',v_count; end if;

  raise notice 'PASS: Auth 5 confirmed; profiles 5; roles 5; doctors 2; patient 1; clinic admins 2.';
  raise notice 'PASS: specializations 4; doctor-specialization links 3; affiliations 3; NULL-fee services 4; schedules 10; clinic sessions 12.';
  raise notice 'PASS: availability Monday % => 8 unique 30-minute slots; Sharma Sunrise Wednesday % => 0; Patel Sunday % => 0.',
    v_monday,v_wednesday,v_sunday;
end;
$verify$;
