const {chromium}=require('playwright');const fs=require('fs'),path=require('path');
const F=n=>'data:font/woff2;base64,'+fs.readFileSync(path.join(__dirname,'node_modules/@fontsource',n)).toString('base64');
const img=f=>'data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'img',f)).toString('base64');
const tiles=['m1-cell_lab.png','m1-plant_lab.png','m2-body_lab.png','m2-force_lab.png','m3-light_lab.png','m3-space_lab.png','m2-energy_q.png','m3-chem_lab.png'];
const Q=process.argv[2],S=process.argv[3];
const html=`<html><head><style>@font-face{font-family:K;font-weight:800;src:url(${F('kanit/files/kanit-thai-800-normal.woff2')})}@font-face{font-family:K;font-weight:800;src:url(${F('kanit/files/kanit-latin-800-normal.woff2')})}@font-face{font-family:K;font-weight:700;src:url(${F('kanit/files/kanit-thai-700-normal.woff2')})}@font-face{font-family:K;font-weight:700;src:url(${F('kanit/files/kanit-latin-700-normal.woff2')})}
*{box-sizing:border-box}body{margin:0;width:1200px;height:900px;overflow:hidden;background:#fdf3c7;font-family:K;position:relative}
.top{position:absolute;inset:0 0 auto 0;height:390px;background:linear-gradient(135deg,#f5b301,#d97706)}.c1{position:absolute;left:740px;top:30px;width:90px;height:90px;border-radius:50%;background:rgba(255,255,255,.25)}
.pill{position:absolute;left:48px;top:34px;background:#fcd34d;color:#3b2a00;font-weight:700;font-size:26px;padding:8px 18px;border-radius:8px}
h1{position:absolute;left:46px;top:100px;margin:0;color:#fff;font-weight:800;font-size:112px;line-height:1.05;text-shadow:0 5px 0 rgba(0,0,0,.25)}
.sub{position:absolute;left:50px;top:236px;color:#fff;font-weight:700;font-size:34px}
.free{position:absolute;right:46px;top:40px;width:280px;height:280px;border-radius:50%;background:#e11d48;border:8px solid #fff;box-shadow:0 12px 30px rgba(0,0,0,.3);transform:rotate(-8deg);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff}
.free i{font-style:normal;font-size:38px}.free b{font-size:86px;line-height:.95}.free span{background:#111;font-size:26px;padding:3px 16px;border-radius:999px;margin-top:6px}
.grid{position:absolute;left:48px;top:330px;width:1104px;height:490px;background:#fff;border:6px solid #fff;border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.25);display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr;gap:6px;overflow:hidden}
.grid div{background-size:cover;background-position:left top}
.brand{position:absolute;left:50px;bottom:30px;font-size:30px;font-weight:800;color:#b45309}
.bad{position:absolute;right:36px;bottom:26px;display:flex;gap:10px}.bad div{background:#111;color:#fff;font-size:30px;font-weight:700;padding:10px 18px;border-radius:12px}.bad div:first-child{background:#fcd34d;color:#111}
</style></head><body><div class="top"></div><div class="c1"></div><div class="pill">ห้องเรียนออนไลน์ · วิทยาศาสตร์ ม.1–ม.3 · ไทย + EN</div><h1>สมาชิกรายปี</h1><div class="sub">ฉบับเต็มทุกบท 23 บท · ม.1 ม.2 ม.3 · บทใหม่ได้ด้วย</div>
<div class="free"><i>ทุกบท</i><b>299฿</b><span>ต่อปี</span></div>
<div class="grid">${tiles.map(t=>`<div style="background-image:url(${img(t)})"></div>`).join('')}</div>
<div class="brand">ManiDigitalTH</div><div class="bad"><div>${Number(Q).toLocaleString()} ข้อ</div><div>ซิม ${S} ตัว</div><div>ใช้ได้ 3 เครื่อง</div></div></body></html>`;
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1200,height:900}});await p.setContent(html);await p.waitForTimeout(400);await p.screenshot({path:path.join(__dirname,'out','m3-year.jpg'),type:'jpeg',quality:84});await b.close();})();
