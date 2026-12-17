-- ManiDigitalTH — พิมพ์ข้อสอบตามออเดอร์ (17 ธ.ค. 2026) · รันใน SQL Editor ครั้งเดียว (รันซ้ำได้)
-- ผูกรหัสห้องเรียนรายเล่ม (kit_codes) กับเลขออเดอร์จาก Shopee / Lazada / TikTok / Thaimart
-- เก็บแค่ เลขออเดอร์ · แพลตฟอร์ม · ร้าน · SKU · ลำดับเล่ม (ไม่เก็บชื่อ/ที่อยู่ลูกค้า)
alter table public.kit_codes add column if not exists channel text;      -- tiktok | shopee | lazada | thaimart | other
alter table public.kit_codes add column if not exists shop text;         -- ชื่อร้านใน BigSeller
alter table public.kit_codes add column if not exists mp_order text;     -- เลขคำสั่งซื้อของแพลตฟอร์ม (platformOrderId)
alter table public.kit_codes add column if not exists sku text;          -- SKU Merchant ที่สั่ง (เช่น MDS-ENT4-ALL5)
alter table public.kit_codes add column if not exists seq int;           -- เล่มที่เท่าไรของ kit นี้ในออเดอร์ (1, 2, …)
alter table public.kit_codes add column if not exists printed_at timestamptz;
alter table public.kit_codes add column if not exists revoked_at timestamptz;
alter table public.kit_codes add column if not exists revoke_reason text;

-- 1 ออเดอร์ · 1 kit · 1 ลำดับ = รหัสใช้งานได้ได้แค่รหัสเดียว (ออกซ้ำได้รหัสเดิม · ยกเลิกแล้วออกใหม่ได้)
create unique index if not exists kit_codes_pod_active on public.kit_codes (channel, mp_order, kit, seq) where mp_order is not null and not revoked;
create index if not exists kit_codes_pod_order on public.kit_codes (channel, mp_order);

-- ตรวจผล
select count(*) filter (where mp_order is not null) as pod_codes, count(*) as all_codes from public.kit_codes;
