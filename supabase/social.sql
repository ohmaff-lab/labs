-- คิวโพสต์ TikTok + YouTube สำหรับส่วนขยาย Chrome "Mani Social Helper" + แท็บ "🎬 คิว TikTok/YouTube" ในหลังบ้าน
-- รันครั้งเดียวใน Supabase › SQL Editor (สิทธิ์ทีมงาน = news เหมือนโพสต์ Facebook)

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('tiktok','youtube')),
  run_at timestamptz,                      -- เวลาเผยแพร่ที่ต้องการ
  title text,                              -- ชื่อภายใน / ชื่อคลิป YouTube
  caption text not null default '',        -- TikTok: แคปชัน · YouTube: คำอธิบาย
  tags text not null default '',           -- แฮชแท็ก (ต่อท้ายแคปชัน TikTok)
  product_id text,                         -- TikTok: ID สินค้าในตะกร้า
  product_name text,
  ai_label boolean not null default true,  -- TikTok: เปิดป้าย "เนื้อหาที่สร้างโดย AI" (กติกา: เปิดทุกคลิป)
  comment text,                            -- YouTube: คอมเมนต์ลิงก์สินค้า (ปักหมุดหลังเผยแพร่)
  clip_name text,                          -- ชื่อไฟล์คลิปต้นทาง
  video_path text,                         -- ไฟล์ใน bucket socialclips
  status text not null default 'draft',    -- draft | ready | scheduled | posted | error | cancelled
  post_id text,                            -- TikTok / YouTube video id
  post_url text,
  comment_done boolean not null default false,
  pinned boolean not null default false,
  error text,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists social_posts_run_idx on public.social_posts(platform, run_at);

create table if not exists public.social_products (
  platform text not null default 'tiktok',
  product_id text not null,
  name text,
  price text,
  stock text,
  state text,
  img text,
  updated_at timestamptz not null default now(),
  primary key (platform, product_id)
);

create table if not exists public.social_stats (
  platform text not null,
  post_key text not null,                  -- video id หรือ ข้อความแคปชันต้น ๆ (ถ้าไม่เห็น id)
  day date not null default (now() at time zone 'Asia/Bangkok')::date,
  post_id uuid references public.social_posts(id) on delete set null,
  title text,
  posted_at text,
  views bigint, likes bigint, comments bigint, shares bigint,
  sales bigint, gmv numeric,
  captured_at timestamptz not null default now(),
  primary key (platform, post_key, day)
);

alter table public.social_posts enable row level security;
alter table public.social_products enable row level security;
alter table public.social_stats enable row level security;
drop policy if exists "social_posts team" on public.social_posts;
create policy "social_posts team" on public.social_posts for all using (public.has_perm('news')) with check (public.has_perm('news'));
drop policy if exists "social_products team" on public.social_products;
create policy "social_products team" on public.social_products for all using (public.has_perm('news')) with check (public.has_perm('news'));
drop policy if exists "social_stats team" on public.social_stats;
create policy "social_stats team" on public.social_stats for all using (public.has_perm('news')) with check (public.has_perm('news'));
grant select, insert, update, delete on public.social_posts, public.social_products, public.social_stats to authenticated;
grant all on public.social_posts, public.social_products, public.social_stats to service_role;

-- คลิป (ส่วนตัว · ไฟล์ละไม่เกิน 200 MB) — ส่วนขยายดึงผ่าน signed URL อายุสั้น
insert into storage.buckets (id, name, public, file_size_limit) values ('socialclips','socialclips',false,209715200) on conflict (id) do nothing;
drop policy if exists "socialclips team all" on storage.objects;
create policy "socialclips team all" on storage.objects for all using (bucket_id = 'socialclips' and public.has_perm('news')) with check (bucket_id = 'socialclips' and public.has_perm('news'));

-- เพิ่ม 29 ธ.ค.: Pinterest + Facebook ต่างประเทศ + YouTube ช่องอังกฤษ
alter table public.social_posts drop constraint if exists social_posts_platform_check;
alter table public.social_posts add constraint social_posts_platform_check check (platform in ('tiktok','youtube','pinterest','facebook'));
alter table public.social_posts add column if not exists channel text not null default 'th';  -- th | en (YouTube / Facebook)
alter table public.social_posts add column if not exists link text;   -- Pinterest: ลิงก์ปลายทาง 1 ลิงก์ (Etsy / Payhip / Gumroad)
alter table public.social_posts add column if not exists board text;  -- Pinterest: ชื่อบอร์ด
