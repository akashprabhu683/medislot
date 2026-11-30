import express from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const RESTRICTED_DOCTOR_FIELDS = new Set([
  "email",
  "role",
  "roles",
  "permissions",
  "professionalTitle",
  "professional_title",
  "specializations",
  "affiliations",
  "clinics",
  "isActive",
  "is_active",
  "doctorId",
  "doctor_id",
]);

const updateDoctorProfileSchema = z.object({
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

export function createDoctorProfileRouter({ verifyAccessToken, createRpcClient }) {
  const router = express.Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  async function requireDoctorContext(client) {
    const [roleRes, doctorIdRes] = await Promise.all([
      client.rpc("current_user_has_role", { p_role: "doctor" }),
      client.rpc("current_doctor_id"),
    ]);
    if (roleRes.error) return { error: roleRes.error };
    if (doctorIdRes.error) return { error: doctorIdRes.error };
    if (!roleRes.data || !doctorIdRes.data) {
      return { forbidden: true };
    }
    return { doctorId: doctorIdRes.data };
  }

  /**
   * GET /api/v1/doctor/profile
   * Retrieve the authenticated doctor's personal profile, credentials, specializations,
   * clinic affiliations, services, and weekly schedule summary.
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

      const ctx = await requireDoctorContext(client);
      if (ctx.error) return next(ctx.error);
      if (ctx.forbidden) {
        return res.status(403).json({
          success: false,
          error: { code: "DOCTOR_ROLE_REQUIRED", message: "Doctor role is required." },
        });
      }

      const [doctorRes, specsRes, affiliationsRes, clinicsRes] = await Promise.all([
        client
          .from("doctors")
          .select("id, professional_title, bio, is_active, updated_at, profile:profiles(id, full_name, email, phone_e164)")
          .eq("id", ctx.doctorId)
          .maybeSingle(),
        client
          .from("doctor_specializations")
          .select("specialization:specializations(id, name, description)")
          .eq("doctor_id", ctx.doctorId),
        client
          .from("doctor_clinics")
          .select("id, clinic_id, verification_status, is_active, created_at, services:doctor_clinic_services(id, specialization_id, display_name, consultation_fee, duration_minutes, is_active), schedules:doctor_schedules(id, weekday, starts_at_local, ends_at_local, is_active)")
          .eq("doctor_id", ctx.doctorId)
          .order("created_at", { ascending: false }),
        client
          .from("public_clinics")
          .select("id, name, city, address_line1, timezone"),
      ]);

      if (doctorRes.error) return next(doctorRes.error);
      if (specsRes.error) return next(specsRes.error);
      if (affiliationsRes.error) return next(affiliationsRes.error);
      if (clinicsRes.error) return next(clinicsRes.error);

      const clinicsById = new Map((clinicsRes.data ?? []).map((c) => [c.id, c]));
      const doc = doctorRes.data;

      return res.status(200).json({
        success: true,
        data: {
          id: req.auth.user.id,
          doctorId: doc?.id ?? ctx.doctorId,
          role: "doctor",
          fullName: doc?.profile?.full_name || req.auth.user.user_metadata?.full_name || "",
          email: req.auth.email || doc?.profile?.email || "",
          phoneE164: doc?.profile?.phone_e164 || req.auth.user.user_metadata?.phone_e164 || "",
          professionalTitle: doc?.professional_title ?? null,
          bio: doc?.bio ?? null,
          isActive: doc?.is_active ?? true,
          updatedAt: doc?.updated_at ?? null,
          specializations: (specsRes.data ?? [])
            .map((row) => row.specialization)
            .filter(Boolean),
          affiliations: (affiliationsRes.data ?? []).map((aff) => {
            const clinic = clinicsById.get(aff.clinic_id);
            return {
              id: aff.id,
              clinicId: aff.clinic_id,
              clinicName: clinic?.name ?? "Clinic",
              clinicCity: clinic?.city ?? "",
              clinicAddress: clinic?.address_line1 ?? "",
              timezone: clinic?.timezone ?? "UTC",
              verificationStatus: aff.verification_status,
              isActive: aff.is_active,
              services: (aff.services ?? []).map((s) => ({
                id: s.id,
                displayName: s.display_name,
                consultationFee: s.consultation_fee,
                durationMinutes: s.duration_minutes,
                isActive: s.is_active,
              })),
              schedules: (aff.schedules ?? [])
                .filter((s) => s.is_active !== false)
                .map((s) => ({
                  id: s.id,
                  weekday: s.weekday,
                  startsAt: s.starts_at_local,
                  endsAt: s.ends_at_local,
                })),
            };
          }),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * PUT /api/v1/doctor/profile
   * Update only authorized personal contact fields (fullName, phoneE164) on public.profiles.
   * Rejects attempts to self-edit restricted professional or role fields.
   */
  router.put("/", authenticate, async (req, res, next) => {
    try {
      const bodyKeys = Object.keys(req.body ?? {});
      const forbiddenKeys = bodyKeys.filter((k) => RESTRICTED_DOCTOR_FIELDS.has(k));
      if (forbiddenKeys.length > 0) {
        return res.status(403).json({
          success: false,
          error: {
            code: "UNAUTHORIZED_FIELD_EDIT",
            message: `Restricted professional or account fields cannot be self-edited: ${forbiddenKeys.join(", ")}.`,
          },
        });
      }

      const parsed = updateDoctorProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_FAILED",
            message: parsed.error.issues[0]?.message || "Invalid doctor profile data.",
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

      const ctx = await requireDoctorContext(client);
      if (ctx.error) return next(ctx.error);
      if (ctx.forbidden) {
        return res.status(403).json({
          success: false,
          error: { code: "DOCTOR_ROLE_REQUIRED", message: "Doctor role is required." },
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
          doctorId: ctx.doctorId,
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
