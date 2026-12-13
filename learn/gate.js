/* ManiDigitalTH ห้องเรียนออนไลน์ — ตัวโหลดเกม: สมาชิกได้ข้อมูลเต็มจากเซิร์ฟเวอร์ (ตรวจสิทธิ์) · คนทั่วไปเล่นโหมดทดลองฟรี
   ข้อมูลเต็มเก็บแคชในเครื่อง (IndexedDB) เล่นต่อแบบออฟไลน์ได้ 7 วัน */
(function () {
  var C = window.MDTH || {}, SB = C.url, AK = C.anon, UNIT = window.MDTH_UNIT;
  var SK = 'sb-' + (SB || '').replace(/^https:\/\/|\.supabase\.co.*$/g, '') + '-auth-token';
  var CACHE_DAYS = 7, PRICE = 249, BUYP = '', GRADE = '', CFG = { boss: false, exam: false, sim_presets: 3, sim_save: false, sim_print: false };
  function $(s) { return document.querySelector(s) }
  function sess() { try { return JSON.parse(localStorage.getItem(SK) || 'null') } catch (e) { return null } }
  function save(j) { j.expires_at = j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600); try { localStorage.setItem(SK, JSON.stringify(j)) } catch (e) {} }
  function dev() { var d; try { d = localStorage.getItem('mdth-dev'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem('mdth-dev', d) } } catch (e) { d = 'nostore' } return d }
  async function token() {
    var s = sess(); if (!s || !s.refresh_token) return null;
    if (s.expires_at && s.expires_at * 1000 > Date.now() + 60000) return s.access_token;
    var r = await fetch(SB + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: AK, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
    if (!r.ok) { if (r.status === 400 || r.status === 401) { try { localStorage.removeItem(SK) } catch (e) {} } throw new Error('refresh ' + r.status) }
    var j = await r.json(); save(j); return j.access_token;
  }
  // ---- IndexedDB แคชข้อมูลเต็ม ----
  function idb() { return new Promise(function (ok, no) { try { var q = indexedDB.open('mdth-learn', 1); q.onupgradeneeded = function () { q.result.createObjectStore('full') }; q.onsuccess = function () { ok(q.result) }; q.onerror = function () { no(q.error) } } catch (e) { no(e) } }) }
  async function cget(k) { try { var d = await idb(); return await new Promise(function (ok) { var r = d.transaction('full').objectStore('full').get(k); r.onsuccess = function () { ok(r.result || null) }; r.onerror = function () { ok(null) } }) } catch (e) { return null } }
  async function cput(k, v) { try { var d = await idb(); d.transaction('full', 'readwrite').objectStore('full').put(v, k) } catch (e) {} }
  async function cdel(k) { try { var d = await idb(); d.transaction('full', 'readwrite').objectStore('full').delete(k) } catch (e) {} }

  async function getFull() {
    var s = sess(); if (!s) return { st: 'guest' };
    var em = s.user && s.user.email, c = await cget(UNIT);
    if (c && c.email !== em) { c = null; await cdel(UNIT) }
    try {
      var t = await token(); if (!t) return { st: 'guest' };
      var r = await fetch(SB + '/functions/v1/learn', { method: 'POST', headers: { apikey: AK, authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'data', unit: UNIT, device: dev(), ver: c && c.ver, url: 1 }) });
      var j = await r.json().catch(function () { return {} });
      if (!r.ok) { if (r.status === 403 || r.status === 409) await cdel(UNIT); if (j.plan) BUYP = j.plan; if (j.grade) GRADE = j.grade; if (j.price) PRICE = j.price; return { st: j.error || 'error', email: em, until: j.until, devices: j.devices } }
      if (j.same && c) { c.exp = Date.now() + CACHE_DAYS * 864e5; c.until = j.until; await cput(UNIT, c); return { st: 'member', js: c.js, until: j.until, email: em } }
      if (!j.js && j.url) { var m = $('#sMenu'); if (m) m.innerHTML = '<p style="text-align:center;opacity:.7;padding:40px 0">กำลังโหลดชุดเต็ม (ครั้งแรกอาจใช้เวลาสักครู่)…</p>'; var fr2 = await fetch(j.url); if (!fr2.ok) throw new Error('file ' + fr2.status); j.js = await fr2.text() }
      var v = { js: j.js, ver: j.ver, email: em, until: j.until, exp: Date.now() + CACHE_DAYS * 864e5 }; await cput(UNIT, v);
      return { st: 'member', js: j.js, until: j.until, email: em };
    } catch (e) {
      if (c && c.exp > Date.now() && (!c.until || new Date(c.until) > new Date())) return { st: 'member', js: c.js, until: c.until, email: em, offline: true };
      return { st: 'offline', email: em };
    }
  }
  // โหมดฟรี: ขอชุดทดลองจากเซิร์ฟเวอร์ (หลังบ้านกำหนดได้ว่าเปิดฟรีกี่ข้อ/หัวข้อ) · ไม่ได้ → ใช้ชุดสำรองในหน้า
  async function getFree() {
    try {
      var r = await fetch(SB + '/functions/v1/learn', { method: 'POST', headers: { apikey: AK, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'free', unit: UNIT }) });
      var j = await r.json(); if (!r.ok || !j.js) throw 0;
      cput('free:' + UNIT, { js: j.js, cfg: j.cfg }); return j;
    } catch (e) { var c = await cget('free:' + UNIT); return c || { js: $('#mdthFree').textContent, cfg: null } }
  }

  // ซิมในโหมดทดลอง: เปิดเฉพาะ N ตัวอย่างแรก · ล็อกบันทึก/เปิดไฟล์/รูปภาพ/พิมพ์ (ตั้งค่าได้ในหลังบ้าน)
  var SIMLOCK = "(function(){var N=__N__,SAVE=__S__,PRINT=__P__,PR=__PR__,BUY='https://manidigitalth.com/learn/#buy';" +
    "function note(t){var d=document.getElementById('mdlk');if(!d){d=document.createElement('div');d.id='mdlk';d.style.cssText='position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;border:1px solid #fbbf24;border-radius:12px;padding:10px 14px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.45);max-width:92%;text-align:center';document.body.appendChild(d)}d.innerHTML='🔒 '+t+'<br><a href=\"'+BUY+'\" target=\"_top\" style=\"color:#fbbf24;font-weight:700\">สมัครสมาชิก '+PR+' บาท/ปี</a>';d.style.display='block';clearTimeout(d._t);d._t=setTimeout(function(){d.style.display='none'},6000)}" +
    "function lockSel(){var s=document.getElementById('preset');if(!s)return;[].forEach.call(s.options,function(o,i){if(i>N&&o.value!==''&&!/🔒$/.test(o.textContent))o.textContent+=' 🔒'})}" +
    "document.addEventListener('change',function(e){var s=e.target;if(!s||s.id!=='preset')return;if(s.selectedIndex>N){e.stopImmediatePropagation();s.selectedIndex=0;note('ตัวอย่างนี้สำหรับสมาชิก (ทดลองฟรีได้ '+N+' ตัวอย่างแรก)')}},true);" +
    "var B={bSave:SAVE,bOpen:SAVE,bPng:SAVE,bPrint:PRINT};" +
    "document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('button');if(!b||!(b.id in B)||B[b.id])return;e.stopImmediatePropagation();e.preventDefault();note((b.id==='bPrint'?'การพิมพ์':'การบันทึก/เปิดไฟล์')+'สำหรับสมาชิก')},true);" +
    "if(!PRINT)window.print=function(){note('การพิมพ์สำหรับสมาชิก')};" +
    "document.addEventListener('keydown',function(e){if(!(e.ctrlKey||e.metaKey))return;var k=(e.key||'').toLowerCase();if((k==='s'&&!SAVE)||(k==='p'&&!PRINT)||(k==='o'&&!SAVE)){e.preventDefault();e.stopImmediatePropagation();note((k==='p'?'การพิมพ์':'การบันทึก/เปิดไฟล์')+'สำหรับสมาชิก')}},true);" +
    "var css='';Object.keys(B).forEach(function(id){if(!B[id])css+='#'+id+'{opacity:.55}#'+id+'::after{content:\" \ud83d\udd12\"}'});var st=document.createElement('style');st.textContent=css;(document.head||document.documentElement).appendChild(st);" +
    "setInterval(lockSel,700);document.addEventListener('DOMContentLoaded',lockSel);})();";
  function b64d(b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new TextDecoder('utf-8').decode(u) }
  function b64e(t) { var u = new TextEncoder().encode(t), s = ''; for (var i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s) }
  function lockSims() {
    var code = SIMLOCK.replace('__N__', Math.max(0, +CFG.sim_presets || 0)).replace('__S__', CFG.sim_save ? 'true' : 'false').replace('__P__', CFG.sim_print ? 'true' : 'false').replace('__PR__', JSON.stringify(String(PRICE)));
    var inj = function (b) { try { var h = b64d(b), tag = '<script>' + code + '<\/script>', i = h.lastIndexOf('</body>'); h = i >= 0 ? h.slice(0, i) + tag + h.slice(i) : h + tag; return b64e(h) } catch (e) { return b } };
    if (window.SIMS) window.SIMS = window.SIMS.map(inj);
    if (window.SIMB64) window.SIMB64 = inj(window.SIMB64);
  }
  function run(js) { var s = document.createElement('script'); s.text = js; document.body.appendChild(s) }
  function fmt(d) { try { return new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) } catch (e) { return d } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }

  function bar(r) {
    var b = document.createElement('div'); b.id = 'mbar';
    var h;
    if (r.st === 'member') h = '<span>✅ <b>สมาชิก</b> · ใช้ได้ถึง ' + fmt(r.until) + (r.offline ? ' · <i>ออฟไลน์ (ใช้ข้อมูลที่เก็บไว้)</i>' : '') + '</span><a href="./">ห้องเรียนของฉัน</a>';
    else {
      var why = r.st === 'expired' ? '⏰ สมาชิกหมดอายุแล้ว (' + fmt(r.until) + ') — ต่ออายุเพื่อเล่นครบทุกข้อ' :
        r.st === 'devices' ? '📱 บัญชีนี้ใช้ครบจำนวนเครื่องแล้ว (3 เครื่อง) — ไปที่ห้องเรียนของฉันเพื่อจัดการเครื่อง' :
        r.st === 'not_member' ? '🎁 บัญชี ' + esc(r.email) + ' ยังไม่เป็นสมาชิก — ตอนนี้เล่นโหมดทดลองฟรี' :
        r.st === 'grade' ? '🎓 บัตรของบัญชี ' + esc(r.email) + ' ยังไม่รวม ' + esc(GRADE || 'ชั้นนี้') + ' — ตอนนี้เล่นโหมดทดลองฟรี' :
        r.st === 'offline' ? '📶 ออฟไลน์ — ตอนนี้เล่นโหมดทดลองฟรี (ต่อเน็ตแล้วรีเฟรชเพื่อโหลดชุดเต็ม)' :
        '🎁 <b>ทดลองเล่นฟรี</b> · เปิดให้ลอง ' + BOOK.topics.reduce(function (a, t) { return a + t.q.length }, 0) + ' จาก ' + BOOK.free.total + ' ข้อ';
      h = '<span>' + why + '</span><a class="go" href="' + buyUrl() + '">ปลดล็อก ' + esc(GRADE || 'ทุกบท') + ' ' + PRICE + ' บาท/ปี</a>' + (r.st === 'guest' ? '<a href="./#login?next=' + encodeURIComponent(UNIT) + '">เข้าสู่ระบบ</a>' : '<a href="./">ห้องเรียนของฉัน</a>');
    }
    b.innerHTML = h; var m = $('main'); m.insertBefore(b, m.firstChild);
  }
  function buyUrl() { return './#buy' + (BUYP ? '?plan=' + encodeURIComponent(BUYP) : '') }
  function paywall(what) {
    var o = $('#mpay'); if (!o) { o = document.createElement('div'); o.id = 'mpay'; document.body.appendChild(o) }
    o.innerHTML = '<div class="box"><div class="ic">🔒</div><h3>' + esc(what) + ' สำหรับสมาชิก</h3><p>สมาชิกรายปีปลดล็อก<b>ทุกข้อ ทุกบอส ทุกภารกิจซิม และคำศัพท์ครบ</b> ทุกบท ' + esc(GRADE || 'ม.1–ม.3') + ' (' + PRICE + ' บาท ใช้ได้ 365 วัน · มีบัตรครบทุกชั้น ม.1–ม.3 ด้วย)</p><div class="row"><a class="btn" href="' + buyUrl() + '">สมัครสมาชิก ' + esc(GRADE) + ' ' + PRICE + ' บาท/ปี</a><a class="btn ghost" href="./#buy">ดูบัตรทั้งหมด</a><a class="btn ghost" href="./#login?next=' + encodeURIComponent(UNIT) + '">เป็นสมาชิกแล้ว? เข้าสู่ระบบ</a></div><button class="x" aria-label="ปิด">✕</button></div>';
    o.classList.add('on'); o.onclick = function (e) { if (e.target === o || e.target.classList.contains('x')) o.classList.remove('on') };
  }

  async function boot() {
    var m = $('#sMenu'); if (m) m.innerHTML = '<p style="text-align:center;opacity:.7;padding:40px 0">กำลังโหลด…</p>';
    var r = SB ? await getFull() : { st: 'guest' };
    var full = r.st === 'member' && r.js, fr = null;
    if (!full) { fr = await getFree(); if (fr.cfg) for (var k in fr.cfg) CFG[k] = fr.cfg[k]; if (CFG.price) PRICE = CFG.price; if (CFG.plan) BUYP = CFG.plan; if (CFG.grade) GRADE = CFG.grade }
    run(full ? r.js : fr.js);
    document.body.classList.toggle('mfree', !full);
    if (!full) {
      lockSims();
      // ปุ่มที่ล็อก: บอสหัวข้อ บอสใหญ่ → หน้าสมัคร (ดักก่อนตัวเกม)
      document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-go]'); if (!b) return;
        var g = b.dataset.go;
        if ((g === 'boss' && !CFG.boss) || (g === 'exam' && !CFG.exam)) { e.stopImmediatePropagation(); e.preventDefault(); paywall(g === 'exam' ? 'บอสใหญ่ทั้งบท' : 'ด่านบอสหัวข้อ') }
      }, true);
    }
    if (!full && BOOK.free) {
      // ป้ายในเมนู: บอกว่าเป็นชุดทดลอง (x จากทั้งหมด y ข้อ)
      var fix = function () {
        var f = document.querySelector('#sMenu .full'); if (f && !f.dataset.m) { f.dataset.m = 1; f.textContent = 'ทดลองฟรี · ' + BOOK.topics.reduce(function (a, t) { return a + t.q.length }, 0) + ' / ' + BOOK.free.total + ' ข้อ' }
        document.querySelectorAll('#sMenu .tcard .no').forEach(function (n, i) { if (!n.dataset.m && BOOK.free.topics[i]) { n.dataset.m = 1; n.innerHTML = n.innerHTML.replace(/^(\d+ · )(\d+)/, '$1$2/' + BOOK.free.topics[i]) } });
      };
      new MutationObserver(fix).observe(document.querySelector('#sMenu'), { childList: true });
    }
    document.querySelectorAll('script.mdthRun').forEach(function (s) {
      var t = s.textContent; if (!full) t = t.replace("'&aud=full", "'&aud=free"); run(t);
    });
    bar(r);
    try { fetch(SB + '/rest/v1/rpc/track', { method: 'POST', headers: { apikey: AK, 'content-type': 'application/json' }, body: JSON.stringify({ p_ev: full ? 'learn_member' : 'learn_free', p_item: UNIT, p_ref: null }) }).catch(function () {}) } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
