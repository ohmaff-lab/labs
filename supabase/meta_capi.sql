-- Meta Conversions API: เบอร์โทร (ไม่บังคับ) + ค่าวัดผลโฆษณา + ผลการส่ง CAPI
alter table public.orders add column if not exists phone text;
alter table public.orders add column if not exists track jsonb;
alter table public.orders add column if not exists capi_status text;
alter table public.orders add column if not exists capi_at timestamptz;
-- test_event_code สำหรับทดสอบใน Events Manager (ลบออกเมื่อทดสอบเสร็จ)
insert into public.settings(key, value) values ('meta', '{}'::jsonb) on conflict (key) do nothing;
