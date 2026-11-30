-- Persistent In-App Notifications for Patients, Doctors, and Clinic Admins
-- Migration: 20261130155318_persistent_notifications.sql

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('patient', 'doctor', 'clinic_admin')),
  type text not null,
  title text not null,
  message text not null,
  appointment_id uuid references public.appointments(id) on delete set null,
  booking_reference text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_profile_read_created_idx
  on public.notifications (profile_id, is_read, created_at desc);

create index notifications_appointment_idx
  on public.notifications (appointment_id)
  where appointment_id is not null;

alter table public.notifications enable row level security;

create policy "Users can read their own notifications"
  on public.notifications
  for select
  to authenticated
  using (profile_id = auth.uid());

create policy "Users can update their own notifications"
  on public.notifications
  for update
  to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

grant select on table public.notifications to authenticated;
grant update (is_read, read_at) on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications
  set is_read = true, read_at = now()
  where profile_id = auth.uid() and is_read = false;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_all_notifications_read() from public;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- Remove the inherited anonymous EXECUTE grant on this RPC.
revoke execute on function public.mark_all_notifications_read() from anon;
