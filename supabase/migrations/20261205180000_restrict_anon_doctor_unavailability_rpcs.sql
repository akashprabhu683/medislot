-- Doctor unavailable-date mutations require an authenticated caller.
-- Their function bodies also validate ownership, but anonymous execution is
-- unnecessary and should be removed as a separate privilege boundary.
begin;

revoke execute on function public.add_doctor_unavailable_date(uuid, date, text)
  from public, anon;
revoke execute on function public.remove_doctor_unavailable_date(uuid, date)
  from public, anon;

-- Notification rows are private user data; the API reads them only through
-- authenticated, caller-scoped access and RLS.
revoke select on table public.notifications from anon;

grant execute on function public.add_doctor_unavailable_date(uuid, date, text)
  to authenticated;
grant execute on function public.remove_doctor_unavailable_date(uuid, date)
  to authenticated;

commit;
