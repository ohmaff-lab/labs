-- ===== ห้องเรียนออนไลน์: สมาชิกรายปี (30 พ.ย. 2026) =====
-- รันใน SQL Editor ครั้งเดียว (รันซ้ำได้)

-- แผนสมาชิก (ราคา/จำนวนวัน แก้ในหลังบ้าน)
create table if not exists public.plans (
  id text primary key,
  name text not null,
  price numeric not null default 299,
  days int not null default 365,
  grades text[] not null default '{ม.3}',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
-- บทเรียนออนไลน์ (ไฟล์ข้อมูลเต็มอยู่ใน bucket ส่วนตัว courses/<id>.js)
create table if not exists public.courses (
  id text primary key,
  plan text not null references public.plans(id),
  unit int,
  ic text,
  title text not null,
  title_en text,
  grade text not null default 'ม.3',
  q int, topics int, vocab int, sims int,
  ver text,
  page text,
  free jsonb,            -- ตั้งค่าโหมดฟรีเฉพาะบท (ทับค่ากลาง) เช่น {"q":5}
  sort int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
-- สมาชิก (ผูกกับอีเมล — ล็อกอินด้วยอีเมลเดียวกับที่ซื้อ)
create table if not exists public.memberships (
  id bigint generated always as identity primary key,
  email text not null,
  plan text not null references public.plans(id),
  expires_at timestamptz not null,
  last_order text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (email, plan)
);
create index if not exists memberships_email_idx on public.memberships(lower(email));
-- เครื่องที่ใช้ (จำกัดจำนวนต่อบัญชี)
create table if not exists public.member_devices (
  email text not null,
  device text not null,
  ua text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (email, device)
);
-- จำกัดการขอรหัสล็อกอิน
create table if not exists public.login_codes (
  id bigint generated always as identity primary key,
  email text not null,
  ip text,
  at timestamptz not null default now()
);
create index if not exists login_codes_at_idx on public.login_codes(email, at);

-- สินค้าในร้านที่เป็น "บัตรสมาชิก" (จ่ายแล้วเปิดสิทธิ์ตามแผน)
alter table public.items add column if not exists plan text references public.plans(id);
alter table public.items drop constraint if exists items_type_check;
alter table public.items add constraint items_type_check check (type in ('worksheet','exam','sim','bundle','membership'));

alter table public.plans enable row level security;
alter table public.courses enable row level security;
alter table public.memberships enable row level security;
alter table public.member_devices enable row level security;
alter table public.login_codes enable row level security;

drop policy if exists "plans public read" on public.plans;
create policy "plans public read" on public.plans for select using (active or public.is_admin());
drop policy if exists "plans admin write" on public.plans;
create policy "plans admin write" on public.plans for all using (public.has_perm('learn')) with check (public.has_perm('learn'));
drop policy if exists "courses public read" on public.courses;
create policy "courses public read" on public.courses for select using (active or public.is_admin());
drop policy if exists "courses admin write" on public.courses;
create policy "courses admin write" on public.courses for all using (public.has_perm('learn')) with check (public.has_perm('learn'));
drop policy if exists "memberships own or admin" on public.memberships;
create policy "memberships own or admin" on public.memberships for select using (lower(email) = lower(auth.jwt()->>'email') or public.has_perm('learn'));
drop policy if exists "memberships admin write" on public.memberships;
create policy "memberships admin write" on public.memberships for all using (public.has_perm('learn')) with check (public.has_perm('learn'));
drop policy if exists "devices own or admin" on public.member_devices;
create policy "devices own or admin" on public.member_devices for select using (lower(email) = lower(auth.jwt()->>'email') or public.has_perm('learn'));
drop policy if exists "devices admin write" on public.member_devices;
create policy "devices admin write" on public.member_devices for all using (public.has_perm('learn')) with check (public.has_perm('learn'));
-- login_codes: ไม่มี policy = เข้าได้เฉพาะ service role (Edge Function)

grant select on public.plans, public.courses to anon, authenticated;
grant select, insert, update, delete on public.plans, public.courses, public.memberships, public.member_devices to authenticated;
grant all on public.plans, public.courses, public.memberships, public.member_devices, public.login_codes to service_role;
grant usage, select on all sequences in schema public to service_role, authenticated;

-- bucket ส่วนตัวเก็บข้อมูลเต็ม (อ่าน/เขียนเฉพาะผู้ดูแลสิทธิ์ learn + Edge Function)
insert into storage.buckets (id, name, public) values ('courses', 'courses', false) on conflict (id) do nothing;
drop policy if exists "courses files admin" on storage.objects;
create policy "courses files admin" on storage.objects for all using (bucket_id = 'courses' and public.has_perm('learn')) with check (bucket_id = 'courses' and public.has_perm('learn'));

-- ค่าเริ่มต้น
insert into public.plans (id, name, price, days, grades) values ('m3-year', 'สมาชิก ม.3 รายปี (ทุกบท)', 299, 365, '{ม.3}')
on conflict (id) do nothing;
insert into public.items (id, type, title, en, descr, subject, grades, price, status, plan, sort)
select 'm3-year', 'membership', 'สมาชิกห้องเรียนออนไลน์ ม.3 รายปี (ทุกบท)', 'Grade 9 online classroom — yearly membership',
 'เล่นเกมข้อสอบวิทยาศาสตร์ ม.3 ฉบับเต็มทุกบทบนเว็บ 2 ภาษา (ไทย/อังกฤษ) บทติว ข้อสอบพร้อมคำอธิบาย บอส ซิมพร้อมภารกิจ คำศัพท์ · ใช้ได้ 365 วัน · บทใหม่ที่เพิ่มก็ได้ด้วย',
 'วิทยาศาสตร์และเทคโนโลยี', '{ม.3}', 299, 'published', 'm3-year', 1
where not exists (select 1 from public.items where id = 'm3-year');
-- ตั้งค่าโหมดทดลองฟรี (ค่ากลาง) — แก้ในหลังบ้าน แท็บ "ห้องเรียน"
insert into public.settings (key, value) values ('learn', '{"free":{"q":5,"learn_topics":1,"vocab":20,"tasks":2,"bal":5,"boss":false,"exam":false,"sim_presets":3,"sim_save":false,"sim_print":false},"devices":3,"cache_days":7}')
on conflict (key) do nothing;

-- นับเข้าเล่นห้องเรียน
create or replace function public.track(p_ev text, p_item text, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ev not in ('view','play','dl','kits','cart','learn_free','learn_member') then return; end if;
  insert into events(ev, item_id, ref) values (p_ev, left(p_item,60), left(p_ref,40));
end $$;
grant execute on function public.track(text,text,text) to anon, authenticated;
