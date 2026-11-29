> **Recording script — not the video artifact.** Reviewed 29 November 2026. The actual video has not yet been recorded. Update any on-screen test totals from the live terminal output on recording day; do not use the historical 67-test count as a current claim. Record only after the latest source deployment and synthetic demo accounts have been verified. Do not show secrets, real patient information or actual SMTP credentials.

---

# MEDISLOT — Video Demonstration Script & Walkthrough Plan

**Project:** MEDISLOT — Multi-Clinic Healthcare Discovery & Appointment Management System  
**Presenter:** Akash Prabhu  
**Target Duration:** 5–7 Minutes  
**Audience:** SEAD Internship Evaluators & Technical Reviewers  
**Status:** Pre-recorded Demonstration Plan (Derived from Verified Application Artifacts)

---

## Video Outline & Time Allocation

| Segment | Topic | Target Time | Visual Asset Reference |
| :---: | :--- | :---: | :--- |
| **1** | Introduction & Problem Statement | 0:00 – 0:45 | `docs/screenshots/01-landing-and-discovery.png` |
| **2** | System Architecture & Technology Stack | 0:45 – 1:30 | Architecture Diagram in `README.md` |
| **3** | Patient Discovery & Slot Booking | 1:30 – 2:30 | `docs/screenshots/01-landing-and-discovery.png`, `02-auth-login-modal.png`, `03-auth-signup-modal.png`, `docs/wireframes/WF-01-patient-appointment-history.svg` |
| **4** | Doctor Onboarding & Schedule Breaks | 2:30 – 3:30 | `docs/screenshots/04-doctor-onboarding.png`, `docs/wireframes/WF-02-doctor-dashboard-schedule-breaks.svg` |
| **5** | Clinic Admin Doctor Roster & Service Management | 3:30 – 4:30 | `docs/screenshots/05-clinic-admin-roster.png`, `06-clinic-admin-service-editor.png`, `07-clinic-admin-schedules.png` |
| **6** | Appointment Reassignment & E2E Boundary | 4:30 – 5:30 | `docs/screenshots/08-clinic-admin-appointments.png`, `docs/wireframes/WF-03-appointment-reassignment-dialog.svg` |
| **7** | Security, Test Suite Verification & Conclusion | 5:30 – 6:30 | Terminal output (`npm test` — 67 passed), `docs/TEST-CASES-AND-RESULTS.md` |

---

## Detailed Script & Spoken Narration

### Segment 1: Introduction & Problem Statement (0:00 – 0:45)
- **Visual Display:** [`docs/screenshots/01-landing-and-discovery.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/01-landing-and-discovery.png)
- **Spoken Narration:**
  > "Hello, and welcome to the demonstration of MEDISLOT, a multi-clinic healthcare appointment planning and scheduling platform developed for the SEAD internship.
  > 
  > Scheduling in modern healthcare networks presents significant architectural challenges: preventing double-booking race conditions across shared facilities, managing multi-clinic doctor affiliations, and ensuring that operational constraints like breaks, holidays, and cancellation cutoffs are strictly respected.
  > 
  > MEDISLOT addresses these challenges by shifting scheduling authority into transactional database engines while providing tailored, responsive portals for Patients, Doctors, and Clinic Managers."

---

### Segment 2: Architecture & Technology Stack (0:45 – 1:30)
- **Visual Display:** Architecture Sequence Diagram (from `README.md`)
- **Spoken Narration:**
  > "MEDISLOT is architected across three decoupled layers:
  > 1. **Client Tier**: A responsive React 19 Single Page Application built with Vite and vanilla CSS.
  > 2. **Backend API**: An Express 5.3 server hardened with Helmet security headers, CORS origin filtering, Zod schema validation, and rate limiting.
  > 3. **Database Tier**: Hosted Supabase PostgreSQL 17 with GoTrue Auth and Row-Level Security.
  > 
  > Crucially, scheduling availability and appointment booking are never computed in fragile application memory. All slot calculations and atomic booking claims are executed inside PostgreSQL Security Definer RPCs, guaranteeing complete transactional atomicity even under high concurrency."

---

### Segment 3: Patient Discovery & Booking Workflow (1:30 – 2:30)
- **Visual Display:**
  - [`docs/screenshots/01-landing-and-discovery.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/01-landing-and-discovery.png)
  - [`docs/screenshots/02-auth-login-modal.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/02-auth-login-modal.png)
  - [`docs/wireframes/WF-01-patient-appointment-history.svg`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/wireframes/WF-01-patient-appointment-history.svg)
- **Spoken Narration:**
  > "On the public landing page, patients discover clinics filtered by city and medical specialization. Here we see Metro Health Center and Sunrise Specialty Clinic loaded live from Supabase discovery views.
  > 
  > When a patient selects a service and date, the backend calls `get_service_availability`. This RPC evaluates weekly operating sessions, doctor working shifts, active breaks, unavailable dates, and existing claims to generate available slots.
  > 
  > Patients register and authenticate via the Supabase Auth modal. Booking requests are submitted with UUID idempotency keys to ensure network retries never double-book or double-charge.
  > 
  > Once booked, patients track upcoming consultations in the 'My Appointments' view, where cancellation cutoff rules and rescheduling with policy snapshots are enforced."

---

### Segment 4: Doctor Onboarding & Schedule Breaks (2:30 – 3:30)
- **Visual Display:**
  - [`docs/screenshots/04-doctor-onboarding.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/04-doctor-onboarding.png)
  - [`docs/wireframes/WF-02-doctor-dashboard-schedule-breaks.svg`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/wireframes/WF-02-doctor-dashboard-schedule-breaks.svg)
- **Spoken Narration:**
  > "Doctors join the platform through the doctor onboarding flow. A practitioner submits their professional title, bio, medical registration, and initial clinic affiliation request, which enters a pending state awaiting clinic review.
  > 
  > In the Doctor Workspace, doctors configure their recurring weekly working hours and break intervals. For example, a doctor working Monday from 9 AM to 5 PM can configure a lunch break from 1 PM to 2 PM. The database availability engine automatically excludes this interval from bookable slots.
  > 
  > Doctors can also register calendar-specific unavailable dates, such as medical conferences or personal leave, which immediately blocks all slots on that date."

---

### Segment 5: Clinic Admin Doctor Roster & Service Management (3:30 – 4:30)
- **Visual Display:**
  - [`docs/screenshots/05-clinic-admin-roster.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/05-clinic-admin-roster.png)
  - [`docs/screenshots/06-clinic-admin-service-editor.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/06-clinic-admin-service-editor.png)
  - [`docs/screenshots/07-clinic-admin-schedules.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/07-clinic-admin-schedules.png)
- **Spoken Narration:**
  > "Here we are signed in as the Metro Clinic Administrator. 
  > 
  > The Doctor Roster tab displays all doctors affiliated with Metro Health Center, including Dr. Anita Sharma and Dr. Vikram Patel. Administrators can review their verification status, view their clinic-specific services, and activate or deactivate affiliations at the facility without modifying the user's global Supabase Auth account.
  > 
  > Administrators also have authoritative control over clinic services: clicking 'Edit' opens the service editor modal to adjust consultation fees, appointment durations, and slot intervals.
  > 
  > In the Schedules tab, administrators configure facility operating hours and booking confirmation policies, choosing between instant auto-confirmation or doctor approval mode, and setting patient cancellation cutoffs."

---

### Segment 6: Appointment Reassignment & Environmental Boundary (4:30 – 5:30)
- **Visual Display:**
  - [`docs/screenshots/08-clinic-admin-appointments.png`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/screenshots/08-clinic-admin-appointments.png)
  - [`docs/wireframes/WF-03-appointment-reassignment-dialog.svg`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/wireframes/WF-03-appointment-reassignment-dialog.svg)
- **Spoken Narration:**
  > "In the Clinic Appointments tab, administrators oversee all scheduled consultations and can trigger administrative reassignment.
  > 
  > The reassignment engine, implemented in `reassign_appointment`, allows transferring a pending or confirmed booking from one doctor to another eligible practitioner at the same clinic. The RPC atomically releases the prior doctor's booking claim, verifies that the new doctor has availability at the scheduled time, verifies matching specialization, and logs a mandatory reason in the audit history.
  > 
  > For complete academic transparency, while this engine is fully implemented and passes all automated integration tests, live end-to-end browser demonstration against the hosted Supabase instance requires two doctors sharing the same specialization at Metro Health Center. Currently, Dr. Sharma offers General Medicine and Dr. Patel offers Pediatrics, which is properly blocked by our medical safety validation rules."

---

### Segment 7: Security, Test Suite Verification & Conclusion (5:30 – 6:30)
- **Visual Display:**
  - Terminal showing the current execution of `npm test` from `server/` (read the actual result; do not pre-state a test total)
  - [`docs/TEST-CASES-AND-RESULTS.md`](file:///c:/Users/akash/OneDrive/Desktop/SEAD%20INTERNSHIP%20WEEK%2001%20PROJECT/MEDISLOT/docs/TEST-CASES-AND-RESULTS.md)
- **Spoken Narration:**
  > "Security and reliability are verified continuously:
  > - All database tables enforce Row-Level Security with zero direct client writes.
  > - Security Definer RPCs enforce `search_path = ''` to prevent search path injection.
  > - The automated backend test suite passes in the current CI run; the terminal shows the exact run result, covering authentication, CORS, double-booking race conditions, break boundaries, roster management, and reassignment rejection cases.
  > 
  > In conclusion, MEDISLOT delivers a hardened, Week 1 scheduling prototype with robust database guarantees, intuitive multi-role interfaces, and complete auditability. Thank you for your review."

---

## Technical Notes for Evaluators
- **No Fabricated Video**: This script provides the exact walkthrough sequence and narration for evaluators assessing the platform against the rubric.
- **Reproducibility**: All referenced views and endpoints can be verified locally by running `npm run dev` in both `server/` and `client/` directories.
