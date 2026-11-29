# MEDISLOT — Multi-Clinic Appointment Management

MEDISLOT is a Week 1 healthcare appointment-management prototype for patients, doctors and clinic administrators. It supports clinic discovery, doctor/service availability, appointment booking and lifecycle management, doctor schedules, clinic administration, analytics and role-based transactional email notifications.

> **Delivery status (29 November 2026):** Core application work is implemented and the latest repository CI run passed. This documentation reconciliation is being prepared separately. The next planned activities are hosted database/deployment verification and the recorded demonstration video. Do not interpret existing deployment URLs or historical reports as proof that the latest source revision is deployed.

## Contents
- [Features](#features)
- [Architecture and technology](#architecture-and-technology)
- [Local setup](#local-setup)
- [Environment configuration](#environment-configuration)
- [Database and migrations](#database-and-migrations)
- [Development and verification](#development-and-verification)
- [Security and privacy](#security-and-privacy)
- [Email notifications](#email-notifications)
- [Project documentation](#project-documentation)
- [Known limitations and remaining delivery work](#known-limitations-and-remaining-delivery-work)

## Features

### Patient
- Browse clinics, doctors and services; filter discovery by city and specialization.
- View appointment availability calculated from clinic hours, doctor schedules, breaks, unavailability and existing bookings.
- Book appointments with idempotency protection.
- View appointment history and booking references; cancel or reschedule within clinic policy.

### Doctor
- Submit an onboarding and clinic-affiliation request.
- View assigned appointments and clinic affiliations.
- Manage weekly schedules, breaks and date-specific unavailability.
- Approve or reject appointments where clinic policy requires approval; mark visits completed or no-show when eligible.

### Clinic administrator
- Review doctor affiliation requests and manage clinic doctor rosters.
- Activate/deactivate clinic affiliations and configure service fees, durations and slot intervals.
- Manage clinic operating hours, booking confirmation mode and cancellation cutoff.
- View clinic-scoped appointments, reassign eligible appointments with an audit reason, and review operational analytics.
- View patient appointment history within clinics they administer.

## Architecture and technology

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, CSS, Phosphor Icons |
| Backend | Node.js 22+, Express 5, Zod |
| Identity and database | Supabase Auth, PostgreSQL 17, Row-Level Security |
| Database logic | PostgreSQL functions/RPCs and transactional constraints |
| Email | Nodemailer with configurable SMTP transport |
| Tests | Node.js native test runner and Supertest |

~~~mermaid
flowchart TD
    Browser[React / Vite browser client]
    API[Express REST API]
    Auth[Supabase Auth]
    DB[(Supabase PostgreSQL)]
    SMTP[Configured SMTP provider]
    Browser --> API
    Browser --> Auth
    API --> Auth
    API --> DB
    API --> SMTP
~~~

The browser uses the Supabase publishable key. Privileged database operations remain server/database-side; never expose a Supabase service-role key in browser code.

## Local setup

### Prerequisites
- Node.js 22 or later
- npm 10 or later
- A Supabase project with the required schema migrations applied

### Install dependencies

~~~bash
git clone https://github.com/akashprabhu683/medislot.git
cd medislot
npm install
cd server
npm install
cd ../client
npm install
~~~

### Configure the environment

Create server/.env from server/env.example and client/.env from client/.env.example. Keep credentials in ignored local environment files.

### Start the application

Terminal 1:

~~~bash
cd server
npm run dev
~~~

Terminal 2:

~~~bash
cd client
npm run dev
~~~

Local URLs:
- Frontend: http://localhost:5173
- API: http://localhost:5000
- Health check: http://localhost:5000/api/v1/health

The frontend Vite development proxy forwards /api/* requests to the local API.

## Environment configuration

### Server — server/.env

| Variable | Required | Purpose |
|---|---:|---|
| NODE_ENV | No | development, test or production |
| PORT | No | API port; defaults to 5000 |
| CLIENT_URL | Yes for browser use | Primary trusted frontend origin |
| CORS_ORIGINS | No | Additional comma-separated trusted origins |
| SUPABASE_URL | Yes for database/Auth integration | Supabase project URL |
| SUPABASE_PUBLISHABLE_KEY | Yes for database/Auth integration | Browser-safe/publishable Supabase key used by server client |
| SUPABASE_SERVICE_ROLE_KEY | Only for approved server maintenance tasks | Server-only privileged key; never place in frontend variables |
| RATE_LIMIT_WINDOW_MS | No | Rate-limit window; default 900000 ms |
| RATE_LIMIT_MAX | No | Request limit per window; default 100 |
| SMTP_HOST | Optional | SMTP relay hostname |
| SMTP_PORT | No | SMTP port; defaults to 587 |
| SMTP_USER | Required when SMTP enabled | SMTP login |
| SMTP_PASS | Required when SMTP enabled | SMTP credential |
| SMTP_FROM | No | Verified sender email address |
| SMTP_FROM_NAME | No | Sender display name; defaults to Medislot |

SMTP is optional at runtime. If it is not configured, email dispatch is safely skipped. If SMTP variables are supplied, configure SMTP_HOST, SMTP_USER and SMTP_PASS together. Never commit SMTP credentials or include them in issue reports.

### Client — client/.env

| Variable | Required | Purpose |
|---|---:|---|
| VITE_SUPABASE_URL | Yes | Supabase project URL |
| VITE_SUPABASE_PUBLISHABLE_KEY | Yes | Browser-safe publishable/anon key |
| VITE_API_BASE_URL | No | Optional API URL; leave empty for the Vite local proxy |

Only public/publishable values belong in VITE_* variables.

## Database and migrations

SQL migrations are version-controlled in supabase/migrations/. Apply them only after reviewing the migration plan and confirming the target project. Do not assume the hosted Supabase project is synchronized with the repository: hosted migration state and demo-account state are part of the remaining deployment verification.

The schema uses RLS and scoped database functions for tenant separation. Booking operations re-check availability and enforce conflict/idempotency rules transactionally; frontend checks alone are not trusted as the final booking guard.

Useful local commands (from the repository root):

~~~bash
npx supabase migration list
npx supabase db diff
~~~

These commands inspect local/linked migration state depending on Supabase CLI configuration. Before any remote mutation, explicitly inspect the linked project, review the proposed changes and obtain approval. Do not run db push, migration up --remote, seed operations or other hosted writes as part of ordinary local setup.

## Development and verification

Backend tests:

~~~bash
cd server
npm test
~~~

Client lint/build (from client/):

~~~bash
npm run lint
npm run build
~~~

The current CI workflow is the authoritative automated check for the committed revision. At commit 0b9a8333f84eacaf9cf90705d91f699dd98259e6, GitHub Actions run #353 completed successfully with all four jobs passing: database migration/fail-closed checks, server tests, Phase 2 hosted-provisioning fixture validation, and client production build.

Historical test-count documents in this repository may refer to older snapshots. Do not quote their old totals as the current suite count; use the latest CI run and current test output.

## Security and privacy

- Keep service-role and SMTP credentials server-side and out of source control.
- Enforce role and clinic scope in API/database authorization, not only in frontend route visibility.
- Patients can access only their own private appointment records.
- Doctors and clinic administrators are restricted by their authorized affiliations/clinic scope.
- Use synthetic demo identities and records only. Do not use real patient health information in screenshots, seed data or demonstrations.
- Do not treat MEDISLOT as a certified clinical system or production medical-record platform.

## Email notifications

The backend uses Nodemailer and an optional SMTP transport. Notifications are dispatched asynchronously after relevant appointment operations; mail failures are isolated from the appointment transaction and must not undo a successful booking or lifecycle change.

Implemented event coverage includes booking, rescheduling, cancellation, approval and rejection notifications. Recipients are resolved from trusted patient, assigned-doctor and active clinic-administrator records, with clinic scoping and duplicate-recipient suppression. The patient, doctor and clinic-admin interfaces explain that email is a registered notification channel; the UI does not guarantee delivery.

SMTP configuration in the hosted backend has been reported as completed, but a real end-to-end inbox delivery test has not yet been recorded. SMTP acceptance is not proof of inbox delivery. Verify provider activity and the destination inbox using synthetic demo accounts before claiming live delivery is confirmed.

## Project documentation

| Document | Purpose |
|---|---|
| [API documentation](docs/API-DOCUMENTATION.md) | REST endpoints, request/response contracts and notification behavior |
| [Assignment compliance report](docs/25-WEEK1-ASSIGNMENT-COMPLIANCE-REPORT.md) | Current implementation-to-requirement status and evidence |
| [Hosted deployment readiness](docs/26-HOSTED-DEPLOYMENT-READINESS-REPORT.md) | Deployment verification checklist and outstanding checks |
| [Integrated workflow report](docs/33-WEEK1-INTEGRATED-WORKFLOW-VERIFICATION.md) | Workflow and CI verification evidence |
| [Demo guide](docs/34-WEEK1-DEMO-GUIDE.md) | Operator setup and presentation walkthrough |
| [Demo video script](docs/DEMO-VIDEO-SCRIPT.md) | Recording outline; it is not the recorded video |
| [Test cases and results](docs/TEST-CASES-AND-RESULTS.md) | Test catalogue and latest evidence notes |
| [Individual contribution](docs/INDIVIDUAL-CONTRIBUTION.md) | Summary of engineering contributions |
| [UI evidence](docs/UI-EVIDENCE.md) | Screenshots and wireframe inventory |
| [ERD diagrams](docs/erd/) | Database relationship diagrams |

## Known limitations and remaining delivery work

1. **Deployment:** The latest source revision has not yet been confirmed deployed to the hosted frontend/backend. Verify hosted migration state, required environment variables, service health and browser workflows before presenting the current revision as live.
2. **Email delivery:** SMTP code and configuration are present, but end-to-end inbox delivery remains unverified.
3. **Demo video:** The recording script exists; the actual video file still needs to be recorded and added to the submission package.
4. **Live reassignment demonstration:** The reassignment API/RPC is covered by automated tests. The current demo doctor data may not satisfy the same-specialization precondition for a live reassignment scenario; do not bypass that validation just to make the demo work.
5. **Payments and telehealth:** Payment gateway and telehealth integrations are outside the implemented Week 1 prototype. Consultation fees are informational/configurable; no payment processing is performed.

The project should be marked submission-ready only after the assignment PDF is checked against the final implementation, deployment is verified, email delivery claims are appropriately qualified, and the recorded demonstration artifact is produced.
