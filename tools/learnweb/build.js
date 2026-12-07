// สร้างหน้าห้องเรียนออนไลน์ (learn/<id>.html) + ไฟล์ข้อมูลเต็ม (out/full/<id>.js) จากฉบับเต็ม *-full.html
// node build.js  → out/learn/*.html, out/full/*.js, out/courses.json, out/meta.json
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');
const C = require('./courses.js');
const FREE = { q: 5, learn_topics: 1, vocab: 20, tasks: 2, bal: 5 }, PRICE = 299;
fs.mkdirSync('out/learn', { recursive: true }); fs.mkdirSync('out/full', { recursive: true });

// หาค่าลิเทอรัล (object/array) ที่เริ่มหลัง "name=" ด้วยการนับวงเล็บ (ข้ามสตริง)
function grabLit(s, start) {
  const open = s[start], close = open === '{' ? '}' : ']'; let d = 0, q = null, esc = false;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (q) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === open) d++; else if (c === close) { d--; if (d === 0) return k + 1; }
  }
  throw new Error('unclosed');
}
function cut(code, name) { // ตัด window.NAME=<lit>; ออกจากโค้ด คืน [โค้ดที่เหลือ, ข้อความลิเทอรัล]
  const re = new RegExp('window\\.' + name + '\\s*=\\s*(?=[\\{\\[])'); const m = re.exec(code); if (!m) return [code, null];
  const st = m.index + m[0].length; const en = grabLit(code, st); let e2 = en; while (/[\s;]/.test(code[e2] || '') && e2 < en + 3) e2++;
  return [code.slice(0, m.index) + code.slice(e2), code.slice(st, en)];
}
function stripLab(b64) { // แล็บสำหรับโหมดทดลอง: ไม่มีภาพ/วิดีโอ Freepik และไม่มีเสียงบรรยาย
  let h = Buffer.from(b64, 'base64').toString('utf8');
  for (const nm of ['MEDIA_LAB']) { const r = cut(h, nm); if (r[1] != null) { const m = new RegExp('window\\.' + nm).exec(h); h = h.slice(0, m.index) + 'window.' + nm + '={};' + r[0].slice(m.index); } }
  for (const nm of ['NARR_PACK', 'NARR']) { const m = new RegExp('window\\.' + nm + '\\s*=\\s*[\\{\\[]').exec(h); if (m) { const r = cut(h, nm); h = h.slice(0, m.index) + 'window.' + nm + '=null;' + r[0].slice(m.index); } }
  h = h.replace(/data:(image|video|audio)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{2000,}/g, '');
  return Buffer.from(h, 'utf8').toString('base64');
}
function trimFree(B) {
  B = JSON.parse(JSON.stringify(B));
  const total = B.topics.reduce((a, t) => a + t.q.length, 0);
  const lock = [`<div class="mlock"><b>🔒 บทติวหัวข้อนี้สำหรับสมาชิก</b><br>สมาชิกรายปีปลดล็อกทุกหัวข้อ ทุกบท ม.1–ม.3<br><a class="btn" href="./#buy">สมัครสมาชิก ${PRICE} บาท/ปี</a> <a class="btn ghost" href="./#login">เข้าสู่ระบบ</a></div>`,
    `<div class="mlock"><b>🔒 Members only</b><br>A yearly membership unlocks every topic and every unit for Grades 7–9<br><a class="btn" href="./#buy">Join — ${PRICE} THB / year</a> <a class="btn ghost" href="./#login">Log in</a></div>`];
  B.free = { q: FREE.q, total, topics: B.topics.map(t => t.q.length) };
  B.topics.forEach((t, i) => { t.q = t.q.slice(0, Math.max(1, FREE.q)); if (i >= FREE.learn_topics) { t.learn = lock; ['ltab', 'lbio', 'lmed', 'lfig', 'mist'].forEach(k => delete t[k]); } });
  B.vocab = B.vocab.slice(0, Math.max(4, FREE.vocab));
  if (B.sims) B.sims.forEach(s => s.tasks = (s.tasks || []).slice(0, FREE.tasks));
  if (B.simTasks) B.simTasks = B.simTasks.slice(0, FREE.tasks);
  if (B.balance) B.balance = B.balance.slice(0, Math.max(1, FREE.bal));
  return B;
}
const esc = s => String(s).replace(/</g, '\\u003c');
const meta = [];
for (const c of C) {
  const s = fs.readFileSync('src/' + c.src, 'utf8');
  let head = s.slice(0, s.indexOf('<script'));
  head = head.replace(/ · ฉบับเต็ม · /, ' · ห้องเรียนออนไลน์ · ');
  head = /name="robots"/.test(head) ? head.replace(/(<meta name="robots"[^>]*>)/, '$1<link rel="stylesheet" href="gate.css">') : head.replace('</head>', '<meta name="robots" content="noindex"><link rel="stylesheet" href="gate.css"></head>');
  if (!/gate\.css/.test(head)) head = head.replace(/(<title>)/, '<link rel="stylesheet" href="gate.css">$1');
  const tailAll = s.slice(s.lastIndexOf('</script>') + 9);
  const blocks = []; const re = /<script([^>]*)>([\s\S]*?)<\/script>/g; let m, last = 0; const between = [];
  while ((m = re.exec(s))) { between.push(s.slice(last, m.index)); blocks.push({ attr: m[1], code: m[2] }); last = re.lastIndex; }
  between.push(s.slice(last));
  const assets = {}; let dataCode = null;
  blocks.forEach(b => {
    for (const nm of ['SIMS', 'IMGS', 'MEDIA']) { const r = cut(b.code, nm); if (r[1] != null) { assets[nm] = r[1]; b.code = r[0]; b.had = (b.had || []).concat(nm); } }
    if (/\bvar BOOK\s*=/.test(b.code)) { if (/เครื่องเล่นเกมข้อสอบ/.test(b.code)) throw new Error(c.id + ': data+game in one script'); dataCode = b.code; b.kind = 'data'; }
    else if (/เครื่องเล่นเกมข้อสอบ|กรอบโปรโมชันของร้าน|function setLang/.test(b.code)) b.kind = 'run';
    else b.kind = 'keep';
  });
  if (!dataCode) throw new Error(c.id + ': no BOOK');
  const ctx = { window: {}, console }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext('var IMGS={},MEDIA={},SIMS=[],BIO={IP:{}};' + dataCode + ';this.__B=BOOK;this.__IP=BIO.IP;', ctx, { timeout: 5000 });
  const B = ctx.__B, IP = JSON.parse(JSON.stringify(ctx.__IP || {}));
  // ไฟล์ข้อมูลเต็ม
  let full = 'window.BOOK=' + JSON.stringify(B) + ';';
  if (assets.IMGS) full += '\nwindow.IMGS=' + JSON.stringify(vm.runInNewContext('('+assets.IMGS+')')) + ';';
  if (assets.MEDIA) full += '\nwindow.MEDIA=' + JSON.stringify(vm.runInNewContext('('+assets.MEDIA+')')) + ';';
  let sims = [];
  if (assets.SIMS) { sims = vm.runInNewContext('('+assets.SIMS+')'); full += '\nwindow.SIMS=' + JSON.stringify(sims) + ';'; }
  const ver = crypto.createHash('sha256').update(full).digest('hex').slice(0, 12);
  fs.writeFileSync('out/full/' + c.id + '.js', full);
  // หน้าเว็บ
  const freeSims = sims.map(stripLab);
  let page = head;
  blocks.forEach((b, i) => {
    page += between[i];
    if (b.had) page += '<script>window.IMGS={};window.MEDIA={};window.SIMS=' + JSON.stringify(freeSims) + ';</script>';
    if (b.kind === 'data' && Object.keys(IP).length) page += '<script>if(window.BIO){BIO.IP=Object.assign(BIO.IP||{},' + esc(JSON.stringify(IP)) + ')}</script>';
    if (b.kind === 'data') page += '<script type="text/x-mdth" id="mdthFree">window.BOOK=' + esc(JSON.stringify(trimFree(B))) + ';</script>';
    else if (b.kind === 'run') { if (b.code.trim()) page += '<script type="text/x-mdth" class="mdthRun">' + b.code + '</script>'; }
    else if (b.code.trim()) page += '<script' + b.attr + '>' + b.code + '</script>';
  });
  let rest = between[blocks.length];
  const add = '<script>window.MDTH_UNIT=' + JSON.stringify(c.id) + ';window.MDTH_VER=' + JSON.stringify(ver) + ';</script><script src="../config.js"></script><script src="gate.js"></script>\n';
  page = page.replace(/ฉบับเต็ม สำหรับผู้ซื้อ 1 ท่าน/g, 'สมาชิก ManiDigitalTH');
  rest = rest.replace(/ฉบับเต็ม สำหรับผู้ซื้อ 1 ท่าน/g, 'สมาชิก ManiDigitalTH');
  rest = rest.includes('</body>') ? rest.replace('</body>', add + '</body>') : rest + add;
  page += rest;
  // ลิงก์โปรในหน้าเดิมชี้ from=<id ฉบับเต็ม> ให้คงไว้
  fs.writeFileSync('out/learn/' + c.id + '.html', page);
  const q = B.topics.reduce((a, t) => a + t.q.length, 0);
  meta.push({ id: c.id, unit: c.unit, ic: c.ic, title: [c.title || B.title[0], c.en || B.title[1]], grade: c.grade, topics: B.topics.length, q, vocab: B.vocab.length, sims: sims.length, ver, page: c.id + '.html', sort: c.sort, src: c.src, fullMB: +(full.length / 1048576).toFixed(1), pageKB: Math.round(page.length / 1024), hasBal: !!(B.balance && B.balance.length) });
  console.log(c.id, 'q', q, 'sims', sims.length, 'full', (full.length / 1048576).toFixed(1) + 'MB', 'page', Math.round(page.length / 1024) + 'KB', 'kinds', blocks.map(b => b.kind + (b.had ? '+' + b.had.join('+') : '')).join(','));
}
fs.writeFileSync('out/meta.json', JSON.stringify(meta, null, 1));
fs.writeFileSync('out/courses.json', JSON.stringify({ plan: { id: 'm3-year', price: PRICE, days: 365 }, courses: meta.map(({ src, fullMB, pageKB, hasBal, ...x }) => x) }, null, 1));
