-- ManiDigitalTH — รหัสห้องเรียนชุดติวพิมพ์ แบบไม่ซ้ำต่อชุด (13 ธ.ค. 2026)
-- 1 รหัส = 1 ชุดที่ขาย (ทั้งชุด 8 บท หรือรายบท) · อายุ 1 ปีนับจากวันกรอกรหัสครั้งแรก · ใช้ได้ไม่เกิน 3 เครื่อง
-- RLS เปิด ไม่มี policy = อ่าน/เขียนได้เฉพาะ Edge Function (service role)
create table if not exists public.kit_codes (
  code text primary key,                 -- เช่น M3-7KQ4-XP9D
  kit text not null default 'm3',
  scope text not null default 'all',     -- all | u1 … u8
  batch text,
  note text,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  expires_at timestamptz,
  devices text[] not null default '{}',
  revoked boolean not null default false
);
create index if not exists kit_codes_batch on public.kit_codes(batch);
alter table public.kit_codes enable row level security;
grant all on public.kit_codes to service_role;

-- ปิดรหัสรวมแบบเดิม (M3KIT-…) ที่เคยพิมพ์ในเล่มทดลอง
update public.kits set active = false, updated_at = now() where id = 'm3';

-- ตรวจผล
select (select count(*) from public.kit_codes) as codes, (select active from public.kits where id = 'm3') as old_shared_code_active;
