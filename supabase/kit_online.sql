-- ชุดออนไลน์ (ซื้อบนเว็บ) · 1 คำสั่งซื้อ = 1 รหัสกลุ่ม เปิดได้ทุกวิชาในชุด · อายุ 1 ปีนับจากใช้ครั้งแรก · ไม่เกิน 3 เครื่อง
-- ฟังก์ชัน shop ออกรหัสเมื่อชำระเงินสำเร็จ (kit_codes: channel 'web', mp_order = เลขคำสั่งซื้อ, kit = รหัสกลุ่ม)
-- ฟังก์ชัน learn ตรวจรหัสกลุ่มด้วย KIT_GROUPS · รันซ้ำได้
-- ลำดับ: รันไฟล์นี้ (สินค้าเป็น hidden) → Deploy shop + learn → เปิดขาย: update public.items set status='published' where kit_group is not null;
alter table public.items add column if not exists kit_group text;

insert into public.items (id, type, title, en, descr, subject, topic, grades, price, thumb, status, sort, sku, kit_group) values
('kit-ent4-all', 'bundle', 'แนวข้อสอบเข้า ม.4 ครบ 5 วิชา · ชุดออนไลน์ (1 รหัส ทุกวิชา)', 'Grade 10 entrance practice — 5 subjects, online set',
 'ทำข้อสอบออนไลน์ วิทย์ คณิต อังกฤษ ไทย สังคม ครบ 5 วิชา ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ · ซื้อแล้วได้ 1 รหัส ใช้ได้ทุกวิชา ส่งทางอีเมลทันทีหลังชำระเงิน · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์',
 'แนวข้อสอบเข้า (ทุกวิชา)', 'แนวข้อสอบเข้า ม.4', '{ม.3}', 299, 'img/kit-ent4-all.jpg', 'hidden', 40, 'MDS-ENT4-ALL5-WEB', 'ent4-all'),
('kit-tu4-all', 'bundle', 'แนวข้อสอบเข้า ม.4 เตรียมอุดม (TU) ครบ 5 วิชา · ชุดออนไลน์ (1 รหัส ทุกวิชา)', 'TU Grade 10 entrance practice — 5 subjects, online set',
 'แนวข้อสอบระดับเข้มข้น สนามแข่งขันสูง วิทย์ คณิต อังกฤษ ไทย สังคม ครบ 5 วิชา ทำออนไลน์ ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ · ซื้อแล้วได้ 1 รหัส ใช้ได้ทุกวิชา ส่งทางอีเมลทันที · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์ · ไม่เกี่ยวข้องกับโรงเรียนหรือหน่วยงานใด',
 'แนวข้อสอบเข้า (ทุกวิชา)', 'แนวข้อสอบเข้า ม.4', '{ม.3}', 299, 'img/kit-tu4-all.jpg', 'hidden', 41, 'MDS-TU4-ALL5-WEB', 'tu4-all'),
('kit-m4-all10', 'bundle', 'แนวข้อสอบเข้า ม.4 ทุกสนาม 10 วิชา (ทั่วไป + TU) · ชุดออนไลน์ (1 รหัส)', 'Grade 10 entrance practice — all 10 sets, online',
 'รวมแนวข้อสอบเข้า ม.4 ทั่วไป 5 วิชา และระดับ TU 5 วิชา ใน 1 รหัส ทำออนไลน์ ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ · ส่งรหัสทางอีเมลทันทีหลังชำระเงิน · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์',
 'แนวข้อสอบเข้า (ทุกวิชา)', 'แนวข้อสอบเข้า ม.4', '{ม.3}', 499, 'img/kit-m4-all10.jpg', 'hidden', 42, 'MDS-M4-ALL10-WEB', 'm4-all10'),
('kit-ent1-all', 'bundle', 'แนวข้อสอบเข้า ม.1 สาธิต ครบ 5 วิชา · ชุดออนไลน์ (1 รหัส ทุกวิชา)', 'Grade 7 demonstration-school entrance practice — 5 subjects, online set',
 'ทำข้อสอบออนไลน์ วิทย์ คณิต อังกฤษ ไทย สังคม ครบ 5 วิชา ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ · ซื้อแล้วได้ 1 รหัส ใช้ได้ทุกวิชา ส่งทางอีเมลทันที · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์ · ไม่เกี่ยวข้องกับโรงเรียนหรือหน่วยงานใด',
 'แนวข้อสอบเข้า (ทุกวิชา)', 'แนวข้อสอบเข้า ม.1', '{ป.6}', 299, 'img/kit-ent1-all.jpg', 'hidden', 43, 'MDS-ENT1-ALL5-WEB', 'ent1-all'),
('kit-sci-m123', 'bundle', 'เก่งวิทย์ ม.1–ม.3 ข้อสอบครบทุกบท · ชุดออนไลน์ (1 รหัส 3 ชั้น)', 'Science Grades 7–9 — all chapters, online set',
 'ข้อสอบวิทยาศาสตร์ ม.1 ม.2 ม.3 ครบทุกบท ทำออนไลน์ ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ พร้อมแล็บจำลองของแต่ละชั้น · ซื้อแล้วได้ 1 รหัส ใช้ได้ทั้ง 3 ชั้น ส่งทางอีเมลทันที · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์',
 'วิทยาศาสตร์และเทคโนโลยี', 'เก่งวิทย์ ม.ต้น', '{ม.1,ม.2,ม.3}', 299, 'img/kit-sci-m123.jpg', 'hidden', 44, 'MDS-SCI-M123-WEB', 'sci-m123'),
('kit-sciep-m123', 'bundle', 'เก่งวิทย์ EP ม.1–ม.3 (English Program) · ชุดออนไลน์ (1 รหัส 3 ชั้น)', 'Science EP Grades 7–9 — all chapters, online set',
 'ข้อสอบวิทยาศาสตร์ภาษาอังกฤษสำหรับห้อง EP ม.1 ม.2 ม.3 ครบทุกบท ทำออนไลน์ ตรวจคะแนนทันที เฉลยอธิบายทุกข้อ พร้อมแล็บจำลอง · ซื้อแล้วได้ 1 รหัส ใช้ได้ทั้ง 3 ชั้น ส่งทางอีเมลทันที · ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก สูงสุด 3 เครื่อง · ไม่มีเล่มพิมพ์',
 'วิทยาศาสตร์และเทคโนโลยี', 'เก่งวิทย์ EP ม.ต้น', '{ม.1,ม.2,ม.3}', 299, 'img/kit-sciep-m123.jpg', 'hidden', 45, 'MDS-SCIEP-M123-WEB', 'sciep-m123')
on conflict (id) do update set title = excluded.title, en = excluded.en, descr = excluded.descr, subject = excluded.subject, topic = excluded.topic,
  grades = excluded.grades, price = excluded.price, thumb = excluded.thumb, sort = excluded.sort, sku = excluded.sku, kit_group = excluded.kit_group, updated_at = now();

select id, price, status, kit_group from public.items where kit_group is not null order by sort;
