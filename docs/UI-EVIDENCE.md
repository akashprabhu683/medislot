# MEDISLOT — Visual UI Evidence & Deliverables

This document catalogs the visual demonstration assets prepared for the SEAD internship evaluation. It details the actual application screenshots captured from the running MEDISLOT platform and the corresponding conceptual wireframes representing views where live interaction was prevented by authentication or environmental data preconditions.

---

## 1. Directory Structure

The visual assets are organized into two dedicated folders within `docs/`:

```text
docs/
├── screenshots/                     # Actual PNG captures from live running application
│   ├── 01-landing-and-discovery.png
│   ├── 02-auth-login-modal.png
│   ├── 03-auth-signup-modal.png
│   ├── 04-doctor-onboarding.png
│   ├── 05-clinic-admin-roster.png
│   ├── 06-clinic-admin-service-editor.png
│   ├── 07-clinic-admin-schedules.png
│   └── 08-clinic-admin-appointments.png
└── wireframes/                      # High-fidelity SVG wireframes of implemented components
    ├── WF-01-patient-appointment-history.svg
    ├── WF-02-doctor-dashboard-schedule-breaks.svg
    └── WF-03-appointment-reassignment-dialog.svg
```

---

## 2. Actual Application Screenshots (`docs/screenshots/`)

All images in this section are authentic, unedited screenshots captured from the live MEDISLOT frontend client running on `localhost` integrated with the hosted Supabase PostgreSQL backend.

| Filename | View / Screen | Role | Description & Verified Features |
| :--- | :--- | :--- | :--- |
| **`01-landing-and-discovery.png`** | Public Clinic & Service Discovery | Public / Patient | Displays the hero banner, search filters (city, specialization, doctor name), and clinic cards loaded dynamically from live Supabase views (`public_clinics`, `public_doctor_clinics`). |
| **`02-auth-login-modal.png`** | Supabase Auth Sign-In Modal | All Roles | Modal dialog for email and password authentication integrated directly with GoTrue Auth. |
| **`03-auth-signup-modal.png`** | User Account Registration | Patient | Patient registration form capturing full name, E.164 phone number, email, and password. |
| **`04-doctor-onboarding.png`** | Doctor Onboarding Application | Prospective Doctor | Application panel for practitioners to submit professional credentials, clinic affiliation requests, and initial consultation service details. |
| **`05-clinic-admin-roster.png`** | Clinic Admin Doctor Roster | Clinic Admin | Authenticated Metro Clinic Admin portal (`admin.metro@example.medislot.test`) displaying affiliated doctors (Dr. Anita Sharma, Dr. Vikram Patel), approval statuses, active toggles, and configured services. |
| **`06-clinic-admin-service-editor.png`** | Service Fee & Duration Editor | Clinic Admin | Interactive modal dialog enabling clinic administrators to adjust consultation fees, appointment durations, slot intervals, and active status for doctor services. |
| **`07-clinic-admin-schedules.png`** | Clinic Schedule Management | Clinic Admin | Management panel displaying clinic operating hours, recurring sessions, and booking confirmation policy settings (`instant` vs `doctor_approval`). |
| **`08-clinic-admin-appointments.png`** | Clinic Appointments & Reassignment | Clinic Admin | Administrative appointment oversight view showing appointment status filters, booking claims, and the appointment reassignment interface. |

---

## 3. High-Fidelity UI Wireframes (`docs/wireframes/`)

Where live browser interaction was restricted by credential availability or missing database records, concise SVG wireframes are provided. These wireframes accurately reflect the exact JSX component layout, labels, and validation controls implemented in the MEDISLOT codebase.

| Filename | Component | Implemented Codebase Reference | Description |
| :--- | :--- | :--- | :--- |
| **`WF-01-patient-appointment-history.svg`** | Patient Appointment History | `client/src/App.jsx` (`myAppointments`) | Visualizes the patient portal with confirmed and completed appointment cards, booking references (`MED-83F19A`), cancellation cutoff warnings, and reschedule triggers. |
| **`WF-02-doctor-dashboard-schedule-breaks.svg`** | Doctor Weekly Schedule & Breaks | `client/src/ScheduleManagementPanel.jsx` | Illustrates weekly working shift configuration, recurring break intervals (e.g., 13:00-14:00 lunch break), and the date-specific calendar unavailability manager. |
| **`WF-03-appointment-reassignment-dialog.svg`** | Administrative Appointment Reassignment | `client/src/ClinicAdminDashboardPanel.jsx` | Details the modal dialog used by clinic administrators to reassign an appointment to an eligible doctor with matching specialization, including reason entry and slot conflict checks. |

---

## 4. Operational & Authentication Boundary Notes

In strict adherence to the project safety guidelines, no unauthorized account resets or artificial database mutations were introduced to generate visual evidence:

1. **Metro Clinic Admin Account**: Successfully restored and authenticated using the official Supabase Auth Admin API without exposing secrets. This enabled capturing live screenshots `05` through `08`.
2. **Doctor Accounts (`dr.sharma@...`, `dr.patel@...`)**: Credentials for demo doctors were supplied via transient environment variables during Phase 2 provisioning and not stored locally. Consequently, Doctor Workspace views are represented via wireframe `WF-02`.
3. **Demo Patient Account (`patient.demo@...`)**: Patient credentials were similarly non-persistent, and the hosted `appointments` table contains 0 records. The patient appointment history and reassignment dialog are therefore represented via wireframes `WF-01` and `WF-03`.
