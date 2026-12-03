-- OurFuture: KPR tenor tracking and monthly installment payment amount
alter table public.home_installment_accounts
  add column if not exists total_installments integer not null default 180 check (total_installments > 0),
  add column if not exists paid_installments integer not null default 0 check (paid_installments >= 0 and paid_installments <= total_installments);

alter table public.home_installment_payments
  add column if not exists installment_amount numeric(16,2) not null default 0 check (installment_amount >= 0);

-- Principal portion can be zero when the bank statement does not disclose it yet.
alter table public.home_installment_payments
  drop constraint if exists home_installment_payments_amount_check;
alter table public.home_installment_payments
  add constraint home_installment_payments_amount_check check (amount >= 0);

-- The existing KPR RUMAH has already had one monthly installment paid.
update public.home_installment_accounts
set total_installments = 180,
    paid_installments = 1,
    updated_at = now()
where household_id = '7324031e-f707-4d1b-9348-688684e645b4'
  and lower(trim(name)) = 'kpr rumah';
