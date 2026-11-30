import express from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const RESTRICTED_ADMIN_FIELDS = new Set([
  "email",
  "role",
  "roles",
  "permissions",
  "clinicId",
  "clinic_id",
  "clinics",
  "isActive",
  "is_active",
]);

const updateClinicAdminProfileSchema = z.object({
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

export function createClinicAdminProfileRouter({ verifyAccessToken, createRpcClient }) {
  const router = express.Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  async function requireClinicAdminRole(client) {
    const roleRes = await client.rpc("current_user_has_role", { p_role: "clinic_admin" });
    if (roleRes.error) return { error: roleRes.error };
    if (!roleRes.data) return { forbidden: true };
    return { ok: true };
  }

  /**
   * GET /api/v1/clinic-admin/profile
   * Retrieve the authenticated clinic administrator's personal profile,
   * assigned clinics, and RLS-scoped administrative audit activity.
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

      const roleCheck = await requireClinicAdminRole(client);
      if (roleCheck.error) return next(roleCheck.error);
      if (roleCheck.forbidden) {
        return res.status(403).json({
          success: false,
          error: { code: "CLINIC_ADMIN_REQUIRED", message: "Clinic administrator role is required." },
        });
      }

      const userId = req.auth.user.id;
      const [profileRes, membershipsRes, auditRes] = await Promise.all([
        client
          .from("profiles")
          .select("id, full_name, email, phone_e164, is_active, updated_at")
          .eq("id", userId)
          .maybeSingle(),
        client
          .from("clinic_admins")
          .select("id, clinic_id, is_active, created_at, clinic:clinics(id, name, city, address_line1, timezone, contact_email, contact_phone, is_active)")
          .eq("profile_id", userId)
          .eq("is_active", true),
        client
          .from("audit_logs")
          .select("id, clinic_id, actor_profile_id, action, entity_type, entity_id, outcome, reason, metadata, created_at")
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      if (profileRes.error) return next(profileRes.error);
      if (membershipsRes.error) return next(membershipsRes.error);
      if (auditRes.error) return next(auditRes.error);

      const memberships = membershipsRes.data ?? [];
      const authorizedClinicIds = new Set(memberships.map((m) => m.clinic_id).filter(Boolean));
      const clinicNameById = new Map(
        memberships
          .filter((m) => m.clinic)
          .map((m) => [m.clinic_id, m.clinic.name]),
      );

      const clinics = memberships
        .map((m) => (m.clinic ? {
          id: m.clinic.id,
          name: m.clinic.name,
          city: m.clinic.city,
          addressLine1: m.clinic.address_line1,
          timezone: m.clinic.timezone,
          contactEmail: m.clinic.contact_email,
          contactPhone: m.clinic.contact_phone,
          isActive: m.clinic.is_active,
          assignedAt: m.created_at,
        } : null))
        .filter(Boolean);

      // Defense-in-depth alongside audit_logs_select_clinic_admin RLS policy.
      const activityHistory = (auditRes.data ?? [])
        .filter((log) => log.clinic_id && authorizedClinicIds.has(log.clinic_id))
        .map((log) => ({
          id: log.id,
          clinicId: log.clinic_id,
          clinicName: clinicNameById.get(log.clinic_id) ?? "Clinic",
          action: log.action,
          entityType: log.entity_type,
          entityId: log.entity_id,
          outcome: log.outcome,
          reason: log.reason ?? null,
          metadata: log.metadata ?? {},
          createdAt: log.created_at,
        }));

      const profile = profileRes.data;
      return res.status(200).json({
        success: true,
        data: {
          id: userId,
          role: "clinic_admin",
          fullName: profile?.full_name || req.auth.user.user_metadata?.full_name || "",
          email: req.auth.email || profile?.email || "",
          phoneE164: profile?.phone_e164 || req.auth.user.user_metadata?.phone_e164 || "",
          isActive: profile?.is_active ?? true,
          updatedAt: profile?.updated_at ?? null,
          clinics,
          activityHistory,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * PUT /api/v1/clinic-admin/profile
   * Update only authorized personal contact fields (fullName, phoneE164) on public.profiles.
   * Rejects attempts to self-edit role, permissions, email, or clinic assignments.
   */
  router.put("/", authenticate, async (req, res, next) => {
    try {
      const bodyKeys = Object.keys(req.body ?? {});
      const forbiddenKeys = bodyKeys.filter((k) => RESTRICTED_ADMIN_FIELDS.has(k));
      if (forbiddenKeys.length > 0) {
        return res.status(403).json({
          success: false,
          error: {
            code: "UNAUTHORIZED_FIELD_EDIT",
            message: `Restricted administrative or role fields cannot be self-edited: ${forbiddenKeys.join(", ")}.`,
          },
        });
      }

      const parsed = updateClinicAdminProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_FAILED",
            message: parsed.error.issues[0]?.message || "Invalid clinic administrator profile data.",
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

      const roleCheck = await requireClinicAdminRole(client);
      if (roleCheck.error) return next(roleCheck.error);
      if (roleCheck.forbidden) {
        return res.status(403).json({
          success: false,
          error: { code: "CLINIC_ADMIN_REQUIRED", message: "Clinic administrator role is required." },
        });
      }

      const { data: updatedProfile, error: updateErr } = await client
        .from("profiles")
        .update({
          full_name: parsed.data.fullName,
          phone_e164: parsed.data.phoneE164,
        })
        .eq("id", req.auth.user.id)
        .select("id, full_name, email, phone_e164, updated_at")
        .maybeSingle();

      if (updateErr) return next(updateErr);

      return res.status(200).json({
        success: true,
        data: {
          id: req.auth.user.id,
          fullName: updatedProfile?.full_name ?? parsed.data.fullName,
          phoneE164: updatedProfile?.phone_e164 ?? parsed.data.phoneE164,
          email: req.auth.email || updatedProfile?.email || "",
          updatedAt: updatedProfile?.updated_at ?? null,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
