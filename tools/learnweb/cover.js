// สร้างภาพปกสินค้า img/learn-<id>.jpg (1200×900) จากภาพแล็บ + หน้าข้อสอบ
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');const C=require('../courses.js');
const F=n=>'data:font/woff2;base64,'+fs.readFileSync(path.join(__dirname,'node_modules/@fontsource',n)).toString('base64');
const fonts=`@font-face{font-family:K;font-weight:800;src:url(${F('kanit/files/kanit-thai-800-normal.woff2')})}@font-face{font-family:K;font-weight:800;src:url(${F('kanit/files/kanit-latin-800-normal.woff2')})}
@font-face{font-family:K;font-weight:700;src:url(${F('kanit/files/kanit-thai-700-normal.woff2')})}@font-face{font-family:K;font-weight:700;src:url(${F('kanit/files/kanit-latin-700-normal.woff2')})}
@font-face{font-family:S;font-weight:500;src:url(${F('sarabun/files/sarabun-thai-500-normal.woff2')})}`;
const TH={'ม.1':['#f97316','#c2410c','#ffedd5'],'ม.2':['#7c3aed','#4c1d95','#ede9fe'],'ม.3':['#14b8a6','#0f766e','#ccfbf1']};
const img=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1200,height:900}});fs.mkdirSync(path.join(__dirname,'out'),{recursive:true});
for(const c of C.filter(c=>!process.argv[2]||process.argv.slice(2).includes(c.id))){
 const d=path.join(__dirname,'img',c.id);if(!fs.existsSync(d+'.json')){console.log('skip',c.id);continue}
 const I=JSON.parse(fs.readFileSync(d+'.json'));const [a,a2,bg]=TH[c.grade];
 const tl=c.title.length, fs1=tl<=12?112:tl<=16?92:tl<=24?74:tl<=28?64:54;
 let sub='';for(const t of I.top.map(t=>t.replace(/\s*\(.*?\)\s*/g,'').split(/[:·]/)[0].trim())){const n=sub?sub+' · '+t:t;if(n.length>46&&sub)break;sub=n}
 const html=`<html><head><style>${fonts}*{box-sizing:border-box}body{margin:0;width:1200px;height:900px;overflow:hidden;background:${bg};font-family:K,sans-serif;position:relative}
 .top{position:absolute;inset:0 0 auto 0;height:390px;background:linear-gradient(135deg,${a},${a2})}
 .c1{position:absolute;right:-90px;top:-120px;width:420px;height:420px;border-radius:50%;background:rgba(255,255,255,.12)}
 .c2{position:absolute;left:-80px;top:280px;width:220px;height:220px;border-radius:50%;background:rgba(255,255,255,.1)}
 .pill{position:absolute;left:48px;top:34px;background:#fcd34d;color:#3b2a00;font-weight:700;font-size:26px;padding:8px 18px;border-radius:8px}
 h1{position:absolute;left:46px;top:100px;white-space:nowrap;margin:0;color:#fff;font-weight:800;font-size:${fs1}px;line-height:1.08;width:780px;text-shadow:0 5px 0 rgba(0,0,0,.28)}
 .sub{position:absolute;left:50px;top:${100+fs1*1.22+6}px;color:#fff;font-family:S,K;font-size:30px;font-weight:500;width:760px;opacity:.95}
 .free{position:absolute;right:46px;top:40px;width:270px;height:270px;border-radius:50%;background:#e11d48;border:8px solid #fff;box-shadow:0 12px 30px rgba(0,0,0,.3);transform:rotate(-8deg);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff}
 .free b{font-size:96px;line-height:.95}.free i{font-style:normal;font-size:34px}.free span{background:#111;font-size:22px;padding:3px 14px;border-radius:999px;margin-top:6px}
 .lab{position:absolute;left:48px;top:330px;width:760px;border-radius:14px;border:6px solid #fff;box-shadow:0 18px 40px rgba(0,0,0,.25);overflow:hidden;background:#fff}
 .lab img{display:block;width:100%}
 .q{position:absolute;right:46px;top:470px;width:400px;border-radius:12px;border:5px solid #fff;box-shadow:0 18px 40px rgba(0,0,0,.35);transform:rotate(4deg);overflow:hidden}.q img{display:block;width:100%}
 .unit{position:absolute;left:50px;bottom:26px;font-size:30px;font-weight:800;color:${a2}}
 .bad{position:absolute;right:36px;bottom:26px;display:flex;gap:10px}.bad div{background:#111;color:#fff;font-size:30px;font-weight:700;padding:10px 18px;border-radius:12px}.bad div:first-child{background:#fcd34d;color:#111}
 </style></head><body><div class="top"></div><div class="c1"></div><div class="c2"></div>
 <div class="pill">วิทยาศาสตร์ ${c.grade} · ฉบับเต็ม · ไทย + EN</div><h1>${c.title}</h1><div class="sub">${sub}</div>
 <div class="free"><i>ทดลองเล่น</i><b>ฟรี</b><span>ไม่ต้องสมัคร</span></div>
 <div class="lab"><img src="${img(d+'_lab.png')}"></div><div class="q"><img src="${img(d+'_q.png')}"></div>
 <div class="unit">บทที่ ${c.unit}</div><div class="bad"><div>${I.q} ข้อ</div>${I.s?`<div>ซิม ${I.s}</div>`:''}<div>ศัพท์ ${I.v}</div></div></body></html>`;
 await p.setContent(html);await p.waitForTimeout(300);await p.screenshot({path:path.join(__dirname,'out','learn-'+c.id+'.jpg'),type:'jpeg',quality:84});console.log('cover',c.id);}
await b.close();})();
