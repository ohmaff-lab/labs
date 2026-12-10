-- ManiDigitalTH — โค้ดแลกสิทธิ์ (ขายผ่าน Shopee / Lazada / TikTok Shop แล้วส่งโค้ดไปในพัสดุ) · รันใน SQL Editor ครั้งเดียว
-- 1 โค้ด = แลกได้ 1 ครั้ง ผูกกับอีเมลที่ลูกค้ากรอก → ระบบสร้างคำสั่งซื้อยอด 0 บาทแล้วเปิดสิทธิ์เหมือนซื้อบนเว็บ
-- (สมาชิกห้องเรียน: ใช้ได้สูงสุด 3 เครื่องตามกติกาเดิมของห้องเรียน)
create table if not exists public.redeem_codes (
  code text primary key,                 -- XXXX-XXXX-XXXX (ไม่มี 0 O 1 I)
  item_id text not null,                 -- สินค้าที่ได้ (items.id) เช่น บัตรสมาชิก ม.1–ม.3
  channel text not null default 'shopee' check (channel in ('shopee','lazada','tiktok','other')),
  batch text not null,                   -- ชื่อชุดที่สร้าง เช่น shopee-2026-12-10
  active boolean not null default true,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  email text,
  order_code text,
  note text
);
create index if not exists redeem_codes_batch on public.redeem_codes (batch);
alter table public.redeem_codes enable row level security;
drop policy if exists "redeem admin all" on public.redeem_codes;
create policy "redeem admin all" on public.redeem_codes for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.redeem_codes to authenticated;
grant all on public.redeem_codes to service_role;
