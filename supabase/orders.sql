-- รอบที่ 4: ระบบสั่งซื้อ (QR พร้อมเพย์ + แนบสลิป + ผู้ดูแลอนุมัติ)

alter table public.items add column if not exists paid_file text;   -- path ใน bucket 'products' (ส่วนตัว)

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,                 -- เลขคำสั่งซื้อ เช่น MD-7K3QX9
  secret uuid not null default gen_random_uuid(),   -- ลูกค้าใช้เปิดหน้าออร์เดอร์/แนบสลิป
  dl_token uuid not null default gen_random_uuid(), -- ลิงก์ดาวน์โหลดหลังจ่าย
  created_at timestamptz not null default now(),
  email text not null,
  name text,
  items jsonb not null,                      -- [{id,title,price}]
  total numeric(10,2) not null,
  amount numeric(10,2) not null,             -- ยอดที่ต้องโอนจริง (มีเศษสตางค์ไว้จับคู่)
  status text not null default 'pending' check (status in ('pending','review','paid','rejected','expired')),
  slip_path text,
  slip_at timestamptz,
  paid_at timestamptz,
  note text,
  ref text
);
create index if not exists orders_created_idx on public.orders(created_at desc);
create index if not exists orders_status_idx on public.orders(status);
alter table public.orders enable row level security;
drop policy if exists "orders admin all" on public.orders;
create policy "orders admin all" on public.orders for all using (public.is_admin()) with check (public.is_admin());
grant select, update on public.orders to authenticated;
grant all on public.orders to service_role;

-- ตั้งค่าการรับเงิน (แสดงบนหน้าชำระเงิน — เลขพร้อมเพย์อยู่ใน QR อยู่แล้ว จึงเปิดอ่านได้)
insert into public.settings(key,value) values ('payment','{"promptpay":"","account_name":"","note":"โอนแล้วแนบสลิป ระบบจะส่งลิงก์ดาวน์โหลดทางอีเมลหลังตรวจสอบ (ปกติภายในไม่กี่ชั่วโมง)"}'::jsonb)
  on conflict (key) do nothing;

-- Storage: สลิป และ ไฟล์ตัวเต็ม (ส่วนตัวทั้งคู่)
insert into storage.buckets (id, name, public, file_size_limit) values ('slips','slips',false,5242880) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit) values ('products','products',false,104857600) on conflict (id) do nothing;
drop policy if exists "slips admin read" on storage.objects;
create policy "slips admin read" on storage.objects for select using (bucket_id = 'slips' and public.is_admin());
drop policy if exists "products admin all" on storage.objects;
create policy "products admin all" on storage.objects for all using (bucket_id = 'products' and public.is_admin()) with check (bucket_id = 'products' and public.is_admin());

-- สรุปยอดขายสำหรับแดชบอร์ด
create or replace function public.sales_stats(p_days int default 30)
returns table(day date, orders bigint, revenue numeric) language sql stable security definer set search_path = public as $$
  select (paid_at at time zone 'Asia/Bangkok')::date, count(*), sum(total)
  from orders where public.is_admin() and status = 'paid' and paid_at > now() - make_interval(days => p_days)
  group by 1 order by 1;
$$;
grant execute on function public.sales_stats(int) to authenticated;

alter table public.orders add column if not exists slip_ref text;
create index if not exists orders_slip_ref_idx on public.orders(slip_ref);

alter table public.orders add column if not exists opn_charge text;
