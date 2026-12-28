-- แดชบอร์ดโฆษณา (แท็บ "📊 โฆษณา" ในหลังบ้าน + Edge Function "ads")
-- รันครั้งเดียวใน Supabase › SQL Editor · ไม่มี secret ในไฟล์นี้
-- เลขบัญชีโฆษณา / ยอดเติมเงิน ใส่ในหลังบ้าน (เก็บในตาราง ads_config ที่อ่านได้เฉพาะเจ้าของร้าน/ผู้มีสิทธิ์ ads)
-- token อ่านข้อมูลโฆษณา: Supabase › Edge Functions › Secrets ชื่อ META_ADS_TOKEN (สิทธิ์ ads_read)

create table if not exists public.ads_config (
  id int primary key default 1 check (id = 1),
  account text,                    -- act_XXXXXXXX
  topup numeric(12,2),             -- ยอดเติมเงินล่าสุด (บาท)
  topup_at date,                   -- วันที่เติม (นับยอดใช้จ่ายตั้งแต่วันนี้)
  target_cpa numeric(10,2) not null default 170,
  acct jsonb,                      -- ข้อมูลบัญชีจาก Meta (ชื่อ สกุลเงิน เขตเวลา สถานะ)
  token_src text,                  -- secret ตัวที่ใช้ได้
  synced_at timestamptz,
  sync_error text,
  updated_at timestamptz not null default now()
);
insert into public.ads_config(id) values (1) on conflict (id) do nothing;

create table if not exists public.ad_daily (
  day date not null,
  ad_id text not null,
  ad_name text, adset_id text, adset_name text, campaign_id text, campaign_name text,
  spend numeric(12,2) not null default 0,
  impressions int not null default 0,
  reach int not null default 0,
  frequency numeric(8,3),
  link_clicks int not null default 0,
  lpv int not null default 0,          -- landing page view
  video3s int not null default 0,      -- ดูวิดีโอ 3 วินาที
  atc int not null default 0,          -- add to cart (พิกเซล)
  ic int not null default 0,           -- initiate checkout (พิกเซล)
  purchases int not null default 0,    -- การซื้อที่ Meta นับ
  purchase_value numeric(12,2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, ad_id)
);
create index if not exists ad_daily_day on public.ad_daily(day);

create table if not exists public.ad_objects (
  id text primary key,
  level text not null check (level in ('campaign','adset','ad')),
  name text, parent_id text, campaign_id text,
  status text, effective_status text,
  daily_budget numeric(12,2), bid_strategy text,
  start_time timestamptz, end_time timestamptz,
  review jsonb,                        -- ad_review_feedback (โฆษณาที่ไม่ผ่าน)
  updated_at timestamptz not null default now()
);

alter table public.ads_config enable row level security;
alter table public.ad_daily enable row level security;
alter table public.ad_objects enable row level security;
drop policy if exists "ads_config admin" on public.ads_config;
create policy "ads_config admin" on public.ads_config for all using (public.has_perm('ads')) with check (public.has_perm('ads'));
drop policy if exists "ad_daily admin read" on public.ad_daily;
create policy "ad_daily admin read" on public.ad_daily for select using (public.has_perm('ads'));
drop policy if exists "ad_objects admin read" on public.ad_objects;
create policy "ad_objects admin read" on public.ad_objects for select using (public.has_perm('ads'));

grant select, update on public.ads_config to authenticated;
grant select on public.ad_daily, public.ad_objects to authenticated;
grant all on public.ads_config, public.ad_daily, public.ad_objects to service_role;

-- รอบอัตโนมัติ: ทุก 3 ชั่วโมง (นาทีที่ 15) ดึงข้อมูล 8 วันล่าสุด (ตัวเลขการซื้อของ Meta อัปเดตย้อนหลังได้)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'ads-sync';
select cron.schedule('ads-sync', '15 */3 * * *', $$
  select net.http_post(
    url := 'https://iefvmrnujeglcumwrich.supabase.co/functions/v1/ads',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 120000);
$$);
