import express from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const updateProfileSchema = z.object({
  fullName: z
    .string({ required_error: "Full name is required." })
    .trim()
    .min(1, "Full name must contain at least 1 character.")
    .max(120, "Full name cannot exceed 120 characters."),
  phoneE164: z
    .string({ required_error: "Phone number is required." })
    .trim()
    .regex(/^\+[1-9][0-9]{7,14}$/, "Phone number must be a valid E.164 number (e.g. +919876543210)."),
});

export function createPatientProfileRouter({ verifyAccessToken, createRpcClient }) {
  const router = express.Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  /**
   * GET /api/v1/patient/profile
   * Retrieve the authenticated patient's profile and patient account details.
   */
  router.get("/", authenticate, async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    res.set("Pragma", "no-cache");
    try {
      const client = createRpcClient?.(req.auth.accessToken);
      if (!client) {
        return res.status(503).json({
          success: false,
          error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
        });
      }
      const userId = req.auth.user.id;

      const [profileResult, patientResult] = await Promise.all([
        client
          .from("profiles")
          .select("id, full_name, email, phone_e164, is_active, created_at, updated_at")
          .eq("id", userId)
          .maybeSingle(),
        client
          .from("patients")
          .select("id, profile_id, full_name, email, phone_e164, is_active, created_at, updated_at")
          .eq("profile_id", userId)
          .maybeSingle(),
      ]);

      if (profileResult.error) return next(profileResult.error);
      if (patientResult.error) return next(patientResult.error);

      const profile = profileResult.data;
      const patient = patientResult.data;

      return res.status(200).json({
        success: true,
        data: {
          id: userId,
          email: req.auth.email || profile?.email || "",
          fullName: patient?.full_name || profile?.full_name || req.auth.user.user_metadata?.full_name || "",
          phoneE164: patient?.phone_e164 || profile?.phone_e164 || req.auth.user.user_metadata?.phone_e164 || "",
          patientId: patient?.id || null,
          hasPatientRecord: Boolean(patient?.id),
          isActive: patient?.is_active ?? profile?.is_active ?? true,
          updatedAt: patient?.updated_at || profile?.updated_at || null,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * PUT /api/v1/patient/profile
   * Update or bootstrap the authenticated patient's self-service profile details.
   */
  router.put("/", authenticate, async (req, res, next) => {
    try {
      const parsed = updateProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_FAILED",
            message: parsed.error.issues[0]?.message || "Invalid profile data.",
            details: parsed.error.issues,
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

      const { data: patientId, error } = await client.rpc("bootstrap_patient_profile", {
        p_full_name: parsed.data.fullName,
        p_phone_e164: parsed.data.phoneE164,
      });

      if (error) {
        return res.status(400).json({
          success: false,
          error: {
            code: error.code || "PROFILE_UPDATE_FAILED",
            message: error.message || "Failed to update patient profile.",
          },
        });
      }

      return res.status(200).json({
        success: true,
        data: {
          patientId,
          fullName: parsed.data.fullName,
          phoneE164: parsed.data.phoneE164,
          email: req.auth.email,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
