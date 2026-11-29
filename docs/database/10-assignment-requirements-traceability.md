> **Historical design-stage traceability document.** This file records an earlier requirements/schema planning phase and contains statements such as “profile bootstrap outstanding”, “RLS must be finalized” and “physical schema decisions still require review” that are no longer a reliable description of the current implementation. Do not use those old status labels as current project status. Current implementation evidence is summarized in `docs/25-WEEK1-ASSIGNMENT-COMPLIANCE-REPORT.md`; database schema/migration execution state for the hosted project must be verified separately before deployment. The business-policy and authorization design sections remain useful as design history, not as a live checklist.

---

# MEDISLOT — Assignment Requirements Traceability and Scope Audit

Status: **Source requirements mapped; physical schema decisions still require review**
Authoritative source: **FULLSTACK_TASK1.pdf — November Internship Batch, Week 01, MEDISLOT**
Source supplied in the project conversation on 2026-11-07.
Database target: Supabase PostgreSQL
Tenant model retained from prior approved project decision: **multiple clinics**; a clinic may optionally belong to an organization.

## 1. Purpose and authority

This document maps the internship assignment to the existing MEDISLOT design. The assignment is authoritative for the Week 01 deliverable. The existing ERDs and physical-design reviews remain the source for the previously designed multi-clinic structure, but must be checked against the assignment before implementation.

The assignment's eight suggested tables are a minimum conceptual guide, not a requirement to use exactly eight tables. The existing 44-table design is more comprehensive. It must not be expanded further without a requirement, and tables that support advanced workflows should be prioritized according to the seven-day submission scope.

No database migrations or live Supabase schema changes are authorized by this requirements audit.

## 2. Confirmed product scope

### Required actors

The assignment explicitly defines three primary roles:

1. **Patient** — registration, discovery, booking, appointment management, history and status.
2. **Doctor** — appointment viewing, schedule/availability management, patient appointment information and consultation completion.
3. **Clinic administrator** — clinic/doctor/patient management, appointment oversight, schedules, booking policies and analytics.

The assignment does not specify a platform-wide super-administrator or organization-administrator workflow. Existing organization and organization-admin structures must therefore be treated as multi-clinic architecture extensions, not as required Week 01 user-facing roles. Do not expose a fourth role or grant organization-wide permissions without a separate approved requirement.

### Required functional capabilities

| Requirement | Assignment evidence | Existing design area | Status / implementation note |
|---|---|---|---|
| Secure registration, login, logout and password reset | Module 1 | profiles, roles, user_roles; Supabase Auth | Auth UI and token verification implemented; trusted patient profile bootstrap and authorization remain outstanding. Week 01 bookings require authenticated patients only. |
| Role-based protected access | Modules 1 and 6 | roles, user_roles, tenant assignments, RLS | Role catalogue and server/database enforcement must be finalized |
| Clinic and doctor discovery | Patient role; Module 2 | clinics, doctors, specializations, affiliations, services | Required; must use persisted records, not fabricated results |
| Doctor profile and consultation fee | Module 2 | doctors, doctor_specializations, doctor_clinic_services | Required attributes and ownership rules need final column specification |
| Clinic address/details | Module 2 | clinics, clinic_contacts | Required attributes need final column specification |
| Doctor working days/hours | Modules 2 and 3 | clinic sessions, doctor schedules, breaks and exceptions | Required; recurrence, timezone and exception precedence need final semantics |
| Real availability and slot generation | Module 3 | schedule tables, service schedules, reservations | Highest-priority feature; derive from persisted schedules and bookings |
| No duplicate/overlapping bookings | Module 3; evaluation | appointments, slot_reservations | Must be enforced transactionally in PostgreSQL, not only in frontend/API checks |
| Breaks and unavailable periods | Module 3 | schedule breaks, exceptions, doctor_unavailability | Required |
| Configurable consultation duration | Module 2 and 3 | doctor_clinic_services and service schedules | Required; exact slot interval/buffer semantics remain to be decided |
| Book/view/cancel/reschedule | Module 4 | appointments, history, cancellations, reservations | Required; transition and policy rules need final definition |
| Appointment reference number | Module 4 | appointments | Required business attribute; format and uniqueness to be specified |
| Appointment history | Module 4 | appointment_history | Required; append-oriented and updated atomically with appointment changes |
| Doctor daily/upcoming/history views | Doctor role | appointments and schedules | Required query/API behavior |
| Mark consultation completed | Doctor role | appointments, appointment_history | Required transition; actor and timestamp must be recorded |
| Admin doctor/patient management | Clinic administrator role | profiles, patients, doctors, clinic_admins | Required within authorized clinic scope |
| Assign/reassign appointments | Clinic administrator role | appointments and service affiliation | Required capability; reassignment rules and history semantics need definition |
| Admin analytics | Module 6 | appointments and related tables | Required counts and day/week statistics; compute from persisted data |
| Search/filter/sort/pagination | Module 6 | discovery and appointment query APIs | Required where appropriate |
| Email notifications | Module 5 | notifications, notification_logs, reminder settings | Explicitly optional; defer provider integration until custom SMTP is available |
| Private profile/supporting files | Technology stack | Supabase Storage; doctor_documents | Conditional only if the product actually requires uploads |
| Responsive UI, loading/empty/error states | Production requirements | React client | Required frontend quality gates |
| Persistent cloud data | Production requirements | Supabase PostgreSQL/Auth | Required; browser storage must not be the primary data store |

## 3. Appointment lifecycle — approved decisions

The appointment lifecycle is now finalized in [12 — Approved Business Schema and Workflow Specification](12-approved-business-schema-and-workflow-specification.md) and [11 — Business Decision Register](11-business-decision-register.md).

Canonical statuses: `pending`, `confirmed`, `cancelled`, `rejected`, `expired`, `rescheduled`, `completed`, `no_show`.

- Each clinic chooses `instant` or `doctor_approval` for new bookings.
- Assigned doctor or assigned-clinic administrator may approve/reject; clinic administrator has override authority.
- Rejection is terminal `rejected`; optional reason is retained.
- Pending approval holds the requested slot for 30 minutes, then expires and releases it.
- Rescheduling creates a linked replacement. In approval mode, the original remains confirmed until replacement approval; the approval transaction switches both records atomically.
- Patient cancellation cutoff defaults to 120 minutes and is clinic-configurable. Assigned-clinic administrators may override with a required reason.
- Assigned doctor or assigned-clinic administrator may mark no-show at least 15 minutes after start.
- Assigned doctor marks completion. Terminal states cannot be reopened through ordinary workflows.
- Every transition and corresponding history event commit atomically.

## 4. Booking and concurrency requirements

The assignment explicitly requires actual availability derived from clinic/doctor schedules and database records; exclusion of breaks and unavailable hours; configurable consultation durations; prevention of duplicate bookings; safe handling of overlapping concurrent booking attempts; and immediate availability refresh after a successful booking.

Implementation consequence:

- Availability shown to a patient is advisory until the booking transaction commits.
- The database must provide the final concurrency guard (for example, a suitable exclusion constraint on active time ranges or a locked canonical slot/claim model).
- The booking operation must re-check clinic hours, doctor schedule, exceptions, breaks, unavailability, service duration and existing active bookings inside the transaction.
- Reservation expiry, idempotency, cancellation and rescheduling must be consistent with the selected slot model.
- A concurrent integration test must prove that two requests for the same doctor/service/time cannot both succeed.

The business rules are approved: 30-minute default interval and duration, zero-minute default buffer, 30-minute pending hold and doctor-wide overlap protection across clinics. The exact PostgreSQL implementation (range exclusion versus a locked canonical slot/claim model) remains an engineering choice and must be concurrency-tested.

## 5. Multi-clinic model reconciliation

The user previously selected a multiple-clinic model. Retain it.

- A doctor may be affiliated with clinics through the existing doctor-clinic relationship.
- Clinic administrators must be scoped to their assigned clinic(s).
- A patient may discover and book across clinics.
- A booking must resolve to one specific clinic, doctor and offered service.
- Clinic operating hours and booking policies must be evaluated in the selected clinic's timezone.
- Organization grouping may remain as an optional structural extension, but the assignment does not require organization-level administration.
- No user may access another clinic's private patient/appointment data merely by knowing an identifier.

The three assignment roles are the user-facing role baseline. Existing organization_admins and organization registration workflows are not part of the minimum Week 01 acceptance criteria unless separately approved.

## 6. Existing 44-table design: scope classification

### Core Week 01 data domains

These are directly needed for the required working demonstration:

- profiles, roles, user_roles
- patients, doctors
- clinics, clinic_admins
- specializations and doctor/clinic associations
- doctor_clinics, doctor_clinic_services
- clinic operating sessions/exceptions
- doctor schedules, breaks, exceptions and unavailability
- appointments, appointment_history
- clinic_booking_policies
- slot_reservations if selected as the concurrency-safe booking mechanism

### Conditional / advanced domains

Implement only when the core workflows are complete and the behavior is specified:

- organizations, organization_admins and registration request workflows
- clinic contacts/facilities beyond the address/contact fields needed for discovery
- doctor verification and document workflows
- service-specific schedule overrides
- waitlist and waitlist offers
- notification delivery logs and reminder configuration (email itself is optional)
- doctor and clinic reviews
- extended audit and analytics support

This classification is a delivery priority, not an instruction to delete existing ERD tables. Any removal or redesign requires a separate impact review.

## 7. Security, privacy and reliability acceptance criteria

These are explicit assignment constraints:

- Never expose Supabase service-role credentials in the browser or source control.
- Enforce role and clinic scope in trusted server/database authorization, not only protected frontend routes.
- Patients may read only their own private appointment information.
- Doctors may read only appointments within their authorized clinic/service affiliations.
- Clinic administrators may manage only clinics they are assigned to.
- Validate all request inputs and handle expired sessions and failed requests safely.
- Use synthetic patient data only. Do not collect real medical records or sensitive health information.
- Persist users and appointments in Supabase; do not use localStorage/sessionStorage as the primary database.
- Keep appointment state and history consistent across dashboards.
- Test unauthorized cross-patient, cross-doctor and cross-clinic access.

The project is an educational software prototype, not a certified clinical system.

## 8. Seven-day delivery priorities

| Day | Required outcome | MEDISLOT implementation priority |
|---|---|---|
| 1 | Requirements, architecture, schema, ERD, wireframes | Requirements traceability, final schema decisions, ERD and UI flows |
| 2 | Login/registration and three dashboard layouts | Auth polish and responsive patient/doctor/admin shells |
| 3 | Supabase schema, auth, RBAC and database integration | Migrations, profile bootstrap, RLS and tenant tests |
| 4 | Availability, booking, concurrency, cancel/reschedule | Booking engine and database concurrency tests |
| 5 | Doctor schedules and admin management/analytics | Schedule management, appointment operations and reports |
| 6 | Integration, testing and email if selected | End-to-end, role-isolation, concurrency and responsive tests |
| 7 | Deployment, docs and demo | Production configuration, security toolkit, screenshots and demonstration |

The internship deadline supplied in the brief is **Sunday, 8 November 2026**. The schedule is therefore a compressed delivery plan; prioritize a secure, demonstrable core booking workflow over optional advanced features.

## 9. Decision closure and remaining engineering work

All business decisions required to scope the Week 01 database and core appointment workflows have been approved. The final answers are recorded in [11 — Business Decision Register](11-business-decision-register.md), reconciled in [12 — Approved Business Schema and Workflow Specification](12-approved-business-schema-and-workflow-specification.md), and mapped to authorization in [13 — Role, Tenant Authorization and Workflow Matrix](13-role-tenant-authorization-matrix.md).

The approved defaults include 30-minute consultation duration, 30-minute slot interval, zero buffer, 120-minute patient cancellation cutoff, 30-minute pending hold and no-show eligibility 15 minutes after appointment start. Per-doctor/service configuration, clinic IANA timezone, weekly recurrence/effective dates, exception precedence, doctor-wide cross-clinic appointment exclusivity, minimum profile fields, basic admin doctor approval and advanced-module deferrals are specified in document 12.

No business-policy decision remains open for the Week 01 core workflow. Exact SQL types, constraints, indexes, lock/exclusion strategy, RLS expressions, FK delete actions, retention and schedule versioning remain engineering design/review tasks. Do not generate migrations until those are reviewed.

## 10. Audit conclusion and next artifact

The assignment confirms the required application capabilities but does not provide a complete physical database schema or all workflow policies. The existing 44-table relationship model covers many required domains and several optional extensions.

**Completed artifacts:** decision register, approved business schema/workflow specification and role/tenant authorization matrix. The next phase is technical physical-design review, then separately authorized migrations, RLS policies, transactional functions and integration tests.

No SQL was generated and no Supabase database was modified for this audit.