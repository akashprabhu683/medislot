# Physical Database Design Review — 04: Clinic Hours and Doctor Availability

Status: **Review specification — not SQL**
Scope: clinic operating sessions and exceptions, doctor schedules and exceptions, breaks, unavailability, and service-specific schedules.

This document follows the approved scheduling ERD. The ERD explicitly identifies the primary-key and foreign-key columns listed below. Date, time, recurrence, status, and other scheduling attributes are not shown in that diagram; they are therefore recorded as design requirements to resolve, not as already-approved columns.

## 1. Table specifications

### clinic_operating_sessions

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |

Represents a regular operating session belonging to a clinic.

**Proposed integrity**
- Index `clinic_id`.
- Prevent overlapping active sessions for the same clinic and effective day/date range. The exact constraint depends on the recurrence and validity model.

**Deferred:** weekday/recurrence representation, opening and closing times, effective-from/to dates, active state, timezone source, and whether sessions may cross midnight.

### clinic_operating_exceptions

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| clinic_id | uuid | No | FK → `clinics.id` | ERD |

Represents a clinic-specific override to its regular operating sessions.

**Proposed integrity**
- Index `clinic_id`.
- Define deterministic precedence when exception dates overlap; ideally prevent ambiguous overlapping exceptions for the same clinic.

**Deferred:** exception date or date range, exception type (for example, closure or altered hours), reason, creation/approval metadata, and cancellation state.

### clinic_operating_exception_sessions

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| exception_id | uuid | No | FK → `clinic_operating_exceptions.id` | ERD |

Contains the operating sessions that apply under a clinic exception.

**Deferred:** session start/end time, ordering, and any session label. A closure exception may legitimately have zero child sessions; do not impose a minimum-one-session rule without confirming the lifecycle semantics.

### doctor_schedules

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_clinic_id | uuid | No | FK → `doctor_clinics.id` | ERD |

Defines regular availability for one doctor-clinic affiliation.

**Proposed integrity**
- Index `doctor_clinic_id`.
- Prevent overlapping active schedule definitions for the same affiliation and recurrence scope.

**Deferred:** recurrence/day, start/end time, effective dates, slot duration, booking interval, timezone behavior, and schedule activation/versioning.

### doctor_schedule_breaks

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_schedule_id | uuid | No | FK → `doctor_schedules.id` | ERD |

Represents breaks within a regular doctor schedule.

**Proposed integrity**
- Index `doctor_schedule_id`.
- Validate that each break lies within its parent schedule's time window and that breaks do not overlap, unless overlapping records have an explicit meaning.

**Deferred:** break start/end time, label/reason, and whether breaks repeat with the parent schedule.

### doctor_schedule_exceptions

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_clinic_id | uuid | No | FK → `doctor_clinics.id` | ERD |

Represents a date-specific or period-specific override for a doctor-clinic affiliation.

**Proposed integrity**
- Index `doctor_clinic_id`.
- Prevent ambiguous overlapping exceptions for the same affiliation unless precedence is explicitly defined.

**Deferred:** date/date range, exception type, reason, approval state, and precedence against regular schedules.

### doctor_schedule_exception_sessions

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| exception_id | uuid | No | FK → `doctor_schedule_exceptions.id` | ERD |

Contains the replacement sessions for a doctor schedule exception.

**Deferred:** session start/end time and other session attributes. An exception representing complete unavailability may have no child sessions.

### doctor_schedule_exception_breaks

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| exception_session_id | uuid | No | FK → `doctor_schedule_exception_sessions.id` | ERD |

Contains breaks within an exception session.

**Proposed integrity**
- Index `exception_session_id`.
- Validate each break against its parent exception session and prevent unintended overlap.

**Deferred:** break start/end time and label/reason.

### doctor_unavailability

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_id | uuid | No | FK → `doctors.id` | ERD |
| doctor_clinic_id | uuid | Yes | FK → `doctor_clinics.id` | ERD |

Represents a doctor's unavailable period. A null `doctor_clinic_id` indicates doctor-wide scope; a non-null value scopes the record to one affiliation, as suggested by the ERD relationship.

**Proposed integrity**
- Index `doctor_id` and `doctor_clinic_id`.
- Enforce that a non-null `doctor_clinic_id` belongs to the same `doctor_id`. Independent foreign keys do not guarantee this ownership match; use a composite FK or trusted database enforcement.
- Prevent duplicate or conflicting active unavailability records where their scope and periods overlap, subject to the finalized overlap policy.

**Deferred:** start/end timestamps, reason/category, all-day flag, approval state, creator, and cancellation metadata.

### doctor_clinic_service_schedules

| Column | Type | Null | Rule | Status |
|---|---|---:|---|---|
| id | uuid | No | PK | ERD |
| doctor_clinic_service_id | uuid | No | FK → `doctor_clinic_services.id` | ERD |

Represents schedule overrides or availability specific to one service offered by a doctor at a clinic.

**Proposed integrity**
- Index `doctor_clinic_service_id`.
- Define whether these records replace, narrow, or supplement the parent doctor schedule. Booking availability must not be calculated by blindly adding service and doctor schedule windows.

**Deferred:** recurrence, date/time windows, effective dates, service-specific slot duration, and override/merge semantics.

## 2. Relationship and integrity matrix

| Parent | Child | ERD relationship | Key integrity concern |
|---|---|---|---|
| Clinic | Clinic operating sessions | One-to-many | Sessions stay within clinic scope |
| Clinic | Clinic operating exceptions | One-to-many | Exception date/precedence is unambiguous |
| Clinic operating exception | Exception sessions | One-to-many | Child sessions belong to one exception |
| Doctor-clinic affiliation | Doctor schedules | One-to-many | Schedule is affiliation-scoped |
| Doctor schedule | Schedule breaks | One-to-many | Breaks fit inside parent session |
| Doctor-clinic affiliation | Schedule exceptions | One-to-many | Exception is affiliation-scoped |
| Doctor schedule exception | Exception sessions | One-to-many | Replacement sessions belong to one exception |
| Exception session | Exception breaks | One-to-many | Breaks fit inside exception session |
| Doctor | Unavailability | One-to-many | Doctor-wide or affiliation-specific scope |
| Doctor-clinic affiliation | Unavailability | Optional one-to-many | If scoped, affiliation must belong to same doctor |
| Doctor-clinic service | Service schedules | One-to-many | Service schedule stays within service scope |

## 3. Availability calculation rules

The following are implementation rules to preserve when the full scheduling semantics are finalized:

1. Resolve the clinic's local timezone before interpreting local operating times.
2. Start with the clinic's regular operating sessions; apply the matching clinic exception for the requested date.
3. Resolve the doctor's regular schedule for the specific doctor-clinic affiliation; apply the matching doctor schedule exception.
4. Subtract regular and exception-session breaks as applicable.
5. Subtract doctor-wide unavailability and any unavailability scoped to the current affiliation.
6. Apply service-specific availability according to its finalized replace/narrow/supplement semantics.
7. Intersect the resulting doctor availability with clinic operating hours. A doctor must not be bookable while the clinic is closed.
8. Generate candidate slots using the finalized service duration, interval, buffers, and booking rules.
9. Re-check availability transactionally when creating an appointment. A previously displayed slot is not a reservation and may have been taken by another user.

These rules do not define the final appointment locking/overlap mechanism; that belongs in the booking integrity and migration stage.

## 4. Security and operational controls

- Clinic schedule changes must be restricted to authorized administrators for that clinic.
- Doctor availability and unavailability changes must be restricted to the doctor or authorized clinic staff according to the approved role matrix.
- RLS must validate tenant scope through the doctor-clinic affiliation, not merely trust a client-supplied clinic ID.
- Use trusted server/database logic for cross-table ownership validation and schedule overlap checks.
- Record who changed schedules and when once the audit requirements are finalized.
- Avoid hard-deleting schedule records that are referenced by historical appointments; use versioning or archival semantics where required.

## 5. Technical implementation items before SQL generation

1. Exact PostgreSQL representation of weekly recurrence and effective date ranges.
2. DST ambiguous-time UX and overnight-session normalization.
3. Exact break/session column types and validation constraints.
4. Schedule versioning when recurring schedules change after future bookings exist.
5. Exact duration/interval/buffer bounds and conflict-range representation.
6. Database-native overlap constraint versus rigorously tested locking strategy.
7. Final RLS expressions, FK delete actions and retention rules.

## 6. Approved scheduling decisions — authoritative reconciliation

The previously deferred business semantics are now approved and specified in [12 — Approved Business Schema and Workflow Specification](12-approved-business-schema-and-workflow-specification.md):

- Clinic timezone is an IANA identifier. Recurring clinic/doctor schedules are weekly, with local start/end times and inclusive effective date ranges.
- Actual appointments and dated exceptions use absolute instants/date-scoped records; appointments retain a clinic timezone snapshot.
- Reject nonexistent DST wall-clock times; ambiguous times require an explicit deterministic offset/fold choice.
- Each doctor/service may configure duration, interval and buffer. Initial defaults: 30 minutes, 30 minutes and zero minutes respectively. Service values override doctor-clinic defaults.
- Clinic closure overrides regular clinic hours; altered-hours exception replaces regular sessions for that date.
- Doctor exception replaces recurring doctor sessions for that date. Breaks and doctor unavailability are subtracted.
- Service-specific schedules narrow, never expand, doctor availability.
- Final availability is the intersection of clinic and doctor availability; no doctor schedule can make a closed clinic bookable.
- Doctors may publish overlapping schedules across clinics, but active appointments/holds are exclusive doctor-wide across clinics, including buffers.

The following remain engineering choices rather than unresolved business decisions: exact recurrence columns/types, overnight-session normalization, DST UI handling, schedule versioning, overlap constraint/locking mechanism and FK/RLS implementation.

## 7. Review outcome

All eleven scheduling tables and their relationships from the approved ERD are represented. Only the primary and foreign keys shown in the ERD are treated as explicit schema facts. Scheduling business semantics are approved and reconciled in document 12; exact PostgreSQL attributes, constraints, schedule versioning and executable RLS remain technical implementation work. **No migration SQL is generated by this document.**
