/**
 * Professional responsive email templates for MEDISLOT transactional notifications.
 * Uses inline CSS for universal email client compatibility (Gmail, Outlook, Apple Mail).
 */

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatAppointmentDate(isoString, timezone = "Asia/Kolkata") {
  if (!isoString) return "—";
  try {
    const d = new Date(isoString);
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: timezone,
      weekday: "long",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return isoString;
  }
}

function baseLayout({ title, badgeText, badgeBg, badgeColor, contentHtml }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; -webkit-font-smoothing: antialiased; line-height: 1.5;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 580px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="padding: 28px 32px 20px; background-color: #134e4a; text-align: left;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <span style="font-size: 20px; font-weight: 800; letter-spacing: 0.05em; color: #ffffff; text-transform: uppercase;">MEDISLOT</span>
                    <span style="display: block; font-size: 12px; color: #99f6e4; margin-top: 2px;">Smart Clinic Appointment &amp; Schedule Management</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 32px;">
              <div style="margin-bottom: 24px;">
                <span style="display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; background-color: ${badgeBg}; color: ${badgeColor};">
                  ${escapeHtml(badgeText)}
                </span>
                <h1 style="margin: 12px 0 0; font-size: 22px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                  ${escapeHtml(title)}
                </h1>
              </div>

              ${contentHtml}

              <!-- Divider -->
              <div style="margin: 28px 0; border-top: 1px solid #e2e8f0;"></div>

              <!-- Assistance Note -->
              <p style="margin: 0; font-size: 13px; color: #64748b;">
                Need assistance with your booking? Visit your MEDISLOT account dashboard to manage your appointments.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <p style="margin: 0 0 6px; font-size: 12px; color: #94a3b8;">
                This is an automated operational notification sent by MEDISLOT. Please do not reply directly to this email.
              </p>
              <p style="margin: 0; font-size: 11px; color: #cbd5e1;">
                &copy; ${new Date().getFullYear()} MEDISLOT Healthcare Systems. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function detailsCardHtml(items) {
  const rows = items
    .filter((item) => item && item.value)
    .map(
      (item) => `
        <tr>
          <td style="padding: 8px 12px; font-size: 13px; font-weight: 600; color: #64748b; width: 36%; vertical-align: top; border-bottom: 1px solid #f1f5f9;">
            ${escapeHtml(item.label)}
          </td>
          <td style="padding: 8px 12px; font-size: 13px; font-weight: 600; color: #1e293b; border-bottom: 1px solid #f1f5f9;">
            ${escapeHtml(item.value)}
          </td>
        </tr>`,
    )
    .join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 18px 0; border-collapse: collapse;">
      ${rows}
    </table>`;
}

export function generateBookingConfirmedEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  specializationName,
  scheduledStartAt,
  scheduledEndAt,
  clinicTimezone,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `Appointment Confirmed: #${bookingReference} at ${clinicName || "MEDISLOT"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      Your appointment has been confirmed. Below are the details of your scheduled consultation:
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Specialization", value: specializationName },
      { label: "Date & Time", value: formattedTime },
      { label: "Timezone", value: clinicTimezone || "Asia/Kolkata" },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      Please arrive 10 minutes prior to your scheduled time. If you need to reschedule or cancel, you can do so directly from your patient portal within the clinic's cancellation window.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Confirmed",
    badgeText: "Confirmed",
    badgeBg: "#e6f4f1",
    badgeColor: "#134e4a",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Confirmed

Dear ${patientName || "Patient"},

Your appointment has been successfully confirmed.

Booking Reference: #${bookingReference}
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}${specializationName ? ` (${specializationName})` : ""}
Date & Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})

Please arrive 10 minutes prior to your scheduled time.

Manage your booking in your MEDISLOT dashboard:
https://medislot-lake.vercel.app

This is an automated notification from MEDISLOT. Please do not reply directly.`;

  return { subject, html, text };
}

export function generateBookingPendingEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  specializationName,
  scheduledStartAt,
  clinicTimezone,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `Appointment Request Received: #${bookingReference} at ${clinicName || "MEDISLOT"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      We have received your appointment request. This clinic requires doctor confirmation before the slot is finalized.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Status", value: "Awaiting Doctor Approval" },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Specialization", value: specializationName },
      { label: "Requested Time", value: formattedTime },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #78350f; background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 6px; padding: 12px; line-height: 1.5;">
      <strong>Next steps:</strong> The clinic doctor will review your requested slot. You will receive an immediate notification as soon as the appointment is confirmed.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Request Received",
    badgeText: "Pending Approval",
    badgeBg: "#fef3c7",
    badgeColor: "#78350f",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Request Received

Dear ${patientName || "Patient"},

We have received your appointment request. The clinic doctor will review and confirm your booking.

Booking Reference: #${bookingReference}
Status: Awaiting Doctor Approval
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}${specializationName ? ` (${specializationName})` : ""}
Requested Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})

You will receive an update once the doctor reviews your request.

Manage your booking in your MEDISLOT dashboard:
https://medislot-lake.vercel.app`;

  return { subject, html, text };
}

export function generateAppointmentCancelledEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  scheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `Appointment Cancelled: #${bookingReference}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      This email confirms that your appointment has been cancelled.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Scheduled Time", value: formattedTime },
      { label: "Reason", value: reason ? String(reason).trim() : null },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      If you would like to book a new consultation, you can select another convenient slot on MEDISLOT anytime.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Cancelled",
    badgeText: "Cancelled",
    badgeBg: "#fee2e2",
    badgeColor: "#7f1d1d",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Cancelled

Dear ${patientName || "Patient"},

Your appointment has been cancelled.

Booking Reference: #${bookingReference}
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}
Scheduled Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})${reason ? `\nReason: ${reason}` : ""}

You can book a new appointment anytime via MEDISLOT:
https://medislot-lake.vercel.app`;

  return { subject, html, text };
}

export function generateAppointmentRescheduledEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  specializationName,
  newScheduledStartAt,
  previousScheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedNewTime = formatAppointmentDate(newScheduledStartAt, clinicTimezone);
  const formattedPrevTime = previousScheduledStartAt
    ? formatAppointmentDate(previousScheduledStartAt, clinicTimezone)
    : null;
  const subject = `Appointment Rescheduled: #${bookingReference}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      Your appointment has been successfully rescheduled to a new time.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "New Date & Time", value: formattedNewTime },
      { label: "Previous Time", value: formattedPrevTime },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Specialization", value: specializationName },
      { label: "Reschedule Note", value: reason ? String(reason).trim() : null },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      Please mark the new time on your calendar. You can review your updated schedule on MEDISLOT anytime.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Rescheduled",
    badgeText: "Rescheduled",
    badgeBg: "#e0f2fe",
    badgeColor: "#0369a1",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Rescheduled

Dear ${patientName || "Patient"},

Your appointment has been rescheduled.

Booking Reference: #${bookingReference}
New Date & Time: ${formattedNewTime} (${clinicTimezone || "Asia/Kolkata"})${formattedPrevTime ? `\nPrevious Time: ${formattedPrevTime}` : ""}
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}${specializationName ? ` (${specializationName})` : ""}${reason ? `\nNote: ${reason}` : ""}

Review your updated schedule on MEDISLOT:
https://medislot-lake.vercel.app`;

  return { subject, html, text };
}

export function generateAppointmentApprovedEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  specializationName,
  scheduledStartAt,
  clinicTimezone,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `Appointment Approved: #${bookingReference} at ${clinicName || "MEDISLOT"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      Great news! Your requested appointment has been <strong>approved and confirmed</strong> by your clinic doctor.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Status", value: "Confirmed" },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Specialization", value: specializationName },
      { label: "Confirmed Time", value: formattedTime },
      { label: "Timezone", value: clinicTimezone || "Asia/Kolkata" },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      Please arrive 10 minutes prior to your consultation. Thank you for choosing MEDISLOT!
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Approved & Confirmed",
    badgeText: "Confirmed",
    badgeBg: "#e6f4f1",
    badgeColor: "#134e4a",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Approved & Confirmed

Dear ${patientName || "Patient"},

Your appointment has been approved and confirmed by the clinic doctor.

Booking Reference: #${bookingReference}
Status: Confirmed
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}${specializationName ? ` (${specializationName})` : ""}
Confirmed Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})

Please arrive 10 minutes prior to your consultation.
https://medislot-lake.vercel.app`;

  return { subject, html, text };
}

export function generateAppointmentRejectedEmail({
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  doctorName,
  scheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `Appointment Request Update: #${bookingReference}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(patientName || "Patient")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      We regret to inform you that your appointment request for <strong>${escapeHtml(formattedTime)}</strong> could not be approved at this time.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Status", value: "Declined" },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Reason", value: reason ? String(reason).trim() : "Schedule conflict or clinic unavailable" },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      We apologize for the inconvenience. Please visit MEDISLOT to explore other available doctors or alternate time slots.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Request Declined",
    badgeText: "Declined",
    badgeBg: "#fee2e2",
    badgeColor: "#7f1d1d",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Request Declined

Dear ${patientName || "Patient"},

Your appointment request could not be approved at this time.

Booking Reference: #${bookingReference}
Status: Declined
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Doctor: ${doctorName || "—"}${reason ? `\nReason: ${reason}` : ""}

Please visit MEDISLOT to choose an alternative consultation slot:
https://medislot-lake.vercel.app`;

  return { subject, html, text };
}

// ============================================================================
// DOCTOR NOTIFICATION TEMPLATES
// ============================================================================

export function generateDoctorNewAppointmentEmail({
  doctorName,
  patientName,
  bookingReference,
  clinicName,
  clinicCity,
  specializationName,
  scheduledStartAt,
  scheduledEndAt,
  clinicTimezone,
  status,
}) {
  const isPending = status === "pending";
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `[MEDISLOT] New Appointment: #${bookingReference} with ${patientName || "Patient"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>Dr. ${escapeHtml((doctorName || "Doctor").replace(/^Dr\.\s*/i, ""))}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      ${
        isPending
          ? "A new appointment request has been submitted for your clinical schedule and is currently <strong>awaiting confirmation</strong>."
          : "A new appointment has been confirmed on your clinical schedule."
      }
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient Name", value: patientName || "Confidential Patient" },
      { label: "Status", value: isPending ? "Pending Review" : "Confirmed" },
      { label: "Clinic", value: clinicCity ? `${clinicName} (${clinicCity})` : clinicName },
      { label: "Service", value: specializationName },
      { label: "Date & Time", value: formattedTime },
      { label: "Timezone", value: clinicTimezone || "Asia/Kolkata" },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      ${
        isPending
          ? "Please sign in to your MEDISLOT Doctor Workspace to review and approve or reject this request."
          : "Please consult your Doctor Workspace schedule for updated daily consultations."
      }
    </p>
  `;

  const html = baseLayout({
    title: isPending ? "New Appointment Request (Pending)" : "New Appointment Scheduled",
    badgeText: isPending ? "Action Required" : "New Booking",
    badgeBg: isPending ? "#fef3c7" : "#e6f4f1",
    badgeColor: isPending ? "#78350f" : "#134e4a",
    contentHtml,
  });

  const text = `MEDISLOT - Doctor Workspace Notification

Dear Dr. ${(doctorName || "Doctor").replace(/^Dr\.\s*/i, "")},

${isPending ? "A new appointment request is awaiting your review." : "A new appointment has been scheduled on your roster."}

Booking Reference: #${bookingReference}
Patient: ${patientName || "Patient"}
Status: ${isPending ? "Pending Review" : "Confirmed"}
Clinic: ${clinicName || "—"}${clinicCity ? ` (${clinicCity})` : ""}
Service: ${specializationName || "—"}
Date & Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})

Sign in to your doctor workspace:
https://medislot-lake.vercel.app/#my-appointments`;

  return { subject, html, text };
}

export function generateDoctorRescheduleEmail({
  doctorName,
  patientName,
  bookingReference,
  clinicName,
  specializationName,
  newScheduledStartAt,
  previousScheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedNewTime = formatAppointmentDate(newScheduledStartAt, clinicTimezone);
  const formattedPrevTime = previousScheduledStartAt
    ? formatAppointmentDate(previousScheduledStartAt, clinicTimezone)
    : null;
  const subject = `[MEDISLOT] Schedule Update: #${bookingReference} Rescheduled`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>Dr. ${escapeHtml((doctorName || "Doctor").replace(/^Dr\.\s*/i, ""))}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      An existing appointment on your schedule has been <strong>rescheduled</strong>.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient Name", value: patientName || "Patient" },
      { label: "New Date & Time", value: formattedNewTime },
      { label: "Previous Slot", value: formattedPrevTime },
      { label: "Clinic", value: clinicName },
      { label: "Service", value: specializationName },
      { label: "Reason", value: reason ? String(reason).trim() : null },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      Your calendar availability has been updated accordingly.
    </p>
  `;

  const html = baseLayout({
    title: "Schedule Update: Appointment Rescheduled",
    badgeText: "Rescheduled",
    badgeBg: "#e0f2fe",
    badgeColor: "#0369a1",
    contentHtml,
  });

  const text = `MEDISLOT - Schedule Update

Dear Dr. ${(doctorName || "Doctor").replace(/^Dr\.\s*/i, "")},

An appointment has been rescheduled.

Booking Reference: #${bookingReference}
Patient: ${patientName || "Patient"}
New Time: ${formattedNewTime} (${clinicTimezone || "Asia/Kolkata"})${formattedPrevTime ? `\nPrevious Time: ${formattedPrevTime}` : ""}
Clinic: ${clinicName || "—"}${reason ? `\nReason: ${reason}` : ""}

Check your updated schedule:
https://medislot-lake.vercel.app/#my-appointments`;

  return { subject, html, text };
}

export function generateDoctorCancellationEmail({
  doctorName,
  patientName,
  bookingReference,
  clinicName,
  scheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `[MEDISLOT] Appointment Cancelled: #${bookingReference} (Slot Released)`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>Dr. ${escapeHtml((doctorName || "Doctor").replace(/^Dr\.\s*/i, ""))}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      The following appointment on your schedule has been <strong>cancelled</strong>. Your consultation slot has been released back into open availability.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient Name", value: patientName || "Patient" },
      { label: "Original Schedule", value: formattedTime },
      { label: "Clinic", value: clinicName },
      { label: "Cancellation Reason", value: reason ? String(reason).trim() : null },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #475569; line-height: 1.5;">
      No further clinical action is required for this cancelled slot.
    </p>
  `;

  const html = baseLayout({
    title: "Appointment Cancelled (Slot Released)",
    badgeText: "Slot Released",
    badgeBg: "#fee2e2",
    badgeColor: "#7f1d1d",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Cancelled (Slot Released)

Dear Dr. ${(doctorName || "Doctor").replace(/^Dr\.\s*/i, "")},

An appointment on your schedule has been cancelled and the slot has been reopened.

Booking Reference: #${bookingReference}
Patient: ${patientName || "Patient"}
Scheduled Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})${reason ? `\nReason: ${reason}` : ""}
Clinic: ${clinicName || "—"}`;

  return { subject, html, text };
}

export function generateDoctorApprovalEmail({
  doctorName,
  patientName,
  bookingReference,
  clinicName,
  specializationName,
  scheduledStartAt,
  clinicTimezone,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `[MEDISLOT] Appointment Confirmed: #${bookingReference} with ${patientName || "Patient"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>Dr. ${escapeHtml((doctorName || "Doctor").replace(/^Dr\.\s*/i, ""))}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      The appointment with <strong>${escapeHtml(patientName || "Patient")}</strong> has been approved and confirmed on your clinic roster.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient Name", value: patientName || "Patient" },
      { label: "Status", value: "Confirmed" },
      { label: "Clinic", value: clinicName },
      { label: "Service", value: specializationName },
      { label: "Date & Time", value: formattedTime },
    ])}
  `;

  const html = baseLayout({
    title: "Appointment Confirmed on Roster",
    badgeText: "Confirmed",
    badgeBg: "#e6f4f1",
    badgeColor: "#134e4a",
    contentHtml,
  });

  const text = `MEDISLOT - Appointment Confirmed on Roster

Dear Dr. ${(doctorName || "Doctor").replace(/^Dr\.\s*/i, "")},

The appointment with ${patientName || "Patient"} has been confirmed on your roster.

Booking Reference: #${bookingReference}
Date & Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})
Clinic: ${clinicName || "—"}`;

  return { subject, html, text };
}

// ============================================================================
// CLINIC ADMINISTRATOR NOTIFICATION TEMPLATES
// ============================================================================

export function generateAdminPendingBookingEmail({
  adminName,
  patientName,
  doctorName,
  bookingReference,
  clinicName,
  specializationName,
  scheduledStartAt,
  clinicTimezone,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `[MEDISLOT Admin] Action Required: New Pending Booking #${bookingReference} at ${clinicName || "Clinic"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(adminName || "Clinic Administrator")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      A new patient appointment request requiring clinical approval has been booked for <strong>${escapeHtml(clinicName || "your clinic")}</strong>.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Status", value: "Awaiting Approval" },
      { label: "Patient Name", value: patientName || "Patient" },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : "Assigned Provider" },
      { label: "Service", value: specializationName },
      { label: "Requested Time", value: formattedTime },
      { label: "Timezone", value: clinicTimezone || "Asia/Kolkata" },
    ])}

    <p style="margin: 16px 0 0; font-size: 13px; color: #78350f; background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 6px; padding: 12px; line-height: 1.5;">
      <strong>Action Required:</strong> The assigned doctor or a clinic administrator must approve or reject this booking request within the clinic hold window.
    </p>
  `;

  const html = baseLayout({
    title: "Pending Booking Approval Request",
    badgeText: "Action Required",
    badgeBg: "#fef3c7",
    badgeColor: "#78350f",
    contentHtml,
  });

  const text = `MEDISLOT - Clinic Administrator Alert

Dear ${adminName || "Clinic Administrator"},

A new appointment request requiring approval has been submitted for ${clinicName || "your clinic"}.

Booking Reference: #${bookingReference}
Status: Awaiting Approval
Patient: ${patientName || "Patient"}
Doctor: ${doctorName || "Assigned Provider"}
Requested Time: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})

Review and approve/reject in the Clinic Admin Portal:
https://medislot-lake.vercel.app/#my-appointments`;

  return { subject, html, text };
}

export function generateAdminRescheduleEmail({
  adminName,
  patientName,
  doctorName,
  bookingReference,
  clinicName,
  specializationName,
  newScheduledStartAt,
  previousScheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedNewTime = formatAppointmentDate(newScheduledStartAt, clinicTimezone);
  const formattedPrevTime = previousScheduledStartAt
    ? formatAppointmentDate(previousScheduledStartAt, clinicTimezone)
    : null;
  const subject = `[MEDISLOT Admin] Appointment Rescheduled: #${bookingReference} at ${clinicName || "Clinic"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(adminName || "Clinic Administrator")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      An appointment at <strong>${escapeHtml(clinicName || "your clinic")}</strong> has been rescheduled.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient", value: patientName || "Patient" },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "New Date & Time", value: formattedNewTime },
      { label: "Previous Slot", value: formattedPrevTime },
      { label: "Service", value: specializationName },
      { label: "Note", value: reason ? String(reason).trim() : null },
    ])}
  `;

  const html = baseLayout({
    title: "Appointment Rescheduled (Clinic Notice)",
    badgeText: "Rescheduled",
    badgeBg: "#e0f2fe",
    badgeColor: "#0369a1",
    contentHtml,
  });

  const text = `MEDISLOT - Clinic Administrator Notice

Dear ${adminName || "Clinic Administrator"},

An appointment at ${clinicName || "your clinic"} has been rescheduled.

Booking Reference: #${bookingReference}
Patient: ${patientName || "Patient"}
Doctor: ${doctorName || "—"}
New Time: ${formattedNewTime} (${clinicTimezone || "Asia/Kolkata"})${formattedPrevTime ? `\nPrevious Time: ${formattedPrevTime}` : ""}${reason ? `\nReason: ${reason}` : ""}`;

  return { subject, html, text };
}

export function generateAdminCancellationEmail({
  adminName,
  patientName,
  doctorName,
  bookingReference,
  clinicName,
  scheduledStartAt,
  clinicTimezone,
  reason,
}) {
  const formattedTime = formatAppointmentDate(scheduledStartAt, clinicTimezone);
  const subject = `[MEDISLOT Admin] Appointment Cancelled: #${bookingReference} at ${clinicName || "Clinic"}`;

  const contentHtml = `
    <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
      Dear <strong>${escapeHtml(adminName || "Clinic Administrator")}</strong>,
    </p>
    <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.6;">
      An appointment at <strong>${escapeHtml(clinicName || "your clinic")}</strong> has been cancelled.
    </p>

    ${detailsCardHtml([
      { label: "Booking Reference", value: `#${bookingReference}` },
      { label: "Patient", value: patientName || "Patient" },
      { label: "Doctor", value: doctorName ? `Dr. ${doctorName.replace(/^Dr\.\s*/i, "")}` : null },
      { label: "Original Slot", value: formattedTime },
      { label: "Cancellation Reason", value: reason ? String(reason).trim() : null },
    ])}
  `;

  const html = baseLayout({
    title: "Appointment Cancelled (Clinic Notice)",
    badgeText: "Cancelled",
    badgeBg: "#fee2e2",
    badgeColor: "#7f1d1d",
    contentHtml,
  });

  const text = `MEDISLOT - Clinic Administrator Notice

Dear ${adminName || "Clinic Administrator"},

An appointment at ${clinicName || "your clinic"} has been cancelled.

Booking Reference: #${bookingReference}
Patient: ${patientName || "Patient"}
Doctor: ${doctorName || "—"}
Scheduled Slot: ${formattedTime} (${clinicTimezone || "Asia/Kolkata"})${reason ? `\nReason: ${reason}` : ""}`;

  return { subject, html, text };
}
