-- ManiDigitalTH — LINE OA (Messaging API) · รันใน Supabase SQL Editor ครั้งเดียว
-- ลูกค้าผูก LINE กับคำสั่งซื้อ (orders.line_uid) · ผู้ดูแลรับแจ้งเตือน (line_admins) · รหัสผูกผู้ดูแลชั่วคราว (line_codes)
-- ตาราง line_* ใช้ได้เฉพาะ Edge Function (service_role) — เปิด RLS โดยไม่มี policy

alter table public.orders add column if not exists line_uid text;
create index if not exists orders_line_uid on public.orders (line_uid) where line_uid is not null;

create table if not exists public.line_admins (
  uid text primary key,
  name text,
  created_at timestamptz not null default now()
);
create table if not exists public.line_codes (
  code text primary key,
  expires_at timestamptz not null
);
alter table public.line_admins enable row level security;
alter table public.line_codes enable row level security;
revoke all on public.line_admins, public.line_codes from anon, authenticated;
grant all on public.line_admins, public.line_codes to service_role;
