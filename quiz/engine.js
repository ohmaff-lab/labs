/* ManiDigitalTH · เครื่องเล่นข้อสอบ interactive (ใช้ร่วมทุกฉบับ)
   ข้อมูล: window.QUIZ = {id,title,subject,grade,topic,free,fullCount,product,sim,questions:[...]}
   ชนิดข้อ: mcq (ตัวเลือกเดียว) · multi (เลือกได้หลายข้อ) · tf (ถูก/ผิด) · match (จับคู่) · order (เรียงลำดับ) · fill (เติมคำ) · num (ตัวเลข)
*/
(function () {
  'use strict';
  const Q = window.QUIZ; if (!Q) return;
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'cls') e.className = v; else e.setAttribute(k, v); } kids.flat().forEach(c => c != null && e.append(c.nodeType ? c : document.createTextNode(c))); return e; };
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '').replace(/[.,!?'"“”]/g, '');
  const TYPE_TH = { mcq: 'เลือกตอบ', multi: 'เลือกได้มากกว่า 1 ข้อ', tf: 'ถูกหรือผิด', match: 'จับคู่', order: 'เรียงลำดับ', fill: 'เติมคำ', num: 'ตอบเป็นตัวเลข' };
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };

  const S = { mode: 'practice', name: '', order: [], i: 0, ans: {}, checked: {}, t0: 0, done: false, big: false };
  const root = $('#quiz');

  /* ---------- ตรวจคำตอบ ---------- */
  function correctOf(q) {
    switch (q.type) {
      case 'mcq': case 'tf': return q.answer;
      case 'multi': return q.answer.slice().sort();
      case 'match': return q.pairs.map(p => p[1]);
      case 'order': return q.items.slice();
      default: return q.answer;
    }
  }
  function isRight(q, a) {
    if (a == null) return false;
    switch (q.type) {
      case 'mcq': case 'tf': return a === q.answer;
      case 'multi': return Array.isArray(a) && a.slice().sort().join('|') === q.answer.slice().sort().join('|');
      case 'match': return Array.isArray(a) && q.pairs.every((p, k) => a[k] === p[1]);
      case 'order': return Array.isArray(a) && a.join('|') === q.items.join('|');
      case 'fill': return [q.answer, ...(q.accept || [])].some(x => norm(x) === norm(a));
      case 'num': { const v = parseFloat(String(a).replace(',', '.')); return isFinite(v) && Math.abs(v - q.answer) <= (q.tol || 0); }
    }
    return false;
  }
  function answered(q, a) {
    if (a == null || a === '') return false;
    if (q.type === 'multi') return a.length > 0;
    if (q.type === 'match') return a.every(x => x != null && x !== '');
    return true;
  }
  function answerText(q, a) {
    if (a == null) return '—';
    switch (q.type) {
      case 'mcq': return q.choices[a];
      case 'tf': return a ? 'ถูก' : 'ผิด';
      case 'multi': return a.map(k => q.choices[k]).join(', ');
      case 'match': return q.pairs.map((p, k) => p[0] + ' → ' + (a[k] || '—')).join(' · ');
      case 'order': return a.join(' → ');
      default: return String(a);
    }
  }

  /* ---------- หน้าเริ่ม ---------- */
  function startView() {
    const saved = store('mdq-name') || '';
    root.replaceChildren(h('section', { cls: 'card start' },
      h('div', { cls: 'tags' }, h('span', { cls: 'tag' }, Q.subject), h('span', { cls: 'tag alt' }, Q.grade), Q.free ? h('span', { cls: 'tag free' }, 'ฉบับทดลองฟรี') : null),
      h('h1', {}, Q.title),
      h('p', { cls: 'lead' }, Q.topic),
      h('ul', { cls: 'facts' },
        h('li', {}, '📝 ', h('b', {}, Q.questions.length + ' ข้อ'), Q.free && Q.fullCount ? ` (ตัวเต็ม ${Q.fullCount} ข้อ)` : ''),
        h('li', {}, '🧩 รูปแบบ: ', [...new Set(Q.questions.map(q => TYPE_TH[q.type]))].join(' · ')),
        h('li', {}, '💡 ทุกข้อมีคำอธิบายเฉลย')),
      h('label', { cls: 'fld' }, 'ชื่อผู้ทำ (ไม่บังคับ)', h('input', { id: 'nm', type: 'text', maxlength: '40', placeholder: 'เช่น ด.ญ.มณี ม.2/1', value: saved })),
      h('div', { cls: 'modes' },
        modeBtn('practice', '🎯 ฝึกทำ', 'ตรวจทีละข้อ เห็นเฉลยทันที'),
        modeBtn('exam', '📝 ทำแบบสอบ', 'ตอบให้ครบ แล้วตรวจทีเดียวตอนจบ')),
      h('label', { cls: 'chk' }, h('input', { id: 'shuf', type: 'checkbox' }), ' สลับลำดับข้อ'),
      h('button', { cls: 'btn go', onclick: begin }, 'เริ่มทำข้อสอบ ▶')
    ));
    function modeBtn(m, t, d) { return h('button', { cls: 'mode' + (S.mode === m ? ' on' : ''), type: 'button', onclick: e => { S.mode = m; root.querySelectorAll('.mode').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, h('b', {}, t), h('small', {}, d)); }
  }
  function begin() {
    S.name = ($('#nm').value || '').trim(); store('mdq-name', S.name);
    const idx = Q.questions.map((_, k) => k);
    S.order = $('#shuf').checked ? shuffle(idx) : idx;
    S.view = {}; S.order.forEach(k => { const q = Q.questions[k]; if (q.type === 'mcq' || q.type === 'multi') S.view[k] = q.shuffle === false ? q.choices.map((_, j) => j) : shuffle(q.choices.map((_, j) => j)); if (q.type === 'order') S.view[k] = shuffle(q.items); if (q.type === 'match') S.view[k] = shuffle(q.pairs.map(p => p[1])); });
    S.ans = {}; S.checked = {}; S.i = 0; S.done = false; S.t0 = Date.now();
    track('start'); qView();
  }

  /* ---------- ข้อสอบ ---------- */
  function qView() {
    const k = S.order[S.i], q = Q.questions[k], lock = S.checked[k] || S.done;
    const nav = h('div', { cls: 'dots' }, S.order.map((kk, j) => {
      const qq = Q.questions[kk]; let c = 'dot';
      if (j === S.i) c += ' cur';
      if (S.checked[kk] || S.done) c += isRight(qq, S.ans[kk]) ? ' ok' : ' bad'; else if (answered(qq, S.ans[kk])) c += ' ans';
      return h('button', { cls: c, type: 'button', title: 'ข้อ ' + (j + 1), onclick: () => { S.i = j; qView(); } }, j + 1);
    }));
    const body = h('div', { cls: 'qbody' });
    if (q.img) body.append(h('figure', { cls: 'fig', html: q.img }));
    body.append(inputFor(q, k, lock));
    const fb = h('div', { cls: 'fb' });
    if (lock) showFb(fb, q, k);
    const isLast = S.i === S.order.length - 1;
    const acts = h('div', { cls: 'acts' },
      h('button', { cls: 'btn ghost', type: 'button', disabled: S.i === 0 ? '' : null, onclick: () => { S.i--; qView(); } }, '◀ ก่อนหน้า'),
      (S.mode === 'practice' && !lock) ? h('button', { cls: 'btn chk', type: 'button', onclick: () => { if (!answered(q, S.ans[k])) return toast('ยังไม่ได้ตอบข้อนี้'); S.checked[k] = true; qView(); } }, 'ตรวจคำตอบ ✓') : null,
      isLast ? (S.done ? h('button', { cls: 'btn', type: 'button', onclick: resultView }, 'ดูผลคะแนน') : h('button', { cls: 'btn go', type: 'button', onclick: finish }, 'ส่งคำตอบ 🏁'))
             : h('button', { cls: 'btn', type: 'button', onclick: () => { S.i++; qView(); } }, 'ข้อต่อไป ▶'));
    root.replaceChildren(h('section', { cls: 'card qcard' },
      h('div', { cls: 'qtop' }, h('span', { cls: 'qno' }, `ข้อ ${S.i + 1} / ${S.order.length}`), h('span', { cls: 'qtype' }, TYPE_TH[q.type]), h('button', { cls: 'big', type: 'button', title: 'ตัวใหญ่สำหรับฉายจอ', onclick: () => { S.big = !S.big; document.body.classList.toggle('bigtxt', S.big); } }, S.big ? 'A−' : 'A+')),
      h('div', { cls: 'bar' }, h('i', { style: `width:${(Object.keys(S.ans).filter(kk => answered(Q.questions[kk], S.ans[kk])).length / S.order.length) * 100}%` })),
      h('h2', { cls: 'qtext', html: q.q }),
      body, fb, acts, nav));
    if (typeof window.MathJax !== 'undefined') try { MathJax.typeset(); } catch (e) {}
  }

  function setAns(k, v) { S.ans[k] = v; const dots = root.querySelectorAll('.dot'); const j = S.order.indexOf(k); if (dots[j]) dots[j].classList.toggle('ans', answered(Q.questions[k], v)); }

  function inputFor(q, k, lock) {
    const a = S.ans[k], right = correctOf(q);
    const showRight = lock;
    if (q.type === 'mcq' || q.type === 'tf') {
      const opts = q.type === 'tf' ? [[true, 'ถูก'], [false, 'ผิด']] : S.view[k].map(j => [j, q.choices[j]]);
      return h('div', { cls: 'opts' + (q.type === 'tf' ? ' tf' : '') }, opts.map(([v, t], n) => {
        let c = 'opt'; if (a === v) c += ' sel'; if (showRight) { if (v === right) c += ' right'; else if (a === v) c += ' wrong'; }
        return h('button', { cls: c, type: 'button', disabled: lock ? '' : null, onclick: () => { setAns(k, v); qView(); } }, q.type === 'tf' ? null : h('span', { cls: 'key' }, 'กขคงจ'[n]), h('span', { html: t }));
      }));
    }
    if (q.type === 'multi') {
      const sel = a || [];
      return h('div', { cls: 'opts' }, S.view[k].map((j, n) => {
        let c = 'opt multi'; if (sel.includes(j)) c += ' sel'; if (showRight) { if (q.answer.includes(j)) c += ' right'; else if (sel.includes(j)) c += ' wrong'; }
        return h('button', { cls: c, type: 'button', disabled: lock ? '' : null, onclick: () => { const s = new Set(sel); s.has(j) ? s.delete(j) : s.add(j); setAns(k, [...s]); qView(); } }, h('span', { cls: 'box' }, sel.includes(j) ? '✓' : ''), h('span', { html: q.choices[j] }));
      }));
    }
    if (q.type === 'match') {
      const cur = a || q.pairs.map(() => '');
      return h('div', { cls: 'match' }, q.pairs.map((p, n) => {
        const ok = showRight ? (cur[n] === p[1]) : null;
        const sel = h('select', { disabled: lock ? '' : null, onchange: e => { const v = (S.ans[k] || q.pairs.map(() => '')).slice(); v[n] = e.target.value; setAns(k, v); } },
          h('option', { value: '' }, '— เลือก —'), S.view[k].map(r => { const o = h('option', { value: r }, r); if (cur[n] === r) o.selected = true; return o; }));
        return h('div', { cls: 'mrow' + (ok === true ? ' right' : ok === false ? ' wrong' : '') }, h('span', { cls: 'ml', html: p[0] }), h('span', { cls: 'arrow' }, '→'), sel, ok === false ? h('small', { cls: 'fix' }, 'ที่ถูก: ' + p[1]) : null);
      }));
    }
    if (q.type === 'order') {
      const cur = a || S.view[k];
      if (!a) S.ans[k] = cur.slice();
      return h('ol', { cls: 'order' }, cur.map((t, n) => {
        const ok = showRight ? t === q.items[n] : null;
        const mv = d => { const v = cur.slice(); [v[n], v[n + d]] = [v[n + d], v[n]]; setAns(k, v); qView(); };
        return h('li', { cls: ok === true ? 'right' : ok === false ? 'wrong' : '' }, h('span', { html: t }),
          lock ? null : h('span', { cls: 'mv' }, h('button', { type: 'button', disabled: n === 0 ? '' : null, title: 'ขึ้น', onclick: () => mv(-1) }, '▲'), h('button', { type: 'button', disabled: n === cur.length - 1 ? '' : null, title: 'ลง', onclick: () => mv(1) }, '▼')));
      }));
    }
    // fill / num
    const inp = h('input', { type: q.type === 'num' ? 'text' : 'text', inputmode: q.type === 'num' ? 'decimal' : 'text', cls: 'ans', placeholder: q.type === 'num' ? 'พิมพ์ตัวเลข' : 'พิมพ์คำตอบ', value: a ?? '', disabled: lock ? '' : null, oninput: e => setAns(k, e.target.value) });
    const w = h('div', { cls: 'fill' }, inp, q.unit ? h('span', { cls: 'unit' }, q.unit) : null);
    if (showRight) w.classList.add(isRight(q, a) ? 'right' : 'wrong');
    return w;
  }

  function showFb(fb, q, k) {
    const ok = isRight(q, S.ans[k]);
    fb.className = 'fb on ' + (ok ? 'good' : 'bad');
    fb.append(...[h('b', {}, ok ? '✅ ถูกต้อง!' : '❌ ยังไม่ถูก'),
      ok ? null : h('div', { cls: 'cor' }, 'คำตอบที่ถูก: ', h('span', { html: answerText(q, correctOf(q)) })),
      h('p', { html: q.explain || '' }),
      q.sim ? h('a', { cls: 'simlink', href: q.sim, target: '_blank', rel: 'noopener' }, '🔬 ลองเองในซิมจำลอง') : null].filter(Boolean));
  }

  function finish() {
    const miss = S.order.filter(k => !answered(Q.questions[k], S.ans[k])).length;
    if (miss && !confirm(`ยังไม่ได้ตอบ ${miss} ข้อ ส่งคำตอบเลยไหม?`)) return;
    S.done = true; S.secs = Math.round((Date.now() - S.t0) / 1000); track('finish'); resultView();
  }

  /* ---------- ผลคะแนน ---------- */
  function resultView() {
    const n = S.order.length, sc = S.order.filter(k => isRight(Q.questions[k], S.ans[k])).length, pct = Math.round(sc / n * 100);
    const msg = pct >= 80 ? 'เยี่ยมมาก! เข้าใจเรื่องนี้ดีแล้ว 🎉' : pct >= 50 ? 'ดีแล้ว ทบทวนข้อที่พลาดอีกนิด 💪' : 'ลองทบทวนคำอธิบาย แล้วทำใหม่อีกครั้งนะ 📚';
    const best = Math.max(store('mdq-best-' + Q.id) || 0, pct); store('mdq-best-' + Q.id, best);
    const list = h('ol', { cls: 'review' }, S.order.map(k => {
      const q = Q.questions[k], ok = isRight(q, S.ans[k]);
      return h('li', { cls: ok ? 'right' : 'wrong' },
        h('div', { cls: 'rq', html: q.q }),
        h('div', { cls: 'ra' }, 'คำตอบของคุณ: ', h('span', { html: answerText(q, S.ans[k]) })),
        ok ? null : h('div', { cls: 'ra cor' }, 'คำตอบที่ถูก: ', h('span', { html: answerText(q, correctOf(q)) })),
        h('div', { cls: 'rx', html: q.explain || '' }));
    }));
    root.replaceChildren(h('section', { cls: 'card result' },
      h('div', { cls: 'ring', style: `--p:${pct}` }, h('b', {}, sc + '/' + n), h('small', {}, pct + '%')),
      h('h2', {}, msg),
      h('p', { cls: 'meta' }, (S.name ? S.name + ' · ' : '') + Q.title + ' · ' + new Date().toLocaleDateString('th-TH', { dateStyle: 'medium' }) + (S.secs ? ` · ใช้เวลา ${Math.floor(S.secs / 60)} นาที ${S.secs % 60} วินาที` : '') + ` · คะแนนดีที่สุด ${best}%`),
      h('div', { cls: 'acts' }, h('button', { cls: 'btn go', type: 'button', onclick: startView }, '↻ ทำใหม่'), h('button', { cls: 'btn ghost', type: 'button', onclick: () => window.print() }, '🖨 พิมพ์ผลคะแนน')),
      Q.free ? upsell() : null,
      h('h3', {}, 'ทบทวนทีละข้อ'), list));
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  function upsell() {
    return h('div', { cls: 'upsell' },
      h('b', {}, `⭐ ตัวเต็ม: ${Q.title}`),
      h('ul', {}, (Q.fullPerks || []).map(t => h('li', {}, t))),
      h('a', { cls: 'btn go', href: Q.product, target: '_blank', rel: 'noopener' }, 'ดูตัวเต็มที่ manidigitalth.com'));
  }

  function toast(t) { let e = $('#toast'); if (!e) { e = h('div', { id: 'toast' }); document.body.append(e); } e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 1800); }
  function track(ev) { try { window.dispatchEvent(new CustomEvent('mdq', { detail: { ev, id: Q.id } })); } catch (e) {} }

  startView();
})();
