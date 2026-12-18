-- ประเภทสินค้าใหม่ "ข้อสอบเข้า" (entrance) · รันซ้ำได้
alter table public.items drop constraint if exists items_type_check;
alter table public.items add constraint items_type_check check (type in ('worksheet','exam','entrance','sim','bundle','membership'));
update public.items set type = 'entrance', updated_at = now() where id in ('kit-ent4-all','kit-tu4-all','kit-m4-all10','kit-ent1-all');
-- ถ้าตั้งค่าประเภทไว้ในหลังบ้าน (settings.types) ให้เพิ่ม entrance ต่อจาก exam
update public.settings set value = (
  select jsonb_agg(e order by o) from (
    select e, o from jsonb_array_elements(value) with ordinality t(e, o)
    union all select '{"id":"entrance","name":"ข้อสอบเข้า","icon":"🎯"}'::jsonb, 2.5
  ) x)
where key = 'types' and jsonb_typeof(value) = 'array' and not value @> '[{"id":"entrance"}]';
select id, type, status from public.items where kit_group is not null order by sort;
