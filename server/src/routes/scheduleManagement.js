import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const sessionSchema = z.object({
  weekday: z.number().int().min(1).max(7),
  starts_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  ends_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const sessionsSchema = z.array(sessionSchema).max(70);
const bookingPolicySchema = z.object({
  confirmationMode: z.enum(["instant", "doctor_approval"]),
  patientCancellationCutoffMinutes: z.number().int().min(0).max(10080),
});

function handleScheduleRpcError(error, res, next) {
  if (error?.code === "22023") {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_SCHEDULE", message: "The schedule contains invalid dates, times or overlapping sessions." },
    });
  }
  if (error?.code === "42501") {
    return res.status(403).json({
      success: false,
      error: { code: "SCHEDULE_FORBIDDEN", message: "You are not authorized to manage this clinic or doctor schedule." },
    });
  }
  return next(error);
}

function sendDatabaseUnavailable(res) {
  return res.status(503).json({
    success: false,
    error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
  });
}

export function createScheduleManagementRouter({ verifyAccessToken, createRpcClient }) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  router.get("/targets", authenticate, async (req, res, next) => {
    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("list_my_schedule_targets");
      if (error) return next(error);
      return res.status(200).json({ success: true, data: data ?? { clinics: [], doctor_affiliations: [] } });
    } catch (error) {
      return next(error);
    }
  });

  router.put("/clinics/:clinicId/booking-policy", authenticate, async (req, res, next) => {
    const clinicId = z.string().uuid().safeParse(req.params.clinicId);
    const parsed = bookingPolicySchema.safeParse(req.body ?? {});
    if (!clinicId.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_BOOKING_POLICY",
          message: "Provide a valid clinic ID, confirmation mode and cancellation cutoff from 0 to 10080 minutes.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("update_clinic_booking_policy", {
        p_clinic_id: clinicId.data,
        p_confirmation_mode: parsed.data.confirmationMode,
        p_patient_cancellation_cutoff_minutes: parsed.data.patientCancellationCutoffMinutes,
      });
      if (error) return handleScheduleRpcError(error, res, next);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  });

  router.put("/clinics/:clinicId/operating-hours", authenticate, async (req, res, next) => {
    const clinicId = z.string().uuid().safeParse(req.params.clinicId);
    const sessions = sessionsSchema.safeParse(req.body?.sessions);
    if (!clinicId.success || !sessions.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_SCHEDULE",
          message: "Provide a valid clinic ID and up to 70 weekly sessions with weekday, local start/end times and effective dates.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("replace_clinic_operating_sessions", {
        p_clinic_id: clinicId.data,
        p_sessions: sessions.data,
      });
      if (error) return handleScheduleRpcError(error, res, next);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  });

  router.put("/doctor-affiliations/:affiliationId/weekly-schedule", authenticate, async (req, res, next) => {
    const affiliationId = z.string().uuid().safeParse(req.params.affiliationId);
    const sessions = sessionsSchema.safeParse(req.body?.sessions);
    if (!affiliationId.success || !sessions.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_SCHEDULE",
          message: "Provide a valid affiliation ID and up to 70 weekly sessions with weekday, local start/end times and effective dates.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("replace_doctor_schedules", {
        p_doctor_clinic_id: affiliationId.data,
        p_sessions: sessions.data,
      });
      if (error) return handleScheduleRpcError(error, res, next);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
