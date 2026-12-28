-- ตรวจสลิปซ้ำอัตโนมัติ: ทุก 5 นาที เรียก shop {action:"recheck_pending"}
-- ตรวจเฉพาะออเดอร์สถานะ review ที่ส่งสลิปใน 30 นาทีล่าสุดและ EasySlip ตอบรอ/เซิร์ฟเวอร์ล่ม (สูงสุด 20 รายการ/รอบ) · ผ่าน = อนุมัติ+ส่งอีเมลเอง · ไม่มี secret ในไฟล์นี้
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'shop-recheck-pending';
select cron.schedule('shop-recheck-pending', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/shop',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"recheck_pending"}'::jsonb,
    timeout_milliseconds := 60000);
$$);
