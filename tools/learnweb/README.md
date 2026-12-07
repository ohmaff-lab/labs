# learnweb — สร้างหน้าห้องเรียนออนไลน์จากฉบับเต็ม
- `node build.js` อ่าน src/*-full.html → out/learn/<id>.html (หน้าเว็บ: ชุดทดลอง + แล็บไม่มีภาพ/เสียง) + out/full/<id>.js (ข้อมูลเต็ม **ห้ามลง repo** อัปโหลดเข้า bucket courses ผ่านหลังบ้าน)
- รูปแบบไฟล์ข้อมูลเต็ม: `window.BOOK=<json>;` + บรรทัด `\nwindow.IMGS=` / `\nwindow.MEDIA=` / `\nwindow.SIMS=` (ถ้ามี)
- ภาพปก: shots.js (ถ่ายแล็บ+ข้อสอบ) → cover.js (ต้องมี @fontsource/kanit, @fontsource/sarabun)
