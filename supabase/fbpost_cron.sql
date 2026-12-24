-- ตั้งรอบอัตโนมัติ: ทุก 5 นาที เรียก fbpost {action:"tick"} → โพสต์รายการ status='queued' ที่ถึงเวลา ครั้งละ 1 รายการ และบันทึกผลในตาราง fb_posts
-- รันครั้งเดียวใน Supabase › SQL Editor (ไม่มี secret ในไฟล์นี้: tick ไม่ต้องล็อกอิน และโพสต์ได้เฉพาะที่แอดมินอนุมัติเข้าคิวแล้ว)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'fbpost-tick';
select cron.schedule('fbpost-tick', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/fbpost',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 120000);
$$);
