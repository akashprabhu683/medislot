
-- Harden predicate evaluation for all public discovery views.
ALTER VIEW public.public_clinics SET (security_barrier = true);
ALTER VIEW public.public_specializations SET (security_barrier = true);
ALTER VIEW public.public_clinic_specializations SET (security_barrier = true);
ALTER VIEW public.public_doctor_clinics SET (security_barrier = true);
ALTER VIEW public.public_doctor_services SET (security_barrier = true);
;
