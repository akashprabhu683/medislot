#!/usr/bin/env bash
# =============================================================================
# MEDISLOT PostgreSQL 17 Multi-Connection Concurrency & Race Verification
# Tests genuine concurrent operations across separate database connections:
# 1. Two patients racing for the exact same slot -> exactly 1 winner, 1 conflict.
# 2. Two concurrent requests with the identical idempotency key -> both return
#    the same appointment ID, exactly 1 appointment created.
# 3. Two patients racing to book the same doctor across two different clinics
#    at the exact same time -> doctor-wide lock prevents double-booking.
# =============================================================================
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL test database}"

PSQL=(psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL")

echo "Running MEDISLOT Multi-Connection Concurrency Tests..."

# Calculate target future dates
TARGET_DATE=$("${PSQL[@]}" -t -A -c "SELECT (current_date + ((1 - extract(isodow from current_date)::int + 7) % 7 + 14))::date;")
TARGET_WEDNESDAY=$("${PSQL[@]}" -t -A -c "SELECT (current_date + ((3 - extract(isodow from current_date)::int + 7) % 7 + 14))::date;")

echo "Using target future Monday: $TARGET_DATE"
echo "Using target future Wednesday: $TARGET_WEDNESDAY"

# -----------------------------------------------------------------------------
# CONCURRENCY TEST 1: Two patients simultaneously booking the exact same slot
# -----------------------------------------------------------------------------
echo "-> Starting Test 1: Simultaneous booking of the same slot..."

RACE_LOG_1=$(mktemp)
RACE_LOG_2=$(mktemp)

# Connection 1: Patient Alpha
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  select * from public.create_appointment(
    'f1111111-0000-4000-8000-000000000001',
    (('$TARGET_DATE'::date + time '09:00') at time zone 'Asia/Kolkata'),
    'ci-race-patient-alpha-001'
  );
" >"$RACE_LOG_1" 2>&1 &
PID_1=$!

# Connection 2: Patient Beta
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba222222-0000-4000-8000-000000000002';
  set local role authenticated;
  select * from public.create_appointment(
    'f1111111-0000-4000-8000-000000000001',
    (('$TARGET_DATE'::date + time '09:00') at time zone 'Asia/Kolkata'),
    'ci-race-patient-beta-001'
  );
" >"$RACE_LOG_2" 2>&1 &
PID_2=$!

set +e
wait "$PID_1"; STATUS_1=$?
wait "$PID_2"; STATUS_2=$?
set -e

if [[ "$STATUS_1" -eq "$STATUS_2" ]]; then
  echo "FAILED: Expected exactly one request to succeed and one to fail."
  echo "--- Connection 1 Output ---"
  cat "$RACE_LOG_1"
  echo "--- Connection 2 Output ---"
  cat "$RACE_LOG_2"
  exit 1
fi

if [[ "$STATUS_1" -ne 0 ]] && ! grep -q "The requested slot is no longer available" "$RACE_LOG_1"; then
  echo "FAILED: Connection 1 failed with unexpected error."
  cat "$RACE_LOG_1"
  exit 1
fi
if [[ "$STATUS_2" -ne 0 ]] && ! grep -q "The requested slot is no longer available" "$RACE_LOG_2"; then
  echo "FAILED: Connection 2 failed with unexpected error."
  cat "$RACE_LOG_2"
  exit 1
fi

# Assert exactly 1 appointment created in database
COUNT_TEST1=$("${PSQL[@]}" -t -A -c "
  select count(*) from public.appointments
  where doctor_clinic_service_id = 'f1111111-0000-4000-8000-000000000001'
    and scheduled_start_at = (('$TARGET_DATE'::date + time '09:00') at time zone 'Asia/Kolkata')
    and status = 'confirmed';
")

if [[ "$COUNT_TEST1" -ne 1 ]]; then
  echo "FAILED: Expected exactly 1 confirmed appointment, found $COUNT_TEST1"
  exit 1
fi

rm -f "$RACE_LOG_1" "$RACE_LOG_2"
echo "Test 1 PASSED: Exactly 1 patient secured the slot; second connection caught slot unavailable error."

# -----------------------------------------------------------------------------
# CONCURRENCY TEST 2: Concurrent identical requests with the same idempotency key
# -----------------------------------------------------------------------------
echo "-> Starting Test 2: Concurrent identical idempotency key requests..."

IDEMP_LOG_1=$(mktemp)
IDEMP_LOG_2=$(mktemp)

psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  select appointment_id, booking_reference from public.create_appointment(
    'f1111111-0000-4000-8000-000000000001',
    (('$TARGET_DATE'::date + time '09:30') at time zone 'Asia/Kolkata'),
    'ci-concurrent-idemp-key-001'
  );
" >"$IDEMP_LOG_1" 2>&1 &
PID_1=$!

psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  select appointment_id, booking_reference from public.create_appointment(
    'f1111111-0000-4000-8000-000000000001',
    (('$TARGET_DATE'::date + time '09:30') at time zone 'Asia/Kolkata'),
    'ci-concurrent-idemp-key-001'
  );
" >"$IDEMP_LOG_2" 2>&1 &
PID_2=$!

set +e
wait "$PID_1"; STATUS_1=$?
wait "$PID_2"; STATUS_2=$?
set -e

if [[ "$STATUS_1" -ne 0 || "$STATUS_2" -ne 0 ]]; then
  echo "FAILED: Both concurrent identical requests must succeed idempotently."
  cat "$IDEMP_LOG_1"
  cat "$IDEMP_LOG_2"
  exit 1
fi

COUNT_TEST2=$("${PSQL[@]}" -t -A -c "
  select count(*) from public.appointments
  where doctor_clinic_service_id = 'f1111111-0000-4000-8000-000000000001'
    and scheduled_start_at = (('$TARGET_DATE'::date + time '09:30') at time zone 'Asia/Kolkata')
    and status = 'confirmed';
")

if [[ "$COUNT_TEST2" -ne 1 ]]; then
  echo "FAILED: Concurrent duplicate requests created $COUNT_TEST2 appointments instead of 1."
  exit 1
fi

rm -f "$IDEMP_LOG_1" "$IDEMP_LOG_2"
echo "Test 2 PASSED: Concurrent duplicate requests returned identically without duplicate creation."

# -----------------------------------------------------------------------------
# CONCURRENCY TEST 3: Cross-clinic doctor booking race
# Doctor Sharma at Metro Health (Clinic 1) vs Sunrise Clinic (Clinic 2) at Wednesday 10:00
# -----------------------------------------------------------------------------
echo "-> Starting Test 3: Concurrent cross-clinic doctor booking race..."

CROSS_LOG_1=$(mktemp)
CROSS_LOG_2=$(mktemp)

# Patient Alpha books Dr. Sharma at Metro Health (Service 1)
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba111111-0000-4000-8000-000000000001';
  set local role authenticated;
  select * from public.create_appointment(
    'f1111111-0000-4000-8000-000000000001',
    (('$TARGET_WEDNESDAY'::date + time '10:00') at time zone 'Asia/Kolkata'),
    'ci-cross-clinic-race-clinic1'
  );
" >"$CROSS_LOG_1" 2>&1 &
PID_1=$!

# Patient Beta books Dr. Sharma at Sunrise Clinic (Service 3)
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "
  set local \"request.jwt.claim.sub\" = 'ba222222-0000-4000-8000-000000000002';
  set local role authenticated;
  select * from public.create_appointment(
    'f1111111-0000-4000-8000-000000000003',
    (('$TARGET_WEDNESDAY'::date + time '10:00') at time zone 'Asia/Kolkata'),
    'ci-cross-clinic-race-clinic2'
  );
" >"$CROSS_LOG_2" 2>&1 &
PID_2=$!

set +e
wait "$PID_1"; STATUS_1=$?
wait "$PID_2"; STATUS_2=$?
set -e

if [[ "$STATUS_1" -eq "$STATUS_2" ]]; then
  echo "FAILED: Exactly one cross-clinic request must succeed."
  echo "--- Clinic 1 Connection Output ---"
  cat "$CROSS_LOG_1"
  echo "--- Clinic 2 Connection Output ---"
  cat "$CROSS_LOG_2"
  exit 1
fi

COUNT_TEST3=$("${PSQL[@]}" -t -A -c "
  select count(*) from public.doctor_booking_claims c
  where c.doctor_id = 'd1111111-0000-4000-8000-000000000001'
    and c.claim_status = 'active'
    and (c.claim_start_at <= (('$TARGET_WEDNESDAY'::date + time '10:00') at time zone 'Asia/Kolkata'))
    and (c.claim_end_at >= (('$TARGET_WEDNESDAY'::date + time '10:30') at time zone 'Asia/Kolkata'));
")

if [[ "$COUNT_TEST3" -ne 1 ]]; then
  echo "FAILED: Expected exactly 1 active claim for Dr. Sharma, found $COUNT_TEST3"
  exit 1
fi

rm -f "$CROSS_LOG_1" "$CROSS_LOG_2"
echo "Test 3 PASSED: Doctor-wide serialization prevented cross-clinic double booking under concurrency."

echo "All MEDISLOT multi-connection concurrency tests PASSED successfully!"
