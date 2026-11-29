-- คลังเสียงพากย์ (สตูดิโอคลิป): เก็บเสียงทีละประโยค ใช้ซ้ำได้โดยไม่ต้องเจนใหม่
create table if not exists public.voice_lines (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,            -- sha256(provider|voice|speed|style|text)
  text text not null,
  provider text not null,
  voice text not null,
  speed text,
  style text,
  sim text,
  path text not null,                  -- ที่อยู่ไฟล์ใน bucket voices
  mime text,
  duration real,
  created_at timestamptz not null default now()
);
create index if not exists voice_lines_sim_idx on public.voice_lines(sim);
alter table public.voice_lines enable row level security;
drop policy if exists "voice_lines team" on public.voice_lines;
create policy "voice_lines team" on public.voice_lines for all using (public.has_perm('news')) with check (public.has_perm('news'));
grant select, insert, update, delete on public.voice_lines to authenticated;
grant all on public.voice_lines to service_role;

insert into storage.buckets (id, name, public, file_size_limit) values ('voices','voices',false,10485760) on conflict (id) do nothing;
drop policy if exists "voices team all" on storage.objects;
create policy "voices team all" on storage.objects for all using (bucket_id = 'voices' and public.has_perm('news')) with check (bucket_id = 'voices' and public.has_perm('news'));
