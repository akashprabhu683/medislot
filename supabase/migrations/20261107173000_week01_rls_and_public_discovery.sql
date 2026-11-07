-- MEDISLOT Week 01 least-privilege RLS and public discovery boundary.
-- Direct lifecycle writes remain unavailable; trusted command functions are added
-- in a later migration after their transaction and actor checks are implemented.

begin;

-- Security-definer helpers avoid recursive RLS policy evaluation. Every object is
-- schema-qualified and the search_path is empty.
create or replace function public.current_user_has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.profile_id = auth.uid()
      and r.name = p_role
  );
$$;

create or replace function public.current_patient_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.patients p where p.profile_id = auth.uid() and p.is_active limit 1;
$$;

create or replace function public.current_doctor_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.id from public.doctors d where d.profile_id = auth.uid() and d.is_active limit 1;
$$;

create or replace function public.is_clinic_admin_for(p_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_has_role('clinic_admin')
    and exists (
      select 1 from public.clinic_admins ca
      where ca.profile_id = auth.uid()
        and ca.clinic_id = p_clinic_id
        and ca.is_active
    );
$$;

create or replace function public.is_doctor_for_clinic(p_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_has_role('doctor')
    and exists (
      select 1
      from public.doctor_clinics dc
      where dc.doctor_id = public.current_doctor_id()
        and dc.clinic_id = p_clinic_id
        and dc.is_active
    );
$$;

create or replace function public.can_access_appointment(p_appointment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.appointments a
    join public.patients p on p.id = a.patient_id
    join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where a.id = p_appointment_id
      and (
        p.profile_id = auth.uid()
        or (
          public.current_user_has_role('doctor')
          and dc.doctor_id = public.current_doctor_id()
        )
        or public.is_clinic_admin_for(dc.clinic_id)
      )
  );
$$;

create or replace function public.can_access_patient(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.patients p
    where p.id = p_patient_id
      and p.profile_id = auth.uid()
  )
  or exists (
    select 1
    from public.appointments a
    join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
    join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
    where a.patient_id = p_patient_id
      and (
        public.is_clinic_admin_for(dc.clinic_id)
        or (
          public.current_user_has_role('doctor')
          and dc.doctor_id = public.current_doctor_id()
        )
      )
  );
$$;

-- Revoke default function execution and grant only the helper functions needed
-- by authenticated RLS policy evaluation.
revoke all on function public.current_user_has_role(text) from public, anon, authenticated;
revoke all on function public.current_patient_id() from public, anon, authenticated;
revoke all on function public.current_doctor_id() from public, anon, authenticated;
revoke all on function public.is_clinic_admin_for(uuid) from public, anon, authenticated;
revoke all on function public.is_doctor_for_clinic(uuid) from public, anon, authenticated;
revoke all on function public.can_access_appointment(uuid) from public, anon, authenticated;
revoke all on function public.can_access_patient(uuid) from public, anon, authenticated;

grant execute on function public.current_user_has_role(text) to authenticated;
grant execute on function public.current_patient_id() to authenticated;
grant execute on function public.current_doctor_id() to authenticated;
grant execute on function public.is_clinic_admin_for(uuid) to authenticated;
grant execute on function public.is_doctor_for_clinic(uuid) to authenticated;
grant execute on function public.can_access_appointment(uuid) to authenticated;
grant execute on function public.can_access_patient(uuid) to authenticated;

-- Identity and role visibility
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy roles_select_assigned on public.roles
  for select to authenticated using (
    exists (
      select 1 from public.user_roles ur
      where ur.role_id = roles.id and ur.profile_id = auth.uid()
    )
  );
create policy user_roles_select_own on public.user_roles
  for select to authenticated using (profile_id = auth.uid());

create policy patients_select_authorized on public.patients
  for select to authenticated using (public.can_access_patient(id));

create policy doctors_select_authorized on public.doctors
  for select to authenticated using (
    profile_id = auth.uid()
    or exists (
      select 1 from public.doctor_clinics dc
      where dc.doctor_id = doctors.id
        and public.is_clinic_admin_for(dc.clinic_id)
    )
  );

-- Clinic and catalogue visibility
create policy clinics_select_assigned on public.clinics
  for select to authenticated using (
    public.is_clinic_admin_for(id) or public.is_doctor_for_clinic(id)
  );

create policy clinic_admins_select_own on public.clinic_admins
  for select to authenticated using (profile_id = auth.uid());

create policy specializations_select_active on public.specializations
  for select to authenticated using (is_active);

create policy clinic_specializations_select_active on public.clinic_specializations
  for select to authenticated using (
    is_active and exists (
      select 1 from public.clinics c where c.id = clinic_id and c.is_active
    )
  );

create policy doctor_specializations_select_authorized on public.doctor_specializations
  for select to authenticated using (
    doctor_id = public.current_doctor_id()
    or exists (
      select 1 from public.doctor_clinics dc
      where dc.doctor_id = doctor_specializations.doctor_id
        and public.is_clinic_admin_for(dc.clinic_id)
    )
    or exists (
      select 1 from public.doctor_clinics dc
      where dc.doctor_id = doctor_specializations.doctor_id
        and dc.is_active and dc.verification_status = 'approved'
    )
  );

create policy doctor_clinics_select_authorized on public.doctor_clinics
  for select to authenticated using (
    doctor_id = public.current_doctor_id()
    or public.is_clinic_admin_for(clinic_id)
  );

create policy doctor_clinic_services_select_authorized on public.doctor_clinic_services
  for select to authenticated using (
    exists (
      select 1 from public.doctor_clinics dc
      where dc.id = doctor_clinic_services.doctor_clinic_id
        and (
          dc.doctor_id = public.current_doctor_id()
          or public.is_clinic_admin_for(dc.clinic_id)
        )
    )
  );

-- Clinic schedule administration: raw schedules are not public availability APIs.
create policy clinic_operating_sessions_select_staff on public.clinic_operating_sessions
  for select to authenticated using (
    public.is_clinic_admin_for(clinic_id) or public.is_doctor_for_clinic(clinic_id)
  );

create policy clinic_operating_exceptions_select_staff on public.clinic_operating_exceptions
  for select to authenticated using (
    public.is_clinic_admin_for(clinic_id) or public.is_doctor_for_clinic(clinic_id)
  );

create policy clinic_operating_exception_sessions_select_staff on public.clinic_operating_exception_sessions
  for select to authenticated using (
    exists (
      select 1 from public.clinic_operating_exceptions e
      where e.id = exception_id
        and (public.is_clinic_admin_for(e.clinic_id) or public.is_doctor_for_clinic(e.clinic_id))
    )
  );

create policy doctor_schedules_select_staff on public.doctor_schedules
  for select to authenticated using (
    exists (
      select 1 from public.doctor_clinics dc
      where dc.id = doctor_clinic_id
        and (dc.doctor_id = public.current_doctor_id() or public.is_clinic_admin_for(dc.clinic_id))
    )
  );

create policy doctor_schedule_breaks_select_staff on public.doctor_schedule_breaks
  for select to authenticated using (
    exists (
      select 1
      from public.doctor_schedules ds
      join public.doctor_clinics dc on dc.id = ds.doctor_clinic_id
      where ds.id = doctor_schedule_id
        and (dc.doctor_id = public.current_doctor_id() or public.is_clinic_admin_for(dc.clinic_id))
    )
  );

create policy doctor_schedule_exceptions_select_staff on public.doctor_schedule_exceptions
  for select to authenticated using (
    exists (
      select 1 from public.doctor_clinics dc
      where dc.id = doctor_clinic_id
        and (dc.doctor_id = public.current_doctor_id() or public.is_clinic_admin_for(dc.clinic_id))
    )
  );

create policy doctor_schedule_exception_sessions_select_staff on public.doctor_schedule_exception_sessions
  for select to authenticated using (
    exists (
      select 1
      from public.doctor_schedule_exceptions e
      join public.doctor_clinics dc on dc.id = e.doctor_clinic_id
      where e.id = exception_id
        and (dc.doctor_id = public.current_doctor_id() or public.is_clinic_admin_for(dc.clinic_id))
    )
  );

create policy doctor_schedule_exception_breaks_select_staff on public.doctor_schedule_exception_breaks
  for select to authenticated using (
    exists (
      select 1
      from public.doctor_schedule_exception_sessions es
      join public.doctor_schedule_exceptions e on e.id = es.exception_id
      join public.doctor_clinics dc on dc.id = e.doctor_clinic_id
      where es.id = exception_session_id
        and (dc.doctor_id = public.current_doctor_id() or public.is_clinic_admin_for(dc.clinic_id))
    )
  );

create policy doctor_unavailability_select_staff on public.doctor_unavailability
  for select to authenticated using (
    doctor_id = public.current_doctor_id()
    or (doctor_clinic_id is not null and exists (
      select 1 from public.doctor_clinics dc
      where dc.id = doctor_clinic_id and public.is_clinic_admin_for(dc.clinic_id)
    ))
  );

create policy clinic_booking_policies_select_admin on public.clinic_booking_policies
  for select to authenticated using (public.is_clinic_admin_for(clinic_id));

-- Appointment data is visible only to its patient, assigned doctor or clinic admin.
create policy appointments_select_authorized on public.appointments
  for select to authenticated using (public.can_access_appointment(id));

create policy appointment_history_select_authorized on public.appointment_history
  for select to authenticated using (public.can_access_appointment(appointment_id));

create policy appointment_cancellations_select_authorized on public.appointment_cancellations
  for select to authenticated using (public.can_access_appointment(appointment_id));

create policy slot_reservations_select_patient on public.slot_reservations
  for select to authenticated using (
    exists (
      select 1 from public.appointments a
      join public.patients p on p.id = a.patient_id
      where a.id = appointment_id and p.profile_id = auth.uid()
    )
  );

create policy audit_logs_select_clinic_admin on public.audit_logs
  for select to authenticated using (
    clinic_id is not null and public.is_clinic_admin_for(clinic_id)
  );

-- Safe public discovery views. Views intentionally expose selected public fields
-- only; they do not expose profiles, patient data, raw schedules or booking rows.
create or replace view public.public_clinics
with (security_barrier = true)
as
select
  c.id, c.name, c.description, c.address_line1, c.address_line2,
  c.locality, c.city, c.state, c.postal_code, c.country_code,
  c.contact_phone, c.contact_email, c.timezone
from public.clinics c
where c.is_active;

create or replace view public.public_specializations
with (security_barrier = true)
as
select s.id, s.name, s.description
from public.specializations s
where s.is_active;

create or replace view public.public_clinic_specializations
with (security_barrier = true)
as
select cs.id, cs.clinic_id, cs.specialization_id
from public.clinic_specializations cs
join public.clinics c on c.id = cs.clinic_id
join public.specializations s on s.id = cs.specialization_id
where cs.is_active and c.is_active and s.is_active;

create or replace view public.public_doctor_clinics
with (security_barrier = true)
as
select
  dc.id as doctor_clinic_id, dc.doctor_id, dc.clinic_id,
  p.full_name, d.professional_title, d.bio
from public.doctor_clinics dc
join public.doctors d on d.id = dc.doctor_id
join public.profiles p on p.id = d.profile_id
join public.clinics c on c.id = dc.clinic_id
where dc.is_active and dc.verification_status = 'approved'
  and d.is_active and p.is_active and c.is_active;

create or replace view public.public_doctor_services
with (security_barrier = true)
as
select
  s.id, s.doctor_clinic_id, dc.doctor_id, dc.clinic_id,
  s.specialization_id, s.display_name, s.description,
  s.consultation_fee, s.duration_minutes, s.slot_interval_minutes,
  s.buffer_before_minutes, s.buffer_after_minutes
from public.doctor_clinic_services s
join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
join public.doctors d on d.id = dc.doctor_id
join public.clinics c on c.id = dc.clinic_id
where s.is_active and dc.is_active and dc.verification_status = 'approved'
  and d.is_active and c.is_active;

-- Browser roles get SELECT only on tables with an explicit RLS policy.
grant select on
  public.profiles, public.roles, public.user_roles, public.patients,
  public.doctors, public.clinics, public.clinic_admins,
  public.specializations, public.clinic_specializations,
  public.doctor_specializations, public.doctor_clinics,
  public.doctor_clinic_services, public.clinic_operating_sessions,
  public.clinic_operating_exceptions, public.clinic_operating_exception_sessions,
  public.doctor_schedules, public.doctor_schedule_breaks,
  public.doctor_schedule_exceptions, public.doctor_schedule_exception_sessions,
  public.doctor_schedule_exception_breaks, public.doctor_unavailability,
  public.clinic_booking_policies, public.appointments,
  public.appointment_history, public.appointment_cancellations,
  public.slot_reservations, public.audit_logs
to authenticated;

grant update (full_name, phone_e164, avatar_path) on public.profiles to authenticated;

grant select on
  public.public_clinics, public.public_specializations,
  public.public_clinic_specializations, public.public_doctor_clinics,
  public.public_doctor_services
to anon, authenticated;

-- Ensure no direct browser writes are granted by this migration.
revoke insert, update, delete, truncate, references, trigger
  on all tables in schema public from anon, authenticated;
-- Reapply the one narrowly permitted profile update grant after the blanket revoke.
grant update (full_name, phone_e164, avatar_path) on public.profiles to authenticated;

commit;
