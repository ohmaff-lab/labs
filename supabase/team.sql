-- รอบที่ 5: บัญชีย่อย (ทีมงาน) + สิทธิ์รายแท็บ
-- สิทธิ์: orders, items, leads, aff, news, mail, settings  (owner = ทุกอย่าง + จัดการทีม)

alter table public.admins add column if not exists role text not null default 'staff' check (role in ('owner','staff'));
alter table public.admins add column if not exists perms text[] not null default '{}';
alter table public.admins add column if not exists email text;
alter table public.admins add column if not exists name text;
update public.admins a set role = 'owner', email = u.email from auth.users u
  where u.id = a.user_id and a.role <> 'owner' and (select count(*) from public.admins) = 1;

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and (role = 'owner' or p = any(perms)));
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and role = 'owner');
$$;
grant execute on function public.has_perm(text), public.is_owner() to authenticated;

-- ข้อมูลของฉัน (หน้า login ใช้ดูสิทธิ์)
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('role', role, 'perms', perms, 'name', name) from public.admins where user_id = auth.uid();
$$;
grant execute on function public.my_access() to authenticated;

-- นโยบายเขียนตามสิทธิ์
drop policy if exists "items admin write" on public.items;
create policy "items admin write" on public.items for all using (public.has_perm('items')) with check (public.has_perm('items'));

drop policy if exists "settings admin write" on public.settings;
create policy "settings admin write" on public.settings for all
  using (public.has_perm(case when key in ('aff_rank','sim_keywords') then 'aff' else 'settings' end))
  with check (public.has_perm(case when key in ('aff_rank','sim_keywords') then 'aff' else 'settings' end));

drop policy if exists "leads admin all" on public.leads;
create policy "leads admin all" on public.leads for all using (public.has_perm('leads')) with check (public.has_perm('leads'));

drop policy if exists "orders admin all" on public.orders;
create policy "orders admin all" on public.orders for all using (public.has_perm('orders')) with check (public.has_perm('orders'));

drop policy if exists "aff admin write" on public.aff_items;
create policy "aff admin write" on public.aff_items for all using (public.has_perm('aff')) with check (public.has_perm('aff'));

drop policy if exists "news admin write" on public.news;
create policy "news admin write" on public.news for all using (public.has_perm('news')) with check (public.has_perm('news'));

drop policy if exists "promos admin all" on public.promos;
create policy "promos admin all" on public.promos for all using (public.has_perm('mail')) with check (public.has_perm('mail'));

drop policy if exists "products admin all" on storage.objects;
create policy "products admin all" on storage.objects for all using (bucket_id = 'products' and public.has_perm('items')) with check (bucket_id = 'products' and public.has_perm('items'));
drop policy if exists "slips admin read" on storage.objects;
create policy "slips admin read" on storage.objects for select using (bucket_id = 'slips' and public.has_perm('orders'));

-- ทีม: เจ้าของอ่านรายชื่อทั้งหมด (แก้ไขผ่าน Edge Function "team")
drop policy if exists "admins read self" on public.admins;
create policy "admins read self" on public.admins for select using (user_id = auth.uid() or public.is_owner());
