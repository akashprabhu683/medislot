# MEDISLOT

MEDISLOT is a multi-clinic healthcare discovery and appointment-booking application. The project is being developed with a React/Vite client, an Express API and Supabase (PostgreSQL, Auth and Storage).

## Repository layout

```text
client/                 React + Vite application
server/                 Express API
docs/
  database/             Approved schema reviews and migration planning
  erd/                  Approved Mermaid relationship diagrams
```

## Prerequisites

- Node.js 22 or later
- npm
- A Supabase project for backend integration

## Local development

Install dependencies in each application directory:

```powershell
cd client
npm install
npm run dev
```

In a second terminal:

```powershell
cd server
npm install
npm run dev
```

The API health endpoint is:

```text
GET http://localhost:5000/api/v1/health
```

The Vite client runs on its default development port (normally `5173`). Configure the API's allowed client origin using the server environment variable described below.

## Environment configuration

Create a local `.env` file in `server/`:

```dotenv
PORT=5000
CLIENT_URL=http://localhost:5173
```

Create a local `.env` file in `client/` only when client-side Supabase integration is being configured:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Use the publishable/anon key only in the browser. **Never expose a Supabase service-role key through a `VITE_*` variable or commit secrets to Git.** Keep privileged credentials exclusively in a trusted server environment.

## Current implementation status

- [x] React/Vite project setup
- [x] Express API health endpoint
- [x] Initial responsive MEDISLOT patient-facing landing and discovery interface
- [x] Multi-clinic database relationship design and review documentation
- [ ] Supabase schema migrations (blocked until the complete approved physical column specification is available)
- [ ] Authentication and role-based access
- [ ] Live clinic, doctor and speciality search
- [ ] Availability calculation and transactional appointment booking
- [ ] Patient and clinic dashboards
- [ ] Database RLS, Storage policies and security test suite

The landing-page search currently collects criteria in the UI and clearly reports that live search is not connected yet. It does not create bookings or display fabricated clinic results.

## Database design documentation

Start with [the database documentation index](docs/database/README.md). The approved ERDs are in `docs/erd/`.

The 44-table inventory records columns explicitly confirmed by the ERDs. It is not a complete physical schema and must not be treated as executable SQL. Do not generate or apply migrations by guessing missing business attributes, constraints or lifecycle values.

## Security baseline

- Keep secrets out of source control and browser bundles.
- Enforce authorization on the server/database; hiding UI controls is not authorization.
- Use Supabase Row Level Security for tenant-scoped data.
- Use database transactions and concurrency-safe constraints for appointment booking.
- Test migrations and policies against a disposable/staging Supabase project before production.
