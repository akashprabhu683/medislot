import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const reviewSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().max(1000).optional(),
});

export function createDoctorAffiliationsRouter({ verifyAccessToken, createRpcClient }) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  router.get("/pending", authenticate, async (req, res, next) => {
    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data: isClinicAdmin, error: roleError } = await client.rpc(
        "current_user_has_role",
        { p_role: "clinic_admin" },
      );
      if (roleError) return next(roleError);
      if (!isClinicAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: "CLINIC_ADMIN_REQUIRED", message: "A clinic administrator account is required." },
        });
      }

      const { data, error } = await client
        .from("doctor_clinics")
        .select("id,clinic_id,created_at,doctor:doctors(id,professional_title,bio,profile:profiles(full_name,email)),clinic:clinics(name)")
        .eq("verification_status", "pending")
        .eq("is_active", false)
        .order("created_at", { ascending: true })
        .limit(100);

      if (error) return next(error);
      return res.status(200).json({ success: true, data: { affiliations: data ?? [] } });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:affiliationId/review", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.affiliationId);
    const parsed = reviewSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid affiliation ID and approved/rejected decision are required." },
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
      const { data, error } = await client.rpc("review_doctor_affiliation", {
        p_doctor_clinic_id: id.data,
        p_decision: parsed.data.decision,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return next(error);
      return res.status(200).json({
        success: true,
        data: { affiliation_id: data, decision: parsed.data.decision },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
