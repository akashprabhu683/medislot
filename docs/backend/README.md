# Backend foundation

Status: **Implemented foundation; feature APIs are not yet enabled**

## Runtime architecture

- Express 5 API, versioned under `/api/v1`.
- Zod environment parsing and validation. Supabase URL and publishable key must be supplied together.
- Helmet security headers, explicit CORS allowlist, JSON body-size limit and global rate limit.
- Supabase Auth access-token verification using the Supabase project URL and publishable/anon key.
- Consistent JSON error responses and a not-found handler.
- Graceful HTTP server shutdown on SIGINT/SIGTERM.
- Client API helper that obtains the current Supabase access token and attaches it to API requests.
- Browser email/password sign-up, sign-in, session persistence, sign-out and password recovery, including the recovery-session password update screen. See [authentication setup](../authentication.md).

## Available endpoints

### `GET /api/v1/health`

Returns API status, timestamp and whether Supabase Auth configuration is present. It does not return environment values, credentials or database contents. This is a process/configuration health endpoint, not a full database readiness check.

### `GET /api/v1/auth/me`

Requires `Authorization: Bearer <supabase_access_token>`. The API verifies the token with Supabase Auth and returns only the authenticated user's Auth ID and email. It does not trust a user ID supplied in the request body.

## Environment

Copy `server/env.example` to `server/.env` and configure the Supabase URL and publishable key. The server key is intentionally not used for ordinary identity verification.

Copy `client/.env.example` to `client/.env` when configuring browser-side Supabase features. Browser variables must never contain a Supabase service-role key.

Allowed browser origins are taken from `CORS_ORIGINS` (comma-separated) or default to `CLIENT_URL`. Add deployed frontend origins explicitly; do not use a wildcard in production.

## Commands

Server:

```powershell
cd server
npm ci
npm test
npm run dev
```

Client:

```powershell
cd client
npm ci
npm run build
npm run dev
```

The Vite development server proxies `/api` to `http://localhost:5000`.

## Automated tests and CI

The server test suite uses Node's built-in test runner and real ephemeral HTTP servers. It covers health response shape, 404 behavior, missing and invalid bearer tokens, verified identity response and rejected CORS origins.

GitHub Actions runs server tests, frontend ESLint and a client production build for pushes and pull requests targeting `main`.

## Security boundaries and outstanding work

This foundation deliberately does not claim to implement clinic authorization or tenant RLS. Authentication answers **who is signed in**; authorization must separately establish **which clinic, doctor, patient or organization the user may access**.

The following are intentionally not enabled until the physical schema and role catalogue are finalized:

- Profile bootstrap and role assignment.
- Patient/doctor/clinic registration workflows.
- Clinic, doctor, speciality and availability search.
- Appointment creation, cancellation, slot claiming and waitlist operations.
- Clinic/organization tenant authorization and RLS policies.
- Document upload, verification, notification and review workflows.

Do not add guessed table names, fields, role keys or appointment states to make these routes appear complete. Implement booking as a database transaction with concurrency-safe constraints/functions; a frontend availability check is not sufficient.

Before production, configure trusted proxy behavior for the hosting platform, review rate-limit strategy for multiple instances, configure secrets in the deployment environment, test Auth/RLS with separate user roles, and run the mandatory project pre-launch security toolkit.
