# MEDISLOT — Synthetic Seed and Provisioning Instructions

Status: **Active and validated**  
Seed File: `supabase/seed.sql`  
Audited: 2026-11-07  

---

## 1. Ethical and Safety Baseline

MEDISLOT is an educational prototype developed for learning and evaluation. Under no circumstances should real personal data, patient medical records, actual clinical diagnoses, prescriptions, or identity card numbers be stored in the database.

All data in `supabase/seed.sql` adheres to strict synthetic data principles:
- **Domains**: All email addresses belong exclusively to the reserved RFC 2606 / RFC 6761 `.example.medislot.test` domain.
- **Names**: Purely synthetic identifiers (e.g. `Dr. Synthetic Sharma`, `Synthetic Patient Alpha`).
- **Phone Numbers**: Dummy numbers formatted as E.164 (e.g. `+919876543210`).
- **No Passwords**: No cleartext or hashed user credentials are stored in application tables.

---

## 2. Seed Architecture and Entity Inventory

The seed script provisions two multi-tenant clinics, multiple specializations, doctors with overlapping cross-clinic schedules, clinic administrators, test patients, and weekly operating hours:

### 2.1 Clinics & Policies
1. **Metro Health Center** (`c1111111-0000-4000-8000-000000000001`):
   - City: Bengaluru, Karnataka (Asia/Kolkata timezone)
   - Booking Policy: `instant` confirmation, 120-minute patient cancellation cutoff.
2. **Sunrise Specialty Clinic** (`c2222222-0000-4000-8000-000000000002`):
   - City: Chennai, Tamil Nadu (Asia/Kolkata timezone)
   - Booking Policy: `doctor_approval` confirmation, 60-minute patient cancellation cutoff.

### 2.2 Specializations
- **General Medicine** (`e1111111-0000-4000-8000-000000000001`)
- **Pediatrics** (`e1111111-0000-4000-8000-000000000002`)
- **Cardiology** (`e1111111-0000-4000-8000-000000000003`)
- **Dermatology** (`e1111111-0000-4000-8000-000000000004`)

### 2.3 Doctors & Affiliations
1. **Dr. Synthetic Sharma** (`d1111111-0000-4000-8000-000000000001`):
   - Affiliation 1 @ Metro Health: Defaults 30m duration, 30m interval, 0m buffer.
     - Service 1 (`f111...1`): General Physician Consultation (inherits 30m defaults).
     - Service 2 (`f111...2`): Comprehensive Cardiac Evaluation (explicit override: 60m duration, 10m buffer before/after).
   - Affiliation 2 @ Sunrise Specialty: Defaults 45m duration, 45m interval, 10m buffer before/after.
     - Service 3 (`f111...3`): Specialty Medical Review (inherits 45m defaults).
   - Weekly Schedules:
     - Metro Health: Mon, Wed, Fri 09:00 - 13:00.
     - Sunrise Specialty: Tue, Thu 10:00 - 16:00, Wed 10:00 - 14:00 (overlaps with Metro schedule to test cross-clinic serialization).

2. **Dr. Synthetic Patel** (`d2222222-0000-4000-8000-000000000002`):
   - Affiliation @ Metro Health: Defaults 30m duration, 30m interval, 5m buffer before/after.
     - Service 4 (`f222...1`): Pediatric Consultation & Wellness (inherits 30m defaults).
   - Weekly Schedule: Mon through Fri 14:00 - 18:00.

### 2.4 Test Users & Administrators
- **Clinic 1 Admin**: `ca111111-0000-4000-8000-000000000001` (`admin.metro@example.medislot.test`)
- **Clinic 2 Admin**: `ca222222-0000-4000-8000-000000000002` (`admin.sunrise@example.medislot.test`)
- **Patient Alpha**: `ba111111-0000-4000-8000-000000000001` (`patient.alpha@example.medislot.test`)
- **Patient Beta**: `ba222222-0000-4000-8000-000000000002` (`patient.beta@example.medislot.test`)

---

## 3. Safe Provisioning Workflows

### 3.1 Local & CI Environment
In local testing and CI environments, `seed.sql` populates synthetic records into `auth.users` and application tables directly:

```bash
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -f supabase/seed.sql
```

The script is completely idempotent: re-executing it safely updates existing rows without duplicate primary key errors.

### 3.2 Production & Hosted Supabase Environments
**NEVER execute `seed.sql` directly on hosted production databases.**

In production:
1. **Patients**: Self-register via standard Supabase Auth signup (`auth.signUp`). The application triggers `bootstrap_patient_profile(full_name, phone_e164)` to safely bind the caller's verified `auth.uid()` to a new `patients` row.
2. **Doctors**: Register via Supabase Auth. The doctor invokes `bootstrap_doctor_profile(...)` which creates a `pending` affiliation in `doctor_clinics`.
3. **Doctor Verification**: The assigned clinic administrator logs in and invokes `review_doctor_affiliation(p_doctor_clinic_id, 'approved', reason)`. The doctor is not discoverable or bookable until approved.
4. **Clinic Administrators**: Assigned by trusted platform operators or existing clinic administrators using controlled provisioning scripts that insert into `public.clinic_admins` and assign the `clinic_admin` user role.
