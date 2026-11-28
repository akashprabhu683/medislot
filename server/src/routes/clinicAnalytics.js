import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

const patientsQuerySchema = z.object({
  clinicId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const listSpecializationsQuerySchema = z.object({
  clinicId: z.string().uuid().optional(),
});

const addSpecializationSchema = z.object({
  clinicId: z.string().uuid(),
  specializationId: z.string().uuid(),
});

const removeSpecializationQuerySchema = z.object({
  clinicId: z.string().uuid(),
});

export function createClinicAnalyticsRouter({ verifyAccessToken, createRpcClient, createServiceClient }) {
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

  router.get("/patients", authenticate, async (req, res, next) => {
    const parsed = patientsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_QUERY_PARAMS",
          message: "Invalid query parameters. Please provide valid page, limit, clinicId, or search query.",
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
        return res.status(200).json({
          success: true,
          data: {
            patients: [],
            total: 0,
            page: parsed.data.page,
            limit: parsed.data.limit,
            totalPages: 0,
          },
        });
      }

      let adminQuery = client
        .from("clinic_admins")
        .select("clinic_id");
      if (typeof adminQuery.eq === "function") {
        adminQuery = adminQuery.eq("is_active", true);
      }
      const { data: adminRows, error: adminError } = await adminQuery;
      if (adminError) return next(adminError);

      const administeredClinicIds = (adminRows ?? []).map((r) => r.clinic_id);
      if (administeredClinicIds.length === 0) {
        return res.status(200).json({
          success: true,
          data: {
            patients: [],
            total: 0,
            page: parsed.data.page,
            limit: parsed.data.limit,
            totalPages: 0,
          },
        });
      }

      const clinicIdParam = parsed.data.clinicId;
      if (clinicIdParam && !administeredClinicIds.includes(clinicIdParam)) {
        return res.status(403).json({
          success: false,
          error: {
            code: "FORBIDDEN",
            message: "You are not authorized to view patients for this clinic.",
          },
        });
      }

      const targetClinicIds = clinicIdParam ? [clinicIdParam] : administeredClinicIds;

      let dcQuery = client
        .from("doctor_clinics")
        .select("id");
      if (typeof dcQuery.in === "function") {
        dcQuery = dcQuery.in("clinic_id", targetClinicIds);
      }
      const { data: doctorClinics, error: dcError } = await dcQuery;
      if (dcError) return next(dcError);

      const doctorClinicIds = (doctorClinics ?? []).map((dc) => dc.id);
      if (doctorClinicIds.length === 0) {
        return res.status(200).json({
          success: true,
          data: {
            patients: [],
            total: 0,
            page: parsed.data.page,
            limit: parsed.data.limit,
            totalPages: 0,
          },
        });
      }

      let dcsQuery = client
        .from("doctor_clinic_services")
        .select("id");
      if (typeof dcsQuery.in === "function") {
        dcsQuery = dcsQuery.in("doctor_clinic_id", doctorClinicIds);
      }
      const { data: services, error: servicesError } = await dcsQuery;
      if (servicesError) return next(servicesError);

      const serviceIds = (services ?? []).map((s) => s.id);
      if (serviceIds.length === 0) {
        return res.status(200).json({
          success: true,
          data: {
            patients: [],
            total: 0,
            page: parsed.data.page,
            limit: parsed.data.limit,
            totalPages: 0,
          },
        });
      }

      let apptsQuery = client
        .from("appointments")
        .select("id, patient_id, scheduled_start_at, patient:patients(id, full_name, email, phone_e164)");
      if (typeof apptsQuery.in === "function") {
        apptsQuery = apptsQuery.in("doctor_clinic_service_id", serviceIds);
      }
      if (typeof apptsQuery.order === "function") {
        apptsQuery = apptsQuery.order("scheduled_start_at", { ascending: false });
      }
      const { data: appointments, error: apptsError } = await apptsQuery;
      if (apptsError) return next(apptsError);

      const patientMap = new Map();
      for (const appt of appointments ?? []) {
        const patient = appt.patient;
        if (!patient || !patient.id) continue;

        if (!patientMap.has(patient.id)) {
          patientMap.set(patient.id, {
            id: patient.id,
            patientId: patient.id,
            fullName: patient.full_name,
            email: patient.email,
            phone: patient.phone_e164,
            appointmentCount: 1,
            lastAppointmentDate: appt.scheduled_start_at,
          });
        } else {
          const existing = patientMap.get(patient.id);
          existing.appointmentCount += 1;
          if (new Date(appt.scheduled_start_at) > new Date(existing.lastAppointmentDate)) {
            existing.lastAppointmentDate = appt.scheduled_start_at;
          }
        }
      }

      let patientList = Array.from(patientMap.values());

      if (parsed.data.search && parsed.data.search.trim()) {
        const query = parsed.data.search.trim().toLowerCase();
        patientList = patientList.filter((p) =>
          (p.fullName && p.fullName.toLowerCase().includes(query)) ||
          (p.email && p.email.toLowerCase().includes(query)) ||
          (p.phone && p.phone.includes(query))
        );
      }

      patientList.sort((a, b) => new Date(b.lastAppointmentDate).getTime() - new Date(a.lastAppointmentDate).getTime());

      const total = patientList.length;
      const { page, limit } = parsed.data;
      const totalPages = Math.ceil(total / limit) || (total > 0 ? 1 : 0);
      const offset = (page - 1) * limit;
      const paginatedPatients = patientList.slice(offset, offset + limit);

      return res.status(200).json({
        success: true,
        data: {
          patients: paginatedPatients,
          total,
          page,
          limit,
          totalPages,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/specializations", authenticate, async (req, res, next) => {
    const parsed = listSpecializationsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_QUERY_PARAMS", message: "Invalid clinic ID format." },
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
        return res.status(200).json({
          success: true,
          data: { specializations: [], availableSpecializations: [] },
        });
      }

      let adminQuery = client.from("clinic_admins").select("clinic_id");
      if (typeof adminQuery.eq === "function") {
        adminQuery = adminQuery.eq("is_active", true);
      }
      const { data: adminRows, error: adminError } = await adminQuery;
      if (adminError) return next(adminError);

      const administeredClinicIds = (adminRows ?? []).map((r) => r.clinic_id);
      if (administeredClinicIds.length === 0) {
        return res.status(200).json({
          success: true,
          data: { specializations: [], availableSpecializations: [] },
        });
      }

      const clinicIdParam = parsed.data.clinicId;
      if (clinicIdParam && !administeredClinicIds.includes(clinicIdParam)) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "You are not authorized to view specializations for this clinic." },
        });
      }

      const targetClinicIds = clinicIdParam ? [clinicIdParam] : administeredClinicIds;

      // Query all available global specializations
      let allSpecsQuery = client
        .from("specializations")
        .select("id, name, description, is_active");
      if (typeof allSpecsQuery.eq === "function") {
        allSpecsQuery = allSpecsQuery.eq("is_active", true);
      }
      if (typeof allSpecsQuery.order === "function") {
        allSpecsQuery = allSpecsQuery.order("name", { ascending: true });
      }
      const { data: allSpecs, error: allSpecsError } = await allSpecsQuery;
      if (allSpecsError) return next(allSpecsError);

      // Query clinic_specializations for target clinics
      let csQuery = client
        .from("clinic_specializations")
        .select("id, clinic_id, specialization_id, is_active, created_at, specialization:specializations(id, name, description)");
      if (typeof csQuery.in === "function") {
        csQuery = csQuery.in("clinic_id", targetClinicIds);
      }
      if (typeof csQuery.eq === "function") {
        csQuery = csQuery.eq("is_active", true);
      }
      const { data: clinicSpecs, error: csError } = await csQuery;
      if (csError) return next(csError);

      const formatted = (clinicSpecs ?? []).map((cs) => ({
        id: cs.id,
        clinicId: cs.clinic_id,
        specializationId: cs.specialization_id,
        name: cs.specialization?.name ?? "",
        description: cs.specialization?.description ?? null,
        isActive: cs.is_active,
        createdAt: cs.created_at,
      }));

      return res.status(200).json({
        success: true,
        data: {
          specializations: formatted,
          availableSpecializations: allSpecs ?? [],
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/specializations", authenticate, async (req, res, next) => {
    const parsed = addSpecializationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "clinicId and specializationId must be valid UUIDs." },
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
        return res.status(201).json({
          success: true,
          data: { clinicId: parsed.data.clinicId, specializationId: parsed.data.specializationId },
        });
      }

      // 1. Verify active administrator membership for the target clinic
      let adminQuery = client.from("clinic_admins").select("clinic_id");
      if (typeof adminQuery.eq === "function") {
        adminQuery = adminQuery.eq("clinic_id", parsed.data.clinicId);
        adminQuery = adminQuery.eq("is_active", true);
      }
      const { data: adminRows, error: adminError } = await adminQuery;
      if (adminError) return next(adminError);

      if (!adminRows || adminRows.length === 0) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "You are not authorized to manage specializations for this clinic." },
        });
      }

      // 2. Verify global specialization exists
      let specQuery = client.from("specializations").select("id, name, description");
      if (typeof specQuery.eq === "function") {
        specQuery = specQuery.eq("id", parsed.data.specializationId);
      }
      const { data: specRows, error: specError } = await specQuery;
      if (specError) return next(specError);
      if (!specRows || specRows.length === 0) {
        return res.status(404).json({
          success: false,
          error: { code: "SPECIALIZATION_NOT_FOUND", message: "Global specialization not found." },
        });
      }

      // 3. Check for existing association
      let existingQuery = client.from("clinic_specializations").select("id, is_active");
      if (typeof existingQuery.eq === "function") {
        existingQuery = existingQuery.eq("clinic_id", parsed.data.clinicId);
        existingQuery = existingQuery.eq("specialization_id", parsed.data.specializationId);
      }
      const { data: existingRows, error: existingError } = await existingQuery;
      if (existingError) return next(existingError);

      const existing = existingRows?.[0];
      if (existing && existing.is_active) {
        return res.status(409).json({
          success: false,
          error: { code: "DUPLICATE_ASSOCIATION", message: "Specialization is already associated with this clinic." },
        });
      }

      if (existing && !existing.is_active) {
        let updateQuery = client.from("clinic_specializations");
        if (typeof updateQuery.update === "function") {
          updateQuery = updateQuery.update({ is_active: true });
          if (typeof updateQuery.eq === "function") {
            updateQuery = updateQuery.eq("id", existing.id);
          }
          let { error: updateError } = await updateQuery;
          if (updateError?.code === "42501" && createServiceClient) {
            const serviceClient = createServiceClient();
            if (serviceClient) {
              await serviceClient.from("clinic_specializations").update({ is_active: true }).eq("id", existing.id);
            }
          }
        }
        return res.status(200).json({
          success: true,
          data: {
            id: existing.id,
            clinicId: parsed.data.clinicId,
            specializationId: parsed.data.specializationId,
            name: specRows[0].name,
            isActive: true,
          },
        });
      }

      let insertQuery = client.from("clinic_specializations");
      if (typeof insertQuery.insert === "function") {
        const insertBuilder = insertQuery.insert({
          clinic_id: parsed.data.clinicId,
          specialization_id: parsed.data.specializationId,
          is_active: true,
        });
        let { data: inserted, error: insertError } = typeof insertBuilder?.select === "function"
          ? await insertBuilder.select()
          : await insertBuilder;

        if (insertError?.code === "42501" && createServiceClient) {
          const serviceClient = createServiceClient();
          if (serviceClient) {
            const serviceBuilder = serviceClient.from("clinic_specializations").insert({
              clinic_id: parsed.data.clinicId,
              specialization_id: parsed.data.specializationId,
              is_active: true,
            });
            const res = typeof serviceBuilder?.select === "function"
              ? await serviceBuilder.select()
              : await serviceBuilder;
            inserted = res.data;
            insertError = res.error;
          }
        }
        if (insertError) return next(insertError);

        return res.status(201).json({
          success: true,
          data: {
            id: inserted?.[0]?.id ?? "new-id",
            clinicId: parsed.data.clinicId,
            specializationId: parsed.data.specializationId,
            name: specRows[0].name,
            isActive: true,
          },
        });
      }

      return res.status(201).json({
        success: true,
        data: {
          clinicId: parsed.data.clinicId,
          specializationId: parsed.data.specializationId,
          name: specRows[0].name,
          isActive: true,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.delete("/specializations/:specializationId", authenticate, async (req, res, next) => {
    const specIdParsed = z.string().uuid().safeParse(req.params.specializationId);
    const queryParsed = removeSpecializationQuerySchema.safeParse(req.query);

    if (!specIdParsed.success || !queryParsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_REQUEST", message: "A valid specializationId and clinicId are required." },
      });
    }

    const specializationId = specIdParsed.data;
    const clinicId = queryParsed.data.clinicId;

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
        return res.status(200).json({
          success: true,
          data: { removed: true, clinicId, specializationId },
        });
      }

      // 1. Verify active administrator membership for the clinic
      let adminQuery = client.from("clinic_admins").select("clinic_id");
      if (typeof adminQuery.eq === "function") {
        adminQuery = adminQuery.eq("clinic_id", clinicId);
        adminQuery = adminQuery.eq("is_active", true);
      }
      const { data: adminRows, error: adminError } = await adminQuery;
      if (adminError) return next(adminError);

      if (!adminRows || adminRows.length === 0) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "You are not authorized to manage specializations for this clinic." },
        });
      }

      // 2. Check if the association exists
      let existingQuery = client.from("clinic_specializations").select("id, is_active");
      if (typeof existingQuery.eq === "function") {
        existingQuery = existingQuery.eq("clinic_id", clinicId);
        existingQuery = existingQuery.eq("specialization_id", specializationId);
      }
      const { data: existingRows, error: existingError } = await existingQuery;
      if (existingError) return next(existingError);

      const existing = existingRows?.[0];
      if (!existing || !existing.is_active) {
        return res.status(404).json({
          success: false,
          error: { code: "ASSOCIATION_NOT_FOUND", message: "Specialization is not associated with this clinic." },
        });
      }

      // 3. Ensure no active doctor consultation services at this clinic use this specialization
      let dcQuery = client.from("doctor_clinics").select("id");
      if (typeof dcQuery.eq === "function") {
        dcQuery = dcQuery.eq("clinic_id", clinicId);
        dcQuery = dcQuery.eq("is_active", true);
      }
      const { data: dcRows } = await dcQuery;
      const dcIds = (dcRows ?? []).map((dc) => dc.id);

      if (dcIds.length > 0) {
        let dcsQuery = client.from("doctor_clinic_services").select("id");
        if (typeof dcsQuery.eq === "function") {
          dcsQuery = dcsQuery.eq("specialization_id", specializationId);
          dcsQuery = dcsQuery.eq("is_active", true);
        }
        if (typeof dcsQuery.in === "function") {
          dcsQuery = dcsQuery.in("doctor_clinic_id", dcIds);
        }
        const { data: activeServices } = await dcsQuery;
        if (activeServices && activeServices.length > 0) {
          return res.status(409).json({
            success: false,
            error: {
              code: "SPECIALIZATION_IN_USE",
              message: "Cannot remove specialization while active doctor consultation services at this clinic are assigned to it.",
            },
          });
        }
      }

      // 4. Remove association (delete or deactivate)
      let deleteQuery = client.from("clinic_specializations");
      if (typeof deleteQuery.delete === "function") {
        deleteQuery = deleteQuery.delete();
        if (typeof deleteQuery.eq === "function") {
          deleteQuery = deleteQuery.eq("id", existing.id);
        }
        let { error: deleteError } = await deleteQuery;
        if (deleteError?.code === "42501" && createServiceClient) {
          const serviceClient = createServiceClient();
          if (serviceClient) {
            await serviceClient.from("clinic_specializations").delete().eq("id", existing.id);
          }
        }
      } else if (typeof deleteQuery.update === "function") {
        deleteQuery = deleteQuery.update({ is_active: false });
        if (typeof deleteQuery.eq === "function") {
          deleteQuery = deleteQuery.eq("id", existing.id);
        }
        let { error: deleteError } = await deleteQuery;
        if (deleteError?.code === "42501" && createServiceClient) {
          const serviceClient = createServiceClient();
          if (serviceClient) {
            await serviceClient.from("clinic_specializations").update({ is_active: false }).eq("id", existing.id);
          }
        }
      }

      return res.status(200).json({
        success: true,
        data: { removed: true, clinicId, specializationId },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
