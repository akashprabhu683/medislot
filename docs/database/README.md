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

## Current status

| Workstream | Status |
|---|---|
| ERD relationship inventory | Documented — 44 unique tables |
| Physical design reviews | Six review documents committed |
| Cross-table integrity audit | Documented |
| ERD-confirmed PK/FK inventory | Consolidated |
| Assignment requirements traceability | Documented against FULLSTACK_TASK1.pdf |
| Approved business attributes and workflow semantics | Documented in document 12; exact PostgreSQL types/constraints still require engineering review |
| Business decisions and appointment lifecycle | Approved and reconciled in documents 11–12 |
| Final FK delete actions and indexes | Partially proposed; require finalization |
| Role/tenant authorization matrix | Approved design intent documented in document 13; executable RLS remains pending |
| SQL migrations | Not generated |
| Supabase application | Not modified by these documentation commits |

## Important implementation boundary

Do not treat a relationship diagram or assignment brief as a complete physical schema. The ERDs show the 44-table structure and key/FK columns. FULLSTACK_TASK1.pdf defines product capabilities and quality requirements, but leaves important physical attributes, lifecycle transitions, scheduling semantics and authorization details to the implementation team.

The canonical inventory records only what the ERDs establish. The assignment traceability document maps required features to existing data domains and separates core Week 01 scope from optional/advanced extensions. Executable migrations must be generated from a completed column-level specification and reviewed decisions, not guessed fields or placeholder state machines.

## Recommended next implementation action

Resolve the decision register in [10 — Assignment requirements traceability](10-assignment-requirements-traceability.md). Then complete the column-level schema and role/tenant authorization matrix. Only after review should ordered SQL migrations, RLS policies, transactional booking functions and database integration tests be generated and applied to a disposable Supabase environment first.
