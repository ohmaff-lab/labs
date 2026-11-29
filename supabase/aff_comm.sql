-- แถบสินค้า: ราคา + % คอมมิชชั่น + วิธีจัดลำดับในซิม
alter table public.aff_items add column if not exists price numeric(10,2);
alter table public.aff_items add column if not exists commission_pct numeric(5,2);
alter table public.aff_items add column if not exists commission numeric(10,2) generated always as (round(coalesce(price,0) * coalesce(commission_pct,0) / 100, 2)) stored;
-- ดึงราคาจากคำอธิบายเดิม เช่น "… · ฿98"
update public.aff_items set price = replace(substring(subtitle from '฿([0-9][0-9,]*)'), ',', '')::numeric
  where price is null and subtitle ~ '฿[0-9]';
insert into public.settings(key,value) values ('aff_rank', '{"mode":"manual","max":0}'::jsonb) on conflict (key) do nothing;
grant all on all tables in schema public to service_role;
