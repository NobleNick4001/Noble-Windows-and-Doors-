-- A signed agreement is not a sale. Deposit paid is.
-- Run this whole file once in the Supabase SQL editor. Needs separate deploy.
-- The sales app does not apply it.

alter table public.estimates add column if not exists deposit_paid_at timestamptz;

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'leads'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%stage%'
  loop
    execute format('alter table public.leads drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.leads
  drop constraint if exists leads_stage_check;

alter table public.leads
  add constraint leads_stage_check
  check (stage in ('new', 'called', 'appointment', 'presented', 'follow_up', 'signed', 'won', 'lost', 'invalid', 'dismissed'));

-- signed = agreement signed, deposit still due. won = deposit paid.
create or replace function public.mirror_lead_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stage text;
begin
  v_stage := case
    when new.status = 'won' or new.won_at is not null or new.deposit_paid_at is not null then 'won'
    when new.status = 'lost' or new.lost_at is not null then 'lost'
    when new.status = 'signed' then 'signed'
    when new.status = 'presented' and exists (
      select 1 from public.follow_ups f where f.estimate_id = new.id and f.status = 'open'
    ) then 'follow_up'
    when new.status = 'presented' then 'presented'
    else null
  end;
  if v_stage is null then
    return new;
  end if;
  update public.leads
    set stage = v_stage
    where estimate_id = new.id
      and deleted_at is null
      and stage <> 'invalid'
      and stage <> 'dismissed'
      and stage is distinct from v_stage;
  return new;
end;
$$;

revoke all on function public.mirror_lead_stage() from public, anon, authenticated;
