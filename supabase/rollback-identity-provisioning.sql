-- MEDISLOT Phase 2 identity rollback.
-- DEFAULT MODE IS PREVIEW ONLY. Set v_execute=true only after explicit approval.
-- This script never deletes or modifies auth.users and never deletes profiles.
-- It deactivates only the five exact synthetic identities and removes their five
-- role links after validating the complete expected identity/role/entity mapping.

begin;
do $rollback$
declare
  v_execute boolean := false; -- Change only after reviewing preview and approval.
  v_doctor_role uuid;
  v_patient_role uuid;
  v_admin_role uuid;
  v_count integer;
begin
  select (array_agg(id order by id))[1],count(*) into v_doctor_role,v_count
    from public.roles where name='doctor';
  if v_count<>1 then raise exception 'Expected exactly one doctor role'; end if;
  select (array_agg(id order by id))[1],count(*) into v_patient_role,v_count
    from public.roles where name='patient';
  if v_count<>1 then raise exception 'Expected exactly one patient role'; end if;
  select (array_agg(id order by id))[1],count(*) into v_admin_role,v_count
    from public.roles where name='clinic_admin';
  if v_count<>1 then raise exception 'Expected exactly one clinic_admin role'; end if;

  if (select count(*) from public.profiles where email in (
    'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
    'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
    'patient.demo@example.medislot.test'))<>5
    then raise exception 'Rollback halted: expected five exact demo profiles'; end if;

  if (select count(*) from public.profiles p
      join auth.users u on u.id=p.id and lower(trim(u.email))=p.email
      where p.email in (
        'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
        'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
        'patient.demo@example.medislot.test') and u.email_confirmed_at is not null)<>5
    then raise exception 'Rollback halted: profile-to-confirmed-Auth identity mapping mismatch'; end if;

  if exists (
    select 1 from public.profiles p
    where p.email in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test')
      and not exists (select 1 from public.user_roles ur0 where ur0.profile_id=p.id)
  ) then raise exception 'Rollback halted: a demo profile has no role link'; end if;

  if exists (
    select 1 from public.profiles p
    join public.user_roles ur on ur.profile_id=p.id
    where p.email in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test')
    group by p.id,p.email
    having count(*)<>1 or bool_or(ur.role_id is distinct from
      case
        when p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test') then v_doctor_role
        when p.email='patient.demo@example.medislot.test' then v_patient_role
        else v_admin_role
      end)
  ) then raise exception 'Rollback halted: demo profile role mapping differs from the expected one-role mapping'; end if;

  if (select count(*) from public.doctors d join public.profiles p on p.id=d.profile_id
      where p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test'))<>2
    then raise exception 'Rollback halted: doctor entity ownership mismatch'; end if;
  if (select count(*) from public.patients p where p.email='patient.demo@example.medislot.test')<>1
    then raise exception 'Rollback halted: patient entity ownership mismatch'; end if;
  if (select count(*) from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
      where p.email in ('admin.metro@example.medislot.test','admin.sunrise@example.medislot.test'))<>2
    then raise exception 'Rollback halted: unexpected clinic-admin memberships exist for target profiles'; end if;
  if (select count(*) from public.clinic_admins ca join public.profiles p on p.id=ca.profile_id
      where (p.email,ca.clinic_id) in (
        ('admin.metro@example.medislot.test','c1111111-0000-4000-8000-000000000001'::uuid),
        ('admin.sunrise@example.medislot.test','c2222222-0000-4000-8000-000000000002'::uuid))
        and ca.is_active)<>2
    then raise exception 'Rollback halted: clinic-admin membership ownership mismatch'; end if;

  if v_execute and exists (select 1 from public.doctor_clinics dc
      join public.doctors d on d.id=dc.doctor_id
      join public.profiles p on p.id=d.profile_id
      where p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test')
        and dc.is_active)
    then raise exception 'Rollback halted: active doctor affiliations remain; execute catalog rollback first'; end if;
  if not v_execute then
    raise notice 'Preview only: before enabling identity rollback, execute the catalog rollback and verify all three affiliations are inactive.';
  end if;

  raise notice 'PREVIEW ONLY: would deactivate 2 doctors, 1 patient, 2 clinic-admin memberships, and 5 profiles; delete 5 user_roles links.';
  raise notice 'Auth accounts are preserved. No appointments, clinics, schedules, or unrelated records are touched.';
  if not v_execute then
    raise notice 'v_execute=false: preview complete; transaction makes no data changes.';
    return;
  end if;

  update public.doctors d set is_active=false
    from public.profiles p where p.id=d.profile_id
      and p.email in ('dr.sharma@example.medislot.test','dr.patel@example.medislot.test');
  get diagnostics v_count=row_count;
  if v_count<>2 then raise exception 'Expected to deactivate 2 doctors; affected %',v_count; end if;

  update public.patients set is_active=false
    where email='patient.demo@example.medislot.test';
  get diagnostics v_count=row_count;
  if v_count<>1 then raise exception 'Expected to deactivate 1 patient; affected %',v_count; end if;

  update public.clinic_admins ca set is_active=false
    from public.profiles p where p.id=ca.profile_id
      and (p.email,ca.clinic_id) in (
        ('admin.metro@example.medislot.test','c1111111-0000-4000-8000-000000000001'::uuid),
        ('admin.sunrise@example.medislot.test','c2222222-0000-4000-8000-000000000002'::uuid))
      and ca.is_active;
  get diagnostics v_count=row_count;
  if v_count<>2 then raise exception 'Expected to deactivate 2 clinic-admin memberships; affected %',v_count; end if;

  update public.profiles set is_active=false
    where email in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test');
  get diagnostics v_count=row_count;
  if v_count<>5 then raise exception 'Expected to deactivate 5 profiles; affected %',v_count; end if;

  delete from public.user_roles ur using public.profiles p
    where p.id=ur.profile_id and p.email in (
      'dr.sharma@example.medislot.test','dr.patel@example.medislot.test',
      'admin.metro@example.medislot.test','admin.sunrise@example.medislot.test',
      'patient.demo@example.medislot.test');
  get diagnostics v_count=row_count;
  if v_count<>5 then raise exception 'Expected to delete 5 user_roles links; affected %',v_count; end if;
end;
$rollback$;
commit;
