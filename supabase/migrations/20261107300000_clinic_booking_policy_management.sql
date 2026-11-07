-- Clinic administrators can update the booking policy for future appointments.
-- Existing appointments retain their confirmation mode and policy version snapshots.

begin;

create or replace function public.update_clinic_booking_policy(
  p_clinic_id uuid,
  p_confirmation_mode text,
  p_patient_cancellation_cutoff_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.clinic_booking_policies%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_confirmation_mode not in ('instant', 'doctor_approval')
     or p_patient_cancellation_cutoff_minutes is null
     or p_patient_cancellation_cutoff_minutes not between 0 and 10080 then
    raise exception 'Invalid clinic booking policy values'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.clinics c
    join public.clinic_admins ca on ca.clinic_id = c.id
    where c.id = p_clinic_id
      and c.is_active
      and ca.profile_id = auth.uid()
      and ca.is_active
  ) then
    raise exception 'Active clinic administrator membership required'
      using errcode = '42501';
  end if;

  insert into public.clinic_booking_policies (
    clinic_id, confirmation_mode, patient_cancellation_cutoff_minutes,
    pending_hold_minutes, policy_version, updated_by_profile_id
  ) values (
    p_clinic_id, p_confirmation_mode, p_patient_cancellation_cutoff_minutes,
    30, 1, auth.uid()
  )
  on conflict (clinic_id) do update
    set confirmation_mode = excluded.confirmation_mode,
        patient_cancellation_cutoff_minutes = excluded.patient_cancellation_cutoff_minutes,
        policy_version = public.clinic_booking_policies.policy_version + 1,
        updated_by_profile_id = auth.uid()
  returning * into v_policy;

  insert into public.audit_logs (
    actor_profile_id, clinic_id, action, entity_type, entity_id,
    outcome, metadata
  ) values (
    auth.uid(), p_clinic_id, 'clinic_booking_policy.updated',
    'clinic_booking_policy', v_policy.id, 'success',
    jsonb_build_object(
      'confirmation_mode', v_policy.confirmation_mode,
      'patient_cancellation_cutoff_minutes', v_policy.patient_cancellation_cutoff_minutes,
      'policy_version', v_policy.policy_version
    )
  );

  return jsonb_build_object(
    'clinic_id', v_policy.clinic_id,
    'confirmation_mode', v_policy.confirmation_mode,
    'patient_cancellation_cutoff_minutes', v_policy.patient_cancellation_cutoff_minutes,
    'pending_hold_minutes', v_policy.pending_hold_minutes,
    'policy_version', v_policy.policy_version,
    'updated_at', v_policy.updated_at
  );
end;
$$;

revoke all on function public.update_clinic_booking_policy(uuid, text, integer) from public;
grant execute on function public.update_clinic_booking_policy(uuid, text, integer) to authenticated;

comment on function public.update_clinic_booking_policy(uuid, text, integer)
  is 'Clinic-admin-only booking policy update. Changes apply to new bookings; existing appointment snapshots remain unchanged.';

commit;
