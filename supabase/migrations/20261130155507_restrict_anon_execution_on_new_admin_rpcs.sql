-- Restrict anonymous execution on the new clinic-admin RPCs.
-- The functions validate auth.uid() and are intended for authenticated callers only.

revoke execute on function public.get_clinic_admin_analytics(date, date, uuid) from anon;
revoke execute on function public.mark_all_notifications_read() from anon;
