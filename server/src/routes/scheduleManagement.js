import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const clinicSessionSchema = z.object({
  weekday: z.number().int().min(1).max(7),
  starts_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  ends_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const clinicSessionsSchema = z.array(clinicSessionSchema).max(70);

const breakSchema = z.object({
  starts_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  ends_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  label: z.string().max(80).nullable().optional(),
});

const doctorSessionSchema = z.object({
  weekday: z.number().int().min(1).max(7),
  starts_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  ends_at_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effective_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  breaks: z.array(breakSchema).max(10).optional().default([]),
});

const doctorSessionsSchema = z.array(doctorSessionSchema).max(70);

const bookingPolicySchema = z.object({
  confirmationMode: z.enum(["instant", "doctor_approval"]),
  patientCancellationCutoffMinutes: z.number().int().min(0).max(10080),
});

const unavailableDateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(500).nullable().optional(),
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

function validateDoctorSessions(sessions) {
  for (const session of sessions) {
    if (session.starts_at_local >= session.ends_at_local) {
      return false;
    }
    if (session.breaks && session.breaks.length > 0) {
      for (const brk of session.breaks) {
        if (brk.starts_at_local >= brk.ends_at_local) {
          return false;
        }
        if (brk.starts_at_local < session.starts_at_local || brk.ends_at_local > session.ends_at_local) {
          return false;
        }
      }
      // Check break overlaps
      for (let i = 0; i < session.breaks.length; i++) {
        for (let j = i + 1; j < session.breaks.length; j++) {
          const a = session.breaks[i];
          const b = session.breaks[j];
          if (a.starts_at_local < b.ends_at_local && a.ends_at_local > b.starts_at_local) {
            return false;
          }
        }
      }
    }
  }
  return true;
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
    const sessions = clinicSessionsSchema.safeParse(req.body?.sessions);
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
    const sessions = doctorSessionsSchema.safeParse(req.body?.sessions);
    if (!affiliationId.success || !sessions.success || !validateDoctorSessions(sessions.data)) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_SCHEDULE",
          message: "Provide a valid affiliation ID and up to 70 weekly sessions with weekday, local start/end times, valid break intervals, and effective dates.",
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

  router.post("/doctor-affiliations/:affiliationId/unavailable-dates", authenticate, async (req, res, next) => {
    const affiliationId = z.string().uuid().safeParse(req.params.affiliationId);
    const parsed = unavailableDateSchema.safeParse(req.body ?? {});
    if (!affiliationId.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_UNAVAILABLE_DATE",
          message: "Provide a valid affiliation ID, date in YYYY-MM-DD format, and optional reason.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("add_doctor_unavailable_date", {
        p_doctor_clinic_id: affiliationId.data,
        p_date: parsed.data.date,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return handleScheduleRpcError(error, res, next);
      return res.status(201).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  });

  router.delete("/doctor-affiliations/:affiliationId/unavailable-dates/:date", authenticate, async (req, res, next) => {
    const affiliationId = z.string().uuid().safeParse(req.params.affiliationId);
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(req.params.date);
    if (!affiliationId.success || !date.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_UNAVAILABLE_DATE",
          message: "Provide a valid affiliation ID and date in YYYY-MM-DD format.",
        },
      });
    }

    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) return sendDatabaseUnavailable(res);

    try {
      const { data, error } = await client.rpc("remove_doctor_unavailable_date", {
        p_doctor_clinic_id: affiliationId.data,
        p_date: date.data,
      });
      if (error) return handleScheduleRpcError(error, res, next);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
