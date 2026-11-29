-- ManiDigitalTH — โครงสร้างฐานข้อมูล Supabase (รอบที่ 1: หลังบ้าน)
-- รันใน Supabase → SQL Editor ได้ซ้ำหลายครั้ง (idempotent)

-- ===== ผู้ดูแล =====
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

drop policy if exists "admins read self" on public.admins;
create policy "admins read self" on public.admins for select using (user_id = auth.uid());

-- ===== ตั้งค่าร้าน (แถว key/value) =====
create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.settings enable row level security;
drop policy if exists "settings public read" on public.settings;
create policy "settings public read" on public.settings for select using (true);
drop policy if exists "settings admin write" on public.settings;
create policy "settings admin write" on public.settings for all using (public.is_admin()) with check (public.is_admin());

-- ===== สินค้า =====
create table if not exists public.items (
  id text primary key,                         -- เช่น wave, physics-sim-bundle
  type text not null check (type in ('worksheet','exam','sim','bundle')),
  title text not null,
  en text,
  descr text,
  subject text not null,
  topic text,
  grades text[] not null default '{}',
  price numeric(10,2),                          -- 0 = ฟรี, null = เร็ว ๆ นี้
  thumb text,
  thumbs text[],
  play text,
  file text,
  kits boolean not null default false,
  status text not null default 'draft' check (status in ('draft','published','hidden')),
  sort int not null default 100,
  added date not null default current_date,
  updated_at timestamptz not null default now()
);
create index if not exists items_subject_idx on public.items(subject);
create index if not exists items_status_idx on public.items(status);
alter table public.items enable row level security;
drop policy if exists "items public read" on public.items;
create policy "items public read" on public.items for select using (status = 'published' or public.is_admin());
drop policy if exists "items admin write" on public.items;
create policy "items admin write" on public.items for all using (public.is_admin()) with check (public.is_admin());

-- ===== รายชื่อผู้ดาวน์โหลด =====
create table if not exists public.leads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null,
  name text,
  item_id text,
  consent boolean not null default false,
  unsubscribed boolean not null default false
);
create index if not exists leads_email_idx on public.leads(lower(email));
alter table public.leads enable row level security;
drop policy if exists "leads admin all" on public.leads;
create policy "leads admin all" on public.leads for all using (public.is_admin()) with check (public.is_admin());

-- ผู้เยี่ยมชมเพิ่มรายชื่อได้ผ่านฟังก์ชันนี้เท่านั้น (ตรวจรูปแบบ + กันส่งซ้ำ 10 นาที)
create or replace function public.add_lead(p_email text, p_name text, p_item text, p_consent boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  p_email := lower(trim(p_email));
  if p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or length(p_email) > 120 then return false; end if;
  if exists (select 1 from leads where lower(email) = p_email and item_id is not distinct from p_item
             and created_at > now() - interval '10 minutes') then return true; end if;
  insert into leads(email, name, item_id, consent)
  values (p_email, left(nullif(trim(p_name),''), 80), left(p_item, 60), coalesce(p_consent,false));
  return true;
end $$;
revoke all on function public.add_lead(text,text,text,boolean) from public;
grant execute on function public.add_lead(text,text,text,boolean) to anon, authenticated;

-- ===== นับยอด (เข้าชม / เล่น / ดาวน์โหลด / คลิกอุปกรณ์) =====
create table if not exists public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ev text not null,
  item_id text,
  ref text
);
create index if not exists events_at_idx on public.events(at);
alter table public.events enable row level security;
drop policy if exists "events admin read" on public.events;
create policy "events admin read" on public.events for select using (public.is_admin());

create or replace function public.track(p_ev text, p_item text, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ev not in ('view','play','dl','kits','cart') then return; end if;
  insert into events(ev, item_id, ref) values (p_ev, left(p_item,60), left(p_ref,40));
end $$;
revoke all on function public.track(text,text,text) from public;
grant execute on function public.track(text,text,text) to anon, authenticated;

-- สรุปยอดรายวันสำหรับแดชบอร์ด (เฉพาะผู้ดูแล)
create or replace function public.daily_stats(p_days int default 30)
returns table(day date, ev text, n bigint) language sql stable security definer set search_path = public as $$
  select (at at time zone 'Asia/Bangkok')::date, ev, count(*)
  from events
  where public.is_admin() and at > now() - make_interval(days => p_days)
  group by 1, 2 order by 1;
$$;
create or replace function public.top_items(p_days int default 30)
returns table(item_id text, views bigint, plays bigint, dls bigint) language sql stable security definer set search_path = public as $$
  select item_id,
    count(*) filter (where ev='view'), count(*) filter (where ev='play'), count(*) filter (where ev='dl')
  from events
  where public.is_admin() and at > now() - make_interval(days => p_days) and item_id is not null and item_id <> 'home'
  group by 1 order by 3 desc, 2 desc limit 20;
$$;

-- ===== สิทธิ์ Data API (โปรเจกต์นี้ปิด "Grant API access automatically" ไว้) — RLS ด้านบนยังคุมทุกแถว =====
grant usage on schema public to anon, authenticated;
grant select on public.items, public.settings to anon, authenticated;
grant insert, update, delete on public.items, public.settings to authenticated;
grant select, update, delete on public.leads to authenticated;
grant select on public.events to authenticated;
grant select on public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.daily_stats(int), public.top_items(int) to authenticated;
