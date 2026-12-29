-- Mark a presented estimate won with the amount paid and how the client paid.
-- Run this whole file once in the Supabase SQL editor. Needs separate approval.
-- The sales app does not apply it. Do not run from a GitHub Pages deploy.

alter table public.estimates add column if not exists amount_paid numeric;
alter table public.estimates add column if not exists payment_method text;
alter table public.estimates add column if not exists payment_note text;
alter table public.estimates add column if not exists won_by uuid references public.profiles(id);
alter table public.estimates add column if not exists won_on date;

comment on column public.estimates.amount_paid is
  'Dollars the client paid when the estimate was marked won. Null means not recorded.';
comment on column public.estimates.payment_method is
  'How the client paid: Credit card, Check, Cash, ACH / bank transfer, Financing, or Other.';
comment on column public.estimates.payment_note is
  'Optional note stored when the estimate was marked won.';
comment on column public.estimates.won_by is
  'Profile that marked the estimate won.';
comment on column public.estimates.won_on is
  'Phoenix calendar date the estimate was marked won. Not a UTC date slice.';

-- A signed agreement can move to won when the deposit is recorded.
-- Other signed-estimate edits stay locked for a sales rep.
create or replace function public.lock_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.owner_id is distinct from old.owner_id and not public.is_admin() then
    raise exception 'only admin can reassign';
  end if;
  if old.status = 'signed' and not public.is_admin()
     and new.status is distinct from 'signed'
     and new.status is distinct from 'won' then
    raise exception 'signed estimate locked';
  end if;
  if new.owner_id is distinct from old.owner_id then
    update public.contracts
      set owner_id = new.owner_id
      where estimate_id = new.id and deleted_at is null;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

-- Closing the estimate as won or lost stops any open follow-up even if HubSpot is down.
create or replace function public.close_follow_ups_on_outcome()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('won', 'lost') and old.status is distinct from new.status then
    update public.follow_ups
      set status = 'canceled',
          completed_at = coalesce(completed_at, now())
      where estimate_id = new.id
        and status = 'open';
  end if;
  return new;
end;
$$;

drop trigger if exists estimates_close_follow_ups on public.estimates;
create trigger estimates_close_follow_ups
  after update on public.estimates
  for each row execute function public.close_follow_ups_on_outcome();

revoke all on function public.close_follow_ups_on_outcome() from public, anon, authenticated;
