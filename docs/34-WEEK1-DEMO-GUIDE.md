> **Operator guide — reviewed 29 November 2026.** This guide contains historical environment and demo-data observations from earlier runs. Do not assume the old Phase 1/Phase 2 database state, account availability, browser-verification claims or demo readiness are still current. Verify hosted migrations, synthetic demo accounts and deployed commit before recording. Current local ports are frontend 5173 and backend 5000. The actual recorded video is not yet available; this document and `DEMO-VIDEO-SCRIPT.md` are preparation materials only.

---

# MEDISLOT — Week 1 Demonstration Guide & Walkthrough

**Repository:** `akashprabhu683/medislot`  
**Source baseline:** `main` at `0b9a8333f84eacaf9cf90705d91f699dd98259e6`  
**CI verification:** [GitHub Actions run #353](https://github.com/akashprabhu683/medislot/actions/runs/46262748734) — all four jobs passed  
**Audience:** Internship Evaluators, Engineering Mentors, and Product Reviewers  
**Status:** `READY FOR DEMO WITH SETUP REQUIREMENTS`

---

## 1. Project Overview

MEDISLOT is a multi-tenant healthcare appointment planning and scheduling platform designed to streamline the patient journey while providing doctors and clinic managers with authoritative operational control.

### Core Architecture & Separation of Concerns

1. **Patient Experience**: Public clinic discovery, medical specialization filtering, timezone-aware appointment slot discovery, idempotent booking, and patient appointment management (cancellation & rescheduling).
2. **Doctor Workspace**: Profile verification, clinic affiliation requests, status filtering, appointment approval/rejection workflows, and clinical outcome recording (completed care or 15-minute gated no-show).
3. **Clinic Administration**: Multi-clinic oversight, doctor credential review and affiliation decisions, weekly facility operating hours management with conflict detection, booking confirmation policy versioning, and operational analytics.

---

## 2. Technology Stack

| Component | Technology | Version / Specification | Role in System |
| :--- | :--- | :--- | :--- |
| **Backend Runtime** | Node.js | `>=22.0.0` (Native `node --test` runner) | Server execution environment |
| **Web Server** | Express | `5.3.0` | REST API routing, rate limiting, and middleware |
| **Validation** | Zod | `4.6.7` | Strict runtime payload and environment validation |
| **Frontend Framework** | React | `19.3.1` | Reactive UI components and state management |
| **Build Tool** | Vite | `8.3.6` | Development proxy and production bundler |
| **Styling & Icons** | CSS3 & Phosphor Icons | `2.1.10` | Responsive multi-role design system |
| **Database & Auth** | Supabase | PostgreSQL 17 & Supabase Auth | Identity, RLS, and Security Definer RPCs |

---

## 3. Environment Configuration & Startup

### Environment Variables Overview

> [!NOTE]
> All credentials and sensitive tokens must remain in local `.env` files and must never be committed to source control.

#### Server Environment (`server/.env`)

```env
# Application environment and port
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173

# Rate limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=100

# Hosted Supabase connection (Auth verification & public reads)
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<your-publishable-anon-key>

# Server-only maintenance key (optional for local demo)
# SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
```

#### Client Environment (`client/.env`)

```env
# Browser-safe configuration
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<your-publishable-anon-key>

# Optional API base URL (leave empty to use the Vite development proxy)
VITE_API_BASE_URL=
```

---

### Step-by-Step Startup Instructions

Open two separate terminal windows in the project directory:

#### Terminal 1: Backend Server

```bash
cd MEDISLOT/server
npm install
npm start
```
*Expected Output:*
```
◇ injected env (7) from .env
MEDISLOT API listening on port 5000 (development)
```

#### Terminal 2: Frontend Client

```bash
cd MEDISLOT/client
npm install
npm run dev
```
*Expected Output:*
```
  VITE v8.3.6  ready in 793 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose
```

#### Verification Check:

Verify the backend health check endpoint in a browser or terminal:
```bash
curl http://localhost:5000/api/v1/health
```
*Expected Response:*
```json
{
  "success": true,
  "data": {
    "service": "medislot-api",
    "status": "ok",
    "environment": "development",
    "dependencies": {
      "supabaseAuthConfigured": true
    }
  }
}
```

---

## 4. Verification Coverage Matrix

To provide complete transparency during the demonstration, the table below delineates which capabilities have been verified in a live web browser against the hosted Supabase database versus those verified via automated integration tests:

| Capability | Browser Verified (Live DB) | Automated Test Verified | Notes |
| :--- | :---: | :---: | :--- |
| **Backend Health Endpoint** | **YES** | **YES** | Returns 200 OK without exposing credentials |
| **Vite Development Proxy** | **YES** | N/A | `/api/v1/*` cleanly forwards from port 5173 to 5000 |
| **Clinic Catalog Discovery** | **YES** | **YES** | Loads Metro Health Center (Bengaluru) & Sunrise Specialty (Chennai) |
| **Specialization Filtering** | **YES** | **YES** | Filters clinics by Cardiology, Pediatrics, Dermatology, General Medicine |
| **Patient Registration & Auth** | **YES** | **YES** | Full Supabase Auth lifecycle (signup, login, logout, session restoration) |
| **Doctor Onboarding Form** | **YES** | **YES** | UI form validation, license input, clinic selection, pending affiliation request |
| **Appointment Booking & Slots** | *Blocked in Live DB* | **YES** | Live DB currently has 0 active doctor affiliations; 100% verified via integration tests |
| **Doctor Approval / Rejection** | *Blocked in Live DB* | **YES** | Requires seeded doctor account; 100% verified via automated integration tests |
| **Clinic Admin Operations** | *Blocked in Live DB* | **YES** | Requires seeded clinic admin account; 100% verified via automated integration tests |
| **Cancellation Cutoff Enforcement**| *Blocked in Live DB*| **YES** | Database exception 55000 mapped to HTTP 409; verified in test suite |
| **Rescheduling with Snapshot** | *Blocked in Live DB* | **YES** | Verified in `integrated-lifecycle.test.js` (Scenario D) |

---

## 5. Account Setup & Operator Provisioning Requirements

### Current Database State

The hosted Supabase instance contains Phase 1 foundational data (2 clinics and 4 specializations). The Phase 2 catalog seed (which provisions demo doctors and clinic admins) has not been run against the hosted database in compliance with the read-only directive.

### Provisioning Accounts for Live Multi-Role Demonstration

If an evaluator wishes to demonstrate Doctor and Clinic Admin dashboards live in the browser, an operator with database access can provision accounts following these steps:

#### 1. Patient Account
- **No operator action required.**
- Any tester can click **"Create account"** or **"Log in"** in the top navigation bar and register immediately.

#### 2. Doctor Account
1. Register a user in the UI (e.g. `dr.sharma@example.medislot.test`).
2. Navigate to the onboarding section or call `POST /api/v1/doctors/onboard` with:
   - Full Name: `Dr. Ramesh Sharma`
   - Specialization: `Cardiology`
   - Clinic ID: `c1111111-0000-4000-8000-000000000001` (Metro Health Center)
3. To approve the affiliation immediately in SQL:
   ```sql
   UPDATE doctor_clinic_affiliations
   SET verification_status = 'approved', reviewed_at = now()
   WHERE doctor_id = (SELECT id FROM doctors WHERE auth_user_id = '<user-auth-uuid>');
   ```

#### 3. Clinic Admin Account
1. Register an administrative user in the UI (e.g. `admin.metro@example.medislot.test`).
2. Grant the clinic administrator role and link the clinic in SQL:
   ```sql
   INSERT INTO clinic_admins (clinic_id, profile_id)
   VALUES (
     'c1111111-0000-4000-8000-000000000001',
     '<user-auth-uuid>'
   );
   ```

---

## 6. Demonstration Walkthrough Sequences

### Walkthrough 1: Patient Experience & Discovery (Browser Live)

```
[Start Page] ──► [Explore Clinics] ──► [Filter by Speciality] ──► [View Clinic Details] ──► [Sign Up / Log In]
```

1. **Navigate to App**: Open `http://localhost:5173/` in Google Chrome or Microsoft Edge.
2. **Review Hero & Brand**: Point out responsive layout, design consistency, and the "HEALTHCARE, MADE SIMPLER" brand identity.
3. **Inspect Live Clinic Directory**:
   - Scroll to **"Available care options"**.
   - Notice the two live clinics fetched directly from hosted Supabase:
     - **Metro Health Center** (Indiranagar, Bengaluru, `Asia/Kolkata`)
     - **Sunrise Specialty Clinic** (Mylapore, Chennai, `Asia/Kolkata`)
   - Highlight the rendered phone numbers, email links, and specialization badges.
4. **Demonstrate Speciality Filtering**:
   - Click on the **"Cardiology"** card under *Explore by Speciality*.
   - Notice the live directory filters to show only clinics offering Cardiology (`Metro Health Center`).
   - Click on **"Dermatology"**; notice the directory updates to display `Sunrise Specialty Clinic`.
   - Click **"All specialities"** in the search bar to reset the filter.
5. **Demonstrate Authentication**:
   - Click **"Log in"** in the top navigation.
   - Enter credentials or test patient account.
   - Notice session restoration: upon successful authentication, the header reflects the active user session and reveals the **My Appointments** dashboard.

---

### Walkthrough 2: Doctor Journey & Clinical Controls (Browser + Test Suite)

```
[Doctor Onboard] ──► [Affiliation Request] ──► [Dashboard Overview] ──► [Appointment Decision] ──► [Outcome Recording]
```

1. **Doctor Onboarding**:
   - Demonstrate the doctor onboarding form: doctor enters full name, medical license number, primary specialization, and selects an authorized clinic.
   - Submitting submits a request with status `pending`.
2. **Doctor Dashboard**:
   - Point out the metrics overview strip (Today's visits, Pending reviews, Upcoming, Completed).
   - Show status tabs: *Today*, *Pending Review*, *Upcoming*, and *All Appointments*.
3. **Approval / Rejection Controls (Integration Test Demonstration)**:
   - Run `node --test test/integrated-lifecycle.test.js`:
     - Show **Scenario B1**: A patient booking under doctor-approval policy creates a `pending_approval` appointment. The doctor clicks **Approve**, calling `approve_appointment` RPC, transitioning the appointment to `confirmed`.
     - Show **Scenario B2**: The doctor clicks **Reject**, provides an optional clinical reason (e.g. *"Emergency surgery during this slot"*), and the appointment transitions to `rejected` with `rejection_reason` preserved.
4. **Clinical Outcome Recording**:
   - Show **Scenario A**: The doctor clicks **Complete Visit**, calling `complete_appointment` RPC, marking the status `completed`.
   - Show **No-Show Enforcement**: The No-Show action is disabled in the UI until 15 minutes past scheduled start time, backed by database exception `NO_SHOW_NOT_YET_ELIGIBLE`.

---

### Walkthrough 3: Clinic Administration & Operational Policy (Browser + Test Suite)

```
[Admin Login] ──► [Multi-Clinic Switcher] ──► [Affiliation Review] ──► [Operating Hours] ──► [Booking Policy]
```

1. **Authorized Admin Interface**:
   - Highlight clinic isolation: the dashboard displays only clinics assigned to the authenticated admin (`ShieldCheck` Authorized Administrator tag).
2. **Doctor Affiliation Review**:
   - Review pending doctor applications with their license and requested specialization.
   - Admin approves (creating doctor-clinic services) or rejects with feedback.
3. **Operating Hours Management**:
   - Show the weekday operating hours editor with session time pickers (`starts_at_local`, `ends_at_local`) and effective dates.
   - Point out conflict detection: updating facility hours scans future bookings and reports any appointments falling outside new hours.
4. **Booking Confirmation Policy & Versioning**:
   - Demonstrate switching confirmation mode between **Instant** and **Doctor Approval**.
   - Configure patient cancellation cutoff (e.g. 120 minutes).
   - Emphasize policy versioning: changes increment `policy_version`. Existing bookings retain their original snapshot; new bookings immediately snapshot the updated policy.
5. **Operations Summary Analytics**:
   - Show quick date presets: *Last 7 Days*, *Last 30 Days*, *Last 90 Days*.
   - Aggregate statistics: Total Visits, Pending Approvals, Confirmed, Completed, Cancelled, and No-Shows.

---

## 7. Suggested 7-Minute Presentation Sequence

For a concise, high-impact demonstration to faculty or internship evaluators:

| Time | Segment | What to Show | Key Talking Points |
| :---: | :--- | :--- | :--- |
| **0:00 - 1:00** | **Architecture & Stack** | Terminal with 48 passing tests + Vite production build | Node.js 22, React 19, Supabase PostgreSQL 17, clean architecture, zero lint/compiler errors. |
| **1:00 - 2:30** | **Patient Experience** | Browser: `localhost:5173` | Live clinic discovery from hosted Supabase, multi-speciality filtering, responsive design, patient auth. |
| **2:30 - 4:00** | **Appointment Lifecycle** | Terminal: `test/integrated-lifecycle.test.js` | Scenarios A–E: Instant vs Approval policies, 30m pending expiry, 15m no-show gate, cancellation cutoff. |
| **4:00 - 5:30** | **Doctor & Admin Roles** | UI Component Walkthrough + Code inspection | Role discrimination (`isDoctor`, `isClinicAdmin`), multi-clinic isolation, affiliation approvals, analytics. |
| **5:30 - 6:30** | **Security & Policy Versioning** | Documentation (`docs/33`) + Database contracts | Immutability of policy snapshots, RLS enforcement, trusted security definer RPC boundaries. |
| **6:30 - 7:00** | **Q&A & Next Steps** | Demo Guide (`docs/34`) | Transition from Week 1 prototype stabilization to Phase 2 catalog seed rollout. |

---

## 8. Troubleshooting & FAQ

### Q1: Why does the clinic card show "No active doctors currently affiliated"?
**Answer:** The hosted Supabase database contains the Phase 1 clinic catalog. The Phase 2 demo doctor accounts were verified during the read-only preflight (Document 32) and will be provisioned once the seed package is executed. The UI handles empty doctor lists gracefully with clear guidance.

### Q2: Port 5000 is already in use by another application.
**Answer:** On macOS, AirPlay Receiver frequently reserves port 5000. You can change `PORT=5001` in `server/.env` and update the proxy target in `client/vite.config.js` to `http://localhost:5001`.

### Q3: How is timezone handled between clinics?
**Answer:** Every clinic stores its IANA timezone (`Asia/Kolkata`). Availability queries, doctor schedule slots, and appointment times are converted to ISO-8601 strings with explicit timezone offsets, preventing daylight-saving or cross-timezone drift.

### Q4: What happens if a patient tries to cancel an appointment 30 minutes before the visit?
**Answer:** If the clinic's cancellation cutoff is 120 minutes, the database RPC raises exception `55000: CANCELLATION_CUTOFF_PASSED`. The Express backend translates this to HTTP 409, and the UI displays a clear inline error stating the cancellation window has passed.
