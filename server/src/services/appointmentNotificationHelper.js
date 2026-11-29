/**
 * Helper to resolve rich appointment notification details from database with graceful fallbacks,
 * and dispatch role-specific notifications according to the MEDISLOT notification policy.
 */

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
        patient:patients(id, full_name, email),
        service:doctor_clinic_services(
          id,
          display_name,
          doctor_clinic:doctor_clinics(
            clinic:clinics(id, name, city, timezone, contact_email),
            doctor:doctors(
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

    const doctorProfile = appt.service?.doctor_clinic?.doctor?.profile;
    const clinic = appt.service?.doctor_clinic?.clinic;
    const patient = appt.patient;
    const clinicId = clinic?.id;

    let adminEmails = Array.isArray(fallback.adminEmails) ? [...fallback.adminEmails] : [];
    if (clinicId) {
      try {
        const { data: adminRows } = await db
          .from("clinic_admins")
          .select("profile:profiles(email)")
          .eq("clinic_id", clinicId)
          .eq("is_active", true);

        if (adminRows && adminRows.length > 0) {
          const resolved = adminRows.map((r) => r.profile?.email).filter(Boolean);
          adminEmails = [...new Set([...adminEmails, ...resolved])];
        }
      } catch {
        // Table or query unavailable
      }
    }

    return {
      recipientEmail: patient?.email || fallback.recipientEmail || null,
      patientName: patient?.full_name || fallback.patientName || "Valued Patient",
      doctorEmail: doctorProfile?.email || fallback.doctorEmail || null,
      doctorName: doctorProfile?.full_name || fallback.doctorName || null,
      adminEmails,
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
  if (!mailer) return;
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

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

  // 1. Patient notification
  await sendOnce(ctx.recipientEmail, () =>
    mailer.sendBookingConfirmation(ctx),
  );

  // 2. Assigned doctor notification
  if (ctx.doctorEmail) {
    await sendOnce(ctx.doctorEmail, () =>
      mailer.sendDoctorNewAppointmentNotification({
        ...ctx,
        recipientEmail: ctx.doctorEmail,
      }),
    );
  }

  // 3. Relevant clinic admin notification (when approval is required)
  const isApprovalRequired =
    ctx.status === "pending" ||
    ctx.confirmationModeSnapshot === "doctor_approval";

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
  if (!mailer) return;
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

  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Patient notification
  await sendOnce(payload.recipientEmail, () =>
    mailer.sendRescheduleNotification(payload),
  );

  // 2. Assigned doctor notification (skip if the doctor is the actor who rescheduled)
  if (payload.doctorEmail) {
    const isDoctorActor = normalizedActor && payload.doctorEmail.trim().toLowerCase() === normalizedActor;
    if (!isDoctorActor) {
      await sendOnce(payload.doctorEmail, () =>
        mailer.sendDoctorRescheduleNotification({
          ...payload,
          recipientEmail: payload.doctorEmail,
        }),
      );
    }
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
  if (!mailer) return;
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

  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Patient notification
  await sendOnce(payload.recipientEmail, () =>
    mailer.sendCancellationNotification(payload),
  );

  // 2. Assigned doctor notification (skip if the doctor is the actor who cancelled)
  if (payload.doctorEmail) {
    const isDoctorActor = normalizedActor && payload.doctorEmail.trim().toLowerCase() === normalizedActor;
    if (!isDoctorActor) {
      await sendOnce(payload.doctorEmail, () =>
        mailer.sendDoctorCancellationNotification({
          ...payload,
          recipientEmail: payload.doctorEmail,
        }),
      );
    }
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
  if (!mailer) return;
  const ctx = await fetchAppointmentNotificationContext({
    client,
    serviceClient,
    appointmentId,
    fallback,
  });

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

  const normalizedActor = actorEmail && typeof actorEmail === "string" ? actorEmail.trim().toLowerCase() : null;

  // 1. Patient notification
  await sendOnce(ctx.recipientEmail, () =>
    mailer.sendApprovalNotification(ctx),
  );

  // 2. Assigned doctor notification (skip if doctor is the actor who approved)
  if (ctx.doctorEmail) {
    const isDoctorActor = normalizedActor && ctx.doctorEmail.trim().toLowerCase() === normalizedActor;
    if (!isDoctorActor) {
      await sendOnce(ctx.doctorEmail, () =>
        mailer.sendDoctorApprovalNotification({
          ...ctx,
          recipientEmail: ctx.doctorEmail,
        }),
      );
    }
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
  if (!mailer) return;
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

  // 1. Patient notification only
  if (payload.recipientEmail) {
    try {
      await mailer.sendRejectionNotification(payload);
    } catch (err) {
      console.error(`[EmailService] Rejection error for ${payload.recipientEmail}:`, err?.message || err);
    }
  }
  // Doctor & Clinic Admin: No notification required per policy matrix
}
