-- คูปองส่วนลด (4 ธ.ค. 2026)
create table if not exists public.coupons (
  code text primary key check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,30}$'),
  kind text not null default 'amount' check (kind in ('amount','percent')),   -- amount = ลดเป็นบาท, percent = ลดเป็น %
  value numeric(10,2) not null check (value > 0),
  max_off numeric(10,2),                     -- เพดานส่วนลด (บาท) สำหรับแบบ %
  min_total numeric(10,2) not null default 0,-- ยอดขั้นต่ำ
  max_uses int,                              -- จำนวนครั้งที่ใช้ได้ทั้งหมด (null = ไม่จำกัด) นับเฉพาะออร์เดอร์ที่จ่ายแล้ว
  per_email int default 1,                   -- ต่ออีเมล (null = ไม่จำกัด)
  starts_at date,
  expires_at date,
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);
alter table public.coupons enable row level security;
drop policy if exists "coupons staff" on public.coupons;
create policy "coupons staff" on public.coupons for all using (public.has_perm('orders')) with check (public.has_perm('orders'));
grant select, insert, update, delete on public.coupons to authenticated;
grant all on public.coupons to service_role;

alter table public.orders add column if not exists subtotal numeric(10,2);   -- ราคาก่อนคูปอง
alter table public.orders add column if not exists coupon text;
alter table public.orders add column if not exists discount numeric(10,2) not null default 0;
create index if not exists orders_coupon_idx on public.orders(coupon) where coupon is not null;

-- สินค้าทดสอบระบบชำระเงิน 15 บาท (ซ่อนได้ภายหลัง: status = 'hidden')
insert into public.items (id, type, title, descr, subject, grades, price, status, sort)
values ('test-pay-15', 'worksheet', '🧪 สินค้าทดสอบระบบชำระเงิน (ไม่ต้องซื้อ)', 'สินค้าทดสอบสำหรับร้านค้า ใช้ทดลองสั่งซื้อและชำระเงิน', 'วิทยาศาสตร์และเทคโนโลยี', '{ม.1}', 15, 'published', 9999)
on conflict (id) do update set price = 15, status = 'published';

-- คูปองทดสอบ
insert into public.coupons (code, kind, value, per_email, note) values ('TEST5', 'amount', 5, null, 'คูปองทดสอบ ลด 5 บาท — ปิด/ลบได้')
on conflict (code) do nothing;

select 'coupons' t, count(*) from public.coupons union all select 'test item', count(*) from public.items where id='test-pay-15';
