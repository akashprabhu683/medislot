-- MEDISLOT Phase 2 identity provisioning.
-- MUTATING SQL: requires explicit user approval before execution.
-- Auth accounts must be created first by scripts/auth_create.js and confirmed by
-- the account owner. This SQL does not create, confirm, or modify Auth accounts.
-- Synthetic demo identities only; never use real patient/doctor information.

begin;

do $identity$
declare
  v_doctor_role uuid;
  v_patient_role uuid;
  v_admin_role uuid;
  v_count integer;
  v_unconfirmed integer;
  v_auth_ids uuid[];
begin
  -- Resolve role IDs strictly; missing or duplicate role names are fatal.
  select count(*), (array_agg(id order by id))[1] into v_count,v_doctor_role from public.roles where name='doctor';
  if v_count <> 1 then raise exception 'Expected exactly one doctor role, found %',v_count; end if;
  select count(*), (array_agg(id order by id))[1] into v_count,v_patient_role from public.roles where name='patient';
  if v_count <> 1 then raise exception 'Expected exactly one patient role, found %',v_count; end if;
  select count(*), (array_agg(id order by id))[1] into v_count,v_admin_role from public.roles where name='clinic_admin';
  if v_count <> 1 then raise exception 'Expected exactly one clinic_admin role, found %',v_count; end if;

  -- Exactly one Auth user for each normalized target email; every one must be confirmed.
  if exists (
    select lower(trim(email)) from auth.users
    where lower(trim(email)) in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test')
    group by lower(trim(email)) having count(*) <> 1
  ) then raise exception 'Duplicate normalized target Auth email detected'; end if;

  select count(*), count(*) filter(where email_confirmed_at is null),
         array_agg(id order by lower(trim(email)))
    into v_count,v_unconfirmed,v_auth_ids
  from auth.users
  where lower(trim(email)) in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test');

  if v_count <> 5 then raise exception 'Expected exactly five target Auth accounts, found %',v_count; end if;
  if v_unconfirmed <> 0 then raise exception '% target Auth account(s) are unconfirmed; confirm them through the owner-controlled flow first',v_unconfirmed; end if;

  if (select count(*) from public.clinics where id in (
    'c1111111-0000-4000-8000-000000000001','c2222222-0000-4000-8000-000000000002') and is_active) <> 2
    then raise exception 'Both target clinics must exist and be active'; end if;

  -- Do not adopt or overwrite any existing profile or domain entity.
  if exists (
    select 1 from public.profiles p
    where lower(trim(p.email)) in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test')
       or p.id = any(v_auth_ids)
  ) then raise exception 'At least one target profile already exists; refusing to modify it'; end if;

  if exists (select 1 from public.doctors d join public.profiles p on p.id=d.profile_id
    where lower(trim(p.email)) in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test'))
    then raise exception 'A target doctor entity already exists'; end if;
  if exists (select 1 from public.patients p where lower(trim(p.email))='patient.demo@example.medislot.test')
    then raise exception 'Target patient entity already exists'; end if;
  if exists (select 1 from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
    where lower(trim(p.email)) in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test'))
    then raise exception 'A target clinic-admin membership already exists'; end if;

  -- Insert exactly five profiles; UUIDs are resolved from Auth, never hardcoded.
  insert into public.profiles(id,full_name,email,phone_e164,is_active)
  select u.id, seed.full_name, seed.email, seed.phone, true
  from (values
    ('dr.sharma@example.medislot.test','Dr. Anita Sharma','+919845000001'),
    ('dr.patel@example.medislot.test','Dr. Rajesh Patel','+919845000002'),
    ('admin.metro@example.medislot.test','Admin Metro Health','+919845000003'),
    ('admin.sunrise@example.medislot.test','Admin Sunrise Specialty','+919845000004'),
    ('patient.demo@example.medislot.test','Demo Patient','+919845000005')
  ) as seed(email,full_name,phone)
  join auth.users u on lower(trim(u.email))=seed.email;

  -- Explicit role mapping: 2 doctors, 2 clinic admins, 1 patient.
  insert into public.user_roles(profile_id,role_id)
  select p.id, case
    when p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test') then v_doctor_role
    when p.email in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test') then v_admin_role
    when p.email='patient.demo@example.medislot.test' then v_patient_role
  end
  from public.profiles p
  where p.email in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test');

  insert into public.doctors(profile_id,professional_title,is_active)
  select id,'Consultant',true from public.profiles
  where email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test');

  insert into public.patients(profile_id,full_name,email,phone_e164,is_active)
  select id,full_name,email,phone_e164,true from public.profiles
  where email='patient.demo@example.medislot.test';

  insert into public.clinic_admins(profile_id,clinic_id,is_active)
  select p.id,c.clinic_id,true
  from public.profiles p
  join (values
    ('admin.metro@example.medislot.test','c1111111-0000-4000-8000-000000000001'::uuid),
    ('admin.sunrise@example.medislot.test','c2222222-0000-4000-8000-000000000002'::uuid)
  ) c(email,clinic_id) on c.email=p.email;

  -- Fail the transaction if any entity/role count or exact mapping is wrong.
  if (select count(*) from public.profiles where email in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test')) <> 5
    then raise exception 'Identity postcondition failed: profiles'; end if;
  if (select count(*) from public.user_roles ur join public.profiles p on p.id=ur.profile_id
    where p.email in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test')) <> 5
    then raise exception 'Identity postcondition failed: exact five role assignments'; end if;
  if (select count(*) from public.doctors d join public.profiles p on p.id=d.profile_id
    where p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test')) <> 2
    then raise exception 'Identity postcondition failed: doctors'; end if;
  if (select count(*) from public.patients p where p.email='patient.demo@example.medislot.test') <> 1
    then raise exception 'Identity postcondition failed: patient'; end if;
  if (select count(*) from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
    where p.email in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test') and ca.is_active) <> 2
    then raise exception 'Identity postcondition failed: clinic admins'; end if;
end;
$identity$;

commit;
