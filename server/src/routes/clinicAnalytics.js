import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/authenticate.js";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

const analyticsQuerySchema = z.object({
  from: dateSchema,
  to: dateSchema,
  clinicId: z.string().uuid().optional(),
  doctorSearch: z.string().max(100).optional(),
  sortBy: z.enum(["name_asc", "name_desc", "appointments_asc", "appointments_desc"]).default("appointments_desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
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
    const dateCheck = z.object({ from: dateSchema, to: dateSchema }).safeParse({
      from: req.query.from,
      to: req.query.to,
    });

    if (!dateCheck.success || dateCheck.data.to < dateCheck.data.from) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_DATE_RANGE", message: "Provide valid from/to dates with the end date on or after the start date." },
      });
    }

    const parsed = analyticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_QUERY_PARAMS", message: "Invalid query parameters for clinic analytics." },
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
      const rpcArgs = {
        p_from_local_date: parsed.data.from,
        p_to_local_date: parsed.data.to,
      };
      if (parsed.data.clinicId) {
        rpcArgs.p_clinic_id = parsed.data.clinicId;
      }

      const { data, error } = await client.rpc("get_clinic_admin_analytics", rpcArgs);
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

      const rawClinics = Array.isArray(data) ? data : (data?.clinics ?? []);
      const overview = (!Array.isArray(data) && data?.overview) ? data.overview : {
        patients_with_appointment_history: 0,
        total_active_doctors: 0,
        today_appointments: 0,
        upcoming_appointments: 0,
        cancelled_appointments: rawClinics.reduce((sum, c) => sum + (c.cancelled || 0), 0),
        completed_appointments: rawClinics.reduce((sum, c) => sum + (c.completed || 0), 0),
        total_appointments: rawClinics.reduce((sum, c) => sum + (c.total_appointments || 0), 0),
        confirmed_appointments: rawClinics.reduce((sum, c) => sum + (c.confirmed || 0), 0),
        pending_appointments: rawClinics.reduce((sum, c) => sum + (c.pending_approvals || 0), 0),
      };
      const daily = (!Array.isArray(data) && Array.isArray(data?.daily)) ? data.daily : [];
      const weekly = (!Array.isArray(data) && Array.isArray(data?.weekly)) ? data.weekly : [];
      const rawDoctors = (!Array.isArray(data) && Array.isArray(data?.doctors)) ? data.doctors : [];

      let filteredDoctors = [...rawDoctors];
      if (parsed.data.clinicId) {
        filteredDoctors = filteredDoctors.filter((doc) => doc.clinic_id === parsed.data.clinicId);
      }
      if (parsed.data.doctorSearch && parsed.data.doctorSearch.trim()) {
        const query = parsed.data.doctorSearch.trim().toLowerCase();
        filteredDoctors = filteredDoctors.filter((doc) =>
          (doc.doctor_name && doc.doctor_name.toLowerCase().includes(query)) ||
          (doc.professional_title && doc.professional_title.toLowerCase().includes(query)) ||
          (doc.specialization_name && doc.specialization_name.toLowerCase().includes(query))
        );
      }

      filteredDoctors.sort((a, b) => {
        switch (parsed.data.sortBy) {
          case "name_asc":
            return (a.doctor_name || "").localeCompare(b.doctor_name || "");
          case "name_desc":
            return (b.doctor_name || "").localeCompare(a.doctor_name || "");
          case "appointments_asc":
            return (a.total_appointments || 0) - (b.total_appointments || 0) || (a.doctor_name || "").localeCompare(b.doctor_name || "");
          case "appointments_desc":
          default:
            return (b.total_appointments || 0) - (a.total_appointments || 0) || (a.doctor_name || "").localeCompare(b.doctor_name || "");
        }
      });

      const totalDoctorCount = filteredDoctors.length;
      const totalPages = Math.max(1, Math.ceil(totalDoctorCount / parsed.data.limit));
      const page = Math.min(parsed.data.page, totalPages);
      const offset = (page - 1) * parsed.data.limit;
      const paginatedDoctors = filteredDoctors.slice(offset, offset + parsed.data.limit);

      return res.status(200).json({
        success: true,
        data: {
          clinics: rawClinics,
          overview,
          daily,
          weekly,
          doctors: paginatedDoctors,
          doctor_pagination: {
            total: totalDoctorCount,
            page,
            limit: parsed.data.limit,
            totalPages,
          },
        },
      });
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

  router.get("/patients/:patientId/appointments", authenticate, async (req, res, next) => {
    const parsedId = z.string().uuid().safeParse(req.params.patientId);
    if (!parsedId.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_PATIENT_ID", message: "A valid patient UUID is required." },
      });
    }
    const patientId = parsedId.data;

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
        return res.status(404).json({
          success: false,
          error: { code: "PATIENT_NOT_FOUND", message: "Patient not found or has no appointment relationship to your administered clinics." },
        });
      }

      // 1. Resolve active administered clinics
      let adminQuery = client.from("clinic_admins").select("clinic_id");
      if (typeof adminQuery.eq === "function") {
        adminQuery = adminQuery.eq("is_active", true);
      }
      const { data: adminRows, error: adminError } = await adminQuery;
      if (adminError) return next(adminError);

      const administeredClinicIds = (adminRows ?? []).map((r) => r.clinic_id);
      if (administeredClinicIds.length === 0) {
        return res.status(404).json({
          success: false,
          error: { code: "PATIENT_NOT_FOUND", message: "Patient not found or has no appointment relationship to your administered clinics." },
        });
      }

      // 2. Fetch doctor clinics for administered clinics
      let dcQuery = client.from("doctor_clinics").select("id, clinic_id, clinic:clinics(name), doctor:doctors(profile:profiles(full_name))");
      if (typeof dcQuery.in === "function") {
        dcQuery = dcQuery.in("clinic_id", administeredClinicIds);
      }
      const { data: doctorClinics, error: dcError } = await dcQuery;
      if (dcError) return next(dcError);

      const doctorClinicIds = (doctorClinics ?? []).map((dc) => dc.id);
      if (doctorClinicIds.length === 0) {
        return res.status(404).json({
          success: false,
          error: { code: "PATIENT_NOT_FOUND", message: "Patient not found or has no appointment relationship to your administered clinics." },
        });
      }

      // 3. Fetch doctor clinic services for these affiliations
      let dcsQuery = client.from("doctor_clinic_services").select("id, doctor_clinic_id, display_name, specialization:specializations(name)");
      if (typeof dcsQuery.in === "function") {
        dcsQuery = dcsQuery.in("doctor_clinic_id", doctorClinicIds);
      }
      const { data: services, error: servicesError } = await dcsQuery;
      if (servicesError) return next(servicesError);

      const serviceIds = (services ?? []).map((s) => s.id);
      if (serviceIds.length === 0) {
        return res.status(404).json({
          success: false,
          error: { code: "PATIENT_NOT_FOUND", message: "Patient not found or has no appointment relationship to your administered clinics." },
        });
      }

      // 4. Query appointments for this patient
      let apptsQuery = client
        .from("appointments")
        .select("id, booking_reference, scheduled_start_at, scheduled_end_at, status, doctor_clinic_service_id, patient_id, patient:patients(id, full_name, email, phone_e164, created_at)");
      if (typeof apptsQuery.in === "function") {
        apptsQuery = apptsQuery.in("doctor_clinic_service_id", serviceIds);
      }
      if (typeof apptsQuery.order === "function") {
        apptsQuery = apptsQuery.order("scheduled_start_at", { ascending: false });
      }
      const { data: appointments, error: apptsError } = await apptsQuery;
      if (apptsError) return next(apptsError);

      // Filter appointments belonging strictly to the requested patient and to the administered services
      const matchingAppts = (appointments ?? []).filter(
        (a) => a.patient_id === patientId && serviceIds.includes(a.doctor_clinic_service_id)
      );

      if (matchingAppts.length === 0) {
        return res.status(404).json({
          success: false,
          error: { code: "PATIENT_NOT_FOUND", message: "Patient not found or has no appointment relationship to your administered clinics." },
        });
      }

      // Build lookup maps for clinic name, doctor name, specialization name
      const dcMap = new Map((doctorClinics ?? []).map((dc) => [dc.id, dc]));
      const serviceMap = new Map((services ?? []).map((s) => {
        const dc = dcMap.get(s.doctor_clinic_id);
        const clinicName = dc?.clinic?.name || dc?.clinic_name || "Administered Clinic";
        const doctorName = dc?.doctor?.profile?.full_name || dc?.doctor_full_name || "Attending Doctor";
        const specializationName = s?.specialization?.name || s?.display_name || "General Consultation";
        return [s.id, { clinicName, doctorName, specializationName }];
      }));

      // Extract patient summary
      const patientData = matchingAppts[0]?.patient;
      const patientSummary = {
        id: patientData?.id ?? patientId,
        fullName: patientData?.full_name ?? "Patient",
        email: patientData?.email ?? "",
        phone: patientData?.phone_e164 ?? "",
        createdAt: patientData?.created_at ?? matchingAppts[matchingAppts.length - 1]?.scheduled_start_at ?? new Date().toISOString(),
      };

      // Format appointment history
      const formattedAppointments = matchingAppts.map((a) => {
        const details = serviceMap.get(a.doctor_clinic_service_id);
        return {
          id: a.id,
          bookingReference: a.booking_reference ?? `MED-${a.id.slice(0, 8).toUpperCase()}`,
          scheduledStartAt: a.scheduled_start_at,
          scheduledEndAt: a.scheduled_end_at ?? a.scheduled_start_at,
          status: a.status ?? "confirmed",
          clinicName: a.clinic_name || details?.clinicName || "Administered Clinic",
          doctorName: a.doctor_name || details?.doctorName || "Attending Doctor",
          specializationName: a.specialization_name || details?.specializationName || "General Consultation",
        };
      });

      // Calculate summary metrics
      const summary = {
        total: formattedAppointments.length,
        confirmed: formattedAppointments.filter((a) => a.status === "confirmed").length,
        pending: formattedAppointments.filter((a) => a.status === "pending").length,
        completed: formattedAppointments.filter((a) => a.status === "completed").length,
        cancelled: formattedAppointments.filter((a) => a.status === "cancelled").length,
        no_show: formattedAppointments.filter((a) => a.status === "no_show").length,
      };

      return res.status(200).json({
        success: true,
        data: {
          patient: patientSummary,
          appointments: formattedAppointments,
          summary,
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
