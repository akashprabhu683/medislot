import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const onboardingSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  phoneE164: z.string().regex(/^\+[1-9][0-9]{7,14}$/),
  professionalTitle: z.string().trim().max(160).optional(),
  bio: z.string().trim().max(4000).optional(),
  clinicId: z.string().uuid(),
  specializationId: z.string().uuid(),
  serviceName: z.string().trim().min(2).max(160),
});

function handleOnboardingRpcError(error, res, next) {
  if (error?.code === "28000") {
    return res.status(401).json({
      success: false,
      error: { code: "AUTH_REQUIRED", message: "Authentication is required." },
    });
  }
  if (error?.code === "42501") {
    return res.status(403).json({
      success: false,
      error: { code: "FORBIDDEN", message: error.message || "You are not authorized to onboard as a doctor." },
    });
  }
  if (error?.code === "23503") {
    return res.status(404).json({
      success: false,
      error: { code: "CLINIC_OR_SPECIALTY_NOT_FOUND", message: "Selected clinic or specialization is unavailable." },
    });
  }
  if (error?.code === "23505") {
    return res.status(409).json({
      success: false,
      error: { code: "CONFLICT", message: "Doctor profile or affiliation already exists." },
    });
  }
  if (error?.code === "22023" || error?.code === "23514") {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_REQUEST", message: error.message || "Invalid doctor profile data." },
    });
  }
  console.error("[DOCTOR_ONBOARDING_UNEXPECTED_ERROR]", {
    code: error?.code,
    message: error?.message,
    details: error?.details,
  });
  return next(error);
}

export function createDoctorOnboardingRouter({ verifyAccessToken, createRpcClient }) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  router.post("/", authenticate, async (req, res, next) => {
    const parsed = onboardingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "Full name, E.164 phone, clinic, specialization and service name are required." },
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
      const { data, error } = await client.rpc("bootstrap_doctor_profile", {
        p_full_name: parsed.data.fullName,
        p_phone_e164: parsed.data.phoneE164,
        p_professional_title: parsed.data.professionalTitle ?? null,
        p_bio: parsed.data.bio ?? null,
        p_clinic_id: parsed.data.clinicId,
        p_specialization_id: parsed.data.specializationId,
        p_service_name: parsed.data.serviceName,
      });
      if (error) return handleOnboardingRpcError(error, res, next);
      return res.status(201).json({
        success: true,
        data: { doctor_id: data, affiliation_status: "pending" },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
