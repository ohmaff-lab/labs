// ManiDigitalTH — แชทตอบลูกค้าอัตโนมัติ (Edge Function "chat") · ปิด Verify JWT
// 1) Messenger webhook ของเพจ Mani Digital TH: GET (ยืนยัน webhook) / POST (ตรวจ X-Hub-Signature-256 ด้วย FB_APP_SECRET)
// 2) ภายใน: ฟังก์ชัน line เรียก {action:"answer"} พร้อม Bearer = service key → ได้ข้อความตอบกลับไป reply ใน LINE (ไม่นับโควตา)
// 3) หลังบ้าน (Bearer ผู้ดูแล สิทธิ์ orders): ping · test · send · mode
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
async function fbSend(psid: string, text: string, tag = "mdth-bot") {
  const t = await pageToken();
  const r = await fetch(`${GRAPH}/${PAGE_ID}/messages?access_token=${encodeURIComponent(t)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message: { text: text.slice(0, 1990), metadata: tag } }) });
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
ตอบเป็น JSON เท่านั้น: {"reply":"ข้อความถึงลูกค้า","handoff":false,"reason":"สั้นๆ ถ้า handoff"}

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
async function answer(channel: string, uid: string, text: string, opt: { send?: boolean } = {}) {
  const c = await cfg();
  const th = await thread(channel, uid);
  const unread = (th.unread || 0) + 1;
  await log(th.id, "user", text);
  await db.from("chat_threads").update({ last_at: now(), last_text: text.slice(0, 200), unread }).eq("id", th.id);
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
    await log(th.id, "bot", r, { ai: g.model });
    return { reply: r, mode: "bot" };
  } catch (e) {
    return await handoff("AI ขัดข้อง: " + String((e as Error).message).slice(0, 120));
  }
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
      if (!text) continue;
      const r = await answer("fb", psid, text);
      if (r.reply) await fbSend(psid, r.reply);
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
      if (b.action === "fb_subscribe") { const r = await fetch(`${GRAPH}/${PAGE_ID}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,message_echoes&access_token=${encodeURIComponent(pt)}`, { method: "POST" }); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error?.message || "HTTP " + r.status); }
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
    if (b.action === "mode") {
      const m = b.mode === "human" ? { mode: "human", human_until: new Date(Date.now() + 24 * 3600e3).toISOString() } : { mode: "bot", human_until: null, handoff_reason: null };
      await db.from("chat_threads").update(m).eq("id", String(b.thread));
      return json({ ok: true });
    }
  } catch (e) { return json({ ok: false, error: String((e as Error).message) }); }
  return json({ ok: false, error: "action" }, 400);
});
