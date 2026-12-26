-- ยอดขายแพลตฟอร์ม (TikTok / Shopee / Lazada / Thaimart) จากสคริปต์พิมพ์ตามออเดอร์ · 27 ธ.ค. 2026
-- เขียนโดย Edge Function learn (pod_issue / pod_order / pod_cancel ด้วย service role) · อ่านในหลังบ้านผ่าน action mp_sales
create table if not exists public.mp_orders (
  channel text not null,
  mp_order text not null,
  shop text,
  amount numeric,            -- ยอดที่ลูกค้าจ่ายจริงจาก BigSeller (ถ้าสคริปต์ส่งมา) · ว่าง = หลังบ้านประมาณจากราคา SKU
  currency text default 'THB',
  status text default 'issued',  -- issued / printed / canceled
  tracking text,
  carrier text,
  lines jsonb,               -- [{sku, qty}] จาก BigSeller
  ordered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (channel, mp_order)
);
alter table public.mp_orders enable row level security;
grant all on public.mp_orders to service_role;
-- ราคาอ้างอิงต่อ SKU (แก้ได้ในหลังบ้าน) ใช้ประมาณยอดเมื่อไม่มี amount
insert into public.settings (key, value) values ('mp_prices', '{"MDS-ENT1-MATH":129,"MDS-ENT1-SCI":129,"MDS-ENT1-ENG":129,"MDS-ENT1-THA":129,"MDS-ENT1-SOC":129,"MDS-ENT1-ALL5":499,"MDS-ENT4-MATH":129,"MDS-ENT4-SCI":129,"MDS-ENT4-ENG":129,"MDS-ENT4-THA":129,"MDS-ENT4-SOC":129,"MDS-ENT4-ALL5":559,"MDS-TU4-ALL5":569,"MDS-M4-ALL10":999}'::jsonb)
on conflict (key) do nothing;
select count(*) as mp_orders_rows from public.mp_orders;
