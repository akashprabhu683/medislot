# MEDISLOT — Existing Express API to Database Contract

Status: **Source-code/API contract inventory cross-checked against authored SQL migrations. Runtime behavior and full PostgreSQL validation remain pending.**
Audited: 2026-11-07
Source: current `main` Express route modules under `server/src/routes/`.

This document records the exact PostgREST RPC names, argument names and public view/table access used by the existing server. The migration chain contains SQL definitions for the listed views and RPCs. This document remains the API contract: migration definitions and route argument names must stay aligned, and CI/integration tests must verify the contract.

## 1. Public discovery and availability

| Route | Database object | Access |
|---|---|---|
| GET /api/v1/discovery | `public_clinics` | SELECT: id, name, description, address_line1, address_line2, locality, city, state, postal_code, country_code, contact_phone, contact_email, timezone |
| GET /api/v1/discovery | `public_specializations` | SELECT: id, name, description |
| GET /api/v1/discovery | `public_doctor_clinics` | SELECT: doctor_clinic_id, doctor_id, clinic_id, full_name, professional_title, bio |
| GET /api/v1/discovery | `public_doctor_services` | SELECT: id, doctor_clinic_id, doctor_id, clinic_id, specialization_id, display_name, description, consultation_fee, duration_minutes, slot_interval_minutes, buffer_before_minutes, buffer_after_minutes |
| GET /api/v1/availability | `get_service_availability` | RPC args: p_service_id uuid, p_local_date date |

Discovery uses an anonymous/publishable Supabase client. The four public views must expose only approved public fields and must not leak private profile/contact, patient, auth, reservation, claim or audit data.

## 2. Authenticated identity and appointment queries

| Route / use | Database object | Contract |
|---|---|---|
| GET /api/v1/appointments/mine | `current_patient_id` | No args; returns caller's patient UUID or null |
| GET /api/v1/appointments/mine | `current_user_has_role` | Arg: p_role text; returns boolean |
| GET /api/v1/appointments/mine | `appointments` | SELECT: id, booking_reference, scheduled_start_at, scheduled_end_at, clinic_timezone, status, confirmation_mode_snapshot, pending_expires_at, cancelled_at, completed_at, no_show_at, doctor_clinic_service_id, patient(full_name, phone_e164); ordered by scheduled_start_at descending; max 100 |

The appointments RLS policy must scope patients to their own records, doctors to their assigned appointments and clinic administrators to assigned-clinic appointments. The nested patient relation must expose only the fields needed for an authorized appointment view.

## 3. Appointment lifecycle RPCs

All lifecycle RPCs are invoked with the caller's verified access token. Database functions must derive actor identity from auth.uid() and validate ownership/clinic scope internally.

| RPC | Exact arguments |
|---|---|
| create_appointment | p_service_id uuid, p_requested_start_at timestamptz, p_idempotency_key text |
| approve_appointment | p_appointment_id uuid |
| reject_appointment | p_appointment_id uuid, p_reason text nullable |
| cancel_appointment | p_appointment_id uuid, p_idempotency_key text, p_reason text nullable |
| reschedule_appointment | p_original_appointment_id uuid, p_requested_start_at timestamptz, p_idempotency_key text, p_reason text nullable |
| complete_appointment | p_appointment_id uuid |
| mark_appointment_no_show | p_appointment_id uuid |

The RPCs must preserve the approved booking policy snapshots, 30-minute pending hold, 120-minute default patient cancellation cutoff, staff cancellation reason/override, linked reschedule behavior, 15-minute no-show threshold, append-only history/audit, doctor-wide buffered overlap protection and patient-scoped idempotency.

## 4. Doctor onboarding and affiliation review

| RPC | Exact arguments |
|---|---|
| bootstrap_doctor_profile | p_full_name text, p_phone_e164 text, p_professional_title text nullable, p_bio text nullable, p_clinic_id uuid, p_specialization_id uuid, p_service_name text |
| list_pending_doctor_affiliations | No args |
| review_doctor_affiliation | p_doctor_clinic_id uuid, p_decision text (approved/rejected), p_reason text nullable |

Doctor onboarding must be caller-bound, assign only the doctor role, create a pending inactive affiliation and must never self-approve. Affiliation review must require an active clinic administrator membership for the affiliation's clinic; a clinic administrator cannot review another clinic's affiliation.

## 5. Schedule and clinic policy management

| RPC | Exact arguments |
|---|---|
| list_my_schedule_targets | No args |
| update_clinic_booking_policy | p_clinic_id uuid, p_confirmation_mode text, p_patient_cancellation_cutoff_minutes integer |
| replace_clinic_operating_sessions | p_clinic_id uuid, p_sessions jsonb |
| replace_doctor_schedules | p_doctor_clinic_id uuid, p_sessions jsonb |
| get_clinic_admin_analytics | p_from_local_date date, p_to_local_date date |

Schedule commands must enforce assigned clinic-admin/doctor permissions, validate the supplied weekly session objects, protect existing appointments, acquire doctor locks where required and write audit records atomically. Analytics must aggregate only clinics assigned to the caller and must not disclose patient-level data.

## 6. Required database object checklist

- [x] Four safe public discovery views are defined in the RLS/discovery migration; exposure tests remain pending.
- [x] Identity helper functions: current_patient_id, current_user_has_role.
- [x] Doctor onboarding and affiliation review RPCs.
- [x] Availability RPC.
- [x] Appointment lifecycle RPCs.
- [x] Schedule/policy/analytics RPCs.
- [x] RLS and least-privilege grants are authored; policy-negative verification remains pending.
- [x] Transactional history and audit writes are authored in lifecycle commands; rollback/integration tests remain pending.
- [ ] Synthetic integration tests for every RPC and view contract have not yet been demonstrated as passing.

## 7. Important implementation boundary

The repository contains both Express callers and authored SQL implementations. A successful mocked Express test does not prove an RPC exists or behaves correctly in PostgreSQL. The database-migration workflow passed on commit `5309e3478aed16bfafaf885d5a1d5b0bc00b8de1`: the PostgreSQL 17 job created the minimal Supabase Auth fixture, applied the full migration chain, and passed core-schema/fail-closed RLS assertions. This does not yet prove every RPC contract, tenant-negative authorization case, or concurrent booking invariant. Those integration tests must pass against disposable PostgreSQL before enabling database-backed features. The connected Supabase project remains untouched until separate explicit approval.
