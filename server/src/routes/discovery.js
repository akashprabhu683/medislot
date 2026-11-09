import { Router } from "express";
import { z } from "zod";

const querySchema = z.object({
  specialty: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{M}0-9 '&-]+$/u).optional(),
  city: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{M}0-9 '&-]+$/u).optional(),
});

export function createDiscoveryRouter({ createRpcClient }) {
  const router = Router();

  router.get("/", async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_QUERY", message: "Specialty and city filters must be valid text values." },
      });
    }

    const client = createRpcClient?.(null);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      let clinicQuery = client
        .from("public_clinics")
        .select("id,name,description,address_line1,address_line2,locality,city,state,postal_code,country_code,contact_phone,contact_email,timezone")
        .order("name")
        .limit(100);

      if (parsed.data.city) {
        clinicQuery = clinicQuery.ilike("city", `%${parsed.data.city}%`);
      }

      const specialtyQuery = client
        .from("public_specializations")
        .select("id,name,description")
        .order("name")
        .limit(100);

      const [{ data: clinics, error: clinicError }, { data: specializations, error: specialtyError }] =
        await Promise.all([clinicQuery, specialtyQuery]);

      if (clinicError) return next(clinicError);
      if (specialtyError) return next(specialtyError);

      const clinicIds = (clinics ?? []).map((clinic) => clinic.id);
      const allSpecializations = specializations ?? [];
      const specializationMap = new Map(allSpecializations.map((s) => [s.id, s]));

      if (clinicIds.length === 0 || allSpecializations.length === 0) {
        return res.status(200).json({
          success: true,
          data: { clinics: [], specializations: allSpecializations },
        });
      }

      let matchedSpecializationIds = null;
      if (parsed.data.specialty) {
        const needle = parsed.data.specialty.toLowerCase();
        matchedSpecializationIds = new Set(
          allSpecializations
            .filter((s) => s.name.toLowerCase().includes(needle))
            .map((s) => s.id)
        );
        if (matchedSpecializationIds.size === 0) {
          return res.status(200).json({
            success: true,
            data: { clinics: [], specializations: allSpecializations },
          });
        }
      }

      let serviceQuery = client
        .from("public_doctor_services")
        .select("id,doctor_clinic_id,doctor_id,clinic_id,specialization_id,display_name,description,consultation_fee,duration_minutes,slot_interval_minutes,buffer_before_minutes,buffer_after_minutes")
        .in("clinic_id", clinicIds)
        .limit(500);

      if (matchedSpecializationIds) {
        serviceQuery = serviceQuery.in("specialization_id", Array.from(matchedSpecializationIds));
      }

      const [doctorResult, serviceResult, clinicSpecialtyResult] = await Promise.all([
        client
          .from("public_doctor_clinics")
          .select("doctor_clinic_id,doctor_id,clinic_id,full_name,professional_title,bio")
          .in("clinic_id", clinicIds)
          .limit(500),
        serviceQuery,
        client
          .from("public_clinic_specializations")
          .select("clinic_id,specialization_id")
          .in("clinic_id", clinicIds)
          .limit(500),
      ]);

      if (doctorResult.error) return next(doctorResult.error);
      if (serviceResult.error) return next(serviceResult.error);

      const clinicSpecializationsRows = clinicSpecialtyResult?.data ?? [];
      const clinicSpecializationsMap = new Map();
      for (const row of clinicSpecializationsRows) {
        const list = clinicSpecializationsMap.get(row.clinic_id) ?? [];
        const spec = specializationMap.get(row.specialization_id);
        if (spec) list.push(spec);
        clinicSpecializationsMap.set(row.clinic_id, list);
      }

      const servicesByAffiliation = new Map();
      const doctorServiceSpecialtiesByClinic = new Map();
      for (const service of serviceResult.data ?? []) {
        const list = servicesByAffiliation.get(service.doctor_clinic_id) ?? [];
        list.push(service);
        servicesByAffiliation.set(service.doctor_clinic_id, list);

        const clinicSpecs = doctorServiceSpecialtiesByClinic.get(service.clinic_id) ?? new Set();
        clinicSpecs.add(service.specialization_id);
        doctorServiceSpecialtiesByClinic.set(service.clinic_id, clinicSpecs);
      }

      const doctorsByClinic = new Map();
      for (const doctor of doctorResult.data ?? []) {
        const services = servicesByAffiliation.get(doctor.doctor_clinic_id) ?? [];
        if (services.length === 0) continue;
        const list = doctorsByClinic.get(doctor.clinic_id) ?? [];
        list.push({ ...doctor, services });
        doctorsByClinic.set(doctor.clinic_id, list);
      }

      let filteredClinics = clinics ?? [];
      if (matchedSpecializationIds) {
        filteredClinics = filteredClinics.filter((clinic) => {
          const clinicSpecs = clinicSpecializationsMap.get(clinic.id) ?? [];
          const hasClinicSpec = clinicSpecs.some((s) => matchedSpecializationIds.has(s.id));
          const doctorSpecs = doctorServiceSpecialtiesByClinic.get(clinic.id);
          const hasDoctorSpec = doctorSpecs && Array.from(matchedSpecializationIds).some((id) => doctorSpecs.has(id));
          return hasClinicSpec || hasDoctorSpec;
        });
      }

      return res.status(200).json({
        success: true,
        data: {
          clinics: filteredClinics.map((clinic) => ({
            ...clinic,
            specializations: clinicSpecializationsMap.get(clinic.id) ?? [],
            doctors: doctorsByClinic.get(clinic.id) ?? [],
          })),
          specializations: allSpecializations,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
