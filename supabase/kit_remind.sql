-- นับการเปิดหน้าดาวน์โหลด/กดลิงก์ + เวลาที่ส่งอีเมลเตือนวิธีเข้าห้องเรียน
alter table public.orders add column if not exists dl_views int not null default 0;
alter table public.orders add column if not exists dl_clicks int not null default 0;
alter table public.orders add column if not exists dl_last_at timestamptz;
alter table public.orders add column if not exists remind_at timestamptz;
alter table public.orders add column if not exists remind_count int not null default 0;
-- ออเดอร์ทดสอบของเจ้าของร้าน: ไม่ต้องเตือน
update public.orders set remind_count = 3 where code = 'MD-BPWNQT';
-- รอบอัตโนมัติ: ทุกวัน 10:07 น. (เวลาไทย = 03:07 UTC) เรียก shop {action:"remind_unused"}
-- เตือนวันที่ 1, 3, 7 หลังชำระ (สูงสุด 3 ครั้ง) เฉพาะออเดอร์ที่มีรหัสห้องเรียนแต่ยังไม่เปิดใช้ · เปิดใช้แล้ว/ครบ 3 ครั้ง = หยุด · ไม่มี secret ในไฟล์นี้
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'shop-kit-remind';
select cron.schedule('shop-kit-remind', '7 3 * * *', $$
  select net.http_post(
    url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/shop',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"remind_unused"}'::jsonb,
    timeout_milliseconds := 120000);
$$);
