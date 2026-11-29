import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createEmailService } from "../src/services/emailService.js";
import {
  generateBookingConfirmedEmail,
  generateBookingPendingEmail,
  generateAppointmentCancelledEmail,
  generateAppointmentRescheduledEmail,
  generateAppointmentApprovedEmail,
  generateAppointmentRejectedEmail,
  generateDoctorNewAppointmentEmail,
  generateDoctorRescheduleEmail,
  generateDoctorCancellationEmail,
  generateDoctorApprovalEmail,
  generateAdminPendingBookingEmail,
  generateAdminRescheduleEmail,
  generateAdminCancellationEmail,
} from "../src/services/emailTemplates.js";
import {
  fetchAppointmentNotificationContext,
  dispatchBookingNotifications,
  dispatchRescheduleNotifications,
  dispatchCancellationNotifications,
  dispatchApprovalNotifications,
  dispatchRejectionNotifications,
} from "../src/services/appointmentNotificationHelper.js";

async function withServer(app, callback) {
  const server = app.listen(0);
  try {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    return await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function createMockTransport({ shouldFail = false } = {}) {
  const sentEmails = [];
  return {
    sentEmails,
    async sendMail(mailOptions) {
      if (shouldFail) {
        throw new Error("SMTP connection failed: 535 Authentication credentials invalid");
      }
      sentEmails.push(mailOptions);
      return { messageId: `msg-${sentEmails.length}-${Date.now()}` };
    },
  };
}

// ============================================================================
// PART 1: EMAIL TEMPLATE GENERATION & ESCAPING TESTS
// ============================================================================

test("1. Email templates generate well-formed HTML and plain-text fallbacks", () => {
  const payload = {
    patientName: "John Doe",
    bookingReference: "MED-PT-2026-001",
    clinicName: "Metro Health Center",
    clinicCity: "Bengaluru",
    doctorName: "Dr. Anita Sharma",
    specializationName: "Cardiology",
    scheduledStartAt: "2026-11-12T10:30:00+05:30",
    scheduledEndAt: "2026-11-12T11:00:00+05:30",
    clinicTimezone: "Asia/Kolkata",
  };

  const confirmed = generateBookingConfirmedEmail(payload);
  assert.ok(confirmed.subject.includes("MED-PT-2026-001"));
  assert.ok(confirmed.html.includes("Appointment Confirmed"));
  assert.ok(confirmed.html.includes("MED-PT-2026-001"));
  assert.ok(confirmed.html.includes("Metro Health Center"));
  assert.ok(confirmed.text.includes("MED-PT-2026-001"));

  const pending = generateBookingPendingEmail(payload);
  assert.ok(pending.subject.includes("Appointment Request Received"));
  assert.ok(pending.html.includes("Awaiting Doctor Approval"));
  assert.ok(pending.text.includes("Awaiting Doctor Approval"));

  const cancelled = generateAppointmentCancelledEmail({
    ...payload,
    reason: "Patient schedule conflict",
  });
  assert.ok(cancelled.subject.includes("Appointment Cancelled"));
  assert.ok(cancelled.html.includes("Patient schedule conflict"));
  assert.ok(cancelled.text.includes("Patient schedule conflict"));

  const rescheduled = generateAppointmentRescheduledEmail({
    ...payload,
    newScheduledStartAt: "2026-11-15T14:00:00+05:30",
    previousScheduledStartAt: "2026-11-12T10:30:00+05:30",
    reason: "Doctor requested earlier time",
  });
  assert.ok(rescheduled.subject.includes("Appointment Rescheduled"));
  assert.ok(rescheduled.html.includes("Rescheduled"));
  assert.ok(rescheduled.html.includes("Doctor requested earlier time"));
  assert.ok(rescheduled.text.includes("Doctor requested earlier time"));

  const approved = generateAppointmentApprovedEmail(payload);
  assert.ok(approved.subject.includes("Appointment Approved"));
  assert.ok(approved.html.includes("approved and confirmed"));

  const rejected = generateAppointmentRejectedEmail({
    ...payload,
    reason: "Doctor unavailable on requested day",
  });
  assert.ok(rejected.subject.includes("Appointment Request Update"));
  assert.ok(rejected.html.includes("Doctor unavailable on requested day"));
});

test("2. Email templates escape special characters to prevent HTML injection", () => {
  const maliciousPayload = {
    patientName: "<script>alert('xss')</script> & Bob",
    bookingReference: "REF-<b>001</b>",
    clinicName: "Health & Wellness <Clinic>",
    clinicCity: "Bengaluru",
    doctorName: "Dr. <Evil>",
    specializationName: "General",
    scheduledStartAt: "2026-11-12T10:30:00+05:30",
    reason: "Test <img src=x onerror=alert(1)> reason",
  };

  const result = generateBookingConfirmedEmail(maliciousPayload);
  assert.ok(!result.html.includes("<script>"));
  assert.ok(result.html.includes("&lt;script&gt;alert(&#039;xss&#039;)&lt;/script&gt;"));
  assert.ok(!result.html.includes("<Clinic>"));
  assert.ok(result.html.includes("&lt;Clinic&gt;"));

  const cancelledResult = generateAppointmentCancelledEmail(maliciousPayload);
  assert.ok(!cancelledResult.html.includes("<img src=x"));
  assert.ok(cancelledResult.html.includes("&lt;img src=x"));
});

// ============================================================================
// PART 2: EMAIL SERVICE UNIT & ISOLATION TESTS
// ============================================================================

test("3. EmailService correctly identifies unconfigured environment and fails safely", async () => {
  const service = createEmailService({
    env: {
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    },
  });

  assert.equal(service.isConfigured, false);

  // Calling methods when unconfigured must not throw
  const res = await service.sendBookingConfirmation({
    recipientEmail: "patient@example.com",
    bookingReference: "MED-001",
  });

  assert.equal(res.sent, false);
  assert.equal(res.skipped, true);
  assert.equal(res.reason, "SMTP_NOT_CONFIGURED");
});

test("4. EmailService rejects invalid or missing recipient email safely", async () => {
  const mockTransport = createMockTransport();
  const service = createEmailService({ transport: mockTransport });

  assert.equal(service.isConfigured, true);

  const res1 = await service.sendBookingConfirmation({
    recipientEmail: null,
    bookingReference: "MED-001",
  });
  assert.equal(res1.sent, false);
  assert.equal(res1.reason, "INVALID_RECIPIENT");

  const res2 = await service.sendBookingConfirmation({
    recipientEmail: "not-an-email",
    bookingReference: "MED-001",
  });
  assert.equal(res2.sent, false);
  assert.equal(res2.reason, "INVALID_RECIPIENT");

  assert.equal(mockTransport.sentEmails.length, 0);
});

test("5. EmailService delivers email and captures sender from config", async () => {
  const mockTransport = createMockTransport();
  const service = createEmailService({
    env: {
      SMTP_FROM: "akashprabhu0302@gmail.com",
      SMTP_FROM_NAME: "Medislot",
    },
    transport: mockTransport,
  });

  const res = await service.sendBookingConfirmation({
    recipientEmail: "patient@example.com",
    patientName: "Jane Doe",
    bookingReference: "MED-PT-1234",
    clinicName: "Metro Health",
    scheduledStartAt: "2026-11-12T10:00:00+05:30",
  });

  assert.equal(res.sent, true);
  assert.equal(mockTransport.sentEmails.length, 1);
  const email = mockTransport.sentEmails[0];
  assert.equal(email.from, '"Medislot" <akashprabhu0302@gmail.com>');
  assert.equal(email.to, "patient@example.com");
  assert.ok(email.subject.includes("MED-PT-1234"));
});

test("6. EmailService handles transport error gracefully without crashing", async () => {
  const failingTransport = createMockTransport({ shouldFail: true });
  const service = createEmailService({ transport: failingTransport });

  const res = await service.sendBookingConfirmation({
    recipientEmail: "patient@example.com",
    bookingReference: "MED-PT-FAIL",
  });

  assert.equal(res.sent, false);
  assert.ok(res.error.includes("SMTP connection failed"));
});

// ============================================================================
// PART 3: END-TO-END ROUTE INTEGRATION TESTS WITH MOCKED TRANSPORT
// ============================================================================

test("7. Successful appointment booking triggers confirmation email via mock transport", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-booked@example.com", user_metadata: { full_name: "Test Patient" } },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000001",
                booking_reference: "MED-BOOK-001",
                appointment_status: "confirmed",
                scheduled_start_at: "2026-11-12T10:00:00+05:30",
                scheduled_end_at: "2026-11-12T10:30:00+05:30",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-12T10:00:00+05:30",
        idempotencyKey: "idem-key-booking-001",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.booking_reference, "MED-BOOK-001");

    // Wait a brief tick for the asynchronous fire-and-forget notification
    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(mockTransport.sentEmails.length, 1);
    assert.equal(mockTransport.sentEmails[0].to, "patient-booked@example.com");
    assert.ok(mockTransport.sentEmails[0].subject.includes("MED-BOOK-001"));
    assert.ok(mockTransport.sentEmails[0].html.includes("Appointment Confirmed"));
  });
});

test("7b. Appointment booking in approval-required mode triggers pending-request email", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-pending@example.com", user_metadata: { full_name: "Pending Patient" } },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000099",
                booking_reference: "MED-PEND-099",
                appointment_status: "pending",
                scheduled_start_at: "2026-11-14T15:00:00+05:30",
                scheduled_end_at: "2026-11-14T15:30:00+05:30",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-14T15:00:00+05:30",
        idempotencyKey: "idem-key-booking-099",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.appointment_status, "pending");

    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(mockTransport.sentEmails.length, 1);
    assert.equal(mockTransport.sentEmails[0].to, "patient-pending@example.com");
    assert.ok(mockTransport.sentEmails[0].subject.includes("Appointment Request Received"));
    assert.ok(mockTransport.sentEmails[0].html.includes("Awaiting Doctor Approval"));
  });
});

test("8. Successful appointment cancellation triggers cancellation email", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-cancelled@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "cancel_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000002",
                booking_reference: "MED-CANCEL-001",
                appointment_status: "cancelled",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/27000000-0000-4000-8000-000000000002/cancel`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idempotencyKey: "idem-key-cancel-001",
        reason: "Traveling out of town",
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);

    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(mockTransport.sentEmails.length, 1);
    assert.equal(mockTransport.sentEmails[0].to, "patient-cancelled@example.com");
    assert.ok(mockTransport.sentEmails[0].subject.includes("MED-CANCEL-001"));
    assert.ok(mockTransport.sentEmails[0].html.includes("Traveling out of town"));
  });
});

test("9. Successful appointment rescheduling triggers rescheduling email", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-rescheduled@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "reschedule_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000003",
                booking_reference: "MED-RESCHED-001",
                appointment_status: "rescheduled",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/27000000-0000-4000-8000-000000000003/reschedule`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startAt: "2026-11-18T14:30:00+05:30",
        idempotencyKey: "idem-key-resched-001",
        reason: "Need afternoon slot",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);

    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(mockTransport.sentEmails.length, 1);
    assert.equal(mockTransport.sentEmails[0].to, "patient-rescheduled@example.com");
    assert.ok(mockTransport.sentEmails[0].subject.includes("MED-RESCHED-001"));
    assert.ok(mockTransport.sentEmails[0].html.includes("Need afternoon slot"));
    assert.ok(mockTransport.sentEmails[0].html.includes("New Date &amp; Time") || mockTransport.sentEmails[0].html.includes("New Date & Time"));
    assert.ok(mockTransport.sentEmails[0].text.includes("New Date & Time"));
  });
});

test("10. Successful appointment approval and rejection trigger respective emails", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "doc-1", email: "doctor@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: "27000000-0000-4000-8000-000000000004",
                booking_reference: "MED-APPR-001",
                scheduled_start_at: "2026-11-20T11:00:00+05:30",
                patient: { email: "patient-approvee@example.com", full_name: "Patient Approvee" },
                service: { display_name: "General Checkup" },
              },
              error: null,
            }),
          }),
        }),
      }),
      rpc: async (name) => {
        if (name === "approve_appointment") {
          return {
            data: [{ appointment_id: "27000000-0000-4000-8000-000000000004", appointment_status: "confirmed" }],
            error: null,
          };
        }
        if (name === "reject_appointment") {
          return {
            data: [{ appointment_id: "27000000-0000-4000-8000-000000000004", appointment_status: "rejected" }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    // Approve test
    const resApprove = await fetch(`${baseUrl}/api/v1/appointments/27000000-0000-4000-8000-000000000004/approve`, {
      method: "POST",
      headers: { Authorization: "Bearer doc-token" },
    });
    assert.equal(resApprove.status, 200);

    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(mockTransport.sentEmails.length, 1);
    assert.equal(mockTransport.sentEmails[0].to, "patient-approvee@example.com");
    assert.ok(mockTransport.sentEmails[0].subject.includes("Appointment Approved"));

    // Reject test
    const resReject = await fetch(`${baseUrl}/api/v1/appointments/27000000-0000-4000-8000-000000000004/reject`, {
      method: "POST",
      headers: { Authorization: "Bearer doc-token", "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Doctor on emergency surgery" }),
    });
    assert.equal(resReject.status, 200);

    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(mockTransport.sentEmails.length, 2);
    assert.equal(mockTransport.sentEmails[1].to, "patient-approvee@example.com");
    assert.ok(mockTransport.sentEmails[1].subject.includes("Appointment Request Update"));
    assert.ok(mockTransport.sentEmails[1].html.includes("Doctor on emergency surgery"));
  });
});

test("11. SMTP delivery failure NEVER rolls back or invalidates appointment transaction", async () => {
  const failingTransport = createMockTransport({ shouldFail: true });
  const emailService = createEmailService({ transport: failingTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-fail@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000005",
                booking_reference: "MED-RESILIENT-001",
                appointment_status: "confirmed",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    // When SMTP fails, the HTTP request must still succeed with 201 and valid data
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-12T10:00:00+05:30",
        idempotencyKey: "idem-key-resilient-001",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.booking_reference, "MED-RESILIENT-001");

    // Wait a brief tick to ensure async error was logged and contained
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
});

test("12. Missing SMTP configuration fails safely without throwing in routes", async () => {
  // Completely unconfigured service
  const unconfiguredService = createEmailService({ env: {} });

  const app = createApp({
    emailService: unconfiguredService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "patient-no-smtp@example.com" },
      error: null,
    }),
    createRpcClient: () => ({
      rpc: async (name) => {
        if (name === "cancel_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000006",
                booking_reference: "MED-NOSMTP-001",
                appointment_status: "cancelled",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/appointments/27000000-0000-4000-8000-000000000006/cancel`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idempotencyKey: "idem-key-no-smtp-001",
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
  });
});

test("13. Recipient email is strictly resolved from trusted database/auth records and ignores client-supplied email", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({ transport: mockTransport });

  const app = createApp({
    emailService,
    verifyAccessToken: async () => ({
      user: { id: "pat-1", email: "trusted-patient-db@example.com", user_metadata: { full_name: "Trusted Patient" } },
      error: null,
    }),
    createRpcClient: () => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: "27000000-0000-4000-8000-000000000007",
                booking_reference: "MED-SECURE-001",
                scheduled_start_at: "2026-11-22T10:00:00+05:30",
                patient: { email: "trusted-patient-db@example.com", full_name: "Trusted Patient" },
                service: { display_name: "Cardiology Consultation" },
              },
              error: null,
            }),
          }),
        }),
      }),
      rpc: async (name) => {
        if (name === "create_appointment") {
          return {
            data: [
              {
                appointment_id: "27000000-0000-4000-8000-000000000007",
                booking_reference: "MED-SECURE-001",
                appointment_status: "confirmed",
                scheduled_start_at: "2026-11-22T10:00:00+05:30",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    // Arbitrary/malicious client attempts to inject an unauthorized recipient email in the request body
    const res = await fetch(`${baseUrl}/api/v1/appointments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId: "25000000-0000-4000-8000-000000000001",
        startAt: "2026-11-22T10:00:00+05:30",
        idempotencyKey: "idem-key-secure-001",
        email: "hacker-arbitrary@evil.com", // Client-supplied recipient injection attempt
      }),
    });

    assert.equal(res.status, 201);

    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(mockTransport.sentEmails.length, 1);
    // Verified: Recipient is taken from trusted auth/DB record, NOT the arbitrary request body
    assert.equal(mockTransport.sentEmails[0].to, "trusted-patient-db@example.com");
    assert.notEqual(mockTransport.sentEmails[0].to, "hacker-arbitrary@evil.com");
  });
});

test("14. Default sender name in dispatched email headers is exactly Medislot", async () => {
  const mockTransport = createMockTransport();
  const emailService = createEmailService({
    env: {
      SMTP_FROM: "akashprabhu0302@gmail.com",
      SMTP_FROM_NAME: "Medislot",
    },
    transport: mockTransport,
  });

  await emailService.sendBookingConfirmation({
    recipientEmail: "recipient@example.com",
    bookingReference: "MED-SENDER-001",
  });

  assert.equal(mockTransport.sentEmails.length, 1);
  assert.equal(mockTransport.sentEmails[0].from, '"Medislot" <akashprabhu0302@gmail.com>');
});

// ============================================================================
// PART 4: ROLE-BASED NOTIFICATION MATRIX & MULTI-RECIPIENT DISPATCH TESTS
// ============================================================================

test("15. Doctor and Admin email templates render role-specific details and sanitize HTML", () => {
  const doctorPayload = {
    doctorName: "Dr. Anita Sharma",
    patientName: "John <script>alert(1)</script> Doe",
    bookingReference: "MED-DOC-001",
    clinicName: "Metro Care Clinic",
    clinicCity: "Bengaluru",
    specializationName: "Cardiology",
    scheduledStartAt: "2026-11-20T10:00:00+05:30",
    scheduledEndAt: "2026-11-20T10:30:00+05:30",
    clinicTimezone: "Asia/Kolkata",
    reason: "Doctor emergency leave",
  };

  const newApptDoc = generateDoctorNewAppointmentEmail(doctorPayload);
  assert.ok(newApptDoc.subject.includes("New Appointment"));
  assert.ok(newApptDoc.html.includes("Dr. Anita Sharma"));
  assert.ok(!newApptDoc.html.includes("<script>"));
  assert.ok(newApptDoc.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));

  const cancelDoc = generateDoctorCancellationEmail(doctorPayload);
  assert.ok(cancelDoc.subject.includes("Appointment Cancelled"));
  assert.ok(cancelDoc.html.includes("released back into open availability"));

  const adminPayload = {
    patientName: "Jane Smith",
    doctorName: "Dr. Anita Sharma",
    bookingReference: "MED-ADM-001",
    clinicName: "Metro Care Clinic",
    clinicCity: "Bengaluru",
    scheduledStartAt: "2026-11-20T11:00:00+05:30",
    clinicTimezone: "Asia/Kolkata",
    confirmationModeSnapshot: "approval_required",
  };

  const adminPending = generateAdminPendingBookingEmail(adminPayload);
  assert.ok(adminPending.subject.includes("Action Required") || adminPending.subject.includes("Pending Booking"));
  assert.ok(adminPending.html.includes("Action Required"));

  const adminCancel = generateAdminCancellationEmail(adminPayload);
  assert.ok(adminCancel.subject.includes("Appointment Cancelled"));
  assert.ok(adminCancel.html.includes("Appointment Cancelled"));
});

test("16. Instant booking dispatches notifications to Patient and Doctor, but NOT Admin", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  await dispatchBookingNotifications({
    appointmentId: "mock-id-1",
    mailer,
    fallback: {
      recipientEmail: "patient-16@example.com",
      doctorEmail: "doctor-16@example.com",
      adminEmails: ["admin-16@example.com"],
      bookingReference: "MED-INSTANT-16",
      status: "confirmed",
      confirmationModeSnapshot: "instant",
      patientName: "Patient Sixteen",
      doctorName: "Dr. Sixteen",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 2);
  const recipients = mockTransport.sentEmails.map((e) => e.to);
  assert.ok(recipients.includes("patient-16@example.com"));
  assert.ok(recipients.includes("doctor-16@example.com"));
  assert.ok(!recipients.includes("admin-16@example.com"));
});

test("17. Approval-required booking dispatches to Patient, Doctor, AND Clinic Admin", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  await dispatchBookingNotifications({
    appointmentId: "mock-id-2",
    mailer,
    fallback: {
      recipientEmail: "patient-17@example.com",
      doctorEmail: "doctor-17@example.com",
      adminEmails: ["admin-17@example.com"],
      bookingReference: "MED-PENDING-17",
      status: "pending",
      confirmationModeSnapshot: "approval_required",
      patientName: "Patient Seventeen",
      doctorName: "Dr. Seventeen",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 3);
  const recipients = mockTransport.sentEmails.map((e) => e.to);
  assert.ok(recipients.includes("patient-17@example.com"));
  assert.ok(recipients.includes("doctor-17@example.com"));
  assert.ok(recipients.includes("admin-17@example.com"));

  const adminEmail = mockTransport.sentEmails.find((e) => e.to === "admin-17@example.com");
  assert.ok(adminEmail.subject.includes("Pending Booking") || adminEmail.subject.includes("Action Required"));
});

test("18. Appointment rescheduling dispatches to Patient, Doctor, AND Clinic Admin", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  await dispatchRescheduleNotifications({
    appointmentId: "mock-id-3",
    newScheduledStartAt: "2026-11-25T14:00:00+05:30",
    reason: "Patient requested morning-to-afternoon move",
    mailer,
    fallback: {
      recipientEmail: "patient-18@example.com",
      doctorEmail: "doctor-18@example.com",
      adminEmails: ["admin-18@example.com"],
      bookingReference: "MED-RESCHED-18",
      patientName: "Patient Eighteen",
      doctorName: "Dr. Eighteen",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 3);
  const recipients = mockTransport.sentEmails.map((e) => e.to);
  assert.ok(recipients.includes("patient-18@example.com"));
  assert.ok(recipients.includes("doctor-18@example.com"));
  assert.ok(recipients.includes("admin-18@example.com"));

  const doctorEmail = mockTransport.sentEmails.find((e) => e.to === "doctor-18@example.com");
  assert.ok(doctorEmail.subject.includes("Rescheduled") || doctorEmail.subject.includes("Schedule Update"));
  assert.ok(doctorEmail.html.includes("Patient requested morning-to-afternoon move"));
});

test("19. Appointment cancellation dispatches to Patient, Doctor, AND Clinic Admin", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  await dispatchCancellationNotifications({
    appointmentId: "mock-id-4",
    reason: "Personal conflict",
    mailer,
    fallback: {
      recipientEmail: "patient-19@example.com",
      doctorEmail: "doctor-19@example.com",
      adminEmails: ["admin-19@example.com"],
      bookingReference: "MED-CANCEL-19",
      patientName: "Patient Nineteen",
      doctorName: "Dr. Nineteen",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 3);
  const recipients = mockTransport.sentEmails.map((e) => e.to);
  assert.ok(recipients.includes("patient-19@example.com"));
  assert.ok(recipients.includes("doctor-19@example.com"));
  assert.ok(recipients.includes("admin-19@example.com"));
});

test("20. Approval notifies Patient and Doctor; Rejection notifies Patient only", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  // 1. Approval
  await dispatchApprovalNotifications({
    appointmentId: "mock-id-5",
    mailer,
    fallback: {
      recipientEmail: "patient-20@example.com",
      doctorEmail: "doctor-20@example.com",
      adminEmails: ["admin-20@example.com"],
      bookingReference: "MED-APPROVE-20",
      patientName: "Patient Twenty",
      doctorName: "Dr. Twenty",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 2);
  const approvalRecipients = mockTransport.sentEmails.map((e) => e.to);
  assert.ok(approvalRecipients.includes("patient-20@example.com"));
  assert.ok(approvalRecipients.includes("doctor-20@example.com"));
  assert.ok(!approvalRecipients.includes("admin-20@example.com"));

  mockTransport.sentEmails.length = 0; // Clear

  // 2. Rejection
  await dispatchRejectionNotifications({
    appointmentId: "mock-id-5",
    reason: "Fully booked for this session",
    mailer,
    fallback: {
      recipientEmail: "patient-20@example.com",
      doctorEmail: "doctor-20@example.com",
      adminEmails: ["admin-20@example.com"],
      bookingReference: "MED-REJECT-20",
      patientName: "Patient Twenty",
      doctorName: "Dr. Twenty",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  assert.equal(mockTransport.sentEmails.length, 1);
  assert.equal(mockTransport.sentEmails[0].to, "patient-20@example.com");
  assert.ok(mockTransport.sentEmails[0].subject.includes("Appointment Request Update"));
  assert.ok(mockTransport.sentEmails[0].html.includes("Fully booked for this session"));
});

test("21. Recipient resolution strictly isolates clinic administrators by clinic affiliation", async () => {
  const mockDb = {
    from: (table) => {
      if (table === "appointments") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "appt-clinic-a",
                  booking_reference: "MED-ISO-001",
                  scheduled_start_at: "2026-11-20T10:00:00+05:30",
                  patient: { email: "patient-iso@example.com", full_name: "Patient Iso" },
                  service: {
                    doctor_clinic: {
                      clinic: { id: "clinic-aaa", name: "Alpha Clinic", contact_email: "contact@alpha.com" },
                      doctor: { profile: { email: "dr-alpha@example.com", full_name: "Dr. Alpha" } },
                    },
                  },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "clinic_admins") {
        return {
          select: () => ({
            eq: (col, val) => ({
              eq: () => {
                if (col === "clinic_id" && val === "clinic-aaa") {
                  return Promise.resolve({
                    data: [{ profile: { email: "admin-alpha@alphaclinic.com" } }],
                    error: null,
                  });
                }
                return Promise.resolve({
                  data: [{ profile: { email: "admin-beta@betaclinic.com" } }],
                  error: null,
                });
              },
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: () => ({ data: null }) }) }) };
    },
  };

  const context = await fetchAppointmentNotificationContext({
    client: mockDb,
    appointmentId: "appt-clinic-a",
  });

  assert.equal(context.clinicId, "clinic-aaa");
  assert.equal(context.doctorEmail, "dr-alpha@example.com");
  assert.deepEqual(context.adminEmails, ["admin-alpha@alphaclinic.com"]);
  assert.ok(!context.adminEmails.includes("admin-beta@betaclinic.com"));
});

test("22. Duplicate email suppression prevents multiple emails to the same recipient address", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  // Doctor and Admin happen to share the same email address in this test fixture
  await dispatchBookingNotifications({
    appointmentId: "mock-id-dedup",
    mailer,
    fallback: {
      recipientEmail: "shared-user@example.com",
      doctorEmail: "shared-user@example.com", // Same as patient
      adminEmails: ["shared-user@example.com"], // Same as patient & doctor
      bookingReference: "MED-DEDUP-001",
      status: "pending",
      confirmationModeSnapshot: "approval_required",
      patientName: "Shared User",
      doctorName: "Dr. Shared",
      clinicName: "Shared Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  // Only 1 email should have been sent to shared-user@example.com despite matching 3 roles
  assert.equal(mockTransport.sentEmails.length, 1);
  assert.equal(mockTransport.sentEmails[0].to, "shared-user@example.com");
});

test("23. Actor duplicate suppression prevents an acting doctor or admin from receiving redundant self-notifications", async () => {
  const mockTransport = createMockTransport();
  const mailer = createEmailService({ transport: mockTransport });

  // Scenario A: Administrator cancels an appointment
  await dispatchCancellationNotifications({
    appointmentId: "mock-id-actor-1",
    actorEmail: "admin-actor@clinic.com", // The admin who performed the cancellation
    mailer,
    fallback: {
      recipientEmail: "patient@example.com",
      doctorEmail: "doctor@example.com",
      adminEmails: ["admin-actor@clinic.com", "other-admin@clinic.com"],
      bookingReference: "MED-ACTOR-001",
      patientName: "Patient One",
      doctorName: "Dr. Doctor",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  // Expected recipients: patient, doctor, other-admin (acting admin is suppressed)
  const cancelRecipients = mockTransport.sentEmails.map((e) => e.to);
  assert.equal(cancelRecipients.length, 3);
  assert.ok(cancelRecipients.includes("patient@example.com"));
  assert.ok(cancelRecipients.includes("doctor@example.com"));
  assert.ok(cancelRecipients.includes("other-admin@clinic.com"));
  assert.ok(!cancelRecipients.includes("admin-actor@clinic.com"));

  mockTransport.sentEmails.length = 0;

  // Scenario B: Doctor approves an appointment
  await dispatchApprovalNotifications({
    appointmentId: "mock-id-actor-2",
    actorEmail: "dr-actor@clinic.com", // The doctor who approved it
    mailer,
    fallback: {
      recipientEmail: "patient@example.com",
      doctorEmail: "dr-actor@clinic.com",
      adminEmails: ["admin@clinic.com"],
      bookingReference: "MED-ACTOR-002",
      patientName: "Patient Two",
      doctorName: "Dr. Actor",
      clinicName: "Metro Clinic",
      scheduledStartAt: "2026-11-20T10:00:00+05:30",
    },
  });

  // Expected recipients: patient only (doctor self-approval is suppressed; admin gets no duplicate per matrix)
  const approvalRecipients = mockTransport.sentEmails.map((e) => e.to);
  assert.equal(approvalRecipients.length, 1);
  assert.equal(approvalRecipients[0], "patient@example.com");
  assert.ok(!approvalRecipients.includes("dr-actor@clinic.com"));
});

test("24. Public directory contact_email is NOT treated as an administrator notification inbox", async () => {
  const mockDb = {
    from: (table) => {
      if (table === "appointments") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "appt-public-dir",
                  booking_reference: "MED-DIR-001",
                  scheduled_start_at: "2026-11-20T10:00:00+05:30",
                  patient: { email: "patient-dir@example.com", full_name: "Patient Dir" },
                  service: {
                    doctor_clinic: {
                      clinic: { id: "clinic-no-admin", name: "Public Clinic", contact_email: "public-inquiry@clinic.com" },
                      doctor: { profile: { email: "dr-dir@example.com", full_name: "Dr. Dir" } },
                    },
                  },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "clinic_admins") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: [], error: null }), // Zero active admins
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: () => ({ data: null }) }) }) };
    },
  };

  const context = await fetchAppointmentNotificationContext({
    client: mockDb,
    appointmentId: "appt-public-dir",
  });

  // Admin emails should be empty, NOT falling back to public-inquiry@clinic.com
  assert.deepEqual(context.adminEmails, []);
  assert.ok(!context.adminEmails.includes("public-inquiry@clinic.com"));
});
