-- Per-rep starting price and discount floor.
-- Run this whole file once in the Supabase SQL editor. Running it again is safe.
-- Do not apply it from the sales app. This preview does not deploy it.
--
-- Starting margin is the price that rep sees (today's retail is 0.45, which is cost / 0.55).
-- Floor margin is the lowest a discount can reach. It cannot be under 40%.
-- Existing reps are seeded at 45% start and 40% floor, so list prices stay the same.
-- Only an admin can insert, update, or delete. A rep can read only their own row.

create table if not exists public.rep_margin_profiles (
  email text primary key,
  full_name text not null default '',
  start_margin numeric(6,4) not null default 0.4500,
  floor_margin numeric(6,4) not null default 0.4000,
  updated_at timestamptz not null default now(),
  constraint rep_margin_start_range check (start_margin > 0 and start_margin < 1),
  constraint rep_margin_floor_range check (floor_margin >= 0.40 and floor_margin < 1),
  constraint rep_margin_start_ge_floor check (start_margin >= floor_margin)
);

create or replace function public.rep_margin_profiles_touch()
returns trigger
language plpgsql
as $$
begin
  new.email := lower(trim(coalesce(new.email, '')));
  new.full_name := trim(coalesce(new.full_name, ''));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists rep_margin_profiles_touch on public.rep_margin_profiles;
create trigger rep_margin_profiles_touch
  before insert or update on public.rep_margin_profiles
  for each row execute function public.rep_margin_profiles_touch();

insert into public.rep_margin_profiles (email, full_name, start_margin, floor_margin)
values
  ('mgr@noblewandd.com', 'Nicholas Sommer', 0.4500, 0.4000),
  ('eric@noblewandd.com', 'Eric Havins', 0.4500, 0.4000),
  ('mgr@noblegcllc.com', 'George Piekarski', 0.4500, 0.4000),
  ('dan@noblewandd.com', 'Daniel Smalley', 0.4500, 0.4000)
on conflict (email) do nothing;

alter table public.rep_margin_profiles enable row level security;

revoke all on public.rep_margin_profiles from public, anon;
grant select, insert, update, delete on public.rep_margin_profiles to authenticated;

drop policy if exists rep_margin_select on public.rep_margin_profiles;
create policy rep_margin_select on public.rep_margin_profiles
  for select
  to authenticated
  using (
    public.is_admin()
    or lower(email) = (
      select lower(p.email)
      from public.profiles p
      where p.id = (select auth.uid())
    )
  );

drop policy if exists rep_margin_admin_insert on public.rep_margin_profiles;
create policy rep_margin_admin_insert on public.rep_margin_profiles
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists rep_margin_admin_update on public.rep_margin_profiles;
create policy rep_margin_admin_update on public.rep_margin_profiles
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists rep_margin_admin_delete on public.rep_margin_profiles;
create policy rep_margin_admin_delete on public.rep_margin_profiles
  for delete
  to authenticated
  using (public.is_admin());
