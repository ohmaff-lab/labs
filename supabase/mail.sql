-- รอบที่ 3: ระบบอีเมล (Brevo ผ่าน Edge Function "mail")
alter table public.leads add column if not exists token uuid not null default gen_random_uuid();
alter table public.leads add column if not exists mail_status text;     -- sent / queued / error
create index if not exists leads_token_idx on public.leads(token);

create table if not exists public.mail_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,            -- download / promo / test
  email text,
  ok boolean not null default true,
  note text
);
create index if not exists mail_log_at_idx on public.mail_log(at);
alter table public.mail_log enable row level security;
drop policy if exists "mail_log admin read" on public.mail_log;
create policy "mail_log admin read" on public.mail_log for select using (public.is_admin());
grant select on public.mail_log to authenticated;

create table if not exists public.promos (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  subject text not null,
  body text not null,
  status text not null default 'draft' check (status in ('draft','sending','done','stopped')),
  total int not null default 0,
  sent int not null default 0
);
alter table public.promos enable row level security;
drop policy if exists "promos admin all" on public.promos;
create policy "promos admin all" on public.promos for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.promos to authenticated;

create table if not exists public.promo_sends (
  promo_id bigint references public.promos(id) on delete cascade,
  email text not null,
  at timestamptz not null default now(),
  primary key (promo_id, email)
);
alter table public.promo_sends enable row level security;
drop policy if exists "promo_sends admin read" on public.promo_sends;
create policy "promo_sends admin read" on public.promo_sends for select using (public.is_admin());
grant select on public.promo_sends to authenticated;

-- ผู้รับข่าวที่ยังไม่ได้รับโปรนี้ (ไม่ซ้ำอีเมล)
create or replace function public.promo_pending(p_promo bigint, p_limit int)
returns table(email text, name text, token uuid) language sql stable security definer set search_path = public as $$
  select distinct on (lower(l.email)) lower(l.email), l.name, l.token
  from leads l
  where l.consent and not exists (select 1 from leads u where lower(u.email)=lower(l.email) and u.unsubscribed)
    and not exists (select 1 from promo_sends s where s.promo_id=p_promo and s.email=lower(l.email))
  order by lower(l.email), l.created_at desc
  limit p_limit;
$$;
revoke all on function public.promo_pending(bigint,int) from public, anon, authenticated;

create or replace function public.subscriber_count() returns bigint language sql stable security definer set search_path = public as $$
  select count(distinct lower(email)) from leads l where consent and not exists (select 1 from leads u where lower(u.email)=lower(l.email) and u.unsubscribed);
$$;
revoke all on function public.subscriber_count() from public, anon;
grant execute on function public.subscriber_count() to authenticated;

-- โปรเจกต์นี้ปิด auto-grant: ให้สิทธิ์ service_role (Edge Function) เอง
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
