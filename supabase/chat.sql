-- แชทตอบลูกค้าอัตโนมัติ (Edge Function "chat" + แท็บ "💬 แชท" ในหลังบ้าน)
-- รันครั้งเดียวใน Supabase › SQL Editor · ไม่มี secret ในไฟล์นี้
-- chat_config = คู่มือร้านที่บอทใช้ตอบ + เปิด/ปิด + เพดานต่อวัน (เจ้าของร้านแก้ในหลังบ้าน)
-- chat_threads / chat_messages = บทสนทนา (LINE / Messenger) · อ่านได้เฉพาะผู้มีสิทธิ์ orders

create table if not exists public.chat_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default true,        -- บอทตอบอัตโนมัติ
  line_on boolean not null default true,
  fb_on boolean not null default true,
  model text not null default 'gemini-2.5-flash',
  daily_limit int not null default 300,          -- คำตอบ AI สูงสุดต่อวัน (กันค่าใช้จ่ายพุ่ง)
  hours text not null default '09:00–21:00',     -- เวลาที่ทีมงานตอบ (บอกลูกค้าตอนส่งต่อ)
  human_hours int not null default 12,           -- หลังส่งต่อคน บอทเงียบกี่ชั่วโมง
  kb text not null default '',                   -- คู่มือร้าน
  updated_at timestamptz not null default now()
);
insert into public.chat_config(id) values (1) on conflict (id) do nothing;

create table if not exists public.chat_threads (
  id text primary key,                 -- line:<uid> / fb:<psid>
  channel text not null check (channel in ('line','fb','test')),
  uid text not null,
  name text,
  mode text not null default 'bot' check (mode in ('bot','human')),
  human_until timestamptz,
  handoff_reason text,
  last_at timestamptz not null default now(),
  last_text text,
  unread int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists chat_threads_last on public.chat_threads(last_at desc);

create table if not exists public.chat_messages (
  id bigserial primary key,
  thread_id text not null references public.chat_threads(id) on delete cascade,
  role text not null check (role in ('user','bot','admin','system')),
  text text not null,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_thread on public.chat_messages(thread_id, created_at);

alter table public.chat_config enable row level security;
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
drop policy if exists "chat_config admin" on public.chat_config;
create policy "chat_config admin" on public.chat_config for all using (public.has_perm('orders')) with check (public.has_perm('orders'));
drop policy if exists "chat_threads admin" on public.chat_threads;
create policy "chat_threads admin" on public.chat_threads for all using (public.has_perm('orders')) with check (public.has_perm('orders'));
drop policy if exists "chat_messages admin read" on public.chat_messages;
create policy "chat_messages admin read" on public.chat_messages for select using (public.has_perm('orders'));
grant select, update on public.chat_config, public.chat_threads to authenticated;
grant select on public.chat_messages to authenticated;
grant all on public.chat_config, public.chat_threads, public.chat_messages to service_role;
grant usage, select on sequence public.chat_messages_id_seq to service_role;

-- เก็บ Page token ที่ฟังก์ชันแลกมาเอง (จาก FB_CHAT_TOKEN แบบสั้น → token ยาว → Page token ไม่หมดอายุ) · service_role เท่านั้น
create table if not exists public.chat_secrets (k text primary key, v text not null, updated_at timestamptz not null default now());
alter table public.chat_secrets enable row level security;
revoke all on public.chat_secrets from anon, authenticated;
grant all on public.chat_secrets to service_role;
