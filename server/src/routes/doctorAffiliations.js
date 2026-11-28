import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const reviewSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().max(1000).optional(),
});

const activeStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().max(1000).optional(),
});

const serviceUpdateSchema = z.object({
  consultationFee: z.number().min(0).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(240).optional(),
  slotIntervalMinutes: z.number().int().min(5).max(240).optional(),
  isActive: z.boolean().optional(),
});

function handleAffiliationRpcError(error, res, next) {
  if (error?.code === "42501") {
    return res.status(403).json({
      success: false,
      error: { code: "FORBIDDEN", message: error.message || "You are not authorized for this operation." },
    });
  }
  if (error?.code === "P0002") {
    return res.status(404).json({
      success: false,
      error: { code: "AFFILIATION_NOT_FOUND", message: error.message || "Doctor affiliation or service not found." },
    });
  }
  if (error?.code === "22023") {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_REQUEST", message: error.message || "Invalid request parameters." },
    });
  }
  if (error?.code === "55000") {
    return res.status(409).json({
      success: false,
      error: { code: "ALREADY_REVIEWED", message: error.message || "This affiliation has already been reviewed or state does not permit this action." },
    });
  }
  return next(error);
}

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

      const { data, error } = await client.rpc("list_pending_doctor_affiliations");
      if (error) return next(error);

      const rawAffiliations = data ?? [];
      const affiliationIds = rawAffiliations.map((a) => a.affiliation_id).filter(Boolean);

      let serviceByAffiliation = new Map();
      if (affiliationIds.length > 0 && typeof client.from === "function") {
        try {
          const { data: services } = await client
            .from("doctor_clinic_services")
            .select("doctor_clinic_id, display_name, specialization:specializations(id, name)")
            .in("doctor_clinic_id", affiliationIds);

          if (services) {
            for (const s of services) {
              serviceByAffiliation.set(s.doctor_clinic_id, {
                service_name: s.display_name,
                specialization_name: s.specialization?.name ?? null,
              });
            }
          }
        } catch {
          // If enrichment query fails, return standard affiliation data
        }
      }

      const affiliations = rawAffiliations.map((aff) => {
        const enriched = serviceByAffiliation.get(aff.affiliation_id);
        return {
          ...aff,
          service_name: enriched?.service_name ?? null,
          specialization_name: enriched?.specialization_name ?? null,
        };
      });

      return res.status(200).json({ success: true, data: { affiliations } });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/mine", authenticate, async (req, res, next) => {
    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const [doctorRoleResult, doctorIdResult] = await Promise.all([
        client.rpc("current_user_has_role", { p_role: "doctor" }),
        client.rpc("current_doctor_id"),
      ]);
      if (doctorRoleResult.error) return next(doctorRoleResult.error);
      if (doctorIdResult.error) return next(doctorIdResult.error);

      const isDoctor = Boolean(doctorRoleResult.data);
      const doctorId = doctorIdResult.data;

      if (!isDoctor || !doctorId) {
        return res.status(200).json({
          success: true,
          data: { isDoctor: false, doctor: null, affiliations: [] },
        });
      }

      const [doctorProfileResult, affiliationsResult, clinicsResult] = await Promise.all([
        client
          .from("doctors")
          .select("id,professional_title,bio,profile:profiles(id,full_name,email,phone_e164)")
          .eq("id", doctorId)
          .maybeSingle(),
        client
          .from("doctor_clinics")
          .select("id,clinic_id,verification_status,is_active,created_at,services:doctor_clinic_services(id,specialization_id,display_name,consultation_fee,duration_minutes)")
          .eq("doctor_id", doctorId)
          .order("created_at", { ascending: false }),
        client
          .from("public_clinics")
          .select("id,name,city,timezone"),
      ]);

      if (doctorProfileResult.error) return next(doctorProfileResult.error);
      if (affiliationsResult.error) return next(affiliationsResult.error);
      if (clinicsResult.error) return next(clinicsResult.error);

      const clinicsById = new Map((clinicsResult.data ?? []).map((c) => [c.id, c]));

      const affiliations = (affiliationsResult.data ?? []).map((aff) => {
        const clinicInfo = clinicsById.get(aff.clinic_id);
        return {
          id: aff.id,
          clinic_id: aff.clinic_id,
          clinic_name: clinicInfo?.name ?? "Clinic",
          clinic_city: clinicInfo?.city ?? "",
          timezone: clinicInfo?.timezone ?? "UTC",
          verification_status: aff.verification_status,
          is_active: aff.is_active,
          created_at: aff.created_at,
          services: aff.services ?? [],
        };
      });

      return res.status(200).json({
        success: true,
        data: {
          isDoctor: true,
          doctor: {
            id: doctorProfileResult.data?.id ?? doctorId,
            professional_title: doctorProfileResult.data?.professional_title ?? null,
            bio: doctorProfileResult.data?.bio ?? null,
            full_name: doctorProfileResult.data?.profile?.full_name ?? "",
            email: doctorProfileResult.data?.profile?.email ?? "",
            phone_e164: doctorProfileResult.data?.profile?.phone_e164 ?? "",
          },
          affiliations,
        },
      });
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
      if (error) return handleAffiliationRpcError(error, res, next);
      return res.status(200).json({
        success: true,
        data: { affiliation_id: data, decision: parsed.data.decision },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/roster", authenticate, async (req, res, next) => {
    const client = createRpcClient?.(req.auth.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    const clinicIdParam = req.query.clinicId ? z.string().uuid().safeParse(req.query.clinicId) : null;
    if (clinicIdParam && !clinicIdParam.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid clinicId UUID is required when filtering." },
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

      const { data, error } = await client.rpc("list_clinic_doctor_roster", {
        p_clinic_id: clinicIdParam ? clinicIdParam.data : null,
      });
      if (error) return handleAffiliationRpcError(error, res, next);

      return res.status(200).json({
        success: true,
        data: { roster: data ?? [] },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.patch("/:affiliationId/status", authenticate, async (req, res, next) => {
    const id = z.string().uuid().safeParse(req.params.affiliationId);
    const parsed = activeStatusSchema.safeParse(req.body ?? {});
    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid affiliation ID and boolean isActive are required." },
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
      const { data, error } = await client.rpc("set_doctor_affiliation_active_status", {
        p_doctor_clinic_id: id.data,
        p_is_active: parsed.data.isActive,
        p_reason: parsed.data.reason ?? null,
      });
      if (error) return handleAffiliationRpcError(error, res, next);

      return res.status(200).json({
        success: true,
        data: { affiliation_id: data, is_active: parsed.data.isActive },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.patch("/:affiliationId/services/:serviceId", authenticate, async (req, res, next) => {
    const serviceIdParsed = z.string().uuid().safeParse(req.params.serviceId);
    const affiliationIdParsed = z.string().uuid().safeParse(req.params.affiliationId);
    const parsed = serviceUpdateSchema.safeParse(req.body ?? {});

    if (!serviceIdParsed.success || !affiliationIdParsed.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "Valid affiliation ID, service ID, and update parameters are required." },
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
      const { data, error } = await client.rpc("manage_doctor_clinic_service", {
        p_service_id: serviceIdParsed.data,
        p_consultation_fee: parsed.data.consultationFee !== undefined ? parsed.data.consultationFee : null,
        p_duration_minutes: parsed.data.durationMinutes !== undefined ? parsed.data.durationMinutes : null,
        p_slot_interval_minutes: parsed.data.slotIntervalMinutes !== undefined ? parsed.data.slotIntervalMinutes : null,
        p_is_active: parsed.data.isActive !== undefined ? parsed.data.isActive : null,
      });
      if (error) return handleAffiliationRpcError(error, res, next);

      return res.status(200).json({
        success: true,
        data: {
          service_id: data,
          ...parsed.data,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
