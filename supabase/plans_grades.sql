-- ManiDigitalTH — บัตรสมาชิกแยกชั้น ม.1 / ม.2 / ม.3 + บัตรอัปเกรดเป็นครบทุกชั้น (13 ธ.ค. 2026)
-- รันใน SQL Editor ครั้งเดียว (รันซ้ำได้ · ไม่มีคำสั่งลบข้อมูล)
-- กติกา: สิทธิ์เข้าบทเรียนดูจาก "ชั้น" ของบท (courses.grade) ว่าอยู่ใน plans.grades ของสมาชิกที่ยังไม่หมดอายุหรือไม่
--        อีเมลเดียวมีได้หลายแผน (memberships unique(email, plan) อยู่แล้ว)
--        บัตรอัปเกรด (kind = 'upgrade') เปิดครบทุกชั้นถึงวันหมดอายุของบัตรชั้นเดิม (ต้องมีบัตรชั้นที่ยังไม่หมดอายุ)

alter table public.plans add column if not exists kind text not null default 'year';
alter table public.plans drop constraint if exists plans_kind_check;
alter table public.plans add constraint plans_kind_check check (kind in ('year', 'upgrade'));
alter table public.items add column if not exists sku text;   -- รหัส Merchant SKU (BigSeller) พิมพ์บนบัตร

-- แผนเดิม = ครบทุกชั้น ม.1–ม.3 · ราคาเว็บเท่าราคาตลาด (ผู้ใช้ตัดสิน 13 ธ.ค. 11:37): ชั้น 249 · รวม 399 · อัปเกรด 179
update public.plans set grades = '{ม.1,ม.2,ม.3}', price = 399, name = 'สมาชิกรายปี ม.1–ม.3 (ครบทุกชั้น)', updated_at = now() where id = 'm3-year';

insert into public.plans (id, name, price, days, grades, kind) values
  ('g1-year', 'สมาชิกรายปี ม.1', 249, 365, '{ม.1}', 'year'),
  ('g2-year', 'สมาชิกรายปี ม.2', 249, 365, '{ม.2}', 'year'),
  ('g3-year', 'สมาชิกรายปี ม.3', 249, 365, '{ม.3}', 'year'),
  ('up-all',  'อัปเกรดเป็นครบทุกชั้น ม.1–ม.3', 179, 0, '{ม.1,ม.2,ม.3}', 'upgrade')
on conflict (id) do update set grades = excluded.grades, kind = excluded.kind, price = excluded.price;

-- สินค้า (บัตรชั้นขายบนเว็บได้ · บัตรอัปเกรดซ่อนจากหน้าร้าน ซื้อผ่านหน้าห้องเรียน/แลกโค้ดเท่านั้น)
insert into public.items (id, type, title, en, descr, subject, grades, price, status, plan, sort, sku)
select v.id, 'membership', v.title, v.en, v.descr, 'วิทยาศาสตร์และเทคโนโลยี', v.grades::text[], v.price, v.status, v.id, v.sort, v.sku
from (values
  ('g1-year', 'สมาชิกห้องเรียนออนไลน์ ม.1 รายปี', 'Grade 7 online classroom — yearly membership', 'เรียนวิทยาศาสตร์ ม.1 ครบทุกบทบนเว็บ: บทติว ข้อสอบพร้อมคำอธิบาย บอส แล็บจำลองพร้อมภารกิจ คำศัพท์ 2 ภาษา · ใช้ได้ 365 วัน สูงสุด 3 เครื่อง', '{ม.1}', 249, 'published', 2, 'MDS-M1-1Y'),
  ('g2-year', 'สมาชิกห้องเรียนออนไลน์ ม.2 รายปี', 'Grade 8 online classroom — yearly membership', 'เรียนวิทยาศาสตร์ ม.2 ครบทุกบทบนเว็บ: บทติว ข้อสอบพร้อมคำอธิบาย บอส แล็บจำลองพร้อมภารกิจ คำศัพท์ 2 ภาษา · ใช้ได้ 365 วัน สูงสุด 3 เครื่อง', '{ม.2}', 249, 'published', 3, 'MDS-M2-1Y'),
  ('g3-year', 'สมาชิกห้องเรียนออนไลน์ ม.3 รายปี', 'Grade 9 online classroom — yearly membership', 'เรียนวิทยาศาสตร์ ม.3 ครบทุกบทบนเว็บ: บทติว ข้อสอบพร้อมคำอธิบาย บอส แล็บจำลองพร้อมภารกิจ คำศัพท์ 2 ภาษา · ใช้ได้ 365 วัน สูงสุด 3 เครื่อง', '{ม.3}', 249, 'published', 4, 'MDS-M3-1Y'),
  ('up-all',  'อัปเกรดสมาชิกเป็นครบทุกชั้น ม.1–ม.3', 'Upgrade to all grades (Grade 7–9)', 'สำหรับผู้มีบัตรสมาชิกชั้นใดชั้นหนึ่งที่ยังไม่หมดอายุ · เปิดครบทุกบท ม.1–ม.3 ถึงวันหมดอายุของบัตรเดิม', '{ม.1,ม.2,ม.3}', 179, 'hidden', 5, 'MDS-UPG-ALL')
) as v(id, title, en, descr, grades, price, status, sort, sku)
where not exists (select 1 from public.items i where i.id = v.id);

update public.items set price = 249 where id in ('g1-year','g2-year','g3-year');
update public.items set price = 179 where id = 'up-all';
update public.items set price = 399, sku = 'MDS-ALL-1Y', title = 'สมาชิกห้องเรียนออนไลน์ ม.1–ม.3 รายปี (ครบทุกชั้น)', grades = '{ม.1,ม.2,ม.3}' where id = 'm3-year';
update public.items set sku = 'MDS-M1-1Y' where id = 'g1-year' and sku is null;
update public.items set sku = 'MDS-M2-1Y' where id = 'g2-year' and sku is null;
update public.items set sku = 'MDS-M3-1Y' where id = 'g3-year' and sku is null;
update public.items set sku = 'MDS-UPG-ALL' where id = 'up-all' and sku is null;

-- ตรวจผล

-- ===== ห้องผู้ซื้อชุดติวพิมพ์ (kit) — เปิดด้วยรหัสที่พิมพ์ในเล่ม (เก็บเฉพาะ SHA-256 · ไม่มี policy = อ่านได้เฉพาะ Edge Function) =====
create table if not exists public.kits (
  id text primary key,            -- เช่น m3
  title text not null,
  code_hash text not null,        -- sha256 ของรหัสในเล่ม (ตัวพิมพ์ใหญ่)
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.kits enable row level security;
grant all on public.kits to service_role;
insert into public.kits (id, title, code_hash) values ('m3', 'ชุดติวพิมพ์ วิทยาศาสตร์ ม.3', '<SHA256 ของรหัสในเล่ม — ไม่เก็บใน repo สาธารณะ>')
on conflict (id) do update set code_hash = excluded.code_hash, title = excluded.title, updated_at = now();

-- ตรวจผล
select p.id, p.name, p.price, p.days, p.grades, p.kind, i.status, i.sku from public.plans p left join public.items i on i.plan = p.id order by p.id;
select id, title, active, left(code_hash,8) as hash8 from public.kits;
