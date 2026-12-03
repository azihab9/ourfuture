-- OurFuture: home installment accounts and principal payment history
create table if not exists public.home_installment_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  lender text,
  original_amount numeric(16,2) not null check (original_amount > 0),
  remaining_balance numeric(16,2) not null check (remaining_balance >= 0 and remaining_balance <= original_amount),
  monthly_payment numeric(16,2) not null default 0 check (monthly_payment >= 0),
  due_day integer check (due_day between 1 and 31),
  visibility text not null default 'shared' check (visibility in ('shared','private')),
  owner_user_id uuid references auth.users(id),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint home_installment_private_owner check (
    (visibility='shared' and owner_user_id is null) or
    (visibility='private' and owner_user_id is not null)
  )
);
create table if not exists public.home_installment_payments (
  id uuid primary key default gen_random_uuid(),
  installment_id uuid not null references public.home_installment_accounts(id) on delete cascade,
  amount numeric(16,2) not null check (amount > 0),
  payment_date date not null default current_date,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.home_installment_accounts enable row level security;
alter table public.home_installment_payments enable row level security;

drop policy if exists "Members read shared and own home installments" on public.home_installment_accounts;
create policy "Members read shared and own home installments"
on public.home_installment_accounts for select to authenticated
using (
  exists (select 1 from public.household_members hm where hm.household_id=home_installment_accounts.household_id and hm.user_id=auth.uid())
  and (visibility='shared' or owner_user_id=auth.uid())
);
drop policy if exists "Members insert home installments" on public.home_installment_accounts;
create policy "Members insert home installments"
on public.home_installment_accounts for insert to authenticated
with check (
  created_by=auth.uid()
  and exists (select 1 from public.household_members hm where hm.household_id=home_installment_accounts.household_id and hm.user_id=auth.uid())
  and ((visibility='shared' and owner_user_id is null) or (visibility='private' and owner_user_id=auth.uid()))
);
drop policy if exists "Members update visible home installments" on public.home_installment_accounts;
create policy "Members update visible home installments"
on public.home_installment_accounts for update to authenticated
using (
  exists (select 1 from public.household_members hm where hm.household_id=home_installment_accounts.household_id and hm.user_id=auth.uid())
  and (visibility='shared' or owner_user_id=auth.uid())
)
with check (
  exists (select 1 from public.household_members hm where hm.household_id=home_installment_accounts.household_id and hm.user_id=auth.uid())
  and (visibility='shared' or owner_user_id=auth.uid())
);
drop policy if exists "Creators delete home installments" on public.home_installment_accounts;
create policy "Creators delete home installments"
on public.home_installment_accounts for delete to authenticated
using (created_by=auth.uid());

drop policy if exists "Members read home installment payments" on public.home_installment_payments;
create policy "Members read home installment payments"
on public.home_installment_payments for select to authenticated
using (exists (
  select 1 from public.home_installment_accounts h
  join public.household_members hm on hm.household_id=h.household_id
  where h.id=home_installment_payments.installment_id and hm.user_id=auth.uid()
  and (h.visibility='shared' or h.owner_user_id=auth.uid())
));
drop policy if exists "Members insert home installment payments" on public.home_installment_payments;
create policy "Members insert home installment payments"
on public.home_installment_payments for insert to authenticated
with check (
  created_by=auth.uid() and exists (
    select 1 from public.home_installment_accounts h
    join public.household_members hm on hm.household_id=h.household_id
    where h.id=home_installment_payments.installment_id and hm.user_id=auth.uid()
    and (h.visibility='shared' or h.owner_user_id=auth.uid())
  )
);
grant select, insert, update, delete on public.home_installment_accounts to authenticated;
grant select, insert on public.home_installment_payments to authenticated;
