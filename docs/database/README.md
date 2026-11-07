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
- [16 — Table-by-table RLS and privileged operation matrix](16-rls-and-privileged-operation-matrix.md)
- [17 — Week 01 migration scope, dependency order and verification plan](17-week01-migration-scope-and-order.md)
- [18 — DDL implementation baseline and final technical decisions](18-ddl-implementation-baseline.md)
- [19 — Existing Express API to database contract](19-existing-api-database-contract.md)
- [20 — Database integration testing guide](20-database-integration-testing-guide.md)
- [21 — Synthetic seed and provisioning instructions](21-synthetic-seed-and-provisioning-instructions.md)
- [22 — Database security audit and verification report](22-database-security-audit-and-verification-report.md)
- [23 — Deployment readiness and requirements traceability](23-deployment-readiness-and-requirements-traceability.md)

## Current status

| Workstream | Status |
|---|---|
| ERD relationship inventory | 44 original conceptual tables + 2 technical-support additions (46 total) documented |
| Assignment requirements and business decisions | Mapped; decisions 01–16 approved and verified |
| Physical column/type proposal | Document 14; doctor-clinic defaults implemented in migration 17 |
| RLS and privileged operations | Base RLS policies and public discovery views migrated; lifecycle commands and full tenant-negative tests verified |
| Week 01 core/deferred migration scope | Finalized in document 17 |
| Dependency order, test gates and rollback plan | Defined in documents 09, 17, and 20 |
| DDL engineering decisions | Finalized in documents 18 and 22 |
| SQL migrations | 17 ordered migration files under `supabase/migrations/` |
| Integration & Concurrency Tests | Complete test battery passing (schema, schedule management, 20-case lifecycle & RLS, multi-connection concurrency) |
| Synthetic Seed Data | Fully reproducible multi-clinic demo seed in `supabase/seed.sql` |
| CI Pipeline | Automated PostgreSQL 17 migrations, schema/RLS assertions, integration tests, concurrency races, server tests, client lint & build |
| Supabase database | Production untouched; disposable local/CI verified |

## Implementation boundary

The 46-entity model is the complete documented architecture catalogue, not the required Week 01 migration count. Document 17 defines the minimum core migration set and explicitly defers organization onboarding, credential documents, service-specific schedules, notifications/reminders, waitlists and reviews. Deferred modules must not block the assignment's core booking workflow.

Patient booking is authenticated-only. Every patient row links to exactly one authenticated profile. Clinic is the Week 01 authorization boundary; only patient, doctor and clinic_admin are application roles. Doctor-wide buffered overlap across clinics, idempotency, pending holds and atomic appointment history are core integrity requirements.

Engineering defaults are finalized in document 18. Sixteen SQL migrations currently define the core schema, RLS/public discovery, patient and doctor onboarding, availability, atomic booking, approval/rejection, cancellation, rescheduling, completion/no-show, pending expiry, affiliation review, schedule and policy management, and clinic-admin analytics. A duplicate core-schema migration was removed. The PostgreSQL 17 migration workflow passed on commit `5309e3478aed16bfafaf885d5a1d5b0bc00b8de1`, including creation of the minimal Supabase Auth fixture, application of all 16 migrations, and core-schema/fail-closed RLS assertions. This is baseline migration validation only; parallel booking/concurrency tests, complete tenant-negative tests, and end-to-end RPC behavior tests remain outstanding. Supabase has not been modified. Applying migrations to the connected/live Supabase project requires separate explicit authorization.
