import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

export function createClinicAnalyticsRouter({ verifyAccessToken, createRpcClient }) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  router.get("/analytics", authenticate, async (req, res, next) => {
    const parsed = z.object({
      from: dateSchema,
      to: dateSchema,
    }).safeParse(req.query);

    if (!parsed.success || parsed.data.to < parsed.data.from) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_DATE_RANGE", message: "Provide valid from/to dates with the end date on or after the start date." },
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
      const { data, error } = await client.rpc("get_clinic_admin_analytics", {
        p_from_local_date: parsed.data.from,
        p_to_local_date: parsed.data.to,
      });
      if (error?.code === "42501") {
        return res.status(403).json({
          success: false,
          error: { code: "CLINIC_ADMIN_REQUIRED", message: "An active clinic administrator account is required." },
        });
      }
      if (error?.code === "22023") {
        return res.status(400).json({
          success: false,
          error: { code: "INVALID_DATE_RANGE", message: "The analytics date range cannot exceed 93 days." },
        });
      }
      if (error) return next(error);
      return res.status(200).json({ success: true, data: { clinics: data ?? [] } });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/clinics", authenticate, async (req, res, next) => {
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
          error: { code: "CLINIC_ADMIN_REQUIRED", message: "An active clinic administrator account is required." },
        });
      }

      if (typeof client.from !== "function") {
        return res.status(200).json({ success: true, data: { clinics: [] } });
      }

      const { data, error } = await client
        .from("clinics")
        .select("id, name, description, address_line1, locality, city, state, postal_code, timezone, contact_phone, contact_email, is_active")
        .order("name", { ascending: true });

      if (error) return next(error);
      return res.status(200).json({ success: true, data: { clinics: data ?? [] } });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
