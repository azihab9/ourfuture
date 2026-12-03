-- OurFuture: shared gold asset for Wedding Fund
create table if not exists public.gold_assets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null unique references public.households(id) on delete cascade,
  grams numeric(14,4) not null default 6.0863 check (grams >= 0),
  buyback_price_per_gram numeric(14,2) not null default 0 check (buyback_price_per_gram >= 0),
  price_updated_at timestamptz,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.gold_assets enable row level security;

drop policy if exists "Household members can read gold assets" on public.gold_assets;
create policy "Household members can read gold assets"
on public.gold_assets for select to authenticated
using (
  exists (
    select 1 from public.household_members hm
    where hm.household_id = gold_assets.household_id
      and hm.user_id = auth.uid()
  )
);

drop policy if exists "Household members can insert gold assets" on public.gold_assets;
create policy "Household members can insert gold assets"
on public.gold_assets for insert to authenticated
with check (
  exists (
    select 1 from public.household_members hm
    where hm.household_id = gold_assets.household_id
      and hm.user_id = auth.uid()
  )
);

drop policy if exists "Household members can update gold assets" on public.gold_assets;
create policy "Household members can update gold assets"
on public.gold_assets for update to authenticated
using (
  exists (
    select 1 from public.household_members hm
    where hm.household_id = gold_assets.household_id
      and hm.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.household_members hm
    where hm.household_id = gold_assets.household_id
      and hm.user_id = auth.uid()
  )
);

grant select, insert, update on public.gold_assets to authenticated;
