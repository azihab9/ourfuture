-- Ensure the payment fields and principal validation are present on existing installations.
alter table public.home_installment_payments
  add column if not exists installment_amount numeric(16,2) not null default 0;
alter table public.home_installment_payments
  drop constraint if exists home_installment_payments_amount_check;
alter table public.home_installment_payments
  add constraint home_installment_payments_amount_check check (amount >= 0);

-- Atomic KPR payment recording.
-- This keeps payment history, remaining principal, and paid tenor in sync.
create or replace function public.record_home_installment_payment(
  p_installment_id uuid,
  p_installment_amount numeric,
  p_principal_amount numeric,
  p_payment_date date
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_loan public.home_installment_accounts%rowtype;
  v_payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_installment_amount is null or p_installment_amount <= 0 then
    raise exception 'Installment amount must be greater than zero';
  end if;
  if p_principal_amount is null or p_principal_amount < 0 then
    raise exception 'Principal amount cannot be negative';
  end if;
  if p_payment_date is null then
    raise exception 'Payment date is required';
  end if;

  select *
    into v_loan
    from public.home_installment_accounts
   where id = p_installment_id
   for update;

  if not found then
    raise exception 'Installment account not found or access denied';
  end if;
  if p_principal_amount > v_loan.remaining_balance then
    raise exception 'Principal payment exceeds remaining balance';
  end if;
  if v_loan.paid_installments >= v_loan.total_installments then
    raise exception 'All scheduled installments have already been recorded';
  end if;

  insert into public.home_installment_payments
    (installment_id, amount, installment_amount, payment_date, created_by)
  values
    (p_installment_id, p_principal_amount, p_installment_amount, p_payment_date, auth.uid())
  returning id into v_payment_id;

  update public.home_installment_accounts
     set remaining_balance = remaining_balance - p_principal_amount,
         paid_installments = paid_installments + 1,
         updated_at = now()
   where id = p_installment_id;

  return v_payment_id;
end;
$$;

grant execute on function public.record_home_installment_payment(uuid,numeric,numeric,date) to authenticated;
