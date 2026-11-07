# MEDISLOT — Table-by-Table RLS and Privileged Operation Matrix

Status: Security implementation specification; not executable SQL.
Authority: approved decisions 11–15, business workflow 12, authorization matrix 13, physical proposal 14 and security design 15.
Boundary: documentation only. No SQL, migrations or Supabase changes.

## 1. Security model

- Supabase Auth identity (auth.uid()) is the source of the authenticated user UUID; profiles.id maps to it.
- Patient, doctor and clinic-admin authority comes from persisted relationships, never client-supplied IDs or user-editable metadata.
- Patient booking is authenticated-only; patients.profile_id is required and unique.
- Clinic is the tenant boundary. Organization membership grants no Week 01 permissions.
- Enable RLS on every table reachable through PostgREST. Revoke broad grants first; RLS does not grant privileges.
- Use user-JWT scoped Express database operations by default. Service-role use is server-only and narrowly scoped.
- Public discovery uses explicit safe views/column grants, not unrestricted base-table access.

## 2. Table-by-table access matrix

Legend: Public R = approved public fields read; Own R = own rows; Tenant R = assigned-clinic rows; Command = operation only through authenticated API command; Server = trusted server/worker only; None = no access.

| Table | Anonymous | Patient | Doctor | Clinic admin | Write boundary |
|---|---|---|---|---|---|
| profiles | None | Own safe fields | Own safe fields | Minimum fields for assigned-clinic workflows | Safe self-fields only; sensitive fields server-only |
| roles | None/public labels | Read labels if needed | Same | Same | Server seed/provision |
| user_roles | None | Own roles if needed | Own roles if needed | Own roles if needed | Server only |
| patients | None | Own row | None | Minimum identity for assigned-clinic appointments | Trusted bootstrap; constrained profile command |
| doctors | Approved public fields | Public fields | Own row | Assigned-clinic doctors | Trusted onboarding/verification |
| organizations | None | None | None | None in Week 01 | Future/server only |
| organization_admins | None | None | None | None | Future/server only |
| clinics | Active public fields | Active public fields | Affiliated clinics | Assigned clinics | Assigned-clinic admin command |
| clinic_admins | None | None | None | Own assignment read | Trusted provisioning only |
| organization_registration_requests | None | None | None | None | Future/server only |
| clinic_registration_requests | None | None | None | None | Future/server only |
| clinic_contacts | Public contact fields | Public contact fields | Affiliated clinic | Assigned clinic | Admin command |
| clinic_facilities | Approved public fields | Same | Same | Assigned clinic | Admin command; deferred if not needed |
| specializations | Active catalogue | Active catalogue | Active catalogue | Active catalogue | Seed/admin catalogue command |
| clinic_specializations | Public active links | Same | Same | Assigned clinic links | Assigned-clinic admin command |
| doctor_specializations | Approved public links | Same | Own links | Assigned-clinic doctor links | Doctor request/admin approval |
| doctor_clinics | Approved active affiliations | Same | Own affiliations | Assigned clinic affiliations | Trusted affiliation command |
| doctor_clinic_services | Active public service fields | Same | Own services | Assigned clinic services | Assigned-clinic admin command |
| doctor_documents | None | None | None in Week 01 | None in Week 01 | Deferred/private server only |
| doctor_verification_requests | None | None | Own status if surfaced | Assigned-clinic status | Admin verification command |
| clinic_operating_sessions | Availability projection only | Availability projection | Affiliated schedule if needed | Assigned clinic | Schedule command |
| clinic_operating_exceptions | Availability projection only | Availability projection | Affiliated schedule if needed | Assigned clinic | Schedule command |
| clinic_operating_exception_sessions | Availability projection only | Availability projection | Affiliated schedule if needed | Assigned clinic | Schedule command |
| doctor_schedules | None | None | Own schedule | Assigned clinic schedule | Doctor/admin schedule command |
| doctor_schedule_breaks | None | None | Own schedule | Assigned clinic schedule | Parent authorization required |
| doctor_schedule_exceptions | None | None | Own schedule | Assigned clinic schedule | Parent affiliation authorization |
| doctor_schedule_exception_sessions | None | None | Own schedule | Assigned clinic schedule | Parent exception authorization |
| doctor_schedule_exception_breaks | None | None | Own schedule | Assigned clinic schedule | Parent session authorization |
| doctor_unavailability | Availability impact only | Availability impact only | Own rows | Availability impact only; no private reason | Doctor/admin command |
| doctor_clinic_service_schedules | Availability projection | Availability projection | Own service schedule | Assigned clinic schedule | Service affiliation command |
| appointments | None | Own rows | Own doctor appointments | Assigned clinic appointments | Lifecycle commands only |
| appointment_history | None | Own appointment history | Own appointment history | Assigned clinic history | Server append-only |
| appointment_cancellations | None | Own cancellation rows | Relevant own appointment rows | Assigned clinic rows | Server append-only |
| slot_reservations | None | Own state only if needed | None | None | Server transaction only |
| clinic_booking_policies | None | Effective rules via API only | Effective rules for own workflow | Assigned clinic | Assigned-clinic policy command |
| notifications | None | Own recipient rows | Own recipient rows | Own recipient rows | Server delivery workflow |
| notification_logs | None | None | None | None | Server only |
| clinic_reminder_settings | None | None | None | None in Week 01 | Future/server only |
| clinic_reminder_intervals | None | None | None | None in Week 01 | Future/server only |
| appointment_waitlist | None | None in Week 01 | None | None | Deferred; no access |
| waitlist_offers | None | None in Week 01 | None | None | Deferred; no access |
| doctor_reviews | None | None in Week 01 | None | None | Deferred; no access |
| clinic_reviews | None | None in Week 01 | None | None | Deferred; no access |
| audit_logs | None | None | None | Assigned-clinic read only if needed | Server append-only |
| doctor_booking_claims | None | None | None | None | Server transaction only |
| idempotency_requests | None | None | None | None | Server transaction only |

Command means the role may request an operation through the API; it does not imply unrestricted direct PostgREST writes. Every command resolves and validates all parent relationships and tenant membership. Each doctor_booking_claims row has one required unique appointment_id owner. A pending doctor-approval appointment has one required unique slot_reservations row linked by appointment_id; instant-confirmed appointments have no reservation. Patient/service ownership for a reservation is derived through its appointment. Idempotency data exists only in idempotency_requests.

## 3. Public data boundary

Public discovery is a deliberately small projection:
- Clinic: public name/address/contact channels, timezone and active/public status.
- Doctor: display name, approved specializations, approved active affiliations and explicitly public biography.
- Service: public service name/description, fee if required, duration and bookable status.
- Availability: generated candidate slots only.

Never expose private email/phone, auth identifiers, internal verification notes, admin IDs, doctor unavailability reasons, patient identities, reservation owner IDs or audit metadata through public views.

## 4. Privileged operation catalogue

| Operation | Authorized actor | Mandatory validation | Atomic effects |
|---|---|---|---|
| Patient bootstrap | Authenticated new patient | auth.uid matches profile; no existing patient mapping; no caller-chosen owner | Create/link exactly one patient |
| Role/admin assignment | Trusted provisioning only | Allow-listed role and trusted operator | Assignment change plus audit |
| Doctor verification | Assigned clinic admin | Active clinic-admin assignment; doctor affiliation belongs to clinic | Verification/visibility update plus audit |
| Clinic/service/schedule administration | Assigned clinic admin; doctor for own schedule | Resolve parent chain; active membership/affiliation; validate timezone and recurrence | Update plus audit |
| Availability query | Public/patient | Active public service; apply approved precedence | Return slot projection only |
| Create booking | Authenticated patient | Derive patient from auth.uid; validate service, clinic policy, slot, idempotency and doctor lock | Appointment, required doctor claim, optional pending-only reservation, history and idempotency result |
| Approve/reject | Assigned doctor or assigned clinic admin | Valid state; assigned doctor OR active admin membership for resolved clinic; hold not expired | Status, reservation consume/release, claim, history and audit |
| Expire pending | Trusted worker | Expiry elapsed and state still pending | Expire appointment, release claim, append history |
| Cancel | Owning patient or assigned clinic admin | Ownership/tenant; cutoff or staff override reason; valid state | Status, claim release, cancellation, history/audit |
| Reschedule | Owning patient | Ownership, cutoff, replacement slot, idempotency and doctor lock(s) | Linked replacement and atomic claim/status transition |
| Complete | Assigned doctor | Appointment resolves to doctor's active affiliation; valid state | Status/timestamp/history/audit |
| No-show | Assigned doctor or assigned clinic admin | Correct scope; at least 15 minutes after start; valid state | Status/timestamp/history/audit |
| Notification delivery | Trusted worker | Recipient derived from event; deduplication; redact logs | Notification and delivery state |
| Audit append | Trusted command only | Actor/resource/clinic derived from operation | Append-only event |
| Idempotency cleanup | Trusted worker | Replay window elapsed | Remove expired replay record only; never business records |

Never trust actor/profile/patient/doctor/clinic IDs supplied in a request body as authority. Resource IDs are selectors only and must be resolved against the authenticated actor's relationships.

## 5. SECURITY DEFINER and grants

Prefer invoker-security functions when RLS is sufficient. For any SECURITY DEFINER function:
1. Pin a safe search_path (prefer pg_catalog and schema-qualified application objects).
2. Schema-qualify tables, functions, operators and types.
3. Revoke execute from PUBLIC and grant only to intended roles.
4. Validate auth.uid() inside the function; never accept actor ID as authority.
5. Re-check ownership, doctor assignment, clinic membership, lifecycle state and service/tenant relationships.
6. Avoid dynamic SQL; use strict allow-lists if unavoidable.
7. Return minimum necessary fields.
8. Write history/audit in the same transaction.
9. Test unauthorized invocation under actual Supabase JWT/role contexts.

Do not build a generic admin function accepting arbitrary table names, IDs or status strings.

## 6. Required negative authorization test matrix

Test with real anon/authenticated roles and JWT claims against a disposable Supabase-compatible database.

| Test | anon | Patient A | Patient B | Doctor A | Doctor B | Clinic admin A | Clinic admin B |
|---|---|---|---|---|---|---|---|
| Read public approved directory fields | Allow | Allow | Allow | Allow | Allow | Allow | Allow |
| Read another user's private profile/patient contact | Deny | Deny | Deny | Deny | Deny | Minimum assigned-appointment identity only | Minimum assigned-appointment identity only |
| Read Patient A appointments | Deny | Allow | Deny | Assigned doctor only | Deny | Clinic A only | Clinic B only |
| Read Doctor A private schedule | Deny | Deny | Deny | Allow | Deny | Assigned clinic only | Deny unless assigned |
| Read Clinic A admin settings | Deny | Deny | Deny | Effective subset only | Effective subset only | Allow | Deny |
| Change patients.profile_id | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Self-assign doctor/admin role | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Directly mutate appointment status | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Invoke booking command | Deny | Own patient only | Own patient only | Deny | Deny | Deny | Deny |
| Approve Clinic A appointment | Deny | Deny | Deny | Assigned doctor only | Deny | Allow | Deny |
| Cancel Patient A appointment | Deny | Own/cutoff valid | Deny | Deny | Deny | Clinic A with reason | Deny |
| Read/write claim or idempotency tables | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| Read/modify audit log | Deny | Deny | Deny | Deny | Deny | Clinic A read if granted | Clinic B read if granted |

Additional tests: missing/expired JWT; mismatched auth.uid and owner; revoked role or clinic assignment; deactivated doctor affiliation; request-body ID tampering; direct PostgREST attempts; SECURITY DEFINER invocation by anon; policy recursion/permissive OR behavior; view security-invoker behavior; cross-tenant FK forgery; mutation rollback when history/audit insertion fails.

## 7. Implementation sequence

1. Freeze Week 01 migration subset and exclude deferred modules unless a core FK requires them.
2. Revoke broad default grants; add least-privilege schema/table/view/function grants.
3. Create safe public discovery views and test exposed columns.
4. Enable RLS on every PostgREST-exposed table.
5. Implement patient bootstrap and trusted role/tenant provisioning.
6. Implement booking lifecycle commands, doctor-wide claims and idempotency.
7. Run negative authorization, concurrency and rollback tests.
8. Complete mandatory security toolkit checks 00–27 and B1–B7 before deployment.
9. Obtain separate explicit approval before touching live Supabase.

## 8. Approved decisions not reopened

Multiple clinics; clinic-scoped tenancy; authenticated patients only; clinic-configurable instant/doctor approval; 30-minute pending hold; 120-minute default cancellation cutoff; approved reschedule/no-show rules; doctor-wide buffered overlap protection. No SQL or live Supabase changes are authorized.

## 9. Completion checklist

- [ ] RLS enabled on every exposed table.
- [ ] Broad default grants revoked; least-privilege grants explicit.
- [ ] Public views expose only approved discovery fields.
- [ ] Patient/doctor/admin ownership is relationship-derived.
- [ ] Role and tenant assignments are trusted-only.
- [ ] Lifecycle/integrity writes are command-only.
- [ ] SECURITY DEFINER functions are hardened and narrowly granted.
- [ ] Negative authorization tests pass.
- [ ] Concurrency and rollback tests pass on disposable database.
- [ ] Security toolkit checks 00–27 and B1–B7 pass before deployment.

This document contains no SQL implementation. One initial core-schema migration exists separately; RLS policies and privileged functions remain unimplemented. No Supabase project or database has been modified.
