# MEDISLOT — Database Integration Testing Guide

Status: **Verified and operational in CI and local disposable PostgreSQL 17**  
Target: PostgreSQL 17 / Supabase PostgreSQL  
Date: 2026-11-07  

---

## 1. Overview

The MEDISLOT database integration test harness executes against genuine PostgreSQL 17 instances using real transactions, advisory locks, role switches, and concurrent multi-connection race tests.

The test suite consists of 4 complementary validation layers:

| Test Script | Purpose | Test Scope |
|---|---|---|
| `scripts/db/verify-core-schema.sh` | Structural & baseline security assertions | 29 tables, RLS enabled on all 29 tables, role counts, column constraints, baseline race test |
| `scripts/db/verify-schedule-management.sh` | Schedule management authorization & validation | Clinic admin and doctor schedule replacements, weekly validation, conflict checks |
| `scripts/db/verify-booking-lifecycle-and-rls.sh` | Complete booking lifecycle, idempotency & RLS | 20 transactional integration tests covering all state transitions, cutoffs, overrides, and tenant isolation |
| `scripts/db/verify-concurrency-and-cross-clinic.sh` | Multi-connection concurrency & doctor-wide races | Parallel background psql processes testing slot races, identical idempotency keys, and cross-clinic double booking |

---

## 2. Prerequisites

- **PostgreSQL 17** client (`psql`) installed and on `PATH`.
- **Bash** shell (Git Bash on Windows or standard Linux/macOS shell).
- A disposable PostgreSQL database (local or CI service container).
- **CRITICAL**: Never point `DATABASE_URL` to a production or shared hosted database.

---

## 3. Local Execution Instructions

### Step 1: Set Up Disposable Test Database

Ensure your local PostgreSQL service is running and create a fresh database:

```bash
psql -U postgres -c "DROP DATABASE IF EXISTS medislot_test;" -c "CREATE DATABASE medislot_test;"
```

Export the connection URL:

```bash
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/medislot_test"
```

### Step 2: Run Full Integration Test Suite

Execute the scripts in sequence:

```bash
# 1. Apply all 17 migrations and assert core schema / RLS baseline
bash scripts/db/verify-core-schema.sh

# 2. Run schedule management authorization tests
bash scripts/db/verify-schedule-management.sh

# 3. Apply synthetic seed data
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -f supabase/seed.sql

# 4. Run booking lifecycle, idempotency and RLS integration tests
bash scripts/db/verify-booking-lifecycle-and-rls.sh

# 5. Run multi-connection concurrency and cross-clinic race tests
bash scripts/db/verify-concurrency-and-cross-clinic.sh
```

---

## 4. Test Battery Specification

### Layer 1: Booking & Concurrency
- **Instant Mode Booking**: Creates `confirmed` appointment, acquires doctor booking claim, sets `pending_expires_at` to NULL.
- **Approval Mode Booking**: Creates `pending` appointment, sets 30-minute hold deadline, creates active `slot_reservations` claim.
- **Service Duration Override**: Verifies that custom consultation durations (e.g. 60m) override the doctor-clinic default (30m).
- **Buffer Overlap Protection**: Asserts that configured pre-buffers and post-buffers (e.g. 10m) expand the doctor booking claim window and prevent overlapping bookings.
- **Doctor-Wide Cross-Clinic Locking**: Confirms that a doctor affiliated with Clinic A and Clinic B cannot be double-booked across clinics for overlapping time windows.
- **Stale Hold Expiration**: Confirms that elapsed pending holds release both slot reservations and doctor claims via `expire_pending_appointments()`.

### Layer 2: Idempotency
- **Exact Repeat**: Re-sending identical payload with the same idempotency key returns the original appointment without duplicate row creation.
- **Payload Tampering**: Reusing an idempotency key with different arguments (different time or service) fails with `unique_violation` / `IDEMPOTENCY_KEY_REUSED`.
- **Concurrent Identical Requests**: Simultaneous identical requests in separate transactions resolve cleanly to the single created appointment.

### Layer 3: Lifecycle State Machine
- **Approval**: Authorized doctor or assigned clinic admin approves pending appointment -> transitions to `confirmed`, clears hold, consumes reservation.
- **Rejection**: Authorized doctor or assigned clinic admin rejects pending appointment -> transitions to `rejected`, releases hold and claim.
- **Cancellation Cutoff**: Patient cannot cancel within 120 minutes of start time (`55000` error). Clinic admin can override cutoff with an audit reason.
- **Consultation Completion**: Assigned doctor marks completion; rejected before scheduled start time.
- **No-Show Threshold**: Marking no-show rejected before scheduled start + 15 minutes; succeeds at or after 15 minutes.
- **Instant Rescheduling**: Atomically replaces original appointment with new slot, transitions original to `rescheduled`, releases original claim, confirms replacement.
- **Approval-Based Rescheduling**: Original remains `confirmed` while replacement is `pending`. Replacement approval confirms replacement and reschedules original. Replacement rejection preserves original confirmed appointment.

### Layer 4: Security & RLS
- **Patient Isolation**: Patients can query only their own appointments; queries for other patient IDs return zero rows under RLS.
- **Doctor Isolation**: Doctors cannot query appointments from clinics where they are not affiliated.
- **Clinic Admin Isolation**: Clinic admins cannot view appointments or update booking policies outside their administered clinics.
- **Doctor Self-Review Prohibition**: Doctors cannot approve their own affiliation requests.
- **Anonymous Blocking**: Anonymous users cannot execute privileged booking, cancellation, or administrative RPCs.
- **Direct Table Mutation Blocking**: Authenticated and anon roles are revoked direct `INSERT`, `UPDATE`, `DELETE` privileges on `appointments`, `doctor_booking_claims`, `slot_reservations`, and `audit_logs`.

---

## 5. CI Integration

Both `.github/workflows/ci.yml` and `.github/workflows/database-migrations.yml` automate this pipeline on every pull request and push to `main` using PostgreSQL 17 service containers. CI fails immediately if any assertion or concurrency check fails.

## 6. Safe Deployment Procedure (Staging-First)

For linked Supabase projects (Supabase CLI v3.0.0+):

1. **Verify Link and Migration Drift**:
   ```bash
   supabase migration list --remote
   ```
2. **Dry-Run Remote Application**:
   ```bash
   supabase db push --dry-run --remote
   ```
3. **Apply Pending Migrations to Target Project**:
   ```bash
   # Explicitly pass --remote to target the linked project instead of local Docker
   supabase migration up --remote
   ```
4. **Confirm Application**:
   ```bash
   supabase migration list --remote
   ```
