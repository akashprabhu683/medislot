/**
 * Helper to resolve rich appointment notification details from database with graceful fallbacks,
 * and dispatch role-specific notifications according to the MEDISLOT notification policy.
 */

export async function recordInAppNotification(db, {
  profileId,
  role,
  type,
  title,
  message,
  appointmentId,
  bookingReference,
}) {
  if (!db || !profileId) return;
  try {
    await db.from("notifications").insert({
      profile_id: profileId,
      role,
      type,
      title,
      message,
      appointment_id: appointmentId || null,
      booking_reference: bookingReference || null,
    });
  } catch {
    // Graceful non-blocking in-app notification recording
  }
}

export async function fetchAppointmentNotificationContext({
  client,
  serviceClient,
  appointmentId,
  fallback = {},
}) {
  const db = serviceClient ?? client;
  if (!db || !appointmentId || typeof db.from !== "function") {
    return {
      recipientEmail: fallback.recipientEmail || null,
      patientName: fallback.patientName || "Valued Patient",
      doctorEmail: fallback.doctorEmail || null,
      doctorName: fallback.doctorName || null,
      adminEmails: fallback.adminEmails || [],
      bookingReference: fallback.bookingReference || "MED-APPT",
      clinicId: fallback.clinicId || null,
      clinicName: fallback.clinicName || "MEDISLOT Clinic",
      clinicCity: fallback.clinicCity || null,
      specializationName: fallback.specializationName || null,
      scheduledStartAt: fallback.scheduledStartAt || null,
      scheduledEndAt: fallback.scheduledEndAt || null,
      clinicTimezone: fallback.clinicTimezone || "Asia/Kolkata",
      status: fallback.status || "confirmed",
      confirmationModeSnapshot: fallback.confirmationModeSnapshot || "instant",
    };
  }

  try {
    const { data: appt, error } = await db
      .from("appointments")
      .select(`
        id,
        booking_reference,
        scheduled_start_at,
        scheduled_end_at,
        clinic_timezone,
        status,
        confirmation_mode_snapshot,
        patient:patients(id, profile_id, full_name, email),
        service:doctor_clinic_services(
          id,
          display_name,
          doctor_clinic:doctor_clinics(
            clinic:clinics(id, name, city, timezone, contact_email),
            doctor:doctors(
              id,
              profile_id,
              profile:profiles(id, full_name, email, professional_title)
            )
          )
        )
      `)
      .eq("id", appointmentId)
      .maybeSingle();

    if (error || !appt) {
      return {
        recipientEmail: fallback.recipientEmail || null,
        patientName: fallback.patientName || "Valued Patient",
        patientProfileId: fallback.patientProfileId || null,
        doctorEmail: fallback.doctorEmail || null,
        doctorName: fallback.doctorName || null,
        doctorProfileId: fallback.doctorProfileId || null,
        adminEmails: fallback.adminEmails || [],
        adminProfiles: fallback.adminProfiles || [],
        bookingReference: fallback.bookingReference || "MED-APPT",
        clinicId: fallback.clinicId || null,
        clinicName: fallback.clinicName || "MEDISLOT Clinic",
        clinicCity: fallback.clinicCity || null,
        specializationName: fallback.specializationName || null,
        scheduledStartAt: fallback.scheduledStartAt || null,
        scheduledEndAt: fallback.scheduledEndAt || null,
        clinicTimezone: fallback.clinicTimezone || "Asia/Kolkata",
        status: fallback.status || "confirmed",
        confirmationModeSnapshot: fallback.confirmationModeSnapshot || "instant",
      };
    }

    const doctorProfile = appt.service?.doctor_clinic?.doctor?.profile;
    const doctorObj = appt.service?.doctor_clinic?.doctor;
    const clinic = appt.service?.doctor_clinic?.clinic;
    const patient = appt.patient;
    const clinicId = clinic?.id;

    let adminEmails = Array.isArray(fallback.adminEmails) ? [...fallback.adminEmails] : [];
    const adminProfiles = Array.isArray(fallback.adminProfiles) ? [...fallback.adminProfiles] : [];

    if (clinicId) {
      try {
        const { data: adminRows } = await db
          .from("clinic_admins")
          .select("profile_id, profile:profiles(id, email)")
          .eq("clinic_id", clinicId)
          .eq("is_active", true);

        if (adminRows && adminRows.length > 0) {
          for (const row of adminRows) {
            const email = row.profile?.email;
            const profileId = row.profile?.id || row.profile_id;
            if (email && !adminEmails.includes(email)) adminEmails.push(email);
            if (profileId && !adminProfiles.some((p) => p.profileId === profileId)) {
              adminProfiles.push({ profileId, email: email || null });
            }
          }
        }
      } catch {
        // Table or query unavailable
      }
    }

    return {
      recipientEmail: patient?.email || fallback.recipientEmail || null,
      patientName: patient?.full_name || fallback.patientName || "Valued Patient",
      patientProfileId: patient?.profile_id || fallback.patientProfileId || null,
      doctorEmail: doctorProfile?.email || fallback.doctorEmail || null,
      doctorName: doctorProfile?.full_name || fallback.doctorName || null,
      doctorProfileId: doctorProfile?.id || doctorObj?.profile_id || fallback.doctorProfileId || null,
      adminEmails,
      adminProfiles,
      bookingReference: appt.booking_reference || fallback.bookingReference || "MED-APPT",
      clinicId: clinicId || fallback.clinicId || null,
      clinicName: clinic?.name || fallback.clinicName || "MEDISLOT Clinic",
      clinicCity: clinic?.city || fallback.clinicCity || null,
      specializationName: appt.service?.display_name || fallback.specializationName || null,
      scheduledStartAt: appt.scheduled_start_at || fallback.scheduledStartAt || null,
      scheduledEndAt: appt.scheduled_end_at || fallback.scheduledEndAt || null,
      clinicTimezone: appt.clinic_timezone || clinic?.timezone || fallback.clinicTimezone || "Asia/Kolkata",
      status: appt.status || fallback.status || "confirmed",
      confirmationModeSnapshot: appt.confirmation_mode_snapshot || fallback.confirmationModeSnapshot || "instant",
    };
  } catch {
    return {
      recipientEmail: fallback.recipientEmail || null,
      patientName: fallback.patientName || "Valued Patient",
      patientProfileId: fallback.patientProfileId || null,
      doctorEmail: fallback.doctorEmail || null,
      doctorName: fallback.doctorName || null,
      doctorProfileId: fallback.doctorProfileId || null,
      adminEmails: fallback.adminEmails || [],
      adminProfiles: fallback.adminProfiles || [],
      bookingReference: fallback.bookingReference || "MED-APPT",
      clinicId: fallback.clinicId || null,
      clinicName: fallback.clinicName || "MEDISLOT Clinic",
      clinicCity: fallback.clinicCity || null,
      specializationName: fallback.specializationName || null,
      scheduledStartAt: fallback.scheduledStartAt || null,
      scheduledEndAt: fallback.scheduledEndAt || null,
      clinicTimezone: fallback.clinicTimezone || "Asia/Kolkata",
      status: fallback.status || "confirmed",
      confirmationModeSnapshot: fallback.confirmationModeSnapshot || "instant",
    };
  }
}

/**
 * Dispatch booking notifications across Patient, Assigned Doctor, and Relevant Clinic Admin.
 * Policy:
 * - Patient: Confirmation (if instant) or Pending status (if approval-required)
 * - Assigned doctor: New appointment notification
 * - Relevant clinic admin: New request when admin approval is required
 */
export async function dispatchBookingNotifications({
  client,
  serviceClient,
  appointmentId,
  mailer,
  fallback = {},
}) {
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

  const db = serviceClient ?? client;
  const isApprovalRequired =
    ctx.status === "pending" ||
    ctx.confirmationModeSnapshot === "doctor_approval";

  // 1. Persistent in-app notifications (runs decoupled from mailer)
  const sentInAppProfiles = new Set();
  const sendInAppOnce = async (profileId, data) => {
    if (!profileId || sentInAppProfiles.has(profileId)) return;
    sentInAppProfiles.add(profileId);
    await recordInAppNotification(db, {
      profileId,
      appointmentId,
      bookingReference: ctx.bookingReference,
      ...data,
    });
  };

  if (ctx.patientProfileId) {
    await sendInAppOnce(ctx.patientProfileId, {
      role: "patient",
      type: isApprovalRequired ? "appointment_pending" : "appointment_confirmed",
      title: isApprovalRequired ? "Appointment Request Submitted" : "Appointment Confirmed",
      message: isApprovalRequired
        ? `Your appointment request (${ctx.bookingReference}) with ${ctx.doctorName ? "Dr. " + ctx.doctorName : "your practitioner"} has been received and is pending confirmation.`
        : `Your appointment (${ctx.bookingReference}) with ${ctx.doctorName ? "Dr. " + ctx.doctorName : "your practitioner"} is confirmed.`,
    });
  }

  if (ctx.doctorProfileId) {
    await sendInAppOnce(ctx.doctorProfileId, {
      role: "doctor",
      type: "appointment_scheduled",
      title: "New Appointment Scheduled",
      message: `A new appointment (${ctx.bookingReference}) with patient ${ctx.patientName} has been booked.`,
    });
  }

  if (isApprovalRequired && Array.isArray(ctx.adminProfiles)) {
    for (const admin of ctx.adminProfiles) {
      await sendInAppOnce(admin.profileId, {
        role: "clinic_admin",
        type: "appointment_pending_approval",
        title: "New Booking Pending Approval",
        message: `Appointment ${ctx.bookingReference} at ${ctx.clinicName} requires clinic review and approval.`,
      });
    }
  }

  // 2. Email notifications (if mailer configured)
  if (!mailer) return;
  const sentRecipients = new Set();
  const sendOnce = async (email, taskFn) => {
    if (!email || typeof email !== "string" || !email.includes("@")) return;
    const key = email.trim().toLowerCase();
    if (sentRecipients.has(key)) return;
    sentRecipients.add(key);
    try {
      await taskFn();
    } catch (err) {
      console.error(`[EmailService] Notification error for ${key}:`, err?.message || err);
    }
  };

  await sendOnce(ctx.recipientEmail, () =>
    mailer.sendBookingConfirmation(ctx),
  );

  if (ctx.doctorEmail) {
    await sendOnce(ctx.doctorEmail, () =>
      mailer.sendDoctorNewAppointmentNotification({
        ...ctx,
        recipientEmail: ctx.doctorEmail,
      }),
    );
  }

  if (isApprovalRequired && Array.isArray(ctx.adminEmails)) {
    for (const adminEmail of ctx.adminEmails) {
      await sendOnce(adminEmail, () =>
        mailer.sendAdminPendingBookingNotification({
          ...ctx,
          recipientEmail: adminEmail,
        }),
      );
    }
  }
}

/**
 * Dispatch reschedule notifications across Patient, Assigned Doctor, and Relevant Clinic Admin.
 * Policy:
 * - Patient: Updated appointment
 * - Assigned doctor: Updated schedule
 * - Relevant clinic admin: Updated request/schedule notice
 */
export async function dispatchRescheduleNotifications({
  client,
  serviceClient,
  appointmentId,
  newScheduledStartAt,
  reason,
  actorEmail = null,
  mailer,
  fallback = {},
}) {
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

  const payload = {
    ...ctx,
    newScheduledStartAt: newScheduledStartAt || ctx.scheduledStartAt,
    reason,
  };

  const db = serviceClient ?? client;
  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Persistent in-app notifications
  const sentInAppProfiles = new Set();
  const sendInAppOnce = async (profileId, data) => {
    if (!profileId || sentInAppProfiles.has(profileId)) return;
    sentInAppProfiles.add(profileId);
    await recordInAppNotification(db, {
      profileId,
      appointmentId,
      bookingReference: payload.bookingReference,
      ...data,
    });
  };

  if (payload.patientProfileId) {
    await sendInAppOnce(payload.patientProfileId, {
      role: "patient",
      type: "appointment_rescheduled",
      title: "Appointment Rescheduled",
      message: `Your appointment (${payload.bookingReference}) has been rescheduled to ${newScheduledStartAt || payload.scheduledStartAt}.`,
    });
  }

  const isDoctorActor = normalizedActor && payload.doctorEmail && payload.doctorEmail.trim().toLowerCase() === normalizedActor;
  if (payload.doctorProfileId && !isDoctorActor) {
    await sendInAppOnce(payload.doctorProfileId, {
      role: "doctor",
      type: "appointment_rescheduled",
      title: "Appointment Rescheduled",
      message: `Appointment (${payload.bookingReference}) for ${payload.patientName} was rescheduled to ${newScheduledStartAt || payload.scheduledStartAt}.`,
    });
  }

  if (Array.isArray(payload.adminProfiles)) {
    for (const admin of payload.adminProfiles) {
      const isAdminActor = normalizedActor && admin.email && admin.email.trim().toLowerCase() === normalizedActor;
      if (!isAdminActor) {
        await sendInAppOnce(admin.profileId, {
          role: "clinic_admin",
          type: "appointment_rescheduled",
          title: "Appointment Rescheduled",
          message: `Appointment (${payload.bookingReference}) at ${payload.clinicName} was rescheduled.`,
        });
      }
    }
  }

  // 2. Email notifications
  if (!mailer) return;
  const sentRecipients = new Set();
  const sendOnce = async (email, taskFn) => {
    if (!email || typeof email !== "string" || !email.includes("@")) return;
    const key = email.trim().toLowerCase();
    if (sentRecipients.has(key)) return;
    sentRecipients.add(key);
    try {
      await taskFn();
    } catch (err) {
      console.error(`[EmailService] Reschedule error for ${key}:`, err?.message || err);
    }
  };

  // 1. Patient notification
  await sendOnce(payload.recipientEmail, () =>
    mailer.sendRescheduleNotification(payload),
  );

  // 2. Assigned doctor notification (skip if the doctor is the actor who rescheduled)
  if (payload.doctorEmail && !isDoctorActor) {
    await sendOnce(payload.doctorEmail, () =>
      mailer.sendDoctorRescheduleNotification({
        ...payload,
        recipientEmail: payload.doctorEmail,
      }),
    );
  }

  // 3. Relevant clinic admin notification (skip for the specific administrator who rescheduled)
  if (Array.isArray(payload.adminEmails)) {
    for (const adminEmail of payload.adminEmails) {
      const isAdminActor = normalizedActor && adminEmail.trim().toLowerCase() === normalizedActor;
      if (!isAdminActor) {
        await sendOnce(adminEmail, () =>
          mailer.sendAdminRescheduleNotification({
            ...payload,
            recipientEmail: adminEmail,
          }),
        );
      }
    }
  }
}

/**
 * Dispatch cancellation notifications across Patient, Assigned Doctor, and Relevant Clinic Admin.
 * Policy:
 * - Patient: Cancellation confirmation
 * - Assigned doctor: Cancellation notification (slot released)
 * - Relevant clinic admin: Cancellation notification
 */
export async function dispatchCancellationNotifications({
  client,
  serviceClient,
  appointmentId,
  reason,
  actorEmail = null,
  mailer,
  fallback = {},
}) {
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

  const payload = {
    ...ctx,
    reason,
  };

  const db = serviceClient ?? client;
  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Persistent in-app notifications
  const sentInAppProfiles = new Set();
  const sendInAppOnce = async (profileId, data) => {
    if (!profileId || sentInAppProfiles.has(profileId)) return;
    sentInAppProfiles.add(profileId);
    await recordInAppNotification(db, {
      profileId,
      appointmentId,
      bookingReference: payload.bookingReference,
      ...data,
    });
  };

  if (payload.patientProfileId) {
    await sendInAppOnce(payload.patientProfileId, {
      role: "patient",
      type: "appointment_cancelled",
      title: "Appointment Cancelled",
      message: `Your appointment (${payload.bookingReference}) has been cancelled.${reason ? " Reason: " + reason : ""}`,
    });
  }

  const isDoctorActor = normalizedActor && payload.doctorEmail && payload.doctorEmail.trim().toLowerCase() === normalizedActor;
  if (payload.doctorProfileId && !isDoctorActor) {
    await sendInAppOnce(payload.doctorProfileId, {
      role: "doctor",
      type: "appointment_cancelled",
      title: "Appointment Cancelled",
      message: `Appointment (${payload.bookingReference}) for ${payload.patientName} was cancelled.${reason ? " Reason: " + reason : ""}`,
    });
  }

  if (Array.isArray(payload.adminProfiles)) {
    for (const admin of payload.adminProfiles) {
      const isAdminActor = normalizedActor && admin.email && admin.email.trim().toLowerCase() === normalizedActor;
      if (!isAdminActor) {
        await sendInAppOnce(admin.profileId, {
          role: "clinic_admin",
          type: "appointment_cancelled",
          title: "Appointment Cancelled",
          message: `Appointment (${payload.bookingReference}) at ${payload.clinicName} was cancelled.${reason ? " Reason: " + reason : ""}`,
        });
      }
    }
  }

  // 2. Email notifications
  if (!mailer) return;
  const sentRecipients = new Set();
  const sendOnce = async (email, taskFn) => {
    if (!email || typeof email !== "string" || !email.includes("@")) return;
    const key = email.trim().toLowerCase();
    if (sentRecipients.has(key)) return;
    sentRecipients.add(key);
    try {
      await taskFn();
    } catch (err) {
      console.error(`[EmailService] Cancellation error for ${key}:`, err?.message || err);
    }
  };

  // 1. Patient notification
  await sendOnce(payload.recipientEmail, () =>
    mailer.sendCancellationNotification(payload),
  );

  // 2. Assigned doctor notification (skip if the doctor is the actor who cancelled)
  if (payload.doctorEmail && !isDoctorActor) {
    await sendOnce(payload.doctorEmail, () =>
      mailer.sendDoctorCancellationNotification({
        ...payload,
        recipientEmail: payload.doctorEmail,
      }),
    );
  }

  // 3. Relevant clinic admin notification (skip for the specific administrator who cancelled)
  if (Array.isArray(payload.adminEmails)) {
    for (const adminEmail of payload.adminEmails) {
      const isAdminActor = normalizedActor && adminEmail.trim().toLowerCase() === normalizedActor;
      if (!isAdminActor) {
        await sendOnce(adminEmail, () =>
          mailer.sendAdminCancellationNotification({
            ...payload,
            recipientEmail: adminEmail,
          }),
        );
      }
    }
  }
}

/**
 * Dispatch approval notifications.
 * Policy:
 * - Patient: Approval confirmation
 * - Assigned doctor: Appointment confirmation
 * - Relevant clinic admin: No duplicate notification
 */
export async function dispatchApprovalNotifications({
  client,
  serviceClient,
  appointmentId,
  actorEmail = null,
  mailer,
  fallback = {},
}) {
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

  const db = serviceClient ?? client;
  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Persistent in-app notifications
  const sentInAppProfiles = new Set();
  const sendInAppOnce = async (profileId, data) => {
    if (!profileId || sentInAppProfiles.has(profileId)) return;
    sentInAppProfiles.add(profileId);
    await recordInAppNotification(db, {
      profileId,
      appointmentId,
      bookingReference: ctx.bookingReference,
      ...data,
    });
  };

  if (ctx.patientProfileId) {
    await sendInAppOnce(ctx.patientProfileId, {
      role: "patient",
      type: "appointment_confirmed",
      title: "Appointment Approved",
      message: `Your appointment request (${ctx.bookingReference}) has been confirmed.`,
    });
  }

  const isDoctorActor = normalizedActor && ctx.doctorEmail && ctx.doctorEmail.trim().toLowerCase() === normalizedActor;
  if (ctx.doctorProfileId && !isDoctorActor) {
    await sendInAppOnce(ctx.doctorProfileId, {
      role: "doctor",
      type: "appointment_confirmed",
      title: "Appointment Confirmed",
      message: `Appointment (${ctx.bookingReference}) for ${ctx.patientName} has been approved and confirmed.`,
    });
  }

  // 2. Email notifications
  if (!mailer) return;
  const sentRecipients = new Set();
  const sendOnce = async (email, taskFn) => {
    if (!email || typeof email !== "string" || !email.includes("@")) return;
    const key = email.trim().toLowerCase();
    if (sentRecipients.has(key)) return;
    sentRecipients.add(key);
    try {
      await taskFn();
    } catch (err) {
      console.error(`[EmailService] Approval error for ${key}:`, err?.message || err);
    }
  };

  // 1. Patient notification
  await sendOnce(ctx.recipientEmail, () =>
    mailer.sendApprovalNotification(ctx),
  );

  // 2. Assigned doctor notification (skip if doctor is the actor who approved)
  if (ctx.doctorEmail && !isDoctorActor) {
    await sendOnce(ctx.doctorEmail, () =>
      mailer.sendDoctorApprovalNotification({
        ...ctx,
        recipientEmail: ctx.doctorEmail,
      }),
    );
  }
  // Clinic Admin: No duplicate notification per policy matrix
}

/**
 * Dispatch rejection notifications.
 * Policy:
 * - Patient: Rejection notification
 * - Assigned doctor: No notification required
 * - Relevant clinic admin: No duplicate notification
 */
export async function dispatchRejectionNotifications({
  client,
  serviceClient,
  appointmentId,
  reason,
  mailer,
  fallback = {},
}) {
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

  const payload = {
    ...ctx,
    reason,
  };

  const db = serviceClient ?? client;

  // 1. Persistent in-app notification (Patient only)
  if (payload.patientProfileId) {
    await recordInAppNotification(db, {
      profileId: payload.patientProfileId,
      role: "patient",
      type: "appointment_rejected",
      title: "Appointment Request Declined",
      message: `Your appointment request (${payload.bookingReference}) could not be accommodated.${reason ? " Reason: " + reason : ""}`,
      appointmentId,
      bookingReference: payload.bookingReference,
    });
  }

  // 2. Email notification (Patient only)
  if (!mailer) return;
  if (payload.recipientEmail) {
    try {
      await mailer.sendRejectionNotification(payload);
    } catch (err) {
      console.error(`[EmailService] Rejection error for ${payload.recipientEmail}:`, err?.message || err);
    }
  }
  // Doctor & Clinic Admin: No notification required per policy matrix
}
