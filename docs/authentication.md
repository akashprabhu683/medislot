# MEDISLOT Authentication Setup

Status: **Email/password authentication and password recovery UI implemented**

## What is implemented

- Email/password sign-up and sign-in through Supabase Auth.
- Persistent browser session and sign-out.
- Email-verification messaging when sign-up does not return an active session.
- Explicit signup confirmation redirect to the current MEDISLOT origin.
- Password-reset email request.
- Password-recovery callback handling and a new-password confirmation form.
- Authenticated API identity endpoint: `GET /api/v1/auth/me`.

Authentication establishes the signed-in identity. It does **not** yet grant patient, doctor, clinic-admin or organization-admin permissions. Tenant authorization and RLS remain blocked on the approved physical schema and final role catalogue.

## Local setup

1. Create or open the MEDISLOT Supabase project.
2. In **Project Settings → API**, copy the Project URL and the **Publishable key**. Do not use a secret/service-role key in the browser.
3. Copy the example environment files:

   ```powershell
   Copy-Item client/.env.example client/.env
   Copy-Item server/env.example server/.env
   ```

4. Set the browser values in `client/.env`:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   VITE_API_BASE_URL=
   ```

5. Set the API values in `server/.env`:

   ```dotenv
   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   RATE_LIMIT_WINDOW_MS=900000
   RATE_LIMIT_MAX=100
   ```

   Keep `VITE_API_BASE_URL=` empty for local development; Vite proxies `/api` to port 5000.

6. In separate PowerShell terminals:

   ```powershell
   cd client
   npm ci
   npm run dev
   ```

   ```powershell
   cd server
   npm ci
   npm run dev
   ```

7. Open `http://localhost:5173`. The API health endpoint is `http://localhost:5000/api/v1/health`.

Restart both development processes after changing environment variables. Never commit either `.env` file.

## Supabase dashboard configuration

In **Authentication → URL Configuration**:

- Set the Site URL to the deployed frontend's canonical origin when configuring a hosted environment.
- Add `http://localhost:5173` to Redirect URLs for local email confirmation and password recovery.
- Add the exact production frontend origin, for example `https://app.example.com`, to Redirect URLs.
- Add any stable staging origin separately. Avoid broad wildcard redirect patterns.

In **Authentication → Providers → Email**:

- Ensure the Email provider is enabled.
- Decide whether email confirmation is required. If enabled, users must verify their email before password sign-in succeeds.
- Confirm the password recovery email template uses the Supabase recovery link variable (normally `{{ .ConfirmationURL }}`) and does not point users to an unrelated site.

The app requests both signup email confirmation and password recovery with `window.location.origin` as the redirect destination. Supabase must allow that exact origin in Redirect URLs. During local development, this should be `http://localhost:5173`. On return from password recovery, the Supabase client detects the recovery session from the URL and emits the `PASSWORD_RECOVERY` event; MEDISLOT then displays the new-password form. Set the Supabase Site URL to the MEDISLOT frontend's canonical URL for the environment, not to another project such as Privacy Leak Detector.

For production, configure a reliable custom SMTP provider in Supabase Auth and test delivery, sender-domain authentication, rate limits and recovery-link expiry. Supabase's default email service is intended for limited testing and may be rate-limited.

## Manual acceptance test

Use a test account and verify:

1. Sign up with a valid email and a password meeting the project's minimum length.
2. If email confirmation is enabled, open the confirmation email and return to the allowed app URL.
3. Sign in and confirm the account email appears in the header.
4. Sign out and confirm the signed-in identity is cleared.
5. Select **Log in → Forgot password?**, submit the account email and check the inbox.
6. Open the recovery link. The app should show **Choose a new password**, not the ordinary sign-in screen.
7. Enter two matching passwords and submit. The success message should appear.
8. Sign out and sign in with the new password. Confirm the old password no longer works.
9. Call `GET /api/v1/auth/me` with a valid Supabase access token and confirm it returns the authenticated Auth ID/email; without a token it must return 401.

Do not use a real patient's personal data for testing.

## Online/deployment steps

1. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the frontend hosting provider's environment settings for the appropriate environments.
2. Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `CLIENT_URL`, and any required `CORS_ORIGINS` on the API hosting provider. Keep server-only settings out of the frontend.
3. Add the deployed frontend origin to Supabase Auth Redirect URLs and set the correct Site URL.
4. Configure production SMTP and verify the sender domain.
5. Deploy the frontend and API, then repeat the full recovery test against the deployed domain.
6. Verify the API CORS allowlist includes only the intended frontend origins.

No Supabase schema migration or production database modification is part of this authentication UI work.

## Not yet implemented

- Profile row creation linked to `auth.users.id`.
- Role assignment and tenant membership.
- Patient/doctor/clinic onboarding.
- RLS policies and cross-tenant authorization tests.

These must be implemented only after the canonical column-level schema and role catalogue are complete. Do not treat a successful login as authorization to access tenant data.
