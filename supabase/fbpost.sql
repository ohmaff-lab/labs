-- คิวโพสต์ Facebook Reels ของเพจ Mani Digital TH (แท็บ "📣 โพสต์ Facebook" ในหลังบ้าน + Edge Function fbpost)
-- รันครั้งเดียวใน Supabase › SQL Editor
create table if not exists public.fb_posts (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz,                    -- เวลาโพสต์ (เวลาไทยตอนกรอก เก็บเป็น timestamptz)
  title text,                            -- ชื่อภายใน (ไม่แสดงบนโพสต์)
  caption text not null default '',
  link text,                             -- ลิงก์สินค้า (ต่อท้ายแคปชันอัตโนมัติถ้ายังไม่มีในแคปชัน)
  clip_name text,                        -- ชื่อไฟล์คลิปต้นทาง (จากปฏิทิน)
  video_path text,                       -- ที่อยู่ไฟล์ใน bucket fbclips
  status text not null default 'draft',  -- draft | scheduled | posted | error | cancelled
  fb_video_id text,
  fb_url text,
  error text,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fb_posts_run_idx on public.fb_posts(run_at);
alter table public.fb_posts enable row level security;
drop policy if exists "fb_posts team" on public.fb_posts;
create policy "fb_posts team" on public.fb_posts for all using (public.has_perm('news')) with check (public.has_perm('news'));
grant select, insert, update, delete on public.fb_posts to authenticated;
grant all on public.fb_posts to service_role;

-- คลิป (ส่วนตัว · ไฟล์ละไม่เกิน 100 MB) — Facebook ดึงไฟล์ผ่าน signed URL อายุสั้นตอนโพสต์
insert into storage.buckets (id, name, public, file_size_limit) values ('fbclips','fbclips',false,104857600) on conflict (id) do nothing;
drop policy if exists "fbclips team all" on storage.objects;
create policy "fbclips team all" on storage.objects for all using (bucket_id = 'fbclips' and public.has_perm('news')) with check (bucket_id = 'fbclips' and public.has_perm('news'));
