
-- MEDISLOT hosted API privilege hardening (2026-11-15)
-- Keep the intentionally public availability lookup; remove anonymous access
-- to administrative analytics and schedule/policy mutation or private schedule RPCs.
REVOKE EXECUTE ON FUNCTION public.get_clinic_admin_analytics(date, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_my_schedule_targets() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.replace_clinic_operating_sessions(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.replace_doctor_schedules(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.update_clinic_booking_policy(uuid, text, integer) FROM PUBLIC, anon;

-- Event-trigger functions are not client RPCs; remove API-role execution.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;

-- Explicitly retain anonymous and authenticated access to public slot lookup.
GRANT EXECUTE ON FUNCTION public.get_service_availability(uuid, date) TO anon, authenticated;

;
