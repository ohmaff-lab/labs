-- ManiDigitalTH — ระบบเรียนรู้การปิดการขายของบอทแชท
-- ลิงก์ที่บอทส่งติด utm_content=c_<code> → ออเดอร์ที่จ่ายแล้วผูกกลับมาที่แชท (หรือ LINE uid ตรงกัน) = ปิดการขายได้
-- รายงานรายสัปดาห์: Gemini เทียบแชทที่ขายได้/ไม่ได้ → เสนอ Q&A ใหม่ → ผู้ดูแลกดอนุมัติก่อนใช้
alter table public.chat_threads add column if not exists code text;
alter table public.chat_threads add column if not exists link_sent int not null default 0;
alter table public.chat_threads add column if not exists outcome text check (outcome in ('won','lost'));
alter table public.chat_threads add column if not exists order_code text;
alter table public.chat_threads add column if not exists won_value numeric;
alter table public.chat_threads add column if not exists won_at timestamptz;
create index if not exists chat_threads_code on public.chat_threads (code) where code is not null;

create table if not exists public.chat_learn (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  days int not null default 30,
  stats jsonb not null default '{}'::jsonb,
  summary text,
  insights jsonb not null default '[]'::jsonb,
  suggestions jsonb not null default '[]'::jsonb,   -- [{q,a,why,status:'pending'|'applied'|'skipped'}]
  model text
);
alter table public.chat_learn enable row level security;
drop policy if exists chat_learn_rw on public.chat_learn;
create policy chat_learn_rw on public.chat_learn for all using (public.has_perm('orders')) with check (public.has_perm('orders'));

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname in ('chat-learn-sync','chat-learn-run');
select cron.schedule('chat-learn-sync', '40 * * * *', $$
  select net.http_post(url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/chat',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"action":"learn_sync"}'::jsonb, timeout_milliseconds := 60000);
$$);
-- ทุกวันจันทร์ 09:10 เวลาไทย (02:10 UTC)
select cron.schedule('chat-learn-run', '10 2 * * 1', $$
  select net.http_post(url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/chat',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"action":"learn_run"}'::jsonb, timeout_milliseconds := 120000);
$$);
select 'ok' as done;
