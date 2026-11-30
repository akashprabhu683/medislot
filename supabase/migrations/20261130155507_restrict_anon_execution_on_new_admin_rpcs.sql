-- Restrict anonymous execution on the new clinic-admin RPCs.
-- This migration follows the analytics migration and may precede notifications
-- in a fresh replay, so guard the notifications function until it exists.

revoke execute on function public.get_clinic_admin_analytics(date, date, uuid) from anon;

do $$
begin
  if to_regprocedure('public.mark_all_notifications_read()') is not null then
    execute 'revoke execute on function public.mark_all_notifications_read() from anon';
  end if;
end;
$$;
