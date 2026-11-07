# MEDISLOT — Physical Schema Specification (Week 01)

Status: **Design specification only — executable migrations have not yet been created or validated.**
Target: Supabase PostgreSQL
Authority: approved decisions in document 11, business/workflow specification 12, authorization matrix 13, and the three source ERDs.
Scope: Week 01 patient, doctor, clinic, scheduling, booking and audit workflows.

> This document proposes PostgreSQL types, nullability, defaults, constraints, indexes, delete behavior and security boundaries. It contains no SQL and does not authorize applying changes to Supabase.

## Physical conventions
- UUID primary keys use gen_random_uuid() for application-owned rows. profiles.id is the Supabase Auth user UUID.
- Use timestamptz for instants, date for local effective dates/exceptions, and time without time zone for recurring local wall-clock times.
- Use text plus named CHECK constraints for small status catalogues.
- Use numeric(10,2) for optional service fees. Durations, intervals, buffers and cutoffs are integer minutes.
- Use jsonb only for non-authoritative event metadata.
- Mutable business rows use created_at and updated_at; append-only history/audit rows use created_at.
- Normalize emails and E.164 phone values at API/database boundaries.
- Do not store passwords, auth tokens or service-role credentials in application tables.
- Deactivate identity and tenant records. Do not cascade-delete appointments, history, cancellations or audit records.

## Week 01 core table scope
Identity: profiles, roles, user_roles, patients, doctors.
Clinic/catalogue: clinics, clinic_admins, specializations, clinic_specializations, doctor_specializations, doctor_clinics, doctor_clinic_services.
Scheduling: clinic_operating_sessions, clinic_operating_exceptions, clinic_operating_exception_sessions, doctor_schedules, doctor_schedule_breaks, doctor_schedule_exceptions, doctor_schedule_exception_sessions, doctor_schedule_exception_breaks, doctor_unavailability.
Booking/audit: clinic_booking_policies, appointments, appointment_history, appointment_cancellations, slot_reservations, doctor_booking_claims, idempotency_requests, audit_logs.

Deferred: organizations and organization administration/registration, clinic registration requests, clinic_contacts, clinic_facilities, document-based verification, doctor_clinic_service_schedules, notifications/delivery logs, reminder settings, waitlists/offers and reviews.

## Proposed column baseline

### Identity
- profiles: id uuid PK referencing auth.users(id); full_name text NOT NULL; email text NOT NULL; phone_e164 text nullable; avatar_path text nullable; is_active boolean NOT NULL DEFAULT true; created_at/updated_at timestamptz.
- roles: id uuid PK; name text NOT NULL UNIQUE; description nullable; created_at.
- user_roles: id uuid PK; profile_id and role_id required FKs; created_at; unique(profile_id, role_id).
- patients: id uuid PK; profile_id required UNIQUE FK profiles; full_name, email, phone_e164 required; is_active default true; timestamps. Creation is trusted-only.
- doctors: id uuid PK; profile_id required UNIQUE FK profiles; professional_title/bio nullable; is_active default true; timestamps.

### Clinic and catalogue
- clinics: id uuid PK; name, address_line1, city, state, country_code char(2), contact_phone, contact_email and IANA timezone required; description, address_line2, locality and postal_code nullable; is_active default true; timestamps.
- clinic_admins: id uuid PK; profile_id and clinic_id required FKs; is_active default true; created_at; retain inactive history and enforce one active membership per profile/clinic.
- specializations: id uuid PK; name required unique; description nullable; is_active default true; timestamps.
- clinic_specializations: id uuid PK; clinic_id and specialization_id required FKs; is_active default true; created_at; unique pair.
- doctor_specializations: id uuid PK; doctor_id and specialization_id required FKs; created_at; unique pair.
- doctor_clinics: id uuid PK; doctor_id and clinic_id required FKs; verification_status pending/approved/rejected/suspended; is_active default false; approved_by_profile_id/approved_at nullable; timestamps; unique doctor/clinic.
- doctor_clinic_services: id uuid PK; doctor_clinic_id and specialization_id required FKs; display_name required; description and consultation_fee nullable; duration/interval default 30 minutes; buffers default zero; is_active default true; timestamps; unique affiliation/specialization.

### Clinic schedule
- clinic_operating_sessions: id, clinic_id, ISO weekday 1–7, local start/end, inclusive effective_from/effective_to, is_active, timestamps. Same-day start must precede end.
- clinic_operating_exceptions: id, clinic_id, exception_date, type closed/altered_hours, reason, created_by_profile_id, timestamps; unique clinic/date.
- clinic_operating_exception_sessions: id, exception_id, local start/end, created_at. Only altered-hours exceptions contain sessions.

### Doctor schedule
- doctor_schedules: id, doctor_clinic_id, weekday, local start/end, inclusive effective dates, is_active, timestamps.
- doctor_schedule_breaks: id, doctor_schedule_id, local start/end, label, created_at.
- doctor_schedule_exceptions: id, doctor_clinic_id, exception_date, type unavailable/altered_hours, reason, created_by_profile_id, timestamps; unique affiliation/date.
- doctor_schedule_exception_sessions: id, exception_id, local start/end, created_at.
- doctor_schedule_exception_breaks: id, exception_session_id, local start/end, label, created_at.
- doctor_unavailability: id, doctor_id, optional doctor_clinic_id, starts_at/ends_at timestamptz, reason, timestamps. A non-null affiliation must belong to the same doctor.

Recurring schedule windows are same-day intervals; overnight hours are split into explicit rows. Effective date ranges are inclusive. Breaks must be contained by parent sessions.

### Booking and audit
- clinic_booking_policies: id, clinic_id UNIQUE, confirmation_mode instant/doctor_approval default instant, cancellation cutoff default 120 minutes, pending hold fixed at 30 minutes, policy_version default 1, updated_by_profile_id nullable, timestamps.
- appointments: id, patient_id, doctor_clinic_service_id, optional self-FK rescheduled_from_appointment_id, unique booking_reference, scheduled_start_at/end_at, clinic_timezone, status, confirmation_mode_snapshot, booking_policy_version, pending_expires_at, completed_at/no_show_at/cancelled_at, timestamps. End follows start; pending requires expiry.
- appointment_history: id, appointment_id, optional actor_profile_id/actor_role, event_type, optional from_status/to_status/reason, metadata jsonb default {}, created_at. Append-only.
- appointment_cancellations: id, unique appointment_id, optional cancelled_by_profile_id, actor_role, reason, cancellation_source, cutoff_minutes_snapshot, cancelled_at. Append-only.
- slot_reservations: id, unique required appointment_id, slot_start_at/end_at, expires_at, status active/consumed/released/expired, created_at, optional consumed_at. Pending approval only; patient/service derive through appointment.
- doctor_booking_claims: id, doctor_id, clinic_id, unique required appointment_id, claim_start_at/end_at, claim_status, created_at, optional released_at. One claim per appointment.
- idempotency_requests: id, patient_id, operation, idempotency_key, request_hash, resource_type, optional resource_id/response_status, created_at/expires_at. Unique patient/operation/key; 24-hour retention target.
- audit_logs: id, optional actor_profile_id/clinic_id, action, entity_type, optional entity_id, outcome, optional reason, metadata jsonb default {}, optional request_id, created_at. Append-only.

## Constraints, indexes and integrity
- Role names, user-role pairs, patient profile, doctor profile, catalogue pairs, doctor/clinic affiliation, clinic policy and appointment booking reference are unique as applicable.
- Numeric bounds: duration/interval 5–240; buffers 0–120; patient cancellation cutoff 0–10,080; pending hold 30.
- Status/mode values use CHECK constraints. Schedule weekdays are ISO 1–7 and local windows are positive same-day intervals.
- Cross-row ownership (service/affiliation, doctor unavailability, breaks, reschedule lineage, claim ownership and audit tenant) requires composite FKs or trusted validation.
- Use RESTRICT/NO ACTION for operational history. Cascades are acceptable only for dependent schedule detail rows in controlled replacement transactions.
- Index patient appointments by patient/time, services by affiliation, schedules by owner/weekday/effective range, pending expiry, appointment history, claims and audit lookup.
- Avoid time-dependent partial-index predicates such as expires_at > now().

## Security baseline
- auth.uid() is the authenticated identity; role and clinic authority derive from persisted relationships.
- Patients see only their own private records; doctors see their own schedule/appointments; clinic admins are scoped to active clinic memberships.
- Public discovery uses explicit safe projections and excludes private contact, patient, reservation, claim and audit data.
- Browser roles cannot directly mutate role assignments, patient ownership, appointment lifecycle, reservations, claims, idempotency, history or audit.
- Trusted transactional commands are required for lifecycle and cross-row integrity.
- SECURITY DEFINER functions require fixed search_path, schema-qualified objects, narrow EXECUTE grants and internal auth/tenant validation.
- Enable RLS on PostgREST-exposed tables and grant only required privileges.

## Verification requirements
Apply the migration chain to an empty disposable database; assert schema, constraints, indexes, grants and RLS; test synthetic patient/doctor/clinic-admin tenant boundaries; test direct PostgREST writes, booking concurrency, approval/expiry, cancellation/rescheduling rollback, timezones and schedule precedence. Complete mandatory security toolkit checks 00–27 and B1–B7 before deployment.

## Verified implementation status — 2026-11-07
- This file is a design specification only.
- One initial core-schema SQL migration has now been committed, but it has not been executed or validated.
- RLS policies, trusted database command functions and database CI tests are not implemented.
- The connected Supabase project has not been modified.
