import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";
import { createEmailService } from "../services/emailService.js";
import {
  dispatchBookingNotifications,
  dispatchRescheduleNotifications,
  dispatchCancellationNotifications,
  dispatchApprovalNotifications,
  dispatchRejectionNotifications,
} from "../services/appointmentNotificationHelper.js";
import { env } from "../config/env.js";

const bookingSchema = z.object({
  serviceId: z.string().uuid(),
  startAt: z.iso.datetime({ offset: true }),
  idempotencyKey: z.string().min(16).max(128).regex(/^\S+$/),
});

const rejectSchema = z.object({
  reason: z.string().max(1000).optional(),
});

const cancelSchema = z.object({
  idempotencyKey: z.string().min(16).max(128).regex(/^\S+$/),
  reason: z.string().max(1000).optional(),
});

const rescheduleSchema = z.object({
  startAt: z.iso.datetime({ offset: true }),
  idempotencyKey: z.string().min(16).max(128).regex(/^\S+$/),
  reason: z.string().max(1000).optional(),
});

const reassignSchema = z.object({
  targetDoctorId: z.string().uuid(),
  reason: z.string().min(1).max(1000),
  targetServiceId: z.string().uuid().optional(),
});

function sendRpcError(error, res, next) {
  const code = error?.code;
  if (code === "23505" && String(error.message).includes("IDEMPOTENCY_KEY_REUSED")) {
    return res.status(409).json({
      success: false,
      error: { code: "IDEMPOTENCY_KEY_REUSED", message: "This idempotency key was already used for a different booking request." },
    });
  }
  if (code === "23P01") {
    return res.status(409).json({
      success: false,
      error: { code: "SLOT_UNAVAILABLE", message: "The requested appointment slot is no longer available." },
    });
  }
  if (code === "42501") {
    const isPatientProfileRequired = String(error?.message).includes("An active patient profile is required");
    return res.status(403).json({
      success: false,
      error: {
        code: isPatientProfileRequired ? "PATIENT_PROFILE_REQUIRED" : "FORBIDDEN",
        message: isPatientProfileRequired
          ? "An active patient profile is required to book an appointment."
          : "You are not authorized to perform this appointment action.",
      },
    });
  }
  if (code === "28000") {
    return res.status(401).json({
      success: false,
      error: { code: "AUTH_REQUIRED", message: "Authentication is required." },
    });
  }
  if (code === "22023") {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_REQUEST", message: "The appointment request is invalid." },
    });
  }
  if (code === "P0002") {
    return res.status(404).json({
      success: false,
      error: { code: "APPOINTMENT_NOT_FOUND", message: "The appointment was not found." },
    });
  }
  if (code === "55000") {
    const cutoffPassed = String(error.message).includes("CANCELLATION_CUTOFF_PASSED");
    const rescheduleCutoffPassed = String(error.message).includes("RESCHEDULE_CUTOFF_PASSED");
    const noShowTooEarly = String(error.message).includes("NO_SHOW_NOT_YET_ELIGIBLE");
    const codeValue = cutoffPassed
      ? "CANCELLATION_CUTOFF_PASSED"
      : rescheduleCutoffPassed
        ? "RESCHEDULE_CUTOFF_PASSED"
        : noShowTooEarly ? "NO_SHOW_NOT_YET_ELIGIBLE" : "INVALID_APPOINTMENT_STATE";
    const message = cutoffPassed
      ? "The patient cancellation cutoff has passed."
      : rescheduleCutoffPassed
        ? "The patient rescheduling cutoff has passed."
        : noShowTooEarly ? "No-show can be recorded only 15 minutes after the scheduled start." : "The appointment is not in a state that permits this action.";
    return res.status(409).json({
      success: false,
      error: { code: codeValue, message },
    });
  }
  return next(error);
}

async function enrichAppointmentServices(client, appointments) {
  if (!Array.isArray(appointments) || appointments.length === 0) {
    return appointments;
  }

  const needsEnrichment = appointments.some((appt) => (
    appt?.doctor_clinic_service_id && (
      !appt.service ||
      !appt.service.doctor_clinic?.clinic ||
      !appt.service.doctor_clinic?.doctor?.profile?.full_name
    )
  ));
  if (!needsEnrichment) return appointments;

  const serviceIds = [
    ...new Set(
      appointments
        .map((appt) => appt?.doctor_clinic_service_id)
        .filter(Boolean),
    ),
  ];
  if (serviceIds.length === 0) return appointments;

  try {
    const { data: publicServices, error: svcErr } = await client
      .from("public_doctor_services")
      .select("id,doctor_clinic_id,doctor_id,clinic_id,display_name,duration_minutes,consultation_fee")
      .in("id", serviceIds);

    if (svcErr || !Array.isArray(publicServices) || publicServices.length === 0) {
      return appointments;
    }

    const clinicIds = [...new Set(publicServices.map((s) => s.clinic_id).filter(Boolean))];
    const doctorClinicIds = [...new Set(publicServices.map((s) => s.doctor_clinic_id).filter(Boolean))];

    const [clinicsRes, doctorClinicsRes] = await Promise.all([
      clinicIds.length > 0
        ? client.from("public_clinics").select("id,name,city,address_line1,timezone").in("id", clinicIds)
        : Promise.resolve({ data: [], error: null }),
      doctorClinicIds.length > 0
        ? client
            .from("public_doctor_clinics")
            .select("doctor_clinic_id,doctor_id,clinic_id,full_name,professional_title")
            .in("doctor_clinic_id", doctorClinicIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const clinicMap = new Map(
      (Array.isArray(clinicsRes?.data) ? clinicsRes.data : []).map((c) => [c.id, c]),
    );
    const doctorClinicMap = new Map(
      (Array.isArray(doctorClinicsRes?.data) ? doctorClinicsRes.data : []).map((dc) => [dc.doctor_clinic_id, dc]),
    );
    const serviceMap = new Map(publicServices.map((s) => [s.id, s]));

    return appointments.map((appt) => {
      const pubSvc = serviceMap.get(appt?.doctor_clinic_service_id);
      if (!pubSvc) return appt;

      const pubClinic = clinicMap.get(pubSvc.clinic_id) ?? null;
      const pubDc = doctorClinicMap.get(pubSvc.doctor_clinic_id) ?? null;
      const existingSvc = appt.service ?? {};
      const existingDc = existingSvc.doctor_clinic ?? {};
      const existingDoc = existingDc.doctor ?? {};
      const existingProfile = existingDoc.profile ?? {};

      return {
        ...appt,
        service: {
          id: existingSvc.id ?? pubSvc.id,
          display_name: existingSvc.display_name ?? pubSvc.display_name,
          duration_minutes: existingSvc.duration_minutes ?? pubSvc.duration_minutes,
          consultation_fee: existingSvc.consultation_fee ?? pubSvc.consultation_fee,
          doctor_clinic: {
            clinic: existingDc.clinic ?? (pubClinic ? {
              id: pubClinic.id,
              name: pubClinic.name,
              city: pubClinic.city,
              address_line1: pubClinic.address_line1,
              timezone: pubClinic.timezone,
            } : null),
            doctor: {
              professional_title: existingDoc.professional_title ?? pubDc?.professional_title ?? null,
              profile: {
                id: existingProfile.id ?? null,
                full_name: existingProfile.full_name ?? pubDc?.full_name ?? null,
              },
            },
          },
        },
      };
    });
  } catch {
    return appointments;
  }
}

export function createAppointmentsRouter({
  verifyAccessToken,
  createRpcClient,
  createServiceClient,
  emailService,
}) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });
  const mailer = emailService ?? createEmailService({ env });

  router.get("/mine", authenticate, async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    res.set("Pragma", "no-cache");

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const [patientResult, doctorRoleResult, adminRoleResult] = await Promise.all([
        client.rpc("current_patient_id"),
        client.rpc("current_user_has_role", { p_role: "doctor" }),
        client.rpc("current_user_has_role", { p_role: "clinic_admin" }),
      ]);
      if (patientResult.error) return next(patientResult.error);
      if (doctorRoleResult.error) return next(doctorRoleResult.error);
      if (adminRoleResult.error) return next(adminRoleResult.error);
      const patientId = patientResult.data;
      const actor = {
        isPatient: Boolean(patientId),
        isDoctor: Boolean(doctorRoleResult.data),
        isClinicAdmin: Boolean(adminRoleResult.data),
      };

      let query = client
        .from("appointments")
        .select(
          "id,booking_reference,scheduled_start_at,scheduled_end_at,clinic_timezone,status,confirmation_mode_snapshot,pending_expires_at,cancelled_at,completed_at,no_show_at,doctor_clinic_service_id,patient:patients(full_name,phone_e164),service:doctor_clinic_services(id,display_name,duration_minutes,consultation_fee,doctor_clinic:doctor_clinics(clinic:clinics(id,name,city,address_line1,timezone),doctor:doctors(professional_title,profile:profiles(id,full_name))))"
        )
        .order("scheduled_start_at", { ascending: false })
        .limit(100);

      // Patients see only their own appointments; doctor/admin views are
      // further restricted by the appointments RLS policy.
      if (patientId && !actor.isDoctor && !actor.isClinicAdmin) query = query.eq("patient_id", patientId);

      const { data, error } = await query;
      if (error) return next(error);
      const appointments = await enrichAppointmentServices(client, data ?? []);
      return res.status(200).json({
        success: true,
        data: { appointments, canCancel: Boolean(patientId), actor },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/", authenticate, async (req, res, next) => {
    const parsed = bookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_BODY", message: "serviceId, an ISO startAt with timezone offset, and an idempotencyKey are required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("create_appointment", {
        p_service_id: parsed.data.serviceId,
        p_requested_start_at: new Date(parsed.data.startAt).toISOString(),
        p_idempotency_key: parsed.data.idempotencyKey,
      });
      if (error) {
        if (
          error.code === "42501" &&
          String(error.message).includes("An active patient profile is required")
        ) {
          const metadata = req.auth.user?.user_metadata ?? {};
          if (
            typeof metadata.full_name === "string" &&
            metadata.full_name.trim().length >= 1 &&
            typeof metadata.phone_e164 === "string" &&
            /^\+[1-9][0-9]{7,14}$/.test(metadata.phone_e164.trim())
          ) {
            const [doctorRoleRes, adminRoleRes] = await Promise.all([
              client.rpc("current_user_has_role", { p_role: "doctor" }),
              client.rpc("current_user_has_role", { p_role: "clinic_admin" }),
            ]).catch(() => [null, null]);

            const isStaff = Boolean(
              doctorRoleRes?.data === true ||
              adminRoleRes?.data === true
            );

            if (!isStaff) {
              const bootstrapResult = await client.rpc("bootstrap_patient_profile", {
                p_full_name: metadata.full_name.trim(),
                p_phone_e164: metadata.phone_e164.trim(),
              });
              if (!bootstrapResult.error && bootstrapResult.data) {
                const retried = await client.rpc("create_appointment", {
                  p_service_id: parsed.data.serviceId,
                  p_requested_start_at: new Date(parsed.data.startAt).toISOString(),
                  p_idempotency_key: parsed.data.idempotencyKey,
                });
                if (!retried.error) {
                  const apptData = retried.data?.[0] ?? null;
                  res.status(201).json({ success: true, data: apptData });
                  if (apptData?.appointment_id) {
                    void (async () => {
                      try {
                        await dispatchBookingNotifications({
                          client,
                          serviceClient: createServiceClient?.(),
                          appointmentId: apptData.appointment_id,
                          mailer,
                          fallback: {
                            recipientEmail: req.auth.email,
                            patientName: req.auth.user?.user_metadata?.full_name,
                            bookingReference: apptData.booking_reference,
                            scheduledStartAt: apptData.scheduled_start_at || parsed.data.startAt,
                            scheduledEndAt: apptData.scheduled_end_at,
                            status: apptData.appointment_status || "confirmed",
                          },
                        });
                      } catch (err) {
                        console.error("[EmailService] Booking confirmation dispatch error:", err?.message || err);
                      }
                    })();
                  }
                  return;
                }
                return sendRpcError(retried.error, res, next);
              }
            }
          }
        }
        return sendRpcError(error, res, next);
      }
      const apptData = data?.[0] ?? null;
      res.status(201).json({ success: true, data: apptData });
      if (apptData?.appointment_id) {
        void (async () => {
          try {
            await dispatchBookingNotifications({
              client,
              serviceClient: createServiceClient?.(),
              appointmentId: apptData.appointment_id,
              mailer,
              fallback: {
                recipientEmail: req.auth.email,
                patientName: req.auth.user?.user_metadata?.full_name,
                bookingReference: apptData.booking_reference,
                scheduledStartAt: apptData.scheduled_start_at || parsed.data.startAt,
                scheduledEndAt: apptData.scheduled_end_at,
                status: apptData.appointment_status || "confirmed",
              },
            });
          } catch (err) {
            console.error("[EmailService] Booking confirmation dispatch error:", err?.message || err);
          }
        })();
      }
      return;
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/approve", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    if (!id.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_APPOINTMENT_ID", message: "A valid appointment ID is required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("approve_appointment", {
        p_appointment_id: id.data,
      });
      if (error) return sendRpcError(error, res, next);
      const apptData = data?.[0] ?? null;
      res.status(200).json({ success: true, data: apptData });
      void (async () => {
        try {
          await dispatchApprovalNotifications({
            client,
            serviceClient: createServiceClient?.(),
            appointmentId: id.data,
            actorEmail: req.auth.email,
            mailer,
            fallback: {
              status: "confirmed",
            },
          });
        } catch (err) {
          console.error("[EmailService] Approval notice dispatch error:", err?.message || err);
        }
      })();
      return;
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/reschedule", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    const parsed = rescheduleSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid appointment ID, timezone-aware startAt, idempotency key, and optional reason are required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("reschedule_appointment", {
        p_original_appointment_id: id.data,
        p_requested_start_at: new Date(parsed.data.startAt).toISOString(),
        p_idempotency_key: parsed.data.idempotencyKey,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return sendRpcError(error, res, next);
      const apptData = data?.[0] ?? null;
      res.status(201).json({ success: true, data: apptData });
      void (async () => {
        try {
          const newApptId = apptData?.appointment_id || id.data;
          await dispatchRescheduleNotifications({
            client,
            serviceClient: createServiceClient?.(),
            appointmentId: newApptId,
            newScheduledStartAt: parsed.data.startAt,
            reason: parsed.data.reason,
            actorEmail: req.auth.email,
            mailer,
            fallback: {
              recipientEmail: req.auth.email,
              bookingReference: apptData?.booking_reference,
              newScheduledStartAt: parsed.data.startAt,
              status: apptData?.appointment_status || "rescheduled",
            },
          });
        } catch (err) {
          console.error("[EmailService] Reschedule notice dispatch error:", err?.message || err);
        }
      })();
      return;
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/complete", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    if (!id.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_APPOINTMENT_ID", message: "A valid appointment ID is required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("complete_appointment", {
        p_appointment_id: id.data,
      });
      if (error) return sendRpcError(error, res, next);
      return res.status(200).json({ success: true, data: data?.[0] ?? null });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/no-show", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    if (!id.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_APPOINTMENT_ID", message: "A valid appointment ID is required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("mark_appointment_no_show", {
        p_appointment_id: id.data,
      });
      if (error) return sendRpcError(error, res, next);
      return res.status(200).json({ success: true, data: data?.[0] ?? null });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/cancel", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    const parsed = cancelSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid appointment ID, idempotency key, and optional reason are required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("cancel_appointment", {
        p_appointment_id: id.data,
        p_idempotency_key: parsed.data.idempotencyKey,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return sendRpcError(error, res, next);
      const apptData = data?.[0] ?? null;
      res.status(200).json({ success: true, data: apptData });
      void (async () => {
        try {
          await dispatchCancellationNotifications({
            client,
            serviceClient: createServiceClient?.(),
            appointmentId: id.data,
            reason: parsed.data.reason,
            actorEmail: req.auth.email,
            mailer,
            fallback: {
              recipientEmail: req.auth.email,
              bookingReference: apptData?.booking_reference,
              status: "cancelled",
            },
          });
        } catch (err) {
          console.error("[EmailService] Cancellation notice dispatch error:", err?.message || err);
        }
      })();
      return;
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/reject", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    const parsed = rejectSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid appointment ID and optional reason (up to 1000 characters) are required." },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("reject_appointment", {
        p_appointment_id: id.data,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return sendRpcError(error, res, next);
      const apptData = data?.[0] ?? null;
      res.status(200).json({ success: true, data: apptData });
      void (async () => {
        try {
          await dispatchRejectionNotifications({
            client,
            serviceClient: createServiceClient?.(),
            appointmentId: id.data,
            reason: parsed.data.reason,
            mailer,
            fallback: {
              status: "rejected",
            },
          });
        } catch (err) {
          console.error("[EmailService] Rejection notice dispatch error:", err?.message || err);
        }
      })();
      return;
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:appointmentId/reassign", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.appointmentId);
    const parsed = reassignSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_REQUEST",
          message: "A valid appointment ID, targetDoctorId (UUID), and reason are required.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("reassign_appointment", {
        p_appointment_id: id.data,
        p_target_doctor_id: parsed.data.targetDoctorId,
        p_reason: parsed.data.reason,
        p_target_service_id: parsed.data.targetServiceId ?? null,
      });
      if (error) return sendRpcError(error, res, next);
      return res.status(200).json({ success: true, data: data?.[0] ?? null });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
