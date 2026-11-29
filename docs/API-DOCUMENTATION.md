# MEDISLOT REST API Documentation

This document describes the implemented REST API endpoints for the MEDISLOT healthcare scheduling backend. All endpoints conform strictly to the Express router definitions, Zod validation schemas, and Supabase PostgreSQL RPC interfaces.

---

## 1. Overview & Architecture Standards

### Base URL
- **Local Development**: `http://localhost:5000/api/v1`
- **Vite Client Proxy**: Requests from the frontend to `/api/v1/*` are transparently proxied by Vite from `http://localhost:5173` to `http://localhost:5000`.

### Standard Headers
- **JSON Body**: `Content-Type: application/json`
- **Authenticated Calls**: `Authorization: Bearer <supabase_jwt_access_token>`

### Global Middleware
- **Security Headers**: Enabled via `helmet()`.
- **CORS Protection**: Restricted to trusted origins (`CLIENT_URL`, `CORS_ORIGINS`, with defaults for `http://localhost:5173` and `https://medislot-lake.vercel.app`; trailing slashes normalized automatically).
- **Health Checks & Preflight**: `/api/v1/health` and `OPTIONS` preflight requests are exempt from rate-limiting counters.
- **Rate Limiting**: Configured per client IP behind reverse proxy via `trust proxy` (default: 100 requests per 15-minute window for API routes).
- **Body Limit**: Enforced strict JSON limit of `20kb`.

---

## 2. Standard Response Format & Error Codes

### Successful Response Format
All successful responses return HTTP 200 or 201 with a consistent envelope:
```json
{
  "success": true,
  "data": { ... }
}
```

### Error Response Format
All error responses return standard HTTP error status codes (400, 401, 403, 404, 409, 429, 500, 503) with a standardized payload:
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE_IDENTIFIER",
    "message": "Human-readable description of the error."
  }
}
```

### Common Error Codes
| Code | HTTP Status | Description |
| :--- | :---: | :--- |
| `AUTH_REQUIRED` | 401 | Missing or invalid Supabase bearer access token |
| `FORBIDDEN` | 403 | Caller does not possess the required application role or resource ownership |
| `CLINIC_ADMIN_REQUIRED` | 403 | Endpoint restricted to authorized clinic administrators |
| `INVALID_REQUEST` / `INVALID_BODY` | 400 | Payload failed schema validation (e.g. malformed UUID, missing field) |
| `APPOINTMENT_NOT_FOUND` | 404 | Targeted appointment record does not exist |
| `SLOT_UNAVAILABLE` | 409 | The requested appointment slot is already claimed or outside doctor availability |
| `IDEMPOTENCY_KEY_REUSED` | 409 | The supplied idempotency key was previously used with different parameters |
| `INVALID_APPOINTMENT_STATE` | 409 | The appointment's current status does not permit the requested lifecycle action |
| `CANCELLATION_CUTOFF_PASSED` | 409 | Cancellation attempted after the clinic-defined policy cutoff |
| `NO_SHOW_NOT_YET_ELIGIBLE` | 409 | No-show recorded before the mandatory 15-minute grace period post-start |
| `RATE_LIMITED` | 429 | Exceeded maximum requests per rate-limiting window |
| `DATABASE_NOT_CONFIGURED` | 503 | Database connection or RPC factory is unavailable |

---

## 3. Endpoints by Domain

---

### 3.1 System & Health

#### `GET /api/v1/health`
Checks API health status and non-sensitive dependency state.

- **Authentication**: None (Public)
- **Required Role**: None
- **Query Parameters**: None
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "service": "medislot-api",
    "status": "ok",
    "timestamp": "2026-11-28T14:00:00.000Z",
    "environment": "development",
    "dependencies": {
      "supabaseAuthConfigured": true
    }
  }
}
```

---

### 3.2 Authentication

#### `GET /api/v1/auth/me`
Verifies the caller's Supabase JWT access token and returns identity attributes.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Any authenticated user
- **Query Parameters**: None
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "id": "ba0d1a21-9bd3-4bb0-8277-aafa70067180",
    "email": "admin.metro@example.medislot.test"
  }
}
```
- **Error Responses**:
  - `401 AUTH_REQUIRED`: Missing or malformed `Authorization` header.

---

### 3.3 Public Discovery

#### `GET /api/v1/discovery`
Searches available clinics, medical specializations, and affiliated doctor services.

- **Authentication**: None (Public)
- **Required Role**: None
- **Query Parameters**:
  - `city` *(optional, string, max 80 chars)*: Filter clinics by city name (case-insensitive substring match).
  - `specialty` *(optional, string, max 80 chars)*: Filter clinics and services by medical specialization name.
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "clinics": [
      {
        "id": "c1111111-0000-4000-8000-000000000001",
        "name": "Metro Health Center",
        "description": "Comprehensive primary and specialty care clinic.",
        "address_line1": "100 MG Road",
        "address_line2": null,
        "locality": "Indiranagar",
        "city": "Bengaluru",
        "state": "Karnataka",
        "postal_code": "560038",
        "country_code": "IND",
        "contact_phone": "+918025000001",
        "contact_email": "metro@example.medislot.test",
        "timezone": "Asia/Kolkata",
        "specializations": [
          { "id": "e1111111-0000-4000-8000-000000000001", "name": "General Medicine" }
        ],
        "doctors": [
          {
            "doctor_clinic_id": "a1111111-0000-4000-8000-000000000001",
            "doctor_id": "7025e979-f174-458f-aeda-d7b8d6993c28",
            "clinic_id": "c1111111-0000-4000-8000-000000000001",
            "full_name": "Dr. Anita Sharma",
            "professional_title": "Consultant Physician",
            "bio": "Experienced consultant in general medicine and preventive cardiology.",
            "services": [
              {
                "id": "f1111111-0000-4000-8000-000000000001",
                "display_name": "General Medical Consultation",
                "consultation_fee": 500,
                "duration_minutes": 30,
                "slot_interval_minutes": 30
              }
            ]
          }
        ]
      }
    ],
    "specializations": [
      { "id": "e1111111-0000-4000-8000-000000000001", "name": "General Medicine", "description": "Primary healthcare and diagnostic evaluations." }
    ]
  }
}
```
- **Error Responses**:
  - `400 INVALID_QUERY`: Specialty or city contains invalid characters.

---

### 3.4 Availability

#### `GET /api/v1/availability`
Calculates available appointment booking slots for a doctor-clinic service on a given clinic-local date. Takes into account weekly working sessions, configured breaks, doctor unavailable dates, buffer times, and pre-existing booking claims.

- **Authentication**: None (Public)
- **Required Role**: None
- **Query Parameters**:
  - `serviceId` *(required, UUID)*: The target `doctor_clinic_services` ID.
  - `date` *(required, string, `YYYY-MM-DD`)*: The requested appointment date in clinic-local time.
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "slots": [
      {
        "slot_start": "2026-11-30T09:00:00+05:30",
        "slot_end": "2026-11-30T09:30:00+05:30",
        "is_available": true
      },
      {
        "slot_start": "2026-11-30T09:30:00+05:30",
        "slot_end": "2026-11-30T10:00:00+05:30",
        "is_available": true
      }
    ]
  }
}
```
- **Error Responses**:
  - `400 INVALID_QUERY`: Missing or malformed `serviceId` or invalid date format.

---

### 3.5 Doctor Onboarding

#### `POST /api/v1/doctors/onboard`
Submits a doctor onboarding application and initial clinic affiliation request.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Authenticated user
- **Request Body**:
```json
{
  "fullName": "Dr. Rohit Gupta",
  "phoneE164": "+919876543210",
  "professionalTitle": "Senior Dermatologist",
  "bio": "Specializing in clinical and cosmetic dermatology with 10+ years experience.",
  "clinicId": "c1111111-0000-4000-8000-000000000001",
  "specializationId": "e1111111-0000-4000-8000-000000000004",
  "serviceName": "Dermatology Consultation"
}
```
- **Success Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "doctor_id": "8035e979-f174-458f-aeda-d7b8d6993c99",
    "affiliation_status": "pending"
  }
}
```
- **Error Responses**:
  - `400 INVALID_REQUEST`: Missing required fields or invalid E.164 phone number.
  - `404 CLINIC_OR_SPECIALTY_NOT_FOUND`: Referenced clinic or specialization does not exist.
  - `409 CONFLICT`: Doctor profile or affiliation already exists for this caller.

---

### 3.6 Doctor Affiliations & Clinic Doctor Management

#### `GET /api/v1/doctor-affiliations/pending`
Lists pending doctor affiliation applications awaiting review at clinics administered by the authenticated administrator.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Query Parameters**: None
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "affiliations": [
      {
        "affiliation_id": "a3333333-0000-4000-8000-000000000001",
        "doctor_id": "8035e979-f174-458f-aeda-d7b8d6993c99",
        "doctor_full_name": "Dr. Rohit Gupta",
        "clinic_id": "c1111111-0000-4000-8000-000000000001",
        "clinic_name": "Metro Health Center",
        "service_name": "Dermatology Consultation",
        "specialization_name": "Dermatology",
        "created_at": "2026-11-28T10:00:00.000Z"
      }
    ]
  }
}
```
- **Error Responses**:
  - `403 CLINIC_ADMIN_REQUIRED`: Caller is not a clinic administrator.

#### `POST /api/v1/doctor-affiliations/:affiliationId/review`
Approves or rejects a pending doctor affiliation request.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Path Parameters**:
  - `affiliationId` *(UUID)*: The affiliation record ID.
- **Request Body**:
```json
{
  "decision": "approved",
  "reason": "Credentials and medical registration verified with state council."
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "affiliation_id": "a3333333-0000-4000-8000-000000000001",
    "decision": "approved"
  }
}
```
- **Error Responses**:
  - `400 INVALID_REQUEST`: Invalid decision value (`approved` or `rejected` required).
  - `403 FORBIDDEN`: Admin does not administer the clinic or is attempting self-approval.
  - `409 ALREADY_REVIEWED`: Affiliation is not in `pending` status.

#### `GET /api/v1/doctor-affiliations/roster`
Returns the doctor roster for clinics administered by the logged-in administrator, including active status and configured services.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Query Parameters**:
  - `clinicId` *(optional, UUID)*: Filter roster by a specific administered clinic.
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "roster": [
      {
        "affiliation_id": "a1111111-0000-4000-8000-000000000001",
        "clinic_id": "c1111111-0000-4000-8000-000000000001",
        "clinic_name": "Metro Health Center",
        "doctor_id": "7025e979-f174-458f-aeda-d7b8d6993c28",
        "doctor_full_name": "Dr. Anita Sharma",
        "professional_title": "Consultant Physician",
        "email": "dr.sharma@example.medislot.test",
        "phone_e164": "+919845000001",
        "verification_status": "approved",
        "is_active": true,
        "services": [
          {
            "id": "f1111111-0000-4000-8000-000000000001",
            "display_name": "General Medical Consultation",
            "consultation_fee": 500,
            "duration_minutes": 30,
            "slot_interval_minutes": 30,
            "is_active": true
          }
        ]
      }
    ]
  }
}
```

#### `PATCH /api/v1/doctor-affiliations/:affiliationId/status`
Activates or deactivates an approved doctor affiliation at an administered clinic.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Request Body**:
```json
{
  "isActive": false,
  "reason": "Doctor temporarily on sabbatical leave."
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "affiliation_id": "a1111111-0000-4000-8000-000000000001",
    "is_active": false
  }
}
```

#### `PATCH /api/v1/doctor-affiliations/:affiliationId/services/:serviceId`
Updates consultation fee, duration, slot interval, or active status of a doctor's service.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Request Body**:
```json
{
  "consultationFee": 600,
  "durationMinutes": 30,
  "slotIntervalMinutes": 30,
  "isActive": true
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "service_id": "f1111111-0000-4000-8000-000000000001",
    "consultationFee": 600,
    "durationMinutes": 30,
    "slotIntervalMinutes": 30,
    "isActive": true
  }
}
```

#### `GET /api/v1/doctor-affiliations/mine`
Returns the doctor profile and clinic affiliations for the authenticated doctor.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `doctor`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "isDoctor": true,
    "doctor": {
      "id": "7025e979-f174-458f-aeda-d7b8d6993c28",
      "professional_title": "Consultant Physician",
      "bio": "Experienced consultant in general medicine.",
      "full_name": "Dr. Anita Sharma",
      "email": "dr.sharma@example.medislot.test",
      "phone_e164": "+919845000001"
    },
    "affiliations": [
      {
        "id": "a1111111-0000-4000-8000-000000000001",
        "clinic_id": "c1111111-0000-4000-8000-000000000001",
        "clinic_name": "Metro Health Center",
        "clinic_city": "Bengaluru",
        "timezone": "Asia/Kolkata",
        "verification_status": "approved",
        "is_active": true,
        "services": [ ... ]
      }
    ]
  }
}
```

---

### 3.7 Clinic Administration, Patient Directory & Analytics

All endpoints in this section require a valid Supabase bearer token and the `clinic_admin` role. Data is limited to clinics administered by the authenticated administrator.

#### `GET /api/v1/clinic-admin/clinics`
Returns the administrator's clinic records.

#### `GET /api/v1/clinic-admin/patients`
Returns a paginated patient directory for the administrator's active clinic memberships. Patients are included through appointment relationships to services offered by those clinics.

- **Query parameters:**
  - `clinicId` (optional UUID): restrict to one clinic administered by the caller.
  - `search` (optional, max 100 characters): matches patient name, email or phone.
  - `page` (optional integer, default 1).
  - `limit` (optional integer, default 20; maximum 100).
- **Response data:** `patients`, `total`, `page`, `limit`, `totalPages`.
- A clinic ID outside the caller's active clinic memberships is rejected.

#### `GET /api/v1/clinic-admin/patients/:patientId/appointments`
Returns a patient summary, appointment history and summary counts, limited to appointments associated with the administrator's clinics.

- **Path parameter:** `patientId` (UUID).
- **Response data:**
  - `patient`: patient ID, name, email, phone and account-created timestamp.
  - `appointments`: appointment ID, booking reference, start/end timestamps, status, clinic, doctor and specialization labels.
  - `summary`: total, confirmed, pending, completed, cancelled and no-show counts.
- **Privacy boundary:** A patient is returned only when appointment history exists within the administrator's authorized clinic scope. An out-of-scope or unknown patient is not disclosed as a global patient record.

#### `GET /api/v1/clinic-admin/analytics`
Retrieves clinic-scoped operational analytics for a date range of up to 93 days.

- **Query parameters:**
  - `from` (required, `YYYY-MM-DD`).
  - `to` (required, `YYYY-MM-DD`; must be on or after `from`).
  - `clinicId` (optional UUID): one of the caller's administered clinics.
  - `doctorSearch` (optional, max 100 characters).
  - `sortBy` (optional): `name_asc`, `name_desc`, `appointments_asc`, or `appointments_desc`; defaults to `appointments_desc`.
  - `page` (optional integer, default 1).
  - `limit` (optional integer, default 10; maximum 100).
- **Response data:** `clinics`, `overview`, `daily`, `weekly`, paginated `doctors`, and `doctor_pagination`.
- **Errors:** `400 INVALID_DATE_RANGE` for malformed/reversed/over-93-day ranges; `400 INVALID_QUERY_PARAMS` for other invalid query parameters; `403 CLINIC_ADMIN_REQUIRED` for callers without an active clinic-admin role.

### 3.8 Schedule & Policy Management

#### `GET /api/v1/schedules/targets`
Returns the clinics and doctor affiliations available for the caller to edit schedules.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `doctor` or `clinic_admin`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "clinics": [ ... ],
    "doctor_affiliations": [ ... ]
  }
}
```

#### `PUT /api/v1/schedules/clinics/:clinicId/booking-policy`
Updates a clinic's confirmation mode and cancellation cutoff.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Request Body**:
```json
{
  "confirmationMode": "instant",
  "patientCancellationCutoffMinutes": 120
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "clinic_id": "c1111111-0000-4000-8000-000000000001",
    "confirmation_mode": "instant",
    "patient_cancellation_cutoff_minutes": 120
  }
}
```

#### `PUT /api/v1/schedules/clinics/:clinicId/operating-hours`
Atomically replaces a clinic's recurring weekly operating sessions.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin`
- **Request Body**:
```json
{
  "sessions": [
    {
      "weekday": 1,
      "starts_at_local": "08:00",
      "ends_at_local": "20:00",
      "effective_from": "2026-01-01",
      "effective_to": null
    }
  ]
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": { "replaced_count": 1 }
}
```

#### `PUT /api/v1/schedules/doctor-affiliations/:affiliationId/weekly-schedule`
Atomically replaces a doctor's recurring weekly working sessions and break intervals.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `doctor` (for own affiliation) or `clinic_admin` (for administered clinic)
- **Request Body**:
```json
{
  "sessions": [
    {
      "weekday": 1,
      "starts_at_local": "09:00",
      "ends_at_local": "17:00",
      "effective_from": "2026-01-01",
      "effective_to": null,
      "breaks": [
        {
          "starts_at_local": "13:00",
          "ends_at_local": "14:00",
          "label": "Lunch Break"
        }
      ]
    }
  ]
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": { "replaced_count": 1 }
}
```

#### `POST /api/v1/schedules/doctor-affiliations/:affiliationId/unavailable-dates`
Registers a date when the doctor will be unavailable.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `doctor` or `clinic_admin`
- **Request Body**:
```json
{
  "date": "2026-12-25",
  "reason": "Christmas Holiday"
}
```
- **Success Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "id": "e4444444-0000-4000-8000-000000000001",
    "doctor_clinic_id": "a1111111-0000-4000-8000-000000000001",
    "unavailable_date": "2026-12-25",
    "reason": "Christmas Holiday"
  }
}
```

#### `DELETE /api/v1/schedules/doctor-affiliations/:affiliationId/unavailable-dates/:date`
Removes a registered unavailable date.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `doctor` or `clinic_admin`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": { "removed": true }
}
```

---

### 3.9 Appointments Lifecycle & Reassignment

#### `GET /api/v1/appointments/mine`
Returns appointments based on the caller's role:
- **Patients**: Returns only appointments booked by the patient.
- **Doctors / Admins**: Returns appointments scoped to the doctor's affiliations or administered clinics.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Authenticated user
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointments": [
      {
        "id": "31000000-0000-4000-8000-000000000001",
        "booking_reference": "MED-83F19A",
        "scheduled_start_at": "2026-11-30T10:00:00.000Z",
        "scheduled_end_at": "2026-11-30T10:30:00.000Z",
        "clinic_timezone": "Asia/Kolkata",
        "status": "confirmed",
        "confirmation_mode_snapshot": "instant",
        "pending_expires_at": null,
        "cancelled_at": null,
        "completed_at": null,
        "no_show_at": null,
        "doctor_clinic_service_id": "f1111111-0000-4000-8000-000000000001",
        "patient": {
          "full_name": "Demo Patient",
          "phone_e164": "+919845000005"
        }
      }
    ],
    "canCancel": true,
    "actor": {
      "isPatient": true,
      "isDoctor": false,
      "isClinicAdmin": false
    }
  }
}
```

#### `POST /api/v1/appointments`
Atomically books an appointment slot with an idempotency key.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `patient`
- **Request Body**:
```json
{
  "serviceId": "f1111111-0000-4000-8000-000000000001",
  "startAt": "2026-11-30T10:00:00+05:30",
  "idempotencyKey": "f3b3780f-90ea-40eb-bd5d-752a514d3478"
}
```
- **Success Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "booking_reference": "MED-83F19A",
    "status": "confirmed",
    "scheduled_start_at": "2026-11-30T04:30:00.000Z",
    "scheduled_end_at": "2026-11-30T05:00:00.000Z"
  }
}
```
- **Error Responses**:
  - `400 INVALID_BODY`: Missing `serviceId`, non-offset ISO `startAt`, or invalid idempotency key.
  - `409 SLOT_UNAVAILABLE`: Selected slot is no longer available.
  - `409 IDEMPOTENCY_KEY_REUSED`: Idempotency key already submitted with different request parameters.

#### `POST /api/v1/appointments/:appointmentId/approve`
Approves a pending appointment.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Assigned `doctor` or clinic `clinic_admin`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "status": "confirmed"
  }
}
```

#### `POST /api/v1/appointments/:appointmentId/reject`
Rejects a pending appointment with an optional reason.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Assigned `doctor` or clinic `clinic_admin`
- **Request Body**:
```json
{
  "reason": "Doctor has an emergency surgery scheduled."
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "status": "rejected"
  }
}
```

#### `POST /api/v1/appointments/:appointmentId/cancel`
Cancels an appointment (enforces cancellation cutoff for patients; clinic admins can override).

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Booking `patient` or clinic `clinic_admin`
- **Request Body**:
```json
{
  "idempotencyKey": "c1a2b3c4-d5e6-47a8-b9c0-d1e2f3a4b5c6",
  "reason": "Schedule conflict."
}
```
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "status": "cancelled"
  }
}
```
- **Error Responses**:
  - `409 CANCELLATION_CUTOFF_PASSED`: Patient attempted cancellation after the clinic cutoff.

#### `POST /api/v1/appointments/:appointmentId/reschedule`
Reschedules an appointment to a new available slot, atomically releasing the old slot.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Booking `patient` or clinic `clinic_admin`
- **Request Body**:
```json
{
  "startAt": "2026-12-02T11:00:00+05:30",
  "idempotencyKey": "r1a2b3c4-d5e6-47a8-b9c0-d1e2f3a4b5c6",
  "reason": "Rescheduled due to client travel."
}
```
- **Success Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "original_appointment_id": "31000000-0000-4000-8000-000000000001",
    "rescheduled_appointment_id": "32000000-0000-4000-8000-000000000002",
    "status": "confirmed"
  }
}
```

#### `POST /api/v1/appointments/:appointmentId/complete`
Marks a confirmed appointment as completed after consultation.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Assigned `doctor`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "status": "completed"
  }
}
```

#### `POST /api/v1/appointments/:appointmentId/no-show`
Marks an appointment as a no-show if the patient fails to attend (requires 15 minutes to have elapsed since scheduled start).

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: Assigned `doctor` or clinic `clinic_admin`
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "status": "no_show"
  }
}
```
- **Error Responses**:
  - `409 NO_SHOW_NOT_YET_ELIGIBLE`: Recorded before 15 minutes have elapsed since start.

#### `POST /api/v1/appointments/:appointmentId/reassign`
Reassigns an existing pending or confirmed appointment to another eligible doctor affiliated with the clinic.

- **Authentication**: Required (`Bearer <token>`)
- **Required Role**: `clinic_admin` (must administer the appointment's clinic)
- **Path Parameters**:
  - `appointmentId` *(UUID)*: The appointment to reassign.
- **Request Body**:
```json
{
  "targetDoctorId": "7025e979-f174-458f-aeda-d7b8d6993c28",
  "reason": "Original doctor called in sick; reassigning to available cardiologist.",
  "targetServiceId": "f1111111-0000-4000-8000-000000000002"
}
```
*(Note: `targetServiceId` is optional; if omitted, the RPC automatically matches an active service offering the same specialization).*
- **Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "appointment_id": "31000000-0000-4000-8000-000000000001",
    "booking_reference": "MED-83F19A",
    "previous_doctor_id": "3cfebd20-006e-4772-88dd-16e021a1ebf4",
    "new_doctor_id": "7025e979-f174-458f-aeda-d7b8d6993c28",
    "clinic_id": "c1111111-0000-4000-8000-000000000001",
    "doctor_clinic_service_id": "f1111111-0000-4000-8000-000000000002",
    "scheduled_start_at": "2026-11-30T10:00:00.000Z",
    "scheduled_end_at": "2026-11-30T10:45:00.000Z",
    "status": "confirmed"
  }
}
```
- **Error Responses**:
  - `400 INVALID_REQUEST`: Target doctor does not offer an active service for the appointment's specialization, or target doctor ID/reason is missing.
  - `403 FORBIDDEN`: Caller does not administer the clinic for this appointment.
  - `404 APPOINTMENT_NOT_FOUND`: Appointment ID not found.
  - `409 INVALID_APPOINTMENT_STATE`: Appointment status is not `pending` or `confirmed`.
  - `409 SLOT_UNAVAILABLE`: Target doctor is unavailable at the scheduled appointment time.


---

## 3.10 Clinic-admin patient appointment history

### `GET /api/v1/clinic-admin/patients/:patientId/appointments`

Returns a patient summary, clinic-scoped appointment history and summary counts for a patient who has appointment history within a clinic administered by the authenticated clinic administrator.

- **Authentication:** Required (`Bearer <supabase_jwt_access_token>`)
- **Required role:** `clinic_admin`
- **Path parameter:** `patientId` — patient UUID.
- **Authorization:** The request is restricted to clinics administered by the caller. A patient identifier does not grant access to records outside the caller's clinic scope.
- **Response handling:** The endpoint returns a sanitized patient summary, appointments visible within the authorized clinic scope and summary counts. It does not provide global patient-account editing, suspension or deletion.
- **Error handling:** Invalid UUIDs are rejected; unauthenticated or unauthorized callers are denied; records outside the administrator's clinic scope are not disclosed.

Example request:

~~~http
GET /api/v1/clinic-admin/patients/00000000-0000-4000-8000-000000000001/appointments
Authorization: Bearer <supabase_jwt_access_token>
~~~

The patient history view is intended for clinic operations and must not be treated as a global patient record search.

## 3.11 Transactional email notification behavior

Appointment routes dispatch notifications asynchronously after successful booking, rescheduling, cancellation, approval and rejection operations. Recipient resolution uses the patient identity, assigned doctor and active clinic-administrator membership for the appointment's clinic. Duplicate recipient addresses are suppressed, and actor self-notifications are suppressed for relevant staff actions.

Email transport is optional and configured through server-only SMTP environment variables. If SMTP is not configured, dispatch is skipped. If sending fails, the appointment transaction is not rolled back. The API response does not guarantee email delivery; the operator must verify provider logs and the recipient inbox during the synthetic end-to-end test.

Notification recipients:
- Patient: appointment lifecycle updates.
- Assigned doctor: appointment assigned/updated and relevant lifecycle decisions.
- Active clinic administrator(s): appointment events requiring clinic oversight, scoped to the appointment clinic.

No email credential belongs in API request payloads, browser code or this documentation.
