-- OurFuture: liabilities for Net Worth
create table if not exists public.financial_liabilities (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  amount numeric(16,2) not null check (amount > 0),
  visibility text not null default 'shared' check (visibility in ('shared','private')),
  owner_user_id uuid references auth.users(id),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_liabilities_private_owner check (
    (visibility='shared' and owner_user_id is null) or
    (visibility='private' and owner_user_id is not null)
  )
);
alter table public.financial_liabilities enable row level security;
drop policy if exists "Members read shared and own liabilities" on public.financial_liabilities;
create policy "Members read shared and own liabilities"
on public.financial_liabilities for select to authenticated
using (
  exists (
    select 1 from public.household_members hm
    where hm.household_id=financial_liabilities.household_id and hm.user_id=auth.uid()
  )
  and (visibility='shared' or owner_user_id=auth.uid())
);
drop policy if exists "Members insert own liabilities" on public.financial_liabilities;
create policy "Members insert own liabilities"
on public.financial_liabilities for insert to authenticated
with check (
  created_by=auth.uid()
  and exists (
    select 1 from public.household_members hm
    where hm.household_id=financial_liabilities.household_id and hm.user_id=auth.uid()
  )
  and ((visibility='shared' and owner_user_id is null) or (visibility='private' and owner_user_id=auth.uid()))
);
drop policy if exists "Creators update own liabilities" on public.financial_liabilities;
create policy "Creators update own liabilities"
on public.financial_liabilities for update to authenticated
using (created_by=auth.uid())
with check (created_by=auth.uid());
drop policy if exists "Creators delete own liabilities" on public.financial_liabilities;
create policy "Creators delete own liabilities"
on public.financial_liabilities for delete to authenticated
using (created_by=auth.uid());
grant select, insert, update, delete on public.financial_liabilities to authenticated;
