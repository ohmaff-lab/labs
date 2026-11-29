-- รอบที่ 2: แถบสินค้า affiliate + กรอบข่าว/โปรของเรา

create table if not exists public.aff_items (
  id bigint generated always as identity primary key,
  store text not null default 'Shopee',
  title text not null,
  subtitle text,
  url text not null check (url ~ '^https://'),
  img text,
  icon text default '🛒',
  tier text not null default '' check (tier in ('','pro')),
  sims text[] not null default '{}',          -- ว่าง = ใช้ keyword อย่างเดียว
  keywords text[] not null default '{}',
  labs jsonb not null default '{}',           -- {"circuit":[1,2]} แล็บที่เกี่ยวข้อง
  pinned boolean not null default false,
  hidden boolean not null default false,
  promo_label text,
  promo_until date,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.aff_items enable row level security;
drop policy if exists "aff public read" on public.aff_items;
create policy "aff public read" on public.aff_items for select using (not hidden or public.is_admin());
drop policy if exists "aff admin write" on public.aff_items;
create policy "aff admin write" on public.aff_items for all using (public.is_admin()) with check (public.is_admin());
grant select on public.aff_items to anon, authenticated;
grant insert, update, delete on public.aff_items to authenticated;

create table if not exists public.news (
  id bigint generated always as identity primary key,
  title text not null,
  body text,
  link text check (link is null or link ~ '^https://'),
  badge text,
  sims text[] not null default '{}',          -- ว่าง = ทุกซิม
  audience text not null default 'all' check (audience in ('all','free','full')),
  starts date,
  ends date,
  active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.news enable row level security;
drop policy if exists "news public read" on public.news;
create policy "news public read" on public.news for select using (active or public.is_admin());
drop policy if exists "news admin write" on public.news;
create policy "news admin write" on public.news for all using (public.is_admin()) with check (public.is_admin());
grant select on public.news to anon, authenticated;
grant insert, update, delete on public.news to authenticated;

-- นับคลิกสินค้า/ข่าว
create or replace function public.track(p_ev text, p_item text, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ev not in ('view','play','dl','kits','cart','aff','news') then return; end if;
  insert into events(ev, item_id, ref) values (p_ev, left(p_item,60), left(p_ref,40));
end $$;

create or replace function public.click_stats(p_ev text, p_days int default 30)
returns table(item_id text, n bigint) language sql stable security definer set search_path = public as $$
  select item_id, count(*) from events
  where public.is_admin() and ev = p_ev and at > now() - make_interval(days => p_days)
  group by 1;
$$;
grant execute on function public.click_stats(text,int) to authenticated;
