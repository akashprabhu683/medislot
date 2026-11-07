# MEDISLOT Database Documentation

This directory contains the database design and migration-readiness artifacts for MEDISLOT.

## Source ERDs

- [01 — Identity and clinics](../erd/01-identity-and-clinics.mmd)
- [02 — Scheduling](../erd/02-scheduling.mmd)
- [03 — Appointments and workflows](../erd/03-appointments-and-workflows.mmd)

## Physical design reviews

1. [Identity and roles](01-identity-physical-design-review.md)
2. [Organizations and clinics](02-organizations-and-clinics-physical-design-review.md)
3. [Specializations, doctor affiliations and verification](03-doctor-affiliations-and-verification-physical-design-review.md)
4. [Clinic hours and doctor availability](04-clinic-hours-and-doctor-availability-physical-design-review.md)
5. [Patient booking and appointment integrity](05-patient-booking-and-appointment-integrity-review.md)
6. [Waitlist, notifications, reviews and audit logging](06-waitlist-notifications-reviews-and-audit-physical-design-review.md)

## Consolidated specifications

- [07 — Consolidated database audit and migration readiness](07-consolidated-database-audit-and-migration-readiness.md)
- [08 — Canonical 44-table ERD column inventory](08-canonical-schema-column-inventory.md)
- [09 — Migration architecture and execution plan](09-migration-architecture-and-execution-plan.md)
- [10 — Internship assignment requirements traceability and scope audit](10-assignment-requirements-traceability.md)
- [11 — Business decision register](11-business-decision-register.md)
- [12 — Approved business schema and workflow specification](12-approved-business-schema-and-workflow-specification.md)
- [13 — Role, tenant authorization and workflow matrix](13-role-tenant-authorization-matrix.md)
- [14 — Week 01 physical schema specification](14-physical-schema-specification.md)
- [15 — Technical decisions and RLS security design](15-technical-decisions-and-rls-security-design.md)

## Current status

| Workstream | Status |
|---|---|
| ERD relationship inventory | Documented — 44 original conceptual tables + 2 technical-support additions (46 total) |
| Physical design reviews | Six review documents committed |
| Cross-table integrity audit | Documented |
| ERD-confirmed PK/FK inventory | Consolidated |
| Assignment requirements traceability | Documented against FULLSTACK_TASK1.pdf |
| Approved business attributes and workflow semantics | Approved in documents 11–12 |
| Role/tenant authorization intent | Documented in document 13; executable RLS pending |
| Week 01 physical column/type proposal | Documented in document 14; review gates remain |
| FK delete actions and indexes | Proposed in document 14; require final technical approval |
| Booking concurrency strategy | Proposed doctor-wide buffered claim table + PostgreSQL range exclusion; disposable-database proof pending |
| Idempotency | Dedicated idempotency_requests table proposed for booking and mutation retries |
| RLS/security design | Table-group policy intent documented in document 15; executable policies and negative tests pending |
| SQL migrations | Not generated |
| Supabase application | Not modified |

## Important implementation boundary

The ERDs and document 08 define the original 44-table conceptual model plus two technical-support additions: doctor_booking_claims and idempotency_requests. Documents 11–13 record approved business decisions and authorization intent. Document 14 proposes Week 01 physical columns, types, constraints, indexes and FK actions. Document 15 recommends the database-level concurrency model, idempotency design, schedule-change behavior, retention defaults and table-group RLS/security boundaries.

Documents 14–15 are technical proposals, not executable DDL. Patient booking identity is now approved as authenticated-only: every patient row must link to one authenticated profile, and guest booking is out of scope. Engineering details such as exact exclusion-constraint syntax, RLS expressions, grants and privileged function hardening must be proven in a disposable database. Deferred modules must not block the Week 01 core workflow.

No SQL is included in these specifications. Do not generate placeholder migrations or apply changes to Supabase before the physical and security review gates are approved.

## Recommended next implementation action

Review documents 14–15 and confirm the patient booking identity rule. Next finalize exact RLS expressions, grants and privileged-function implementation. Only after explicit approval of those gates should ordered SQL migrations and database tests be generated for a disposable Supabase environment. Applying anything to the user's live Supabase project requires separate explicit authorization.
