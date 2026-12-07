// ถ่ายภาพแล็บตัวแรก + หน้าข้อสอบ ของแต่ละบท (โหมดสมาชิก)
const {chromium}=require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const root='/home/claude/learn2/test';
const srv=http.createServer((q,r)=>{let p=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(p)){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html'});fs.createReadStream(p).pipe(r)}).listen(8767);
(async()=>{const b=await chromium.launch();fs.mkdirSync('cover/img',{recursive:true});
for(const id of process.argv.slice(2)){const p=await b.newPage({viewport:{width:1280,height:820}});
await p.goto('http://localhost:8767/learn/m_'+id+'.html');await p.waitForTimeout(4000);
await p.evaluate(()=>document.querySelector('[data-go=sim][data-s="0"]').click());await p.waitForTimeout(3500);
let fr=null;for(const f of await p.$$('iframe')){const bb=await f.boundingBox();if(bb&&bb.width>400){fr=f;break}}if(fr){await fr.scrollIntoViewIfNeeded();await p.waitForTimeout(800);await fr.screenshot({path:'cover/img/'+id+'_lab.png'});}
await p.goto('http://localhost:8767/learn/m_'+id+'.html');await p.waitForTimeout(3500);
const q=await p.$$('[data-go=practice][data-t]');if(q.length){await q[0].click();await p.waitForTimeout(1500);}
await p.setViewportSize({width:760,height:620});await p.waitForTimeout(500);await p.screenshot({path:'cover/img/'+id+'_q.png'});
const info=await p.evaluate(()=>({t:BOOK.title,top:BOOK.topics.map(t=>t.title[0]),q:BOOK.topics.reduce((a,t)=>a+t.q.length,0),v:BOOK.vocab.length,s:(window.SIMS||[]).length,brand:(document.querySelector('header h1,.brand,h1')||{}).textContent||''}));
fs.writeFileSync('cover/img/'+id+'.json',JSON.stringify(info));console.log(id,!!fr,info.q);await p.close();}
await b.close();srv.close();})();
