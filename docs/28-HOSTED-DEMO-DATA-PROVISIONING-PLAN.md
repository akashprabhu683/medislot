# MEDISLOT — Hosted Demo Data and Account Provisioning Plan

**Document Reference:** `docs/28-HOSTED-DEMO-DATA-PROVISIONING-PLAN.md`  
**Review Type:** Read-Only Analysis & Hosted Deployment Preparation  
**Target Environment:** Production Hosted Supabase (`wscobdchavyfrwqmagso`)  
**Auditor:** Automated Database & Full-Stack Engineering Assistant  
**Date:** 2026-11-08  
**Working Branch:** `test/database-integration-and-service-defaults`  

---

## 1. Executive Summary & Core Technical Principles

To enable a live, working 5-minute evaluation of the MEDISLOT Week 1 prototype on hosted Supabase, the database requires both **base catalog data** (clinics, operating sessions, services, doctor schedules) and **authenticated demonstration accounts** (Patient, Doctor, Clinic Admin).

### Critical Distinction Between Local Fixtures and Hosted Supabase
> [!IMPORTANT]
> In local and CI test environments, synthetic accounts were inserted directly into `auth.users` via raw SQL.
> **On hosted Supabase, direct SQL inserts into `auth.users` do NOT work for password authentication.**
> Supabase GoTrue requires bcrypt-hashed passwords, salt metadata, and confirmed email timestamps generated through official Auth APIs.
> 
> Therefore, provisioning on hosted Supabase must cleanly separate:
> 1. **Catalog SQL Seeding** (executed against PostgreSQL).
> 2. **GoTrue Auth Account Provisioning** (executed via Supabase Auth APIs).
> 3. **Role & Tenant Linking** (executed via trusted RPCs / service-role operations).

---

## 2. Seed Statement Safety Breakdown (`supabase/seed.sql`)

An inspection of each statement block in `supabase/seed.sql` categorizes statements as safe for SQL execution or requiring exclusion:

| Block # | Table Target | Purpose | Safe for Hosted SQL? | Reason & Handling |
|:---:|---|---|:---:|---|
| **1** | `public.specializations` | 4 medical disciplines | **SAFE** | Uses deterministic UUIDs and `ON CONFLICT (id) DO UPDATE`. |
| **2** | `public.clinics` | Metro Health & Sunrise Specialty | **SAFE** | Clean catalog records with addresses, cities, timezones, and contact details. |
| **3** | `public.clinic_booking_policies` | Instant (Metro) & Approval (Sunrise) | **SAFE** | Idempotent clinic policy definitions. |
| **4** | `public.clinic_specializations` | Clinic discipline associations | **SAFE** | Junction entries with `ON CONFLICT DO NOTHING`. |
| **5** | `public.clinic_operating_sessions` | 12 sessions (Mon–Sat 09:00–18:00) | **SAFE** | Deterministic session UUIDs and time ranges. |
| **6** | `auth.users` | 6 synthetic auth rows | **EXCLUDE** | **MUST BE EXCLUDED ON HOSTED SUPABASE.** Direct SQL insertion bypasses GoTrue password hashing, causing all login attempts to fail with `400: Invalid login credentials`. |
| **7** | `public.profiles` | User profile records | **CONDITIONAL** | Safe only when `id` matches a valid `auth.users(id)` created by Supabase Auth. |
| **8** | `public.user_roles` | Role mappings | **CONDITIONAL** | Requires valid `profile_id`. |
| **9** | `public.clinic_admins` | Clinic admin assignments | **CONDITIONAL** | Requires valid `profile_id` for Admin Metro. |
| **10** | `public.patients` | Patient profile records | **CONDITIONAL** | Better created via `bootstrap_patient_profile()` upon user signup. |
| **11** | `public.doctors` | Doctor profile records | **CONDITIONAL** | Requires valid `profile_id` for Dr. Sharma and Dr. Patel. |
| **12** | `public.doctor_specializations` | Doctor discipline links | **SAFE** | Links deterministic `doctor_id` to `specialization_id`. |
| **13** | `public.doctor_clinics` | Doctor affiliations & default buffer/durations | **SAFE** | Sets Dr. Sharma @ Metro (30m) & Sunrise (45m); Dr. Patel @ Metro (30m). |
| **14** | `public.doctor_clinic_services` | 4 consultation services & fees | **SAFE** | Defines fees (₹500–₹1200) and duration overrides. |
| **15** | `public.doctor_schedules` | 11 weekly recurring doctor shifts | **SAFE** | Mon/Wed/Fri shifts for Dr. Sharma and Mon–Fri for Dr. Patel. |

---

## 3. Creating Demo Accounts via Supported Supabase Auth APIs

To establish genuine, working login credentials on hosted Supabase without exposing passwords in source code, the accounts must be provisioned through GoTrue.

### Supported Methods

#### Method A: Supabase Auth Admin API (Recommended via Backend Script)
Using the backend's existing `supabaseAdmin` client (`@supabase/supabase-js` initialized with `SUPABASE_SERVICE_ROLE_KEY`):

```javascript
// Example Admin Provisioning Logic (Node.js script executed with service-role key)
const { data: user, error } = await supabaseAdmin.auth.admin.createUser({
  email: 'patient.alpha@example.medislot.test',
  password: process.env.DEMO_PATIENT_PASSWORD, // Loaded from environment, never hardcoded
  email_confirm: true,
  user_metadata: {
    full_name: 'Synthetic Patient Alpha',
    phone_e164: '+919123456789'
  }
});
```

#### Method B: Self-Service Registration via Client UI (`App.jsx`)
If the service-role key is not utilized for auth creation, the presenter can simply use the built-in registration form in the client application:
1. Click **"Create an account"** in the MEDISLOT modal.
2. Enter email, full name, phone number (`+919123456789`), and password.
3. The client calls `supabase.auth.signUp()`, which generates a valid GoTrue user and automatically triggers `bootstrap_patient_profile()`.

---

## 4. Linking Auth Users to Application Profiles and Roles

Once the Auth account is created in GoTrue, it is linked to the application schema using the following mechanisms:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       ROLE & PROFILE LINKING MATRIX                         │
├──────────────────────┬──────────────────────┬───────────────────────────────┤
│ Persona              │ Required Target Role │ Linking Mechanism             │
├──────────────────────┼──────────────────────┼───────────────────────────────┤
│ **Patient Alpha**    │ `patient`            │ `bootstrap_patient_profile()` │
│                      │                      │ (Invoked by user on signup)   │
├──────────────────────┼──────────────────────┼───────────────────────────────┤
│ **Dr. Anita Sharma** │ `doctor`             │ Linked to `public.doctors` &  │
│                      │                      │ `public.doctor_clinics` via   │
│                      │                      │ deterministic seed script     │
├──────────────────────┼──────────────────────┼───────────────────────────────┤
│ **Admin Metro**      │ `clinic_admin`       │ `provision_clinic_admin()`    │
│                      │                      │ (Executed via service_role)   │
└──────────────────────┴──────────────────────┴───────────────────────────────┘
```

1. **Patient Linking:**
   - Handled via `public.bootstrap_patient_profile(p_full_name, p_phone_e164)`.
   - Extracts `auth.uid()`, creates `public.profiles`, creates `public.patients`, and assigns `patient` in `public.user_roles`.
2. **Doctor Linking:**
   - Auth user ID for Dr. Sharma is linked to `public.profiles` and `public.doctors`.
   - Assigned `doctor` role in `public.user_roles`.
   - Affiliations in `public.doctor_clinics` set to `verification_status = 'approved'` and `is_active = true`.
3. **Clinic Admin Linking:**
   - Profile created in `public.profiles`.
   - Assigned `clinic_admin` role in `public.user_roles`.
   - Assigned to Metro Health Center in `public.clinic_admins` (`is_active = true`).

---

## 5. Security Check: Service-Role Backend Operations

### **Finding: Clinic Admin Provisioning Requires Service-Role Authority.**

Inspection of Migration 4 (`20261107190000_doctor_and_admin_onboarding.sql`) confirms:
```sql
revoke all on function public.provision_clinic_admin(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.provision_clinic_admin(uuid, uuid)
  to service_role;
```

- **Why this is essential:** Browser clients (`anon`, `authenticated`) are forbidden from calling `provision_clinic_admin`. No user can promote themselves or another user to clinic administrator from the web frontend.
- **How to execute safely:** The assignment of `clinic_admin` to `admin.metro@example.medislot.test` must be performed either:
  1. Through a backend Node.js provisioning script using the server's `SUPABASE_SERVICE_ROLE_KEY`.
  2. Through a direct administrative SQL statement in the Supabase Dashboard SQL Editor.

---

## 6. Seed Repeatability & Idempotency Audit

### **Finding: Catalog Seeding is 100% Repeatable without Duplication.**

All catalog entries in `supabase/seed.sql` enforce deterministic keys:

- **Specializations:** Fixed UUIDs `e1111111-0000-4000-8000-000000000001` through `0004` with `ON CONFLICT (id) DO UPDATE`.
- **Clinics:**
  - Metro Health Center: `c1111111-0000-4000-8000-000000000001` (`ON CONFLICT (id) DO UPDATE`).
  - Sunrise Specialty Clinic: `c2222222-0000-4000-8000-000000000002` (`ON CONFLICT (id) DO UPDATE`).
- **Operating Sessions:** 12 deterministic UUIDs `c1010000-...` and `c2020000-...` (`ON CONFLICT (id) DO UPDATE`).
- **Doctor Affiliations:** Deterministic UUIDs `a1111111-...` and `a2222222-...` (`ON CONFLICT (id) DO UPDATE`).
- **Services:** Deterministic UUIDs `f1111111-...` and `f2222222-...` (`ON CONFLICT (id) DO UPDATE`).
- **Doctor Schedules:** Deterministic UUIDs `b1111111-...` and `b2222222-...` (`ON CONFLICT (id) DO UPDATE`).

*Verification:* The seed script was executed back-to-back twice during local PostgreSQL 17 verification. Both executions succeeded with zero duplicate rows and zero primary/unique key conflicts.

---

## 7. Tenant Isolation & Cross-Clinic Scope Audit

### **Finding: No Seed Data Grants Unintended Cross-Clinic Access.**

A review of the seed data boundaries confirms strict tenant separation:

1. **Clinic Administrators:**
   - Admin Metro (`ca111111-...`) is assigned strictly to Metro Health (`c1111111-...`). Has zero access to Sunrise Clinic bookings or policies.
   - Admin Sunrise (`ca222222-...`) is assigned strictly to Sunrise Specialty (`c2222222-...`). Has zero access to Metro Clinic bookings or policies.
2. **Doctors:**
   - Dr. Rajesh Patel is affiliated **only** with Metro Health Center. Cannot view or receive bookings for Sunrise Specialty Clinic.
   - Dr. Anita Sharma is affiliated with **both** clinics. This is an intentional business requirement to demonstrate doctor-wide cross-clinic slot exclusivity (an appointment booked at Metro blocks overlapping booking requests at Sunrise).
3. **Patients:**
   - Patient Alpha and Patient Beta are partitioned by RLS policies (`patient_id = current_patient_id()`). Neither patient can view the other's bookings.

---

## 8. Exact Post-Migration Provisioning Order of Operations

When authorized to deploy, the exact sequence of operations must proceed in the following order:

```mermaid
flowchart TD
    Step1["1. Apply 17 SQL Migrations\n(supabase migration up --remote)"] --> Step2["2. Apply Catalog Seed Data\n(Clinics, Sessions, Schedules via SQL)"]
    Step2 --> Step3["3. Provision Auth Users in GoTrue\n(Patient, Doctor, Admin via Supabase Auth)"]
    Step3 --> Step4["4. Link Roles & Affiliations\n(Service-role RPC or trusted SQL)"]
    Step4 --> Step5["5. Verify PostgREST Discovery\n(Ensure /discovery & /availability return data)"]
    Step5 --> Step6["6. Ready for 5-Minute Demonstration"]
```

### Chronological Steps

1. **Apply Migrations:**
   ```bash
   npx supabase migration up --remote
   ```
2. **Apply Catalog Seed Data (Excluding `auth.users`):**
   Execute blocks 1–5 and 12–15 of `supabase/seed.sql` to establish the clinics, operating hours, affiliations, services, and doctor schedules.
3. **Create the 3 Demo Auth Users in GoTrue:**
   Provision the accounts using Supabase Auth (via Auth Admin API or registration):
   - `patient.alpha@example.medislot.test`
   - `dr.sharma@example.medislot.test`
   - `admin.metro@example.medislot.test`
4. **Link Profiles and Assign Roles:**
   - Execute `bootstrap_patient_profile` for Patient Alpha.
   - Link Dr. Sharma to `public.doctors` and approve their affiliation in `public.doctor_clinics`.
   - Execute `provision_clinic_admin` via service-role for Admin Metro.
5. **Verify Live Endpoints:**
   - Query `GET /api/v1/discovery` → Returns Metro Health & Sunrise Specialty clinics with services.
   - Query `GET /api/v1/availability?serviceId=...&date=...` → Returns valid 30-min candidate slots.
   - Verify token authentication via `POST /auth/v1/token?grant_type=password`.

---

## 9. Conclusion

- **Seed Safety:** Catalog seed statements (blocks 1–5, 12–15) are completely safe, idempotent, and ready for hosted execution.
- **Auth Separation:** Direct SQL inserts into `auth.users` (block 6) are strictly excluded and replaced with standard Supabase Auth provisioning.
- **Readiness:** The provisioning plan is fully defined and ready to execute once migration deployment is authorized.

*(No files, database objects, or hosted resources were modified during this read-only review).*

