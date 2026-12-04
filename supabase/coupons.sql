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

-- ยอดเงินที่รับจริงตอนยืนยันชำระ (QR = ยอดโอน, Opn = ยอดตัดบัตร) ใช้ทำรายงานยอดขาย
alter table public.orders add column if not exists paid_amount numeric(10,2);
update public.orders set paid_amount = amount where status = 'paid' and paid_amount is null;
