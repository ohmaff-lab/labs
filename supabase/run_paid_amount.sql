alter table public.orders add column if not exists paid_amount numeric(10,2);
update public.orders set paid_amount = amount where status = 'paid' and paid_amount is null;
select count(*) filter (where status='paid') paid_orders, sum(paid_amount) filter (where status='paid') received from public.orders;
