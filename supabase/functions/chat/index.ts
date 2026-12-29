// ManiDigitalTH — แชทตอบลูกค้าอัตโนมัติ (Edge Function "chat") · ปิด Verify JWT
// 1) Messenger webhook ของเพจ Mani Digital TH: GET (ยืนยัน webhook) / POST (ตรวจ X-Hub-Signature-256 ด้วย FB_APP_SECRET)
// 2) ภายใน: ฟังก์ชัน line เรียก {action:"answer"} พร้อม Bearer = service key → ได้ข้อความตอบกลับไป reply ใน LINE (ไม่นับโควตา)
// 3) หลังบ้าน (Bearer ผู้ดูแล สิทธิ์ orders): ping · test · send · mode · learn_sync · learn_run · learn_apply
// 4) เรียนรู้การปิดการขาย: ลิงก์ในคำตอบติด utm_content=c_<code> → ออเดอร์จ่ายแล้วผูกกลับแชท · pg_cron learn_sync ทุกชั่วโมง · learn_run ทุกจันทร์
// บอทตอบจาก "คู่มือร้าน" (chat_config.kb) + รายการสินค้าที่เผยแพร่ ด้วย Gemini · ไม่แน่ใจ/ขอคุยกับคน → ส่งต่อทีมงาน + แจ้งเตือน LINE ผู้ดูแล
// Secrets: GEMINI_API_KEY (+ GEMINI_API_KEY_2) · LINE_CHANNEL_ACCESS_TOKEN · FB_PAGE_TOKEN หรือ FB_USER_TOKEN · FB_APP_SECRET (สำหรับ Messenger)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const SITE = "https://manidigitalth.com";
const PAGE_ID = "1448996904968154"; // Mani Digital TH สื่อการสอนดิจิทัล
const GRAPH = "https://graph.facebook.com/v21.0";
const VERIFY = "mdth-chat-verify"; // verify token ของ webhook (ไม่ใช่ความลับ — ความปลอดภัยอยู่ที่ลายเซ็น FB_APP_SECRET)
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const GKEYS = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_2")].map((x) => (x || "").trim()).filter(Boolean);
const LINE_TOKEN = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") || "";
const PAGE_TOKEN = (Deno.env.get("FB_PAGE_TOKEN") || "").trim();
const CHAT_TOKEN = (Deno.env.get("FB_CHAT_TOKEN") || "").trim(); // token ผู้ใช้ระบบ (pages_messaging) → ขอ Page token ให้เอง
const USER_TOKEN = (Deno.env.get("FB_USER_TOKEN") || "").trim();
const APP_SECRET = (Deno.env.get("FB_APP_SECRET") || "").trim();
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const now = () => new Date().toISOString();
const bg = (p: Promise<unknown>) => { const er = (globalThis as any).EdgeRuntime; if (er?.waitUntil) er.waitUntil(p); else p.catch(() => {}); };

// ---------- ค่าตั้ง + สินค้า ----------
async function cfg() { const { data } = await db.from("chat_config").select("*").eq("id", 1).maybeSingle(); return (data || {}) as any; }
let catCache: { t: number; s: string } = { t: 0, s: "" };
async function catalog() {
  if (Date.now() - catCache.t < 10 * 60e3 && catCache.s) return catCache.s;
  const { data } = await db.from("items").select("id,title,price,descr,type").eq("status", "published").gt("price", 0).order("price", { ascending: false }).limit(80);
  catCache = { t: Date.now(), s: (data || []).map((x: any) => `- ${x.title} · ราคา ฿${Number(x.price).toLocaleString("th-TH")} · ลิงก์ ${SITE}/#/p/${x.id}${x.descr ? `\n  ${String(x.descr).replace(/\s+/g, " ").slice(0, 260)}` : ""}`).join("\n") };
  return catCache.s;
}

// ---------- ส่งข้อความ ----------
async function lineApi(path: string, body?: unknown) {
  const r = await fetch("https://api.line.me" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + LINE_TOKEN, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) as any };
}
let ptCache = "";
async function gj(u: string) { const r = await fetch(u); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error?.message || "HTTP " + r.status); return j; }
// FB_CHAT_TOKEN = User token (แม้แบบสั้นจาก Graph API Explorer) → แลกเป็น token ยาวด้วย FB_APP_SECRET → Page token (ไม่หมดอายุ) เก็บใน chat_secrets
async function derivePageToken(force = false): Promise<string> {
  if (!force) { const { data } = await db.from("chat_secrets").select("v").eq("k", "page_token").maybeSingle(); if (data?.v) return data.v; }
  const base = CHAT_TOKEN || USER_TOKEN;
  if (!base) throw new Error("ยังไม่มี FB_CHAT_TOKEN / FB_PAGE_TOKEN / FB_USER_TOKEN");
  let user = base;
  if (CHAT_TOKEN && APP_SECRET) {
    try { const app = await gj(`${GRAPH}/app?access_token=${encodeURIComponent(base)}`);
      const ex = await gj(`${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${app.id}&client_secret=${encodeURIComponent(APP_SECRET)}&fb_exchange_token=${encodeURIComponent(base)}`);
      if (ex.access_token) user = ex.access_token; } catch (_) { /* อาจเป็น token ยาวอยู่แล้ว */ }
  }
  const j = await gj(`${GRAPH}/${PAGE_ID}?fields=access_token&access_token=${encodeURIComponent(user)}`);
  if (!j.access_token) throw new Error("ขอ Page token ไม่ได้ (token ต้องมีสิทธิ์ของเพจ Mani Digital TH)");
  await db.from("chat_secrets").upsert({ k: "page_token", v: j.access_token, updated_at: now() });
  return j.access_token;
}
async function pageToken(): Promise<string> {
  if (PAGE_TOKEN) return PAGE_TOKEN;
  if (ptCache) return ptCache;
  return (ptCache = await derivePageToken());
}
async function fbSend(psid: string, text: string, tag = "mdth-bot", quick: string[] = []) {
  const t = await pageToken();
  const message: any = { text: text.slice(0, 1990), metadata: tag };
  if (quick.length) message.quick_replies = quick.slice(0, 13).map((q) => ({ content_type: "text", title: q.slice(0, 20), payload: "Q:" + q.slice(0, 900) }));
  const r = await fetch(`${GRAPH}/${PAGE_ID}/messages?access_token=${encodeURIComponent(t)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error?.message || "HTTP " + r.status);
}
async function notifyAdmins(text: string) {
  if (!LINE_TOKEN) return;
  const { data } = await db.from("line_admins").select("uid");
  if (data?.length) await lineApi("/v2/bot/message/multicast", { to: data.map((x: any) => x.uid), messages: [{ type: "text", text: text.slice(0, 4900) }] });
}

// ---------- บทสนทนา ----------
async function thread(channel: string, uid: string) {
  const id = `${channel}:${uid}`;
  const { data } = await db.from("chat_threads").select("*").eq("id", id).maybeSingle();
  if (data) return data;
  let name: string | null = null;
  try { if (channel === "line" && LINE_TOKEN) { const p = await lineApi("/v2/bot/profile/" + uid); name = p.data?.displayName || null; } } catch (_) { /* */ }
  const row = { id, channel, uid, name, mode: "bot", last_at: now() };
  await db.from("chat_threads").upsert(row);
  return row as any;
}
async function log(tid: string, role: string, text: string, meta: unknown = null) {
  await db.from("chat_messages").insert({ thread_id: tid, role, text: text.slice(0, 4000), meta });
}

const HUMAN_RE = /(คุยกับ(คน|แอดมิน|เจ้าหน้าที่|ทีมงาน)|ขอสาย|ติดต่อแอดมิน|แอดมิน(อยู่ไหม|ครับ|คะ|ค่ะ)?$|^แอดมิน|เจ้าหน้าที่|คืนเงิน|ร้องเรียน|โกง|ไม่ได้รับ(ไฟล์|ลิงก์|ของ)|โอน(เงิน)?แล้ว.*(ไม่|ยัง))/;
// ปุ่มให้ลูกค้ากดแทนพิมพ์ (LINE quickReply / Messenger quick_replies · ไม่เกิน 20 ตัวอักษร)
const DEF_QUICK = ["🎒 สอบเข้า ม.1", "🏆 เตรียมอุดม ม.4", "📘 สอบเข้า ม.4", "🔬 เก่งวิทย์ ม.1-3", "📝 ลองทำข้อสอบฟรี", "💬 คุยกับแอดมิน"];
const cleanQuick = (a: any) => (Array.isArray(a) ? a : []).map((x) => String(x || "").replace(/\s+/g, " ").trim()).filter((x) => x && x.length <= 20 && !/ข้อสอบ(จริง|เก่า)/.test(x)).filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 6);
const todayTH = () => new Date().toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });
const kbClean = (kb: string) => kb.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n").trim();
const PROMPT = (kb: string, cat: string, first: boolean) => `คุณคือ "ผู้ช่วยอัตโนมัติของร้าน ManiDigitalTH" ทำหน้าที่เป็นพนักงานขายที่ดี: เป็นมิตร กระตือรือร้น จริงใจ และช่วยลูกค้า (ส่วนใหญ่เป็นผู้ปกครอง) เลือกชุดที่ตรงกับลูกที่สุด ตอบเป็นภาษาไทย ลงท้ายด้วย "ครับ" กระชับ อ่านง่ายบนมือถือ (ไม่เกิน 7 บรรทัด ใช้อีโมจิได้ 1–2 ตัว)
วิธีขาย:
- ถ้ายังไม่รู้ความต้องการ ถามสั้นๆ 1 คำถาม เช่น น้องเรียนชั้นไหน / จะสอบเข้า ม.1 หรือ ม.4 / สนามไหน แล้วแนะนำชุดที่ตรงที่สุด 1 ชุด (ไม่โยนรายการทั้งหมด)
- เล่าเป็นประโยชน์ที่ลูกค้าได้ ไม่ใช่แค่สเปก เช่น ได้ฝึกครบ 5 วิชาในชุดเดียว มีเฉลยอธิบายทุกข้อ ทำออนไลน์รู้คะแนนทันที ใช้ได้ทั้งปี
- ชวนลองทำข้อสอบฟรีก่อนตัดสินใจเมื่อมีลิงก์ "ลองทำฟรี" และปิดท้ายด้วยขั้นต่อไปที่ชัดเจน 1 อย่าง (ลิงก์หน้าสินค้า/ลองทำฟรี หรือถามคำถามต่อ)
- ลูกค้าลังเลหรือบอกว่าแพง: รับฟัง อธิบายความคุ้มค่า (จำนวนข้อ เฉลย ห้องเรียนออนไลน์ 1 ปี) หรือเสนอตัวเลือกที่ถูกกว่าที่มีในรายการสินค้า โดยไม่กดดัน
- ห้ามเร่งด้วยความเร่งด่วนปลอม (เช่น "เหลือไม่กี่ชุด") ห้ามรับประกันผลสอบ และห้ามพูดเกินจริง
${first ? 'นี่คือข้อความแรกของลูกค้า: ขึ้นต้นสั้นๆ ว่าเป็นผู้ช่วยอัตโนมัติ และบอกว่าพิมพ์ "คุยกับแอดมิน" ได้ทุกเมื่อ\n' : ""}
กติกาที่ต้องทำตามเสมอ:
- ตอบจากข้อมูลใน "คู่มือร้าน" และ "รายการสินค้า" ด้านล่างเท่านั้น ห้ามเดาราคา จำนวนข้อ หรือเงื่อนไขที่ไม่มีในข้อมูล
- ลิงก์ที่ส่งได้: เฉพาะที่ขึ้นต้นด้วย ${SITE} ที่มีในข้อมูล
- ราคา: ยึด "รายการสินค้า" (ดึงจากเว็บล่าสุด) เท่านั้น ถ้าคู่มือร้านเขียนราคาไว้ไม่ตรง ให้ใช้ราคาจากรายการสินค้า
- โปรโมชัน/โค้ดส่วนลด: บอกได้เฉพาะที่อยู่ในหัวข้อ "โปรโมชันตอนนี้" และยังไม่หมดเขต (วันนี้คือ ${todayTH()}) · ถ้าไม่มีโปร ตอบว่าตอนนี้ยังไม่มีโปรโมชัน · ห้ามคิดส่วนลด โค้ด หรือของแถมขึ้นเอง
- ห้ามสัญญาเรื่องคืนเงิน หรือข้อยกเว้นใดๆ เอง
- ห้ามขอเลขบัตร รหัสผ่าน หรือข้อมูลส่วนตัว · สลิปให้แนบในหน้าคำสั่งซื้อบนเว็บ
- ห้ามใช้คำว่า "ข้อสอบจริง" หรือ "ข้อสอบเก่า" (ของเราเป็นแนวข้อสอบที่แต่งใหม่) · ห้ามอ้างว่าเกี่ยวข้องกับโรงเรียนหรือหน่วยงานใด
- เขียนราคาแบบ "ราคา ฿…" (ตัวเลขจากรายการสินค้า) และจำนวนข้อมีคำว่า "ข้อ"
- ตั้ง handoff=true เมื่อ: ไม่มีข้อมูลพอจะตอบ, เรื่องเงิน/โอนแล้วยังไม่ได้ของ/คืนเงิน/ร้องเรียน, ลูกค้าไม่พอใจ, ลูกค้าขอคุยกับคน, ขอใบเสร็จ/ใบกำกับภาษี, ซื้อจำนวนมาก/โรงเรียน · เมื่อ handoff=true ให้ reply บอกสั้นๆ ว่าส่งเรื่องให้ทีมงานแล้ว
- คำถามที่ไม่เกี่ยวกับร้าน: ตอบสั้นๆ อย่างสุภาพแล้วชวนกลับมาที่สินค้า
- ลดการพิมพ์ของลูกค้า: ใส่ "quick" = ปุ่มคำตอบสั้นๆ 2–5 ปุ่ม (แต่ละปุ่มไม่เกิน 20 ตัวอักษร) ที่ลูกค้าน่าจะกดต่อ ขึ้นต้นแต่ละปุ่มด้วยอีโมจิ 1 ตัวให้ดูเป็นสีสัน เขียนเป็นคำพูดของลูกค้า เช่น ถามชั้น → ["ป.6 สอบเข้า ม.1","ม.3 สอบเข้า ม.4","ม.1-ม.3 เรียนวิทย์"] · แนะนำชุดแล้ว → ["ราคาเท่าไหร่","ลองทำข้อสอบฟรี","วิธีสั่งซื้อ","คุยกับแอดมิน"] · ใส่ปุ่มทุกครั้ง (ยกเว้นตอน handoff)
ตอบเป็น JSON เท่านั้น: {"reply":"ข้อความถึงลูกค้า","quick":["ปุ่ม1","ปุ่ม2"],"handoff":false,"reason":"สั้นๆ ถ้า handoff"}

=== คู่มือร้าน ===
${kbClean(kb) || "(ยังไม่มีคู่มือ)"}

=== รายการสินค้า (เผยแพร่อยู่) ===
${cat}`;

async function gemini(model: string, system: string, contents: any[]) {
  const models = [...new Set([model, "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean))];
  let last = "";
  for (const k of GKEYS) for (const m of models) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(k)}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.3, maxOutputTokens: 800, responseMimeType: "application/json" } }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { const t = j.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || ""; return { text: t, model: m }; }
    last = `${m}: ${j.error?.message || r.status}`;
    if (r.status === 429) break;          // คีย์นี้เต็ม → ลองคีย์ถัดไป
    if (r.status !== 404 && r.status !== 400) break;
  }
  throw new Error(last || "no gemini key");
}

const ORDER_RE = /\bMD-[A-Z2-9]{6}\b/i;
async function orderStatus(code: string) {
  const { data: o } = await db.from("orders").select("code,status,email,created_at").eq("code", code.toUpperCase()).maybeSingle();
  if (!o) return `ไม่พบคำสั่งซื้อ ${code.toUpperCase()} ครับ ลองตรวจเลขอีกครั้ง หรือพิมพ์ "คุยกับแอดมิน"`;
  const mail = String(o.email || "").replace(/^(.)(.*)(@.*)$/, (_: string, a: string, b: string, c: string) => a + "*".repeat(Math.min(6, b.length)) + c);
  if (o.status === "paid") return `✅ คำสั่งซื้อ ${o.code} ชำระเรียบร้อยแล้วครับ\nลิงก์ดาวน์โหลด/รหัสห้องเรียนส่งไปที่อีเมล ${mail} แล้ว (ดูในกล่องจดหมายหรือสแปม)\nถ้าหาไม่เจอ พิมพ์ "คุยกับแอดมิน" ได้เลยครับ`;
  if (o.status === "review") return `⏳ ได้รับสลิปของคำสั่งซื้อ ${o.code} แล้ว กำลังตรวจสอบครับ ตรวจเสร็จระบบจะส่งลิงก์ทางอีเมล ${mail}`;
  if (o.status === "rejected") return `คำสั่งซื้อ ${o.code} ตรวจสอบการชำระเงินไม่ผ่านครับ ถ้าโอนแล้ว พิมพ์ "คุยกับแอดมิน" ทีมงานจะตรวจให้`;
  if (o.status === "expired") return `คำสั่งซื้อ ${o.code} หมดอายุแล้วครับ สั่งใหม่ได้ที่ ${SITE}`;
  return `🧾 คำสั่งซื้อ ${o.code} ยังรอชำระเงินครับ เปิดลิงก์หน้าคำสั่งซื้อจากอีเมล ${mail} เพื่อสแกน QR และแนบสลิป`;
}

// หัวใจ: รับข้อความลูกค้า → คืนข้อความตอบ (หรือ null = ไม่ตอบ เพราะทีมงานดูแลอยู่)
// ---------- ลูกค้าทักจากโพสต์/โฆษณา/หน้าแลนดิ้ง: ส่งลิงก์ชุดที่ตรง + ตัวเลือก + วิธีสั่งซื้อ ในข้อความเดียว ----------
const PROD: Record<string, { name: string; pdf: string; online: string; lp: string; extra?: string }> = {
  tu4: { name: "แนวข้อสอบเข้า ม.4 เตรียมอุดม (TU) ครบ 5 วิชา", pdf: "kit-tu4-pdf", online: "kit-tu4-all", lp: "/lp/tu4/", extra: "kit-m4-all10" },
  ent4: { name: "แนวข้อสอบเข้า ม.4 สาธิต ครบ 5 วิชา", pdf: "kit-ent4-pdf", online: "kit-ent4-all", lp: "/lp/ent4/", extra: "kit-m4-all10" },
  ent1: { name: "แนวข้อสอบเข้า ม.1 สาธิต ครบ 5 วิชา", pdf: "kit-ent1-pdf", online: "kit-ent1-all", lp: "/lp/ent1/" },
};
function detectProd(text: string, ref = ""): string {
  const r = ref.toLowerCase(); const m = r.match(/(tu4|ent1|ent4)/); if (m) return m[1];
  const s = text.replace(/\s+/g, " ");
  if (/เตรียมอุดม|\bTU\b|ม\.?\s?4\s?TU/i.test(s)) return "tu4";
  if (/(สอบ\s?)?เข้า\s?ม\.?\s?1|ป\.?\s?6\s?สอบ/.test(s)) return "ent1";
  if (/(สอบ\s?)?เข้า\s?ม\.?\s?4/.test(s)) return "ent4";
  return "";
}
async function prodIntro(key: string, first: boolean) {
  const p = PROD[key]; const ids = [p.pdf, p.online, p.extra].filter(Boolean) as string[];
  const { data } = await db.from("items").select("id,title,price,status").in("id", ids);
  const it = (id?: string) => (data || []).find((x: any) => x.id === id && x.status === "published");
  const price = (id?: string) => { const x = it(id); return x ? `ราคา ฿${Number(x.price).toLocaleString("th-TH")}` : ""; };
  const L: string[] = [];
  L.push(`${first ? "สวัสดีครับ 😊 ผู้ช่วยอัตโนมัติของ ManiDigitalTH ครับ\n" : ""}ชุดที่สนใจคือ 📚 ${p.name}`);
  if (it(p.pdf)) L.push(`\n🛒 แนะนำ: ไฟล์ PDF 5 เล่ม + ห้องเรียนออนไลน์ 1 ปี · ${price(p.pdf)}\n${SITE}/#/p/${p.pdf}`);
  const opts: string[] = [];
  if (it(p.online)) opts.push(`💻 ชุดออนไลน์อย่างเดียว (1 รหัส ทุกวิชา) · ${price(p.online)}\n${SITE}/#/p/${p.online}`);
  if (p.extra && it(p.extra)) opts.push(`🎯 ม.4 ทุกสนาม 10 วิชา (ทั่วไป + TU) · ${price(p.extra)}\n${SITE}/#/p/${p.extra}`);
  opts.push(`📝 ลองทำ 3 ข้อฟรีก่อนตัดสินใจ\n${SITE}${p.lp}`);
  L.push(`\nตัวเลือกอื่น\n${opts.join("\n")}`);
  L.push(`\nวิธีสั่งซื้อ\n1) กดลิงก์ชุดที่เลือก › ใส่อีเมล › กดสั่งซื้อ\n2) สแกน QR โอนให้ตรงยอดที่แสดง (มีเศษสตางค์) แล้วแนบสลิปในหน้าคำสั่งซื้อ\n3) ระบบตรวจสลิปอัตโนมัติ ได้ลิงก์ดาวน์โหลด + รหัสห้องเรียนทันที และส่งทางอีเมลด้วย\n(สั่งครั้งเดียวพอ ไม่ต้องกดสั่งซ้ำ)`);
  L.push(`\nสงสัยตรงไหนถามได้เลย หรือพิมพ์ "คุยกับแอดมิน" ได้ทุกเมื่อครับ`);
  return L.join("\n");
}

async function answer(channel: string, uid: string, text: string, opt: { send?: boolean; ref?: string } = {}) {
  const c = await cfg();
  const th = await thread(channel, uid);
  const unread = (th.unread || 0) + 1;
  const utext = text || (opt.ref ? `[เปิดแชทจาก ${opt.ref}]` : "");
  await log(th.id, "user", utext, opt.ref ? { ref: opt.ref } : null);
  await db.from("chat_threads").update({ last_at: now(), last_text: utext.slice(0, 200), unread }).eq("id", th.id);
  const chOn = channel === "line" ? c.line_on !== false : channel === "fb" ? c.fb_on !== false : true;
  if (th.mode === "human" && th.human_until && new Date(th.human_until) > new Date()) return { reply: null, mode: "human" };
  if (th.mode === "human") await db.from("chat_threads").update({ mode: "bot", human_until: null }).eq("id", th.id);
  if (c.enabled === false || !chOn) return { reply: null, mode: "off" };

  const handoff = async (reason: string, msg?: string) => {
    const until = new Date(Date.now() + (c.human_hours || 12) * 3600e3).toISOString();
    await db.from("chat_threads").update({ mode: "human", human_until: until, handoff_reason: reason.slice(0, 200) }).eq("id", th.id);
    const r = msg || `รับทราบครับ ส่งเรื่องให้ทีมงานแล้ว 🙏 ทีมงานจะตอบในแชทนี้ (เวลาทำการ ${c.hours || "09:00–21:00"})`;
    await log(th.id, "bot", r, { handoff: reason });
    if (channel !== "test") bg(notifyAdmins(`💬 ลูกค้าต้องการทีมงาน (${channel === "line" ? "LINE" : "Messenger"})\n${th.name ? th.name + ": " : ""}"${text.slice(0, 200)}"\nเหตุผล: ${reason}\nตอบได้ที่หลังบ้าน › แชท หรือในแอป${channel === "line" ? " LINE OA" : " Meta Business Suite"}`));
    return { reply: r, mode: "human", handoff: reason };
  };
  if (HUMAN_RE.test(text)) return await handoff("ลูกค้าขอคุยกับทีมงาน/เรื่องการชำระ");
  const om = ORDER_RE.exec(text);
  if (om) { const r = await orderStatus(om[0]); await log(th.id, "bot", r, { order: om[0] }); return { reply: r, mode: "bot" }; }
  // ทักจากโพสต์/โฆษณา/แลนดิ้ง (ref) · ข้อความแรก · ข้อความ "สนใจ…" · หรือกดปุ่มชุด → ส่งลิงก์ตรงชุด + ตัวเลือก + วิธีสั่งซื้อ (ไม่ใช้ AI)
  const pk = detectProd(text, opt.ref || "");
  if (pk) {
    const { count: nb } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", th.id).neq("role", "user");
    const isFirst = (nb || 0) === 0;
    if (opt.ref || isFirst || /^\s*(สนใจ|อยากได้|ขอ(ลิงก์|ราคา|รายละเอียด))/.test(text) || DEF_QUICK.includes(text)) {
      const r = await tagLinks(await prodIntro(pk, isFirst), th);
      const quick = ["📄 PDF กับออนไลน์ต่างกันไง", "🛒 สั่งซื้อแล้วได้อะไร", "💬 คุยกับแอดมิน"];
      await log(th.id, "bot", r, { intro: pk, ref: opt.ref || null, quick });
      return { reply: r, mode: "bot", quick };
    }
  }
  if (!text) return { reply: null, mode: "bot" };

  const day = new Date(Math.floor((Date.now() + 7 * 3600e3) / 864e5) * 864e5 - 7 * 3600e3); // เที่ยงคืนเวลาไทย
  const { count } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("role", "bot").gte("created_at", day.toISOString()).not("meta->>ai", "is", null);
  if ((count || 0) >= (c.daily_limit || 300)) return await handoff("เกินเพดานคำตอบ AI ต่อวัน");

  const { data: hist } = await db.from("chat_messages").select("role,text").eq("thread_id", th.id).order("created_at", { ascending: false }).limit(12);
  const h = (hist || []).reverse().filter((m: any) => m.role === "user" || m.role === "bot" || m.role === "admin");
  const contents = h.map((m: any) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] }));
  const first = h.filter((m: any) => m.role !== "user").length === 0;
  try {
    const g = await gemini(c.model || "gemini-2.5-flash", PROMPT(c.kb || "", await catalog(), first), contents);
    let o: any = {}; try { o = JSON.parse(g.text.replace(/^```(json)?|```$/g, "").trim()); } catch { o = { reply: g.text }; }
    let r = String(o.reply || "").trim().replace(/ข้อสอบ(จริง|เก่า)/g, "แนวข้อสอบ");
    if (!r) return await handoff("AI ตอบว่าง");
    if (o.handoff) return await handoff(String(o.reason || "AI ไม่แน่ใจ"), r);
    r = await tagLinks(r, th);
    let quick = cleanQuick(o.quick); if (!quick.length) quick = first ? DEF_QUICK : ["🛒 วิธีสั่งซื้อ", "📝 ลองทำข้อสอบฟรี", "🔁 ดูชุดอื่น"];
    if (quick.length && !quick.some((x) => x.includes("คุยกับแอดมิน")) && quick.length < 6) quick.push("💬 คุยกับแอดมิน");
    await log(th.id, "bot", r, { ai: g.model, quick });
    return { reply: r, mode: "bot", quick };
  } catch (e) {
    return await handoff("AI ขัดข้อง: " + String((e as Error).message).slice(0, 120));
  }
}

// ---------- เรียนรู้การปิดการขาย ----------
async function tcode(id: string) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id))); return [...h].slice(0, 4).map((x) => x.toString(16).padStart(2, "0")).join(""); }
// ลิงก์เว็บในคำตอบบอท → ติด utm (แชทไหนส่ง) เพื่อผูกออเดอร์กลับมา
async function tagLinks(r: string, th: any) {
  if (th.channel === "test") return r;
  const code = th.code || await tcode(th.id); let n = 0;
  const q = `utm_source=chat&utm_content=c_${code}`; // สั้นที่สุด (ช่องทางรู้จากแชทอยู่แล้ว)
  const out = r.replace(/https:\/\/manidigitalth\.com[A-Za-z0-9\-._~:\/?#@!$&+,;=%]*/g, (u0) => {
    const tail = (u0.match(/[.,;:!?]+$/) || [""])[0]; const u = tail ? u0.slice(0, -tail.length) : u0;
    if (/[?&]utm_source=/.test(u)) return u0;
    const i = u.indexOf("#"); const base = i >= 0 ? u.slice(0, i) : u, hash = i >= 0 ? u.slice(i) : "";
    n++; return base + (base.includes("?") ? "&" : "?") + q + hash + tail;
  });
  if (n) await db.from("chat_threads").update({ code, link_sent: (th.link_sent || 0) + n }).eq("id", th.id);
  return out;
}
async function learnSync() {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const [{ data: ths }, { data: ords }] = await Promise.all([
    db.from("chat_threads").select("id,channel,uid,code,outcome,order_code,created_at,last_at").neq("channel", "test").gte("last_at", since).limit(3000),
    db.from("orders").select("code,total,paid_at,track,line_uid").eq("status", "paid").gte("paid_at", since).limit(5000),
  ]);
  const T = ths || [], O = ords || []; let won = 0, lost = 0;
  const byCode = new Map(T.filter((t: any) => t.code).map((t: any) => [t.code, t]));
  const hit = new Map<string, any>();
  for (const o of O as any[]) {
    const c = String(o.track?.utm_content || ""); let t: any = c.startsWith("c_") ? byCode.get(c.slice(2)) : null;
    if (!t && o.line_uid) t = T.find((x: any) => x.channel === "line" && x.uid === o.line_uid && new Date(o.paid_at) >= new Date(x.created_at) && new Date(o.paid_at).getTime() <= new Date(x.last_at).getTime() + 14 * 864e5);
    if (t && !hit.has(t.id)) hit.set(t.id, o);
  }
  for (const [id, o] of hit) { const t: any = T.find((x: any) => x.id === id); if (t.outcome === "won" && t.order_code === o.code) continue; await db.from("chat_threads").update({ outcome: "won", order_code: o.code, won_value: Number(o.total || 0), won_at: o.paid_at }).eq("id", id); won++; }
  const old = new Date(Date.now() - 7 * 864e5).toISOString();
  const { count } = await db.from("chat_threads").update({ outcome: "lost" }, { count: "exact" }).is("outcome", null).neq("channel", "test").lt("last_at", old);
  lost = count || 0;
  return { won, lost, matched: hit.size };
}
async function transcript(id: string) {
  const { data } = await db.from("chat_messages").select("role,text").eq("thread_id", id).order("created_at").limit(30);
  const lab: Record<string, string> = { user: "ลูกค้า", bot: "บอท", admin: "ทีมงาน" };
  return (data || []).filter((m: any) => lab[m.role]).map((m: any) => `${lab[m.role]}: ${String(m.text).replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
}
async function learnRun(days = 30) {
  await learnSync();
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data: ths } = await db.from("chat_threads").select("id,channel,outcome,won_value,link_sent,handoff_reason").neq("channel", "test").gte("last_at", since).limit(3000);
  const T = (ths || []) as any[];
  const W = T.filter((t) => t.outcome === "won"), L = T.filter((t) => t.outcome !== "won");
  const stats = { threads: T.length, won: W.length, rate: T.length ? Math.round((W.length / T.length) * 1000) / 10 : 0, revenue: W.reduce((a, t) => a + Number(t.won_value || 0), 0), linked: T.filter((t) => t.link_sent > 0).length, handoff: T.filter((t) => t.handoff_reason).length };
  if (T.length < 3) return { ok: false, error: `ข้อมูลยังน้อย (${T.length} แชทใน ${days} วัน) รอให้มีแชทลูกค้ามากขึ้นก่อน`, stats };
  const pick = async (arr: any[], n: number) => { const out: string[] = []; for (const t of arr.slice(0, n)) { const tx = await transcript(t.id); if (tx.split("\n").length >= 2) out.push(tx); } return out; };
  const wTx = await pick(W, 15), lTx = await pick(L.filter((t) => !t.handoff_reason || true), 20);
  const c = await cfg();
  const sys = `คุณคือหัวหน้าทีมขายออนไลน์ของร้าน ManiDigitalTH (ขายแนวข้อสอบเข้า ม.1/ม.4 แบบดิจิทัล ลูกค้าส่วนใหญ่เป็นผู้ปกครอง)
งาน: วิเคราะห์แชทของบอทขาย เทียบแชทที่ "ปิดการขายได้" กับ "ไม่ซื้อ" แล้วสรุปว่าคำตอบแบบไหนพาไปสู่การซื้อ และเสนอตัวอย่างถาม-ตอบใหม่ให้บอทใช้
กติกา: คำตอบที่เสนอต้องสุภาพ ลงท้าย "ครับ" กระชับ ไม่เกิน 6 บรรทัด · ห้ามคิดราคา ส่วนลด โค้ด ของแถม หรือข้อมูลที่ไม่มีในคู่มือ (ถ้าต้องพูดราคาให้เขียน "ราคา ฿…" แทนตัวเลข) · ห้ามเร่งด้วยความเร่งด่วนปลอม ห้ามรับประกันผลสอบ · ห้ามใช้คำว่า "ข้อสอบจริง/ข้อสอบเก่า" · ไม่เสนอซ้ำกับตัวอย่างที่มีในคู่มืออยู่แล้ว
ตอบเป็น JSON เท่านั้น: {"summary":"สรุป 2-4 ประโยค","insights":["ข้อสังเกตสั้นๆ ที่นำไปใช้ได้", ...ไม่เกิน 6],"suggestions":[{"q":"คำถาม/สถานการณ์ลูกค้า","a":"คำตอบแบบนักขายที่แนะนำ","why":"เหตุผลสั้นๆ จากแชทจริง"}, ...5-10 ข้อ]}

=== คู่มือร้านปัจจุบัน (ย่อ) ===
${kbClean(c.kb || "").slice(0, 9000)}`;
  const user = `สถิติ ${days} วัน: แชท ${stats.threads} · ปิดการขาย ${stats.won} (${stats.rate}%) · ยอด ฿${stats.revenue} · ส่งต่อทีมงาน ${stats.handoff}

=== แชทที่ปิดการขายได้ (${wTx.length}) ===
${wTx.map((x, i) => `[W${i + 1}]\n${x}`).join("\n\n") || "(ยังไม่มี)"}

=== แชทที่ไม่ซื้อ (${lTx.length}) ===
${lTx.map((x, i) => `[L${i + 1}]\n${x}`).join("\n\n") || "(ยังไม่มี)"}`.slice(0, 60000);
  const g = await gemini("gemini-2.5-flash", sys, [{ role: "user", parts: [{ text: user }] }]);
  let o: any = {}; try { o = JSON.parse(g.text.replace(/^```(json)?|```$/g, "").trim()); } catch { o = { summary: g.text.slice(0, 1500) }; }
  const clean = (x: string) => String(x || "").replace(/ข้อสอบ(จริง|เก่า)/g, "แนวข้อสอบ").trim();
  const sug = (Array.isArray(o.suggestions) ? o.suggestions : []).slice(0, 12).filter((x: any) => x?.q && x?.a).map((x: any) => ({ q: clean(x.q).slice(0, 300), a: clean(x.a).slice(0, 900), why: clean(x.why).slice(0, 300), status: "pending" }));
  const row = { days, stats, summary: clean(o.summary).slice(0, 2000), insights: (Array.isArray(o.insights) ? o.insights : []).slice(0, 8).map((x: any) => clean(x).slice(0, 300)), suggestions: sug, model: g.model };
  const { data: ins, error } = await db.from("chat_learn").insert(row).select("id").single();
  if (error) throw new Error(error.message);
  return { ok: true, id: ins.id, stats, n: sug.length };
}
// นำคำแนะนำไปใส่คู่มือ (ก่อนหัวข้อโปรโมชัน) หรือข้าม
async function learnApply(id: number, idx: number, ok: boolean, edited?: { q?: string; a?: string }) {
  const { data: L } = await db.from("chat_learn").select("suggestions").eq("id", id).maybeSingle();
  if (!L) throw new Error("ไม่พบรายงาน");
  const S = (L.suggestions || []) as any[]; const s = S[idx]; if (!s) throw new Error("ไม่พบคำแนะนำ");
  if (s.status !== "pending") return { ok: true, already: s.status };
  if (ok) {
    const q = String(edited?.q || s.q).trim(), a = String(edited?.a || s.a).trim();
    const c = await cfg(); let kb = String(c.kb || "");
    const block = `Q: ${q}\nA: ${a}\n`;
    const mk = "\n=== โปรโมชันตอนนี้ ===";
    kb = kb.includes(mk) ? kb.replace(mk, `\n${block}${mk}`) : kb.trimEnd() + "\n\n" + block;
    await db.from("chat_config").update({ kb }).eq("id", 1);
    s.q = q; s.a = a;
  }
  s.status = ok ? "applied" : "skipped"; s.at = now();
  await db.from("chat_learn").update({ suggestions: S }).eq("id", id);
  return { ok: true };
}

async function verifyFb(raw: string, sig: string) {
  if (!APP_SECRET || !sig.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join(""), s = sig.slice(7);
  if (hex.length !== s.length) return false; let d = 0; for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ s.charCodeAt(i); return d === 0;
}
async function onFb(b: any) {
  for (const en of b.entry || []) for (const ev of en.messaging || []) {
    try {
      const psid = String(ev.sender?.id || ""); if (!psid || psid === PAGE_ID) {
        // ข้อความที่เพจส่งเอง (echo): ถ้าไม่ใช่บอท = แอดมินตอบเองใน Inbox → ให้บอทเงียบ
        if (ev.message?.is_echo && ev.message?.metadata !== "mdth-bot" && ev.message?.metadata !== "mdth-admin" && ev.recipient?.id) { const id = "fb:" + ev.recipient.id; await db.from("chat_threads").update({ mode: "human", human_until: new Date(Date.now() + 12 * 3600e3).toISOString(), handoff_reason: "แอดมินตอบใน Inbox" }).eq("id", id); }
        continue;
      }
      if (ev.message?.is_echo) continue;
      const text = String(ev.message?.text || ev.postback?.title || "").trim();
      const refo = ev.referral || ev.postback?.referral || ev.message?.referral || null; // m.me?ref= · โฆษณา · ปุ่มเริ่มต้น
      const ref = refo ? String(refo.ref || (refo.ad_id ? "ad_" + refo.ad_id : "") || refo.source || "") : "";
      if (!text && !ref) continue;
      const r = await answer("fb", psid, text, { ref });
      if (r.reply) await fbSend(psid, r.reply, "mdth-bot", (r as any).quick || []);
    } catch (e) { console.error("fb", (e as Error).message); }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url);
  if (req.method === "GET") { // ยืนยัน webhook Messenger
    if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === VERIFY) return new Response(u.searchParams.get("hub.challenge") || "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  const raw = await req.text();
  const fbSig = req.headers.get("x-hub-signature-256") || "";
  if (fbSig) {
    if (!(await verifyFb(raw, fbSig))) return new Response("bad signature", { status: 401 });
    let b: any = {}; try { b = JSON.parse(raw); } catch { return new Response("ok"); }
    if (b.object === "page") bg(onFb(b));
    return new Response("EVENT_RECEIVED");
  }
  let b: Record<string, any> = {}; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  // ภายใน: จากฟังก์ชัน line
  if (b.action === "answer") {
    if (!t || t !== KEY) return json({ ok: false, error: "forbidden" }, 403);
    try { return json({ ok: true, ...(await answer(String(b.channel || "line"), String(b.uid || ""), String(b.text || ""))) }); }
    catch (e) { return json({ ok: false, error: String((e as Error).message) }); }
  }
  // งานตั้งเวลา (pg_cron ไม่มี token): อัปเดตผลการขาย / รายงานรายสัปดาห์ (กันเรียกถี่)
  if ((b.action === "learn_sync" || b.action === "learn_run") && !t) {
    try {
      if (b.action === "learn_sync") return json({ ok: true, ...(await learnSync()) });
      const { data: last } = await db.from("chat_learn").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (last && Date.now() - new Date(last.created_at).getTime() < 6 * 864e5) return json({ ok: false, error: "เพิ่งวิเคราะห์ไปแล้ว" });
      return json(await learnRun(30));
    } catch (e) { return json({ ok: false, error: String((e as Error).message) }); }
  }
  // หลังบ้าน
  const { data: au } = await db.auth.getUser(t);
  if (!au?.user) return json({ ok: false, error: "auth" }, 401);
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", au.user.id).maybeSingle();
  if (!a || !(a.role === "owner" || (a.perms || []).includes("orders"))) return json({ ok: false, error: "forbidden" }, 403);
  try {
    if (b.action === "ping") {
      let fb = "", fbOk = false; try { if (b.refresh) { ptCache = ""; await derivePageToken(true); } await pageToken(); fbOk = true; } catch (e) { fb = (e as Error).message; }
      return json({ ok: true, gemini: GKEYS.length, line: !!LINE_TOKEN, fbPage: fbOk, fbErr: fb, appSecret: !!APP_SECRET, chatToken: !!CHAT_TOKEN, webhook: URL_ + "/functions/v1/chat", verify: VERIFY });
    }
    if (b.action === "fb_subscribe" || b.action === "fb_status") { // ผูกเพจกับแอปเพื่อรับข้อความ (pages_manage_metadata)
      if (b.refresh) { ptCache = ""; await derivePageToken(true); }
      const pt = await pageToken();
      if (b.action === "fb_subscribe") { const r = await fetch(`${GRAPH}/${PAGE_ID}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,messaging_referrals,message_echoes&access_token=${encodeURIComponent(pt)}`, { method: "POST" }); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error?.message || "HTTP " + r.status); }
      const r2 = await fetch(`${GRAPH}/${PAGE_ID}/subscribed_apps?access_token=${encodeURIComponent(pt)}`); const j2 = await r2.json();
      return json({ ok: !j2.error, apps: (j2.data || []).map((x: any) => ({ name: x.name, fields: x.subscribed_fields })), error: j2.error?.message });
    }
    if (b.action === "test") { // ทดลองถามบอท (ไม่ส่งออกไปไหน)
      if (b.reset) await db.from("chat_threads").delete().eq("id", "test:admin");
      return json({ ok: true, ...(await answer("test", "admin", String(b.text || ""))) });
    }
    if (b.action === "send") { // ทีมงานตอบลูกค้าจากหลังบ้าน
      const { data: th } = await db.from("chat_threads").select("*").eq("id", String(b.thread)).maybeSingle();
      if (!th) return json({ ok: false, error: "no thread" }, 404);
      const text = String(b.text || "").trim(); if (!text) return json({ ok: false, error: "empty" }, 400);
      if (th.channel === "line") { const r = await lineApi("/v2/bot/message/push", { to: th.uid, messages: [{ type: "text", text: text.slice(0, 4900) }] }); if (!r.ok) throw new Error(r.data?.message || "LINE " + r.status); }
      else if (th.channel === "fb") await fbSend(th.uid, text, "mdth-admin");
      await log(th.id, "admin", text);
      await db.from("chat_threads").update({ mode: "human", human_until: new Date(Date.now() + 12 * 3600e3).toISOString(), unread: 0, last_at: now() }).eq("id", th.id);
      return json({ ok: true });
    }
    if (b.action === "learn_sync") return json({ ok: true, ...(await learnSync()) });
    if (b.action === "learn_run") return json(await learnRun(Math.min(90, Math.max(7, Number(b.days) || 30))));
    if (b.action === "learn_apply") return json(await learnApply(Number(b.id), Number(b.idx), !!b.ok, b.edited));
    if (b.action === "mode") {
      const m = b.mode === "human" ? { mode: "human", human_until: new Date(Date.now() + 24 * 3600e3).toISOString() } : { mode: "bot", human_until: null, handoff_reason: null };
      await db.from("chat_threads").update(m).eq("id", String(b.thread));
      return json({ ok: true });
    }
  } catch (e) { return json({ ok: false, error: String((e as Error).message) }); }
  return json({ ok: false, error: "action" }, 400);
});
