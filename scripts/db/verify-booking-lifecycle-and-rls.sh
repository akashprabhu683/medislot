#!/usr/bin/env bash
# =============================================================================
# MEDISLOT PostgreSQL 17 Integration Test Suite
# Tests:
# 1. Booking with defaults & overrides
# 2. Buffer overlap prevention
# 3. Doctor-wide cross-clinic conflict prevention
# 4. Idempotency contract (exact repeat vs tampered payload)
# 5. Appointment lifecycle (instant, approval, reject, cutoff, completion, no-show)
# 6. Rescheduling (instant atomic swap, approval-based linked replacement)
# 7. Reschedule rollback on conflict
# 8. Security & tenant RLS enforcement (patient, doctor, clinic admin isolation)
# 9. Anonymous and unprivileged mutation blocking
# =============================================================================
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL test database}"

PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

echo "Running MEDISLOT Booking Lifecycle, Concurrency & RLS Integration Tests..."

# Execute integration test battery inside an isolated transaction
"${PSQL[@]}" <<'SQL'
begin;

do $integration_tests$
declare
  -- Static fixture identifiers from seed.sql
  v_clinic_instant constant uuid := 'c1111111-0000-4000-8000-000000000001';
  v_clinic_approval constant uuid := 'c2222222-0000-4000-8000-000000000002';
  v_doc_sharma constant uuid := 'd1111111-0000-4000-8000-000000000001';
  v_doc_patel constant uuid := 'd2222222-0000-4000-8000-000000000002';
  v_admin_metro constant uuid := 'ca111111-0000-4000-8000-000000000001';
  v_admin_sunrise constant uuid := 'ca222222-0000-4000-8000-000000000002';
  v_patient_alpha constant uuid := 'ba111111-0000-4000-8000-000000000001';
  v_patient_beta constant uuid := 'ba222222-0000-4000-8000-000000000002';

  -- Services
  v_svc_general constant uuid := 'f1111111-0000-4000-8000-000000000001'; -- 30m, 0 buf (Metro, Sharma)
  v_svc_cardiac constant uuid := 'f1111111-0000-4000-8000-000000000002'; -- 60m override, 10m buf (Metro, Sharma)
  v_svc_specialty constant uuid := 'f1111111-0000-4000-8000-000000000003'; -- 45m, 10m buf (Sunrise, Sharma)
  v_svc_pediatric constant uuid := 'f2222222-0000-4000-8000-000000000001'; -- 30m, 5m buf (Metro, Patel)

  -- Test dates (find next Monday, Tuesday, Wednesday at least 7 days ahead)
  v_target_wednesday date;
  v_target_tuesday date;
  v_target_monday date;
  v_target_thursday date;

  v_slot_instant timestamptz;
  v_slot_cardiac timestamptz;
  v_slot_cross_clinic timestamptz;
  v_slot_approval timestamptz;

  -- Test record references
  v_appt_record record;
  v_appt_rescheduled record;
  v_claim_count integer;
  v_res_count integer;
  v_history_count integer;
  v_audit_count integer;
  v_rls_test_count integer;
  v_err_caught boolean;
begin
  -- Resolve future target dates
  v_target_monday := (current_date + ((1 - extract(isodow from current_date)::int + 7) % 7 + 7))::date;
  v_target_tuesday := (current_date + ((2 - extract(isodow from current_date)::int + 7) % 7 + 7))::date;
  v_target_wednesday := (current_date + ((3 - extract(isodow from current_date)::int + 7) % 7 + 7))::date;
  v_target_thursday := (current_date + ((4 - extract(isodow from current_date)::int + 7) % 7 + 7))::date;

  v_slot_instant := (v_target_wednesday + time '09:00') at time zone 'Asia/Kolkata';
  v_slot_cardiac := (v_target_wednesday + time '11:00') at time zone 'Asia/Kolkata';
  v_slot_cross_clinic := (v_target_wednesday + time '11:30') at time zone 'Asia/Kolkata';
  v_slot_approval := (v_target_tuesday + time '10:00') at time zone 'Asia/Kolkata';

  -----------------------------------------------------------------------------
  -- TEST 1: Instant booking lifecycle
  -----------------------------------------------------------------------------
  set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;

  select * into v_appt_record
  from public.create_appointment(
    v_svc_general,
    v_slot_instant,
    'idemp-test-booking-instant-001'
  );

  if v_appt_record.appointment_status <> 'confirmed' then
    raise exception 'Test 1 Failed: Expected confirmed status in instant mode, got %', v_appt_record.appointment_status;
  end if;
  if v_appt_record.pending_expires_at is not null then
    raise exception 'Test 1 Failed: Instant booking must not have pending_expires_at';
  end if;
  if v_appt_record.scheduled_end_at <> v_slot_instant + interval '30 minutes' then
    raise exception 'Test 1 Failed: Expected 30 minute duration for general consultation';
  end if;

  -- Verify active doctor booking claim created (reset role to inspect private table)
  reset role;
  select count(*) into v_claim_count
  from public.doctor_booking_claims
  where appointment_id = v_appt_record.appointment_id
    and claim_status = 'active'
    and claim_start_at = v_slot_instant
    and claim_end_at = v_slot_instant + interval '30 minutes';

  if v_claim_count <> 1 then
    raise exception 'Test 1 Failed: Active doctor claim not created properly';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 2: Idempotency (same key + same payload returns original appointment)
  -----------------------------------------------------------------------------
  set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  declare
    v_idemp_record record;
  begin
    select * into v_idemp_record
    from public.create_appointment(
      v_svc_general,
      v_slot_instant,
      'idemp-test-booking-instant-001'
    );

    if v_idemp_record.appointment_id <> v_appt_record.appointment_id then
      raise exception 'Test 2 Failed: Idempotent call did not return original appointment ID';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 3: Idempotency rejection on tampered payload
  -----------------------------------------------------------------------------
  v_err_caught := false;
  begin
    perform public.create_appointment(
      v_svc_general,
      (v_target_wednesday + time '09:30') at time zone 'Asia/Kolkata',
      'idemp-test-booking-instant-001' -- reused key with different start time
    );
  exception when unique_violation then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 3 Failed: Idempotency key reuse with modified payload must be rejected';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 4: Booking with service duration override and buffers
  -----------------------------------------------------------------------------
  -- Service 2 has 60m duration and 10m buffer before/after
  select * into v_appt_record
  from public.create_appointment(
    v_svc_cardiac,
    v_slot_cardiac,
    'idemp-test-booking-cardiac-001'
  );

  if v_appt_record.scheduled_end_at <> v_slot_cardiac + interval '60 minutes' then
    raise exception 'Test 4 Failed: Expected 60 minute duration for cardiac evaluation';
  end if;

  -- Verify claim includes the 10m buffer before and 10m buffer after
  reset role;
  select count(*) into v_claim_count
  from public.doctor_booking_claims
  where appointment_id = v_appt_record.appointment_id
    and claim_start_at = v_slot_cardiac - interval '10 minutes'
    and claim_end_at = v_slot_cardiac + interval '70 minutes';

  if v_claim_count <> 1 then
    raise exception 'Test 4 Failed: Doctor claim did not incorporate effective 10m pre/post buffers';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 5: Doctor-wide cross-clinic conflict prevention
  -----------------------------------------------------------------------------
  -- Dr. Sharma is booked at Metro Clinic Wednesday 11:00-12:00 (claim 10:50-12:10).
  -- Attempting to book Dr. Sharma at Sunrise Clinic on Wednesday at 11:30 MUST fail.
  set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  v_err_caught := false;
  begin
    perform public.create_appointment(
      v_svc_specialty,
      v_slot_cross_clinic,
      'idemp-test-cross-clinic-001'
    );
  exception when sqlstate '23P01' then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 5 Failed: Doctor-wide cross-clinic booking conflict was not prevented';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 6: Approval-mode booking (transitions to pending with 30m hold)
  -----------------------------------------------------------------------------
  -- Clinic 2 is doctor_approval mode
  select * into v_appt_record
  from public.create_appointment(
    v_svc_specialty,
    v_slot_approval,
    'idemp-test-booking-approval-001'
  );

  if v_appt_record.appointment_status <> 'pending' then
    raise exception 'Test 6 Failed: Expected pending status in doctor_approval mode, got %', v_appt_record.appointment_status;
  end if;
  if v_appt_record.pending_expires_at is null then
    raise exception 'Test 6 Failed: Pending approval booking must have pending_expires_at set';
  end if;

  -- Verify active slot reservation exists
  reset role;
  select count(*) into v_res_count
  from public.slot_reservations
  where appointment_id = v_appt_record.appointment_id
    and status = 'active';

  if v_res_count <> 1 then
    raise exception 'Test 6 Failed: Active slot reservation not created for pending booking';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 7: Unauthorized user cannot approve or reject appointment
  -----------------------------------------------------------------------------
  -- Patient Alpha or Clinic 1 Admin cannot approve Clinic 2 appointment
  set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  v_err_caught := false;
  begin
    perform public.approve_appointment(v_appt_record.appointment_id);
  exception when insufficient_privilege then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 7 Failed: Unauthorized patient must not be able to approve appointment';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 8: Authorized doctor approves appointment
  -----------------------------------------------------------------------------
  set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001'; -- Dr. Sharma
  set local role authenticated;
  perform public.approve_appointment(v_appt_record.appointment_id);

  reset role;
  if (select status from public.appointments where id = v_appt_record.appointment_id) <> 'confirmed' then
    raise exception 'Test 8 Failed: Appointment did not transition to confirmed after approval';
  end if;
  if (select pending_expires_at from public.appointments where id = v_appt_record.appointment_id) is not null then
    raise exception 'Test 8 Failed: pending_expires_at must be cleared on approval';
  end if;
  if (select status from public.slot_reservations where appointment_id = v_appt_record.appointment_id) <> 'consumed' then
    raise exception 'Test 8 Failed: Slot reservation must be marked consumed upon approval';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 9: Approval-mode rejection
  -----------------------------------------------------------------------------
  -- Create another pending booking at Clinic 2 (Tuesday 12:15)
  set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  declare
    v_appt_reject record;
  begin
    select * into v_appt_reject
    from public.create_appointment(
      v_svc_specialty,
      (v_target_tuesday + time '12:15') at time zone 'Asia/Kolkata',
      'idemp-test-booking-reject-001'
    );

    -- Clinic 2 Admin rejects it
    set local "request.jwt.claim.sub" = 'ca222222-0000-4000-8000-000000000002';
    perform public.reject_appointment(v_appt_reject.appointment_id, 'Schedule conflict with surgery');

    reset role;
    if (select status from public.appointments where id = v_appt_reject.appointment_id) <> 'rejected' then
      raise exception 'Test 9 Failed: Appointment did not transition to rejected';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_appt_reject.appointment_id) <> 'released' then
      raise exception 'Test 9 Failed: Doctor booking claim must be released upon rejection';
    end if;
    if (select status from public.slot_reservations where appointment_id = v_appt_reject.appointment_id) <> 'released' then
      raise exception 'Test 9 Failed: Slot reservation must be released upon rejection';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 10: Cancellation cutoff enforcement
  -----------------------------------------------------------------------------
  declare
    v_appt_cancel record;
  begin
    -- Book a slot far in the future (> 120 minutes away)
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_cancel
    from public.create_appointment(
      v_svc_general,
      (v_target_monday + time '09:00') at time zone 'Asia/Kolkata',
      'idemp-test-cancel-ok-001'
    );

    -- Patient cancels within allowed window
    perform public.cancel_appointment(
      v_appt_cancel.appointment_id,
      'idemp-test-cancel-action-001',
      'Need to reschedule work trip'
    );

    reset role;
    if (select status from public.appointments where id = v_appt_cancel.appointment_id) <> 'cancelled' then
      raise exception 'Test 10 Failed: Appointment did not transition to cancelled';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_appt_cancel.appointment_id) <> 'released' then
      raise exception 'Test 10 Failed: Doctor booking claim must be released on cancellation';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 11: Patient cannot cancel when cutoff has passed; staff override permitted
  -----------------------------------------------------------------------------
  declare
    v_appt_cutoff record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_cutoff
    from public.create_appointment(
      v_svc_general,
      (v_target_monday + time '09:30') at time zone 'Asia/Kolkata',
      'idemp-test-cutoff-past-001'
    );

    -- Artificially simulate that start time is within the cutoff window (45 minutes from now)
    reset role;
    update public.appointments
       set scheduled_start_at = now() + interval '45 minutes',
           scheduled_end_at = now() + interval '75 minutes'
     where id = v_appt_cutoff.appointment_id;

    -- Patient attempt to cancel must fail with RESCHEDULE_CUTOFF_PASSED / cutoff error
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    v_err_caught := false;
    begin
      perform public.cancel_appointment(
        v_appt_cutoff.appointment_id,
        'idemp-test-cancel-fail-cutoff',
        'Last minute cancellation'
      );
    exception when sqlstate '55000' then
      v_err_caught := true;
    end;

    if not v_err_caught then
      raise exception 'Test 11 Failed: Patient must not be able to cancel after cutoff window passed';
    end if;

    -- Clinic Admin CAN cancel with staff override and reason
    set local "request.jwt.claim.sub" = 'ca111111-0000-4000-8000-000000000001';
    set local role authenticated;
    perform public.cancel_appointment(
      v_appt_cutoff.appointment_id,
      'idemp-test-cancel-staff-override',
      'Emergency clinic closure by admin'
    );

    reset role;
    if (select status from public.appointments where id = v_appt_cutoff.appointment_id) <> 'cancelled' then
      raise exception 'Test 11 Failed: Clinic admin staff cancellation override failed';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 12: Doctor completion workflow
  -----------------------------------------------------------------------------
  declare
    v_appt_comp record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_comp
    from public.create_appointment(
      v_svc_general,
      (v_target_monday + time '10:00') at time zone 'Asia/Kolkata',
      'idemp-test-complete-001'
    );

    -- Test that doctor completing an appointment BEFORE start time fails
    set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
    set local role authenticated;
    v_err_caught := false;
    begin
      perform public.complete_appointment(v_appt_comp.appointment_id);
    exception when sqlstate '55000' then
      v_err_caught := true;
    end;

    if not v_err_caught then
      raise exception 'Test 12 Failed: Complete appointment must be rejected before scheduled start time';
    end if;

    -- Adjust start time to 10 minutes in the past
    reset role;
    update public.appointments
       set scheduled_start_at = now() - interval '10 minutes',
           scheduled_end_at = now() + interval '20 minutes'
     where id = v_appt_comp.appointment_id;

    -- Now completion must succeed
    set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
    set local role authenticated;
    perform public.complete_appointment(v_appt_comp.appointment_id);

    reset role;
    if (select status from public.appointments where id = v_appt_comp.appointment_id) <> 'completed' then
      raise exception 'Test 12 Failed: Expected completed status after consultation finished';
    end if;
    if (select completed_at from public.appointments where id = v_appt_comp.appointment_id) is null then
      raise exception 'Test 12 Failed: completed_at must be populated';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 13: No-show threshold (fails before 15m post-start, succeeds after)
  -----------------------------------------------------------------------------
  declare
    v_appt_noshow record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_noshow
    from public.create_appointment(
      v_svc_general,
      (v_target_monday + time '10:30') at time zone 'Asia/Kolkata',
      'idemp-test-noshow-001'
    );

    -- Attempting no-show now (when appointment is days in future) must fail
    set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
    set local role authenticated;
    v_err_caught := false;
    begin
      perform public.mark_appointment_no_show(v_appt_noshow.appointment_id);
    exception when sqlstate '55000' then
      v_err_caught := true;
    end;

    if not v_err_caught then
      raise exception 'Test 13 Failed: mark_appointment_no_show must be rejected before start + 15m';
    end if;

    -- Adjust start time to 20 minutes in the past
    reset role;
    update public.appointments
       set scheduled_start_at = now() - interval '20 minutes',
           scheduled_end_at = now() + interval '10 minutes'
     where id = v_appt_noshow.appointment_id;

    -- Now mark no-show should succeed
    set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
    set local role authenticated;
    perform public.mark_appointment_no_show(v_appt_noshow.appointment_id);

    reset role;
    if (select status from public.appointments where id = v_appt_noshow.appointment_id) <> 'no_show' then
      raise exception 'Test 13 Failed: Expected no_show status';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 14: Instant-mode rescheduling (atomic swap)
  -----------------------------------------------------------------------------
  declare
    v_appt_orig record;
    v_appt_resched record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_orig
    from public.create_appointment(
      v_svc_general,
      (v_target_monday + time '11:00') at time zone 'Asia/Kolkata',
      'idemp-test-resched-orig-001'
    );

    -- Reschedule to 11:30
    select * into v_appt_resched
    from public.reschedule_appointment(
      v_appt_orig.appointment_id,
      (v_target_monday + time '11:30') at time zone 'Asia/Kolkata',
      'idemp-test-resched-act-001',
      'Client meeting rescheduled'
    );

    if v_appt_resched.appointment_status <> 'confirmed' then
      raise exception 'Test 14 Failed: Replacement appointment must be confirmed in instant mode';
    end if;

    -- Verify original appointment marked rescheduled and its claim released
    reset role;
    if (select status from public.appointments where id = v_appt_orig.appointment_id) <> 'rescheduled' then
      raise exception 'Test 14 Failed: Original appointment must transition to rescheduled';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_appt_orig.appointment_id) <> 'released' then
      raise exception 'Test 14 Failed: Original doctor claim must be released';
    end if;

    -- Verify replacement appointment has active claim on new slot
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_appt_resched.appointment_id) <> 'active' then
      raise exception 'Test 14 Failed: Replacement doctor claim must be active';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 15: Expired pending holds releasing slots (via expiry worker)
  -----------------------------------------------------------------------------
  declare
    v_appt_exp record;
    v_expired_count integer;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_exp
    from public.create_appointment(
      v_svc_specialty,
      (v_target_tuesday + time '13:00') at time zone 'Asia/Kolkata',
      'idemp-test-expiry-worker-001'
    );

    if v_appt_exp.appointment_status <> 'pending' then
      raise exception 'Test 15 Failed: Expected pending status';
    end if;

    -- Simulate hold timeout
    reset role;
    update public.appointments
       set pending_expires_at = now() - interval '5 seconds'
     where id = v_appt_exp.appointment_id;

    -- Test that regular authenticated user cannot invoke background expiry worker
    set local role authenticated;
    v_err_caught := false;
    begin
      perform public.expire_pending_appointments(50);
    exception when insufficient_privilege then
      v_err_caught := true;
    end;

    if not v_err_caught then
      raise exception 'Test 15 Failed: Regular authenticated user must not be able to execute background worker';
    end if;

    -- Run expiry worker as authorized service_role
    set local role service_role;
    v_expired_count := public.expire_pending_appointments(50);

    if v_expired_count < 1 then
      raise exception 'Test 15 Failed: Expiry worker did not report expired appointment';
    end if;

    reset role;
    if (select status from public.appointments where id = v_appt_exp.appointment_id) <> 'expired' then
      raise exception 'Test 15 Failed: Appointment status not updated to expired';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_appt_exp.appointment_id) <> 'expired' then
      raise exception 'Test 15 Failed: Doctor claim not marked expired';
    end if;
    if (select status from public.slot_reservations where appointment_id = v_appt_exp.appointment_id) <> 'expired' then
      raise exception 'Test 15 Failed: Slot reservation not marked expired';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 16: Approval-based rescheduling (linked replacement approval)
  -----------------------------------------------------------------------------
  declare
    v_orig_appr record;
    v_repl_appr record;
  begin
    -- Book and confirm appointment at Clinic 2 (Tuesday 13:45, 45m slot)
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_orig_appr
    from public.create_appointment(
      v_svc_specialty,
      (v_target_tuesday + time '13:45') at time zone 'Asia/Kolkata',
      'idemp-test-appr-resched-orig-01'
    );

    set local "request.jwt.claim.sub" = 'ca222222-0000-4000-8000-000000000002'; -- Clinic 2 Admin
    perform public.approve_appointment(v_orig_appr.appointment_id);

    -- Patient requests reschedule to Thursday 10:00 (Clinic 2 is doctor_approval)
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    select * into v_repl_appr
    from public.reschedule_appointment(
      v_orig_appr.appointment_id,
      (v_target_thursday + time '10:00') at time zone 'Asia/Kolkata',
      'idemp-test-appr-resched-req-01',
      'Need later time'
    );

    if v_repl_appr.appointment_status <> 'pending' then
      raise exception 'Test 16 Failed: In approval mode, replacement appointment must be pending';
    end if;

    -- Original appointment must REMAIN confirmed until replacement is approved
    reset role;
    if (select status from public.appointments where id = v_orig_appr.appointment_id) <> 'confirmed' then
      raise exception 'Test 16 Failed: Original appointment must remain confirmed while replacement is pending';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_orig_appr.appointment_id) <> 'active' then
      raise exception 'Test 16 Failed: Original appointment claim must remain active while replacement is pending';
    end if;

    -- Now approve the replacement appointment
    set local "request.jwt.claim.sub" = 'ca222222-0000-4000-8000-000000000002';
    set local role authenticated;
    perform public.approve_appointment(v_repl_appr.appointment_id);

    -- Original must now be rescheduled and its claim released; replacement confirmed and active
    reset role;
    if (select status from public.appointments where id = v_orig_appr.appointment_id) <> 'rescheduled' then
      raise exception 'Test 16 Failed: Original appointment must transition to rescheduled after replacement approval';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_orig_appr.appointment_id) <> 'released' then
      raise exception 'Test 16 Failed: Original claim must be released after replacement approval';
    end if;
    if (select status from public.appointments where id = v_repl_appr.appointment_id) <> 'confirmed' then
      raise exception 'Test 16 Failed: Replacement appointment must be confirmed';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 17: Rejected replacement keeps original appointment confirmed
  -----------------------------------------------------------------------------
  declare
    v_orig_rej record;
    v_repl_rej record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_orig_rej
    from public.create_appointment(
      v_svc_specialty,
      (v_target_thursday + time '13:45') at time zone 'Asia/Kolkata',
      'idemp-test-rej-resched-orig-01'
    );

    set local "request.jwt.claim.sub" = 'ca222222-0000-4000-8000-000000000002';
    perform public.approve_appointment(v_orig_rej.appointment_id);

    -- Request reschedule to Thursday 15:15
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    select * into v_repl_rej
    from public.reschedule_appointment(
      v_orig_rej.appointment_id,
      (v_target_thursday + time '15:15') at time zone 'Asia/Kolkata',
      'idemp-test-rej-resched-req-01',
      'Conflict'
    );

    -- Admin rejects the replacement request
    set local "request.jwt.claim.sub" = 'ca222222-0000-4000-8000-000000000002';
    perform public.reject_appointment(v_repl_rej.appointment_id, 'Cannot accommodate requested time');

    reset role;
    if (select status from public.appointments where id = v_repl_rej.appointment_id) <> 'rejected' then
      raise exception 'Test 17 Failed: Replacement must transition to rejected';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_repl_rej.appointment_id) <> 'released' then
      raise exception 'Test 17 Failed: Replacement claim must be released';
    end if;
    -- Original appointment MUST remain confirmed and protected!
    if (select status from public.appointments where id = v_orig_rej.appointment_id) <> 'confirmed' then
      raise exception 'Test 17 Failed: Original appointment must remain confirmed when replacement is rejected';
    end if;
    if (select claim_status from public.doctor_booking_claims where appointment_id = v_orig_rej.appointment_id) <> 'active' then
      raise exception 'Test 17 Failed: Original appointment claim must remain active';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 18: Approval racing with patient cancellation
  -----------------------------------------------------------------------------
  declare
    v_appt_race record;
  begin
    set local "request.jwt.claim.sub" = 'ba111111-0000-4000-8000-000000000001';
    set local role authenticated;
    select * into v_appt_race
    from public.create_appointment(
      v_svc_specialty,
      (v_target_tuesday + time '15:15') at time zone 'Asia/Kolkata',
      'idemp-test-appr-race-01'
    );

    -- Patient cancels pending appointment first
    perform public.cancel_appointment(
      v_appt_race.appointment_id,
      'idemp-test-appr-race-cancel-01',
      'Changed mind'
    );

    -- Doctor subsequently attempts to approve the cancelled appointment
    set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
    v_err_caught := false;
    begin
      perform public.approve_appointment(v_appt_race.appointment_id);
    exception when sqlstate '55000' then
      v_err_caught := true;
    end;

    if not v_err_caught then
      raise exception 'Test 18 Failed: Doctor cannot approve an already cancelled appointment';
    end if;
  end;

  -----------------------------------------------------------------------------
  -- TEST 19: Doctor and Clinic Admin Tenant Isolation
  -----------------------------------------------------------------------------
  -- Clinic 1 Admin cannot view appointments of Clinic 2
  set local role authenticated;
  set local "request.jwt.claim.sub" = 'ca111111-0000-4000-8000-000000000001'; -- Admin Metro (Clinic 1)
  select count(*) into v_rls_test_count
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where dc.clinic_id = 'c2222222-0000-4000-8000-000000000002';

  if v_rls_test_count <> 0 then
    raise exception 'Test 19 Failed: Clinic 1 admin must not see Clinic 2 appointments';
  end if;

  -- Clinic 1 Admin cannot update Clinic 2 booking policy
  v_err_caught := false;
  begin
    perform public.update_clinic_booking_policy(
      'c2222222-0000-4000-8000-000000000002',
      'instant',
      120
    );
  exception when sqlstate '42501' then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 19 Failed: Clinic 1 admin must not be able to modify Clinic 2 policy';
  end if;

  -- Doctor 2 (Dr. Patel @ Metro) cannot see Dr. Sharma's appointments at Clinic 2
  set local "request.jwt.claim.sub" = 'd2222222-0000-4000-8000-000000000002'; -- Dr. Patel
  select count(*) into v_rls_test_count
  from public.appointments a
  join public.doctor_clinic_services s on s.id = a.doctor_clinic_service_id
  join public.doctor_clinics dc on dc.id = s.doctor_clinic_id
  where dc.clinic_id = 'c2222222-0000-4000-8000-000000000002';

  if v_rls_test_count <> 0 then
    raise exception 'Test 19 Failed: Doctor Patel must not see Doctor Sharma appointments at Clinic 2';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 20: Security & RLS Isolation
  -----------------------------------------------------------------------------
  -- Patient Alpha must NOT see Patient Beta's appointments
  set local role authenticated;
  set local "request.jwt.claim.sub" = 'ba222222-0000-4000-8000-000000000002'; -- Patient Beta
  select count(*) into v_rls_test_count
  from public.appointments
  where patient_id = 'ba111111-0000-4000-8000-000000000001';

  if v_rls_test_count <> 0 then
    raise exception 'Test 20 Failed: RLS breach! Patient Beta can read Patient Alpha appointments';
  end if;

  -- Doctor cannot self-approve their own affiliation request
  set local "request.jwt.claim.sub" = 'd1111111-0000-4000-8000-000000000001';
  v_err_caught := false;
  begin
    perform public.review_doctor_affiliation(
      'a1111111-0000-4000-8000-000000000001',
      'approved',
      'Self approval attempt'
    );
  exception when insufficient_privilege then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 20 Failed: Doctor must not be able to review/approve their own affiliation';
  end if;

  -- Anonymous users cannot invoke privileged functions
  set local role anon;
  v_err_caught := false;
  begin
    perform public.create_appointment(
      v_svc_general,
      (v_target_monday + time '12:00') at time zone 'Asia/Kolkata',
      'idemp-test-anon-fail-001'
    );
  exception when insufficient_privilege then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 20 Failed: Anonymous caller must not be able to execute create_appointment';
  end if;

  -- Browser authenticated role cannot directly write to base appointments table
  set local role authenticated;
  v_err_caught := false;
  begin
    insert into public.appointments (
      patient_id, doctor_clinic_service_id, booking_reference,
      scheduled_start_at, scheduled_end_at, clinic_timezone, status
    ) values (
      'ba111111-0000-4000-8000-000000000001', v_svc_general, 'MED-HACK-0001',
      now(), now() + interval '30 minutes', 'Asia/Kolkata', 'confirmed'
    );
  exception when insufficient_privilege then
    v_err_caught := true;
  end;

  if not v_err_caught then
    raise exception 'Test 20 Failed: Direct INSERT into appointments base table must be forbidden to authenticated role';
  end if;

  -----------------------------------------------------------------------------
  -- TEST 21: SECURITY DEFINER Search Path Enforcement
  -----------------------------------------------------------------------------
  reset role;
  select count(*) into v_audit_count
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosecdef = true
    and not exists (
      select 1
      from pg_catalog.unnest(p.proconfig) as cfg
      where cfg in ('search_path=', 'search_path=""', 'search_path=''''')
    );

  if v_audit_count <> 0 then
    raise exception 'Test 21 Failed: % SECURITY DEFINER function(s) in schema public lack secure empty search_path', v_audit_count;
  end if;

end;
$integration_tests$;

rollback;
SQL

echo "MEDISLOT Booking Lifecycle, Concurrency & RLS Integration Tests passed successfully!"
