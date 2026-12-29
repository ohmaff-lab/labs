// ManiDigitalTH — ระบบสั่งซื้อ (Supabase Edge Function "shop")
// จ่ายด้วย QR พร้อมเพย์ของบริษัท → ลูกค้าแนบสลิป → ตรวจสลิปอัตโนมัติ (EasySlip) → ส่งลิงก์ดาวน์โหลดทางอีเมล
// ตรวจไม่ผ่าน/ยังไม่มีคีย์ → สถานะ "รอตรวจ" ให้ผู้ดูแลกดอนุมัติในหลังบ้าน
// Secrets: BREVO_API_KEY (หรือ manidigitalth), EASYSLIP_API_KEY (ถ้ามี), LINE_CHANNEL_ACCESS_TOKEN (ถ้ามี) · ปิด Verify JWT
// LINE: ลูกค้าที่ผูก LINE กับคำสั่งซื้อ (orders.line_uid ผ่านฟังก์ชัน line) ได้ลิงก์ทาง LINE ด้วย · ผู้ดูแลใน line_admins ได้แจ้งเตือนสลิป/ชำระสำเร็จ
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const SITE = "https://manidigitalth.com";
const SENDER = { name: "ManiDigitalTH", email: "hello@manidigitalth.com" };
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const BREVO = Deno.env.get("BREVO_API_KEY") || Deno.env.get("manidigitalth") || "";
const SLIPKEY = Deno.env.get("EASYSLIP_API_KEY") || "";
const OPN = Deno.env.get("OPN_SECRET_KEY") || "";
const LINE_TOKEN = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") || "";
// กุญแจผู้ช่วย (Claude) ใช้ตอนคอมผู้ใช้ปิด: ทำได้เฉพาะ ดูสถานะ/ส่งอีเมลซ้ำ/ส่งลิงก์ดาวน์โหลดทาง LINE · ไม่อนุมัติเงิน ไม่แก้ราคา
const AGENT_KEY = Deno.env.get("AGENT_KEY") || "";
const AGENT_ACTS = ["ping", "order_info", "orders_attention", "resend", "dl_line"];
const dlUrl = (o: any) => `${SITE}/?openExternalBrowser=1#/dl/${o.dl_token}`;
const dlText = (o: any) => `คำสั่งซื้อ ${o.code} ชำระเรียบร้อยแล้วครับ 🙏\n\n⬇ ดาวน์โหลดไฟล์ (กดซ้ำได้):\n${dlUrl(o)}\n\n💻 ถ้าซื้อชุดที่มีห้องเรียนออนไลน์ ในหน้าเดียวกันจะมี "รหัส" ให้กดเข้าห้องเรียนแล้วใส่รหัสนั้นได้เลย\nถ้าเปิดไม่ได้ ทักกลับมาได้เลยครับ`;
// Meta Conversions API: ส่ง Purchase จากหลังบ้าน (event_id = pur-<code> ตรงกับ Pixel หน้าเว็บ → Meta ตัดซ้ำ) · Secret META_CAPI_TOKEN
const CAPI_TOKEN = Deno.env.get("META_CAPI_TOKEN") || "";
const PIXEL_ID = "1454413588154254";
// LINE push (นับโควตาข้อความของ OA: ฟรี 300/เดือน) · พลาดไม่เป็นไร ลูกค้ายังมีอีเมลและหน้าเว็บ
async function linePush(to: string | string[], text: string) {
  const list = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (!LINE_TOKEN || !list.length) return;
  const body = list.length === 1 ? { to: list[0], messages: [{ type: "text", text: text.slice(0, 4900) }] } : { to: list.slice(0, 500), messages: [{ type: "text", text: text.slice(0, 4900) }] };
  await fetch("https://api.line.me/v2/bot/message/" + (list.length === 1 ? "push" : "multicast"), { method: "POST", headers: { Authorization: "Bearer " + LINE_TOKEN, "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
}
async function lineAdmins(text: string) {
  if (!LINE_TOKEN) return;
  try { const { data } = await db.from("line_admins").select("uid"); await linePush((data || []).map((x) => x.uid), text); } catch (_) { /* ยังไม่ได้รัน line.sql */ }
}
const maskMail = (e: string) => String(e || "").replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + "*".repeat(Math.min(6, b.length)) + c);
async function lineOa() { const { data } = await db.from("settings").select("value").eq("key", "line").maybeSingle(); return String((data?.value as any)?.oa || ""); }
async function opn(path: string, body?: Record<string, unknown>) {
  const r = await fetch("https://api.omise.co" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Basic " + btoa(OPN + ":"), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.object === "error") throw new Error("Opn: " + (j.message || r.status));
  return j;
}
// ชื่อวิชาจากชื่อไฟล์ เช่น 1798…-TU4_Math_5sets.pdf → คณิตศาสตร์ (ไม่ตรง → "" ใช้ชื่อเดิม)
const FILE_SUBJ: [RegExp, string][] = [[/math/i, "คณิตศาสตร์"], [/sci/i, "วิทยาศาสตร์"], [/eng/i, "ภาษาอังกฤษ"], [/thai|_tha/i, "ภาษาไทย"], [/soc/i, "สังคมศึกษา"]];
function fileSubject(path: string): string { const f = path.split("/").pop() || ""; const m = FILE_SUBJ.find(([re]) => re.test(f)); return m ? m[1] : ""; }

const db = createClient(URL_, KEY, { auth: { persistSession: false } });

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const baht = (n: number) => "฿" + Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isUuid = (s: unknown) => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
// ชุดออนไลน์: 1 คำสั่งซื้อ = 1 รหัสกลุ่ม เปิดได้ทุกวิชาในกลุ่ม (ฟังก์ชัน learn ตรวจด้วย KIT_GROUPS ชุดเดียวกัน)
const SUBJ: Record<string, string> = { sci: "วิทยาศาสตร์", math: "คณิตศาสตร์", eng: "ภาษาอังกฤษ", thai: "ภาษาไทย", soc: "สังคมศึกษา" };
const KG: Record<string, { p: string; kits: string[] }> = {
  "ent4-all": { p: "G4", kits: ["ent4-sci", "ent4-math", "ent4-eng", "ent4-thai", "ent4-soc"] },
  "tu4-all": { p: "GU", kits: ["tu4-sci", "tu4-math", "tu4-eng", "tu4-thai", "tu4-soc"] },
  "ent1-all": { p: "GP", kits: ["ent1-sci", "ent1-math", "ent1-eng", "ent1-thai", "ent1-soc"] },
  "sci-m123": { p: "GS", kits: ["sci-m1", "sci-m2", "sci-m3"] },
  "sciep-m123": { p: "GE", kits: ["sci-ep-m1", "sci-ep-m2", "sci-ep-m3"] },
  "m4-all10": { p: "GA", kits: ["ent4-sci", "ent4-math", "ent4-eng", "ent4-thai", "ent4-soc", "tu4-sci", "tu4-math", "tu4-eng", "tu4-thai", "tu4-soc"] },
};
const SIM_NAMES: Record<string, string> = { static: "Static Lab ไฟฟ้าสถิต", wave: "Wave Lab คลื่นและเสียง", optics: "Optics Lab แสง", logic: "Logic Lab ลอจิกเกต", magnet: "Magnet Lab แม่เหล็ก", motion: "Motion Lab แรงและการเคลื่อนที่", energy: "Energy Lab พลังงานไฟฟ้า", iv: "I–V Lab กระแส–แรงดัน", motor: "Motor Lab มอเตอร์และหม้อแปลง", junior: "Circuit Lab Junior วงจรเบื้องต้น", circuit: "Circuit Lab วงจรไฟฟ้า" };
const SIM_PFX: Record<string, string> = { static: "LS", wave: "LW", optics: "LO", logic: "LG", magnet: "LM", motion: "LN", energy: "LE", iv: "LV", motor: "LR", junior: "LJ", circuit: "LC" };
for (const n of Object.keys(SIM_NAMES)) KG["sim-" + n] = { p: SIM_PFX[n], kits: ["sim-" + n] };
KG["sim-all"] = { p: "LA", kits: Object.keys(SIM_NAMES).map((n) => "sim-" + n) };
const kitLabel = (k: string) => {
  const m = k.match(/^(ent4|tu4|ent1)-(\w+)$/); if (m) return ({ ent4: "เข้า ม.4", tu4: "เข้า ม.4 TU", ent1: "เข้า ม.1 สาธิต" } as any)[m[1]] + " · " + (SUBJ[m[2]] || m[2]);
  const g = k.match(/^sci-(ep-)?m(\d)$/); if (g) return (g[1] ? "เก่งวิทย์ EP" : "เก่งวิทย์") + " ม." + g[2];
  const sm = k.match(/^sim-([a-z]+)$/); if (sm && SIM_NAMES[sm[1]]) return "แล็บจำลอง · " + SIM_NAMES[sm[1]];
  return k;
};
const KAL = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
async function kitCodesFor(o: any): Promise<{ title: string; code: string; links: { label: string; url: string }[] }[]> {
  const ids = (o.items as any[]).map((i) => i.id);
  const { data: its } = await db.from("items").select("id,title,kit_group,sku").in("id", ids);
  const out = [];
  for (const it of its || []) {
    const grp = KG[String((it as any).kit_group || "")]; if (!grp) continue;
    const g = String((it as any).kit_group);
    let code = "";
    for (let tries = 0; tries < 5 && !code; tries++) {
      const { data: ex } = await db.from("kit_codes").select("code").eq("channel", "web").eq("mp_order", o.code).eq("kit", g).eq("revoked", false).limit(1);
      if (ex?.length) { code = ex[0].code; break; }
      const r = crypto.getRandomValues(new Uint8Array(8)); const c = Array.from(r, (x) => KAL[x % 32]).join("");
      const nc = grp.p + "-" + c.slice(0, 4) + "-" + c.slice(4);
      const { error } = await db.from("kit_codes").insert({ code: nc, kit: g, scope: "all", batch: "web " + new Date().toISOString().slice(0, 10), note: "ซื้อออนไลน์บนเว็บ " + o.code, channel: "web", mp_order: o.code, sku: (it as any).sku || null, seq: 1, shop: "manidigitalth.com" });
      if (!error) code = nc;
    }
    if (code) out.push({ title: it.title, code, links: grp.kits.map((k) => ({ label: kitLabel(k), url: `${SITE}/kit/${k}/?c=${code}` })) });
  }
  return out;
}

async function mail(to: string, subject: string, inner: string) {
  if (!BREVO) throw new Error("no BREVO key");
  const html = `<div style="font-family:Tahoma,sans-serif;font-size:15px;line-height:1.65;color:#14213d;max-width:560px">${inner}<hr style="border:0;border-top:1px solid #ddd;margin:24px 0 10px"><p style="font-size:12px;color:#777">ManiDigitalTH · สื่อการสอนภาษาไทย ป.1–ม.6 · <a href="${SITE}" style="color:#777">manidigitalth.com</a></p></div>`;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": BREVO, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: SENDER, to: [{ email: to }], subject, htmlContent: html }) });
  if (!r.ok) throw new Error("Brevo " + r.status);
  await db.from("mail_log").insert({ kind: "order", email: to });
}
async function adminEmails(): Promise<string[]> {
  const { data } = await db.from("admins").select("user_id");
  const out: string[] = [];
  for (const a of data || []) { const u = await db.auth.admin.getUserById(a.user_id); if (u.data?.user?.email) out.push(u.data.user.email); }
  return out;
}
async function isAdmin(req: Request, perm = "") {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return false;
  const { data } = await db.auth.getUser(t); const uid = data?.user?.id;
  if (!uid) return false;
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", uid).maybeSingle();
  return !!a && (!perm || a.role === "owner" || (a.perms || []).includes(perm));
}
const kshopOk = (t: unknown) => { const v = String(t || ""); return /^000201/.test(v) && /A00000067701011[23]/.test(v) && /5303764/.test(v); };
const useKshop = (pay: Record<string, string>) => pay.mode !== "promptpay" && kshopOk(pay.kshop);
const payOut = (pay: Record<string, string>) => ({ promptpay: useKshop(pay) ? "" : pay.promptpay, kshop: useKshop(pay) ? pay.kshop : "", mode: useKshop(pay) ? "kshop" : "promptpay", account_name: pay.account_name || "", note: pay.note || "" });
// คูปอง: คืนส่วนลด (บาท) หรือข้อความเหตุผลที่ใช้ไม่ได้ · นับการใช้เฉพาะออร์เดอร์ที่จ่ายแล้ว
async function couponFor(codeIn: unknown, subtotal: number, email: string): Promise<{ ok: boolean; code?: string; discount?: number; label?: string; reason?: string }> {
  const code = String(codeIn || "").trim().toUpperCase();
  if (!code) return { ok: false, reason: "กรอกโค้ดคูปอง" };
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { ok: false, reason: "ไม่พบคูปองนี้" };
  const { data: c } = await db.from("coupons").select("*").eq("code", code).maybeSingle();
  if (!c || !c.active) return { ok: false, reason: "ไม่พบคูปองนี้ หรือปิดใช้งานแล้ว" };
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // เวลาไทย
  if (c.starts_at && today < c.starts_at) return { ok: false, reason: "คูปองนี้ยังไม่เริ่มใช้" };
  if (c.expires_at && today > c.expires_at) return { ok: false, reason: "คูปองนี้หมดอายุแล้ว" };
  if (subtotal < Number(c.min_total || 0)) return { ok: false, reason: `ใช้ได้เมื่อซื้อครบ ${baht(Number(c.min_total))}` };
  if (c.max_uses != null) { const { count } = await db.from("orders").select("id", { count: "exact", head: true }).eq("coupon", code).eq("status", "paid"); if ((count || 0) >= c.max_uses) return { ok: false, reason: "คูปองนี้ถูกใช้ครบจำนวนแล้ว" }; }
  if (c.per_email != null && email) { const { count } = await db.from("orders").select("id", { count: "exact", head: true }).eq("coupon", code).eq("status", "paid").eq("email", email); if ((count || 0) >= c.per_email) return { ok: false, reason: "อีเมลนี้ใช้คูปองนี้ครบแล้ว" }; }
  let d = c.kind === "percent" ? subtotal * Number(c.value) / 100 : Number(c.value);
  if (c.kind === "percent" && c.max_off != null) d = Math.min(d, Number(c.max_off));
  d = Math.round(Math.min(d, Math.max(0, subtotal - 1)) * 100) / 100; // เหลือจ่ายอย่างน้อย 1 บาท
  if (d <= 0) return { ok: false, reason: "คูปองนี้ใช้กับยอดนี้ไม่ได้" };
  return { ok: true, code, discount: d, label: c.kind === "percent" ? `ลด ${Number(c.value)}%` : `ลด ${baht(Number(c.value))}` };
}
async function settings() { const { data } = await db.from("settings").select("value").eq("key", "payment").maybeSingle(); return (data?.value || {}) as Record<string, string>; }

// บัตรอัปเกรด: ต้องมีบัตรชั้นเดียว (kind=year) ที่ยังไม่หมดอายุ · ได้ครบทุกชั้นถึงวันหมดอายุของบัตรเดิม (ตัวที่หมดช้าสุด)
async function upgradeBase(email: string, upPlan: string) {
  const { data: ms } = await db.from("memberships").select("plan,expires_at").ilike("email", email);
  const { data: ps } = await db.from("plans").select("id,grades,kind");
  const P = ps || []; const up = P.find((p) => p.id === upPlan); const need: string[] = up?.grades || [];
  const live = (ms || []).filter((m) => new Date(m.expires_at).getTime() > Date.now());
  const covers = (g: string) => live.some((m) => (P.find((p) => p.id === m.plan)?.grades || []).includes(g));
  if (need.length && need.every(covers)) return { ok: false, error: "already_all", message: "บัญชีนี้มีสิทธิ์ครบทุกชั้นอยู่แล้ว ไม่ต้องอัปเกรด" };
  const base = live.filter((m) => { const p = P.find((x) => x.id === m.plan); return p && p.kind === "year" && (p.grades || []).length < need.length; });
  if (!base.length) return { ok: false, error: "need_base", message: "บัตรอัปเกรดใช้ได้เมื่ออีเมลนี้มีบัตรสมาชิกชั้นใดชั้นหนึ่ง (ม.1 / ม.2 / ม.3) ที่ยังไม่หมดอายุ · ตรวจว่ากรอกอีเมลเดียวกับที่ใช้แลกบัตรชั้น" };
  const until = base.reduce((a, b) => (new Date(b.expires_at) > new Date(a.expires_at) ? b : a)).expires_at;
  return { ok: true, until };
}
// อีเมลแนะนำวิธีเข้าห้องเรียนด้วยรหัส (ใช้รหัสที่ออกให้ออเดอร์นี้แล้วเท่านั้น ไม่สร้างใหม่)
async function kitRemindMail(o: any, nth = 1): Promise<{ subject: string; html: string; codes: number } | null> {
  const { data: kc } = await db.from("kit_codes").select("code,kit,activated_at,revoked").eq("channel", "web").eq("mp_order", o.code).eq("revoked", false);
  if (!kc?.length) return null;
  const ids = (o.items as any[]).map((i) => i.id);
  const { data: its } = await db.from("items").select("id,title,kit_group,paid_file").in("id", ids);
  let blocks = ""; let hasFile = false;
  for (const it of its || []) {
    if ((it as any).paid_file) hasFile = true;
    const g = String((it as any).kit_group || ""); const grp = KG[g]; if (!grp) continue;
    const c = kc.find((x) => x.kit === g); if (!c) continue;
    blocks += `<div style="border:1px solid #cfe6d8;border-radius:12px;padding:12px 14px;margin:12px 0"><p style="margin:0 0 6px"><b>${esc(it.title)}</b></p><p style="margin:0 0 8px">รหัสห้องเรียน (ใช้ได้ทุกวิชาในชุด): <b style="font-family:monospace;font-size:18px;letter-spacing:1px">${esc(c.code)}</b></p><p style="margin:0 0 4px;font-size:14px">กดชื่อวิชาด้านล่าง ระบบใส่รหัสให้อัตโนมัติ:</p><ul style="margin:0;padding-left:20px">${grp.kits.map((k: string) => `<li><a href="${SITE}/kit/${k}/?c=${c.code}">${esc(kitLabel(k))}</a></li>`).join("")}</ul></div>`;
  }
  if (!blocks) return null;
  const html = `<p>สวัสดีครับ${o.name ? " คุณ" + esc(o.name) : ""}</p>
    <p>ขอบคุณที่สั่งซื้อ <b>${esc(o.code)}</b> ครับ ${nth >= 3 ? "อีเมลนี้เป็นการแจ้งเตือนครั้งสุดท้าย ทีมงานเห็นว่ายังไม่ได้เปิดใช้" : "ทีมงานเห็นว่ายังไม่ได้เปิดใช้"}<b>ห้องเรียนออนไลน์</b>ที่มากับชุดนี้ จึงส่งวิธีเข้าใช้งานมาให้อีกครั้ง</p>
    ${blocks}
    <p><b>วิธีใช้ 3 ขั้น</b></p>
    <ol style="padding-left:20px;margin-top:0"><li>กดชื่อวิชาที่ต้องการฝึก (เปิดบนมือถือ แท็บเล็ต หรือคอมพิวเตอร์ก็ได้)</li><li>เลือกชุดข้อสอบ แล้วเริ่มทำได้เลย ตอบผิดระบบบอกเฉลยพร้อมคำอธิบายทันที</li><li>ทำซ้ำได้ไม่จำกัด เก็บคะแนนไว้ดูพัฒนาการ</li></ol>
    <p style="font-size:14px;color:#555">รหัสใช้ได้ 1 ปีนับจากวันแรกที่เปิดใช้ · สูงสุด 3 เครื่อง (เช่น มือถือลูก + แท็บเล็ต + คอมพิวเตอร์)</p>
    ${hasFile ? `<p><a href="${SITE}/#/dl/${o.dl_token}" style="display:inline-block;background:#3fc98a;color:#073a24;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">⬇ ดาวน์โหลดไฟล์ PDF อีกครั้ง</a></p>` : ""}
    <p>ติดปัญหาตรงไหน ตอบกลับอีเมลนี้ได้เลยครับ ทีมงานยินดีช่วย 🙏</p>`;
  return { subject: `${nth >= 3 ? "(แจ้งเตือนครั้งสุดท้าย) " : ""}วิธีเข้าห้องเรียนออนไลน์ · คำสั่งซื้อ ${o.code} — ManiDigitalTH`, html, codes: kc.length };
}
// เตือนตามรอบ: วันที่ 1, 3, 7 หลังชำระ (สูงสุด 3 ครั้ง) · หยุดทันทีเมื่อเปิดใช้รหัสแล้ว หรือครบ 3 ครั้ง
const REMIND_DAYS = [1, 3, 7];
async function remindUnused(): Promise<string[]> {
  const now = Date.now();
  const { data: os } = await db.from("orders").select("*").eq("status", "paid").gt("total", 0).lt("remind_count", REMIND_DAYS.length)
    .lte("paid_at", new Date(now - REMIND_DAYS[0] * 864e5).toISOString()).gte("paid_at", new Date(now - 30 * 864e5).toISOString()).limit(100);
  const sent: string[] = [];
  for (const o of os || []) {
    if (String(o.ref || "").startsWith("redeem:")) continue;
    const n = Number(o.remind_count) || 0;
    if (now - new Date(o.paid_at).getTime() < REMIND_DAYS[n] * 864e5) continue; // ยังไม่ถึงรอบถัดไป
    if (o.remind_at && now - new Date(o.remind_at).getTime() < 20 * 3600e3) continue; // กันส่งถี่เกิน (อย่างน้อยห่าง ~1 วัน)
    const { data: kc } = await db.from("kit_codes").select("activated_at").eq("channel", "web").eq("mp_order", o.code).eq("revoked", false);
    if (!kc?.length || kc.some((k) => k.activated_at)) continue; // ไม่มีรหัส หรือเปิดใช้แล้ว → หยุด
    const m = await kitRemindMail(o, n + 1); if (!m) continue;
    try { await mail(o.email, m.subject, m.html); await db.from("orders").update({ remind_at: new Date().toISOString(), remind_count: n + 1 }).eq("id", o.id); sent.push(o.code + "#" + (n + 1)); } catch (_) { /* รอบหน้าลองใหม่ */ }
    if (sent.length >= 30) break;
  }
  if (sent.length) await lineAdmins(`📧 อีเมลเตือนวิธีเข้าห้องเรียน ${sent.length} ฉบับ: ${sent.join(", ")} (#=ครั้งที่)`);
  return sent;
}
async function sha256(v: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)); return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
function normPhone(v: unknown) { let d = String(v || "").replace(/\D/g, ""); if (d.startsWith("0") && d.length === 10) d = "66" + d.slice(1); return /^66\d{9}$/.test(d) ? d : ""; }
async function capiTestCode() { try { const { data } = await db.from("settings").select("value").eq("key", "meta").maybeSingle(); return String((data?.value as any)?.test_code || ""); } catch (_) { return ""; } }
// ส่ง Purchase เข้า Meta (พลาดไม่กระทบลูกค้า) · บันทึกผลใน orders.capi_status
async function sendCapi(code: string): Promise<string> {
  if (!CAPI_TOKEN) return "no_token";
  const { data: o } = await db.from("orders").select("*").eq("code", code).maybeSingle();
  if (!o || o.status !== "paid") return "not_paid";
  const value = Number(o.paid_amount ?? o.amount ?? o.total) || 0;
  if (!(value > 0) || String(o.ref || "").startsWith("redeem:")) return "skip";
  const t = (o.track || {}) as Record<string, string>;
  const ud: Record<string, unknown> = { em: [await sha256(String(o.email).trim().toLowerCase())], external_id: [await sha256(String(o.email).trim().toLowerCase())], country: [await sha256("th")] };
  const ph = normPhone(o.phone); if (ph) ud.ph = [await sha256(ph)];
  const nm = String(o.name || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (nm[0]) ud.fn = [await sha256(nm[0])]; if (nm.length > 1) ud.ln = [await sha256(nm[nm.length - 1])];
  if (t.ip) ud.client_ip_address = t.ip; if (t.ua) ud.client_user_agent = t.ua; if (t.fbp) ud.fbp = t.fbp; if (t.fbc) ud.fbc = t.fbc;
  const items = (o.items || []) as any[];
  const ev = { event_name: "Purchase", event_time: Math.floor(new Date(o.paid_at || Date.now()).getTime() / 1000), event_id: "pur-" + o.code, action_source: "website", event_source_url: SITE + "/#/order/" + o.code, user_data: ud,
    custom_data: { currency: "THB", value, order_id: o.code, content_type: "product", content_ids: items.map((i) => i.id), num_items: items.length, ...(t.utm_content ? { utm_content: t.utm_content } : {}), ...(t.utm_campaign ? { utm_campaign: t.utm_campaign } : {}) } };
  const body: Record<string, unknown> = { data: [ev] }; const tc = await capiTestCode(); if (tc) body.test_event_code = tc;
  let st = "";
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PIXEL_ID}/events?access_token=${encodeURIComponent(CAPI_TOKEN)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    st = r.ok ? "sent" + (tc ? ":test" : "") : "failed:" + String((j as any)?.error?.message || r.status).slice(0, 180);
  } catch (e) { st = "failed:" + String(e).slice(0, 180); }
  await db.from("orders").update({ capi_status: st, capi_at: new Date().toISOString() }).eq("id", o.id);
  return st;
}
async function markPaid(o: any, how: string, ref?: string, paid?: number, notify = true) {
  const { error } = await db.from("orders").update({ status: "paid", paid_at: new Date().toISOString(), note: how, slip_ref: ref || null, paid_amount: paid ?? o.amount }).eq("id", o.id).neq("status", "paid");
  if (error) throw error;
  const redeem = how.startsWith("แลกโค้ด");
  const list = (o.items as any[]).map((i) => `<li>${esc(i.title)}${redeem ? "" : " — " + baht(i.price)}</li>`).join("");
  // บัตรสมาชิกห้องเรียน: เปิดสิทธิ์/ต่ออายุตามแผน (นับต่อจากวันหมดอายุเดิมถ้ายังไม่หมด)
  let memberHtml = "", fileOnly = true, hasFile = false;
  try {
    const { data: its } = await db.from("items").select("id,plan,paid_file").in("id", (o.items as any[]).map((i) => i.id));
    hasFile = (its || []).some((x: any) => !!String(x.paid_file || "").trim()); // ชุดออนไลน์ที่มีไฟล์ PDF ด้วย → ต้องมีปุ่มดาวน์โหลด
    for (const it of its || []) {
      if (!it.plan) continue; fileOnly = false;
      const { data: p } = await db.from("plans").select("id,name,days,kind").eq("id", it.plan).maybeSingle(); if (!p) continue;
      const email = String(o.email).toLowerCase();
      const { data: m } = await db.from("memberships").select("id,expires_at,last_order").eq("email", email).eq("plan", p.id).maybeSingle();
      if (m && m.last_order === o.code) { memberHtml += `<p>✅ ${esc(p.name)} ใช้ได้ถึง <b>${new Date(m.expires_at).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" })}</b></p>`; continue; }
      let until: string;
      if (p.kind === "upgrade") {
        const ub = await upgradeBase(email, p.id);
        if (!ub.ok) { memberHtml += `<p>⚠️ ${esc(p.name)}: ${esc(ub.message || "")} — ทีมงานจะตรวจสอบและติดต่อกลับ</p>`; if (notify) await lineAdmins(`⚠️ อัปเกรดไม่สำเร็จ ${o.code} · ${email} · ${ub.error}`); continue; }
        until = new Date(Math.max(new Date(ub.until!).getTime(), m ? new Date(m.expires_at).getTime() : 0)).toISOString();
      } else {
        const base = m && new Date(m.expires_at).getTime() > Date.now() ? new Date(m.expires_at).getTime() : Date.now();
        until = new Date(base + Number(p.days) * 864e5).toISOString();
      }
      if (m) await db.from("memberships").update({ expires_at: until, last_order: o.code, note: how, updated_at: new Date().toISOString() }).eq("id", m.id);
      else await db.from("memberships").insert({ email, plan: p.id, expires_at: until, last_order: o.code, note: how });
      memberHtml += `<p>✅ ${esc(p.name)} ใช้ได้ถึง <b>${new Date(until).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" })}</b></p>`;
    }
  } catch (_) { /* ถ้าพลาด ผู้ดูแลเพิ่มสิทธิ์ในหลังบ้านได้ */ }
  // ชุดออนไลน์: ออกรหัสกลุ่ม (เรียกซ้ำได้ ได้รหัสเดิม)
  let kitHtml = "", kitLine = "";
  try {
    const kc = await kitCodesFor(o);
    if (kc.length) fileOnly = false;
    for (const k of kc) {
      kitHtml += `<div style="border:1px solid #cfe6d8;border-radius:12px;padding:12px 14px;margin:12px 0"><p style="margin:0 0 6px"><b>${esc(k.title)}</b></p><p style="margin:0 0 8px">รหัสห้องเรียน (ใช้ได้ทุกวิชาในชุด): <b style="font-family:monospace;font-size:18px;letter-spacing:1px">${esc(k.code)}</b></p><p style="margin:0 0 4px;font-size:14px">กดลิงก์ของแต่ละวิชา ระบบใส่รหัสให้อัตโนมัติ:</p><ul style="margin:0;padding-left:20px">${k.links.map((l) => `<li><a href="${l.url}">${esc(l.label)}</a></li>`).join("")}</ul><p style="font-size:13px;color:#555;margin:8px 0 0">ใช้ได้ 1 ปีนับจากวันที่เปิดใช้ครั้งแรก · สูงสุด 3 เครื่อง</p></div>`;
      kitLine += `\n\n📚 ${k.title}\nรหัส: ${k.code}\n` + k.links.map((l) => `• ${l.label}: ${l.url}`).join("\n");
    }
  } catch (_) { /* ผู้ดูแลออกรหัสเองในหลังบ้านได้ */ }
  if (memberHtml) memberHtml += `<p><a href="${SITE}/learn/" style="display:inline-block;background:#3fc98a;color:#073a24;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">เข้าห้องเรียนของฉัน</a></p><p style="font-size:13px;color:#555">เข้าสู่ระบบด้วยอีเมล <b>${esc(o.email)}</b> ระบบจะส่งรหัส 6 หลักให้ ไม่ต้องจำรหัสผ่าน · ใช้ได้สูงสุด 3 เครื่อง</p>`;
  try {
    await mail(o.email, redeem ? `แลกโค้ดสำเร็จ: ${o.code} — ManiDigitalTH` : `ชำระเงินสำเร็จ: คำสั่งซื้อ ${o.code} — ManiDigitalTH`,
      `<p>สวัสดีครับ${o.name ? " คุณ" + esc(o.name) : ""}</p>${redeem ? `<p>แลกโค้ดสำเร็จแล้ว (${esc(how.replace(/^แลกโค้ด\s*/, ""))}) เลขอ้างอิง <b>${o.code}</b> ขอบคุณที่สั่งซื้อครับ</p>` : `<p>ได้รับชำระเงิน <b>${baht(paid ?? o.amount)}</b> สำหรับคำสั่งซื้อ <b>${o.code}</b> แล้ว ขอบคุณครับ</p>`}<ul>${list}</ul>
       ${kitHtml}${memberHtml}${fileOnly || hasFile || (o.items as any[]).length > 1 ? `<p><a href="${SITE}/#/dl/${o.dl_token}" style="display:inline-block;background:#3fc98a;color:#073a24;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">⬇ ดาวน์โหลดไฟล์</a></p>` : ""}
       <p style="font-size:13px;color:#555">ลิงก์นี้ใช้ดาวน์โหลดซ้ำได้ เก็บอีเมลนี้ไว้ · ใบเสร็จ/ใบกำกับภาษี ตอบกลับอีเมลนี้พร้อมชื่อ-ที่อยู่-เลขผู้เสียภาษี</p>`);
  } catch (_) { /* ลูกค้ายังดาวน์โหลดจากหน้าเว็บได้ */ }
  // LINE: ลูกค้าที่ผูกไว้ได้ลิงก์ · ผู้ดูแลได้แจ้งเตือน
  const lines = (o.items as any[]).map((i) => "• " + i.title).join("\n");
  if (o.line_uid) await linePush(o.line_uid, (redeem ? `✅ แลกโค้ดสำเร็จ ${o.code}\n${lines}` : `✅ ชำระเงินสำเร็จ คำสั่งซื้อ ${o.code} (${baht(paid ?? o.amount)})\n${lines}`) +
    (fileOnly || hasFile || (o.items as any[]).length > 1 ? `\n\n⬇ ดาวน์โหลดไฟล์ (กดซ้ำได้):\n${SITE}/?openExternalBrowser=1#/dl/${o.dl_token}` : "") +
    kitLine +
    (memberHtml ? `\n\n🎓 เข้าห้องเรียน:\n${SITE}/learn/\nเข้าสู่ระบบด้วยอีเมล ${maskMail(o.email)} ระบบจะส่งรหัส 6 หลักไปที่อีเมล` : "") + "\n\nขอบคุณครับ 🙏");
  if (notify) await lineAdmins(redeem ? `🎟 ${how}\n${o.code} · ${lines}\n${o.email}` : `💰 ชำระสำเร็จ ${o.code} · ${baht(paid ?? o.amount)}\n${lines}\n${o.email}\nวิธี: ${how}`);
  if (notify && !redeem) { try { await sendCapi(o.code); } catch (_) { /* ส่งซ้ำได้จากหลังบ้าน */ } }
}

// ตรวจสลิปกับธนาคารผ่าน EasySlip
async function verifySlip(image: string, o: any, pay: Record<string, string>): Promise<{ ok: boolean; reason: string; ref?: string }> {
  if (!SLIPKEY) return { ok: false, reason: "ยังไม่เปิดตรวจสลิปอัตโนมัติ" };
  // v2 (ปัจจุบัน) ก่อน · คีย์ v1 รุ่นเก่า (401) → ลอง v1
  const H = { Authorization: "Bearer " + SLIPKEY, "content-type": "application/json" };
  const call2 = async () => { const rr = await fetch("https://api.easyslip.com/v2/verify/bank", { method: "POST", headers: H, body: JSON.stringify({ base64: image, checkDuplicate: true, matchAmount: Number(o.amount), remark: String(o.code || "").slice(0, 60) }) }); return [rr, await rr.json().catch(() => ({}))] as [Response, any]; };
  let [r, j] = await call2();
  // ลูกค้าแนบสลิปทันทีหลังโอน ธนาคารยังประมวลผลไม่เสร็จ → รอแล้วลองใหม่ (สูงสุด 2 ครั้ง)
  for (const wait of [5000, 8000]) { if (j?.error?.code !== "SLIP_PENDING" && r.status < 500) break; await new Promise((res) => setTimeout(res, wait)); [r, j] = await call2(); }
  let d: any = null;
  if (j?.success && j.data) {
    const dref = String(j.data.rawSlip?.transRef || "");
    // ส่งสลิปเดิมซ้ำกับออร์เดอร์เดิม (รอบก่อนตรวจไม่ผ่าน) ไม่นับว่าซ้ำ · ซ้ำข้ามออร์เดอร์ดูจาก slip_ref ด้านล่างอีกชั้น
    // isDuplicate ของ EasySlip นับรอบที่เราเคยส่งไปเอง (เช่นรอบที่ timeout) ด้วย → ไม่ใช้ตัดสิน · กันสลิปซ้ำข้ามออร์เดอร์ด้วย slip_ref ในฐานข้อมูลของเราด้านล่าง
    d = j.data.rawSlip || j.data;
  } else if (r.status === 401) {
    r = await fetch("https://api.easyslip.com/v1/verify", { method: "POST", headers: H, body: JSON.stringify({ image, checkDuplicate: true }) });
    j = await r.json().catch(() => ({}));
    if (j?.message === "duplicate_slip") return { ok: false, reason: "สลิปนี้เคยใช้แล้ว" };
    if (r.status !== 200 || !j?.data) return { ok: false, reason: "ตรวจสลิปไม่ได้ (" + (j?.message || r.status) + ")" };
    d = j.data;
  } else {
    const c = String(j?.error?.code || j?.message || r.status);
    const TH: Record<string, string> = { SLIP_NOT_FOUND: "ไม่พบรายการนี้ในระบบธนาคาร (อาจเป็นสลิปปลอมหรือยังไม่เข้าระบบ)", SLIP_PENDING: "ธนาคารยังประมวลผลสลิปไม่เสร็จ", QUOTA_EXCEEDED: "โควตา EasySlip หมด", INVALID_API_KEY: "คีย์ EasySlip ไม่ถูกต้อง", IMAGE_SIZE_TOO_LARGE: "รูปสลิปใหญ่เกินไป", VALIDATION_ERROR: "อ่าน QR ในสลิปไม่ได้" };
    return { ok: false, reason: "ตรวจสลิปไม่ได้ (" + (TH[c] ? TH[c] + " · " : "") + c + ")" };
  }
  const ref = String(d.transRef || "");
  if (ref) { const { data: used } = await db.from("orders").select("id").eq("slip_ref", ref).neq("id", o.id).limit(1); if (used?.length) return { ok: false, reason: "สลิปนี้ใช้กับคำสั่งซื้ออื่นแล้ว", ref }; }
  const amt = Number(d.amount?.amount ?? d.amount);
  if (Math.abs(amt - Number(o.amount)) > 0.001) return { ok: false, reason: `ยอดในสลิป ${baht(amt)} ไม่ตรงกับ ${baht(o.amount)}`, ref };
  const when = new Date(d.date).getTime();
  if (!(when > new Date(o.created_at).getTime() - 10 * 60e3)) return { ok: false, reason: "สลิปเก่ากว่าเวลาสั่งซื้อ", ref };
  const acc = d.receiver?.account || {};
  const pp = String(pay.promptpay || "").replace(/\D/g, "");
  const proxy = String(acc.proxy?.account || "").replace(/\D/g, "");
  const nameTh = String(acc.name?.th || "") + " " + String(acc.name?.en || "");
  const want = String(pay.receiver_match || pay.account_name || "").trim();
  const proxyOk = pp && proxy && proxy.length >= 4 && pp.endsWith(proxy.slice(-4)) && (!proxy.includes("x") || true);
  const GENERIC = /^(บจก\.?|บริษัท|จำกัด|หจก\.?|co\.?,?|ltd\.?|company|limited)$/i;
  const nameOk = want && want.split(/\s+/).filter((w) => w.length > 2 && !GENERIC.test(w)).some((w) => nameTh.toLowerCase().includes(w.toLowerCase()));
  // K SHOP: ผู้รับในสลิปเป็น Biller ID / รหัสร้านค้าเดียวกับใน QR ร้าน
  let kshopRecvOk = false;
  if (useKshop(pay)) { const ids = (String(pay.kshop).match(/\d{15}|KB\d{12}/g) || []); const rj = JSON.stringify(d.receiver || {}) + JSON.stringify(d.ref1 || "") + JSON.stringify(d.ref2 || ""); kshopRecvOk = ids.some((x) => rj.includes(x)); }
  if (!proxyOk && !nameOk && !kshopRecvOk) return { ok: false, reason: "บัญชีผู้รับในสลิปไม่ตรงกับบัญชีร้าน", ref };
  return { ok: true, reason: "ตรวจสลิปอัตโนมัติผ่าน (EasySlip)", ref };
}

// ตรวจสลิปซ้ำจากไฟล์ที่เก็บไว้ (ใช้กับ SLIP_PENDING) · กันยิงถี่ด้วยเวลาที่บันทึกใน note
async function recheckPending(code: string): Promise<boolean> {
  const { data: o } = await db.from("orders").select("*").eq("code", code).maybeSingle();
  if (!o || o.status !== "review" || !o.slip_path || !/SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)|^สลิปนี้เคยใช้แล้ว$/.test(String(o.note || ""))) return false;
  const last = Number((/#t=(\d+)/.exec(String(o.note)) || [])[1] || new Date(o.slip_at || 0).getTime());
  if (Date.now() - last < 40e3 || Date.now() - new Date(o.slip_at || 0).getTime() > 30 * 60e3) return false;
  await db.from("orders").update({ note: String(o.note).replace(/\s*#t=\d+/, "") + " #t=" + Date.now() }).eq("id", o.id);
  const f = await db.storage.from("slips").download(o.slip_path);
  if (!f.data) return false;
  const buf = new Uint8Array(await f.data.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const ext = o.slip_path.split(".").pop(); const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const v = await verifySlip(`data:${mime};base64,` + btoa(bin), o, await settings());
  if (v.ok) { await markPaid(o, v.reason + " · ตรวจซ้ำ", v.ref); return true; }
  await db.from("orders").update({ note: v.reason + (/SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)/.test(v.reason) ? " #t=" + Date.now() : ""), slip_ref: v.ref || null }).eq("id", o.id);
  if (!/SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)/.test(v.reason)) await lineAdmins(`🧾 สลิปรอตรวจ ${o.code} · ${baht(o.amount)}\n${o.email}\nเหตุผล: ${v.reason}\n${SITE}/admin/#orders`);
  return false;
}

// ค่าวัดผลโฆษณาจากหน้าเว็บ (utm/fbp/fbc) + IP/UA ของลูกค้า · เก็บเฉพาะคีย์ที่รู้จัก
function trackOf(t: any, req: Request) {
  const o: Record<string, string> = {}; const src = t && typeof t === "object" ? t : {};
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbp", "fbc", "land"]) { const v = String(src[k] || "").trim(); if (v) o[k] = v.slice(0, k === "fbc" ? 600 : 300); }
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim(); if (ip) o.ip = ip.slice(0, 60);
  const ua = req.headers.get("user-agent") || ""; if (ua) o.ua = ua.slice(0, 400);
  return o;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const a = b.action;

  // ---------- ลูกค้า ----------
  if (a === "create_order") {
    if (b.website) return json({ ok: false }, 400);
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return json({ ok: false, error: "email" }, 400);
    const ids = [...new Set((Array.isArray(b.items) ? b.items : []).map(String))].slice(0, 30);
    const { data: its } = await db.from("items").select("id,title,price,status,plan").in("id", ids);
    // บัตรสมาชิก: 1 แผนต่อคำสั่งซื้อ · บัตรอัปเกรดซ่อนจากหน้าร้าน (status hidden) แต่ซื้อจากหน้าห้องเรียนได้
    const seenPlan = new Set<string>();
    const { data: upPlans } = await db.from("plans").select("id").eq("kind", "upgrade");
    const UP = new Set((upPlans || []).map((x) => x.id));
    const items = (its || []).filter((x) => (x.status === "published" || (x.status === "hidden" && x.plan && UP.has(x.plan))) && Number(x.price) > 0 && (!x.plan || (!seenPlan.has(x.plan) && seenPlan.add(x.plan)))).map((x) => ({ id: x.id, title: x.title, price: Number(x.price) }));
    if (!items.length) return json({ ok: false, error: "items" }, 400);
    for (const x of its || []) if (x.plan && UP.has(x.plan) && items.some((i) => i.id === x.id)) { const ub = await upgradeBase(email, x.plan); if (!ub.ok) return json({ ok: false, error: ub.error, message: ub.message }, 400); }
    const pay = await settings();
    if (!useKshop(pay) && !/^\d{10,13}$/.test(String(pay.promptpay || "").replace(/\D/g, ""))) return json({ ok: false, error: "payment_not_ready" }, 503);
    const subtotal = Math.round(items.reduce((s, x) => s + x.price, 0) * 100) / 100;
    let coupon: string | null = null, discount = 0;
    if (String(b.coupon || "").trim()) { const cp = await couponFor(b.coupon, subtotal, email); if (!cp.ok) return json({ ok: false, error: "coupon", message: cp.reason }, 400); coupon = cp.code!; discount = cp.discount!; }
    const total = Math.round((subtotal - discount) * 100) / 100;
    // ลดเศษสตางค์ (0.01–5.00 บาท) ให้ยอดไม่ซ้ำกับออร์เดอร์ค้างใน 24 ชม. เพื่อจับคู่ยอดโอน · ลูกค้าจ่ายน้อยกว่าราคาเสมอ
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const { data: open } = await db.from("orders").select("amount").in("status", ["pending", "review"]).gte("created_at", since);
    const taken = new Set((open || []).map((x) => Number(x.amount).toFixed(2)));
    let amount = total;
    const maxS = Math.min(500, Math.round((total - 1) * 100)); // เหลือจ่ายอย่างน้อย 1 บาท
    for (let i = 0; i < 200 && maxS >= 1; i++) { const c = Math.round((total - (1 + Math.floor(Math.random() * maxS)) / 100) * 100) / 100; if (!taken.has(c.toFixed(2))) { amount = c; break; } }
    const code = "MD-" + Array.from(crypto.getRandomValues(new Uint8Array(6))).map((n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n % 32]).join("");
    const { data: o, error } = await db.from("orders").insert({ code, email, name: String(b.name || "").trim().slice(0, 80) || null, items, subtotal, coupon, discount, total, amount, ref: String(b.ref || "").slice(0, 40) || null, phone: normPhone(b.phone) || null, track: trackOf(b.track, req) }).select("code,secret,amount,total,subtotal,coupon,discount,items,created_at").single();
    if (error) return json({ ok: false, error: "db" }, 500);
    // อีเมลลิงก์คำสั่งซื้อ: ลูกค้าเผลอปิดหน้า กลับมาโอน/แนบสลิปได้ (พลาดไม่เป็นไร)
    try { const link = `${SITE}/#/order/${o.code}?k=${o.secret}`; await mail(email, `คำสั่งซื้อ ${o.code} · ยอดโอน ${baht(o.amount)}`, `<p>ได้รับคำสั่งซื้อ <b>${o.code}</b> แล้ว</p><ul>${(o.items as any[]).map((i) => `<li>${esc(i.title)}</li>`).join("")}</ul><p>ยอดที่ต้องโอน <b>${baht(o.amount)}</b> (โอนให้ตรงทุกสตางค์)</p><p><a href="${link}" style="display:inline-block;background:#16a34a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700">เปิดหน้าคำสั่งซื้อ · สแกน QR / แนบสลิป</a></p><p style="color:#64748b;font-size:13px">เก็บอีเมลนี้ไว้ ถ้าเผลอปิดหน้าเว็บ กดลิงก์ด้านบนเพื่อกลับไปแนบสลิปหรือดาวน์โหลดได้เสมอ · ชำระแล้วระบบจะส่งลิงก์ดาวน์โหลดให้อีกฉบับ</p>`); } catch (_) {}
    return json({ ok: true, order: o, pay: payOut(pay), auto: !!SLIPKEY, opn: !!OPN });
  }

  // แลกโค้ดจาก Shopee / Lazada / TikTok Shop → คำสั่งซื้อยอด 0 บาท + เปิดสิทธิ์ทันที
  if (a === "redeem") {
    if (b.website) return json({ ok: false }, 400);
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return json({ ok: false, error: "email" }, 400);
    const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.{4})(.{4})(.{4})$/, "$1-$2-$3");
    if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)) return json({ ok: false, error: "code", message: "รูปแบบโค้ดไม่ถูกต้อง (XXXX-XXXX-XXXX)" }, 400);
    const { data: rc } = await db.from("redeem_codes").select("*").eq("code", code).maybeSingle();
    if (!rc || !rc.active) return json({ ok: false, error: "code", message: "ไม่พบโค้ดนี้ ตรวจตัวอักษรอีกครั้ง" }, 404);
    if (rc.redeemed_at) {
      if (rc.email === email && rc.order_code) { const { data: o } = await db.from("orders").select("code,secret").eq("code", rc.order_code).maybeSingle(); if (o) return json({ ok: true, again: true, order: o }); }
      return json({ ok: false, error: "used", message: "โค้ดนี้ถูกใช้แล้ว ถ้าเป็นของคุณ กรอกอีเมลเดียวกับที่ใช้แลกครั้งแรก" }, 409);
    }
    const { data: it } = await db.from("items").select("id,title,price,plan").eq("id", rc.item_id).maybeSingle();
    if (!it) return json({ ok: false, error: "item", message: "สินค้าของโค้ดนี้ปิดไปแล้ว ติดต่อร้านค้า" }, 410);
    if (it.plan) { const { data: ip } = await db.from("plans").select("kind").eq("id", it.plan).maybeSingle(); if (ip?.kind === "upgrade") { const ub = await upgradeBase(email, it.plan); if (!ub.ok) return json({ ok: false, error: ub.error, message: ub.message }, 409); } }
    // จองโค้ดแบบอะตอม (กันกดซ้ำ/แลกพร้อมกัน)
    const { data: claimed } = await db.from("redeem_codes").update({ redeemed_at: new Date().toISOString(), email }).eq("code", code).is("redeemed_at", null).eq("active", true).select("code");
    if (!claimed?.length) return json({ ok: false, error: "used", message: "โค้ดนี้ถูกใช้แล้ว" }, 409);
    const price = Number(it.price || 0);
    const ocode = "MD-" + Array.from(crypto.getRandomValues(new Uint8Array(6))).map((n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n % 32]).join("");
    const CH: Record<string, string> = { shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok Shop", other: "ช่องทางอื่น" };
    const { data: o, error } = await db.from("orders").insert({ code: ocode, email, name: String(b.name || "").trim().slice(0, 80) || null, items: [{ id: it.id, title: it.title, price }], subtotal: price, discount: price, total: 0, amount: 0, ref: "redeem:" + rc.channel }).select("*").single();
    if (error || !o) { await db.from("redeem_codes").update({ redeemed_at: null, email: null }).eq("code", code); return json({ ok: false, error: "db" }, 500); }
    await db.from("redeem_codes").update({ order_code: ocode }).eq("code", code);
    await markPaid(o, `แลกโค้ด ${CH[rc.channel] || rc.channel} (${code})`, code, 0);
    return json({ ok: true, order: { code: o.code, secret: o.secret } });
  }

  if (a === "check_coupon") {
    const ids = [...new Set((Array.isArray(b.items) ? b.items : []).map(String))].slice(0, 30);
    const { data: its } = await db.from("items").select("id,price,status").in("id", ids);
    const subtotal = Math.round((its || []).filter((x) => x.status === "published" && Number(x.price) > 0).reduce((s, x) => s + Number(x.price), 0) * 100) / 100;
    const email = String(b.email || "").trim().toLowerCase();
    const cp = await couponFor(b.coupon, subtotal, email);
    return json(cp.ok ? { ok: true, code: cp.code, discount: cp.discount, label: cp.label, subtotal, total: Math.round((subtotal - cp.discount!) * 100) / 100 } : { ok: false, message: cp.reason });
  }

  if (a === "order_status") {
    if (!isUuid(b.secret)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("code,status,amount,total,subtotal,coupon,discount,items,created_at,dl_token,note").eq("code", String(b.code || "")).eq("secret", b.secret).maybeSingle();
    // สลิปที่ธนาคารยังประมวลผลไม่เสร็จ (SLIP_PENDING) → ตรวจซ้ำเองระหว่างที่หน้าออร์เดอร์รีเฟรช (ทุก ≥40 วิ ภายใน 30 นาที)
    if (o && o.status === "review" && /SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)|^สลิปนี้เคยใช้แล้ว$/.test(String(o.note || ""))) { try { if (await recheckPending(o.code)) o.status = "paid"; } catch (_) {} }
    if (!o) return json({ ok: false, error: "not_found" }, 404);
    const pay = await settings();
    let member = false, files = true;
    if (o.status === "paid") { const { data: its } = await db.from("items").select("id,plan").in("id", (o.items as any[]).map((i) => i.id)); member = (its || []).some((x) => x.plan); files = (its || []).some((x) => !x.plan); }
    const { data: lk } = await db.from("orders").select("line_uid").eq("code", o.code).maybeSingle(); // แยก query: ถ้ายังไม่ได้รัน line.sql หน้าเว็บยังทำงาน
    // รอตรวจ: บอกลูกค้าว่าแนบสลิปใหม่ได้ไหม · wait = ระบบกำลังลองใหม่เอง · fix = บอกเหตุผล · generic = ไม่บอกรายละเอียด (สลิปซ้ำ)
    let hint: any = null;
    if (o.status === "review") { const nt = String(o.note || "");
      if (!SLIPKEY || /SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)|ยังไม่เปิดตรวจ/.test(nt)) hint = { kind: "wait" };
      else if (/ใช้กับคำสั่งซื้ออื่น|เคยใช้แล้ว/.test(nt)) hint = { kind: "generic" };
      else hint = { kind: "fix", msg: nt.replace(/\s*#t=\d+/, "").replace(/\s*·\s*[A-Z_]+\)/, ")").slice(0, 160) }; }
    return json({ ok: true, hint, order: { ...o, dl_token: o.status === "paid" ? o.dl_token : undefined, note: o.status === "rejected" ? o.note : undefined, member, files, line_linked: !!(lk as any)?.line_uid }, pay: payOut(pay), auto: !!SLIPKEY, opn: !!OPN, line: LINE_TOKEN ? await lineOa() : "" });
  }

  if (a === "upload_slip") {
    if (!isUuid(b.secret)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("*").eq("code", String(b.code || "")).eq("secret", b.secret).maybeSingle();
    if (!o) return json({ ok: false, error: "not_found" }, 404);
    if (o.status === "paid") return json({ ok: true, status: "paid", dl_token: o.dl_token });
    const m = /^data:(image\/(png|jpe?g|webp));base64,(.+)$/.exec(String(b.image || ""));
    if (!m) return json({ ok: false, error: "image" }, 400);
    const bytes = Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0));
    if (bytes.length > 4_000_000) return json({ ok: false, error: "too_large" }, 400);
    const path = `${o.code}/${Date.now()}.${m[2] === "png" ? "png" : m[2] === "webp" ? "webp" : "jpg"}`;
    await db.storage.from("slips").upload(path, bytes, { contentType: m[1], upsert: false });
    await db.from("orders").update({ slip_path: path, slip_at: new Date().toISOString(), status: "review" }).eq("id", o.id);
    const pay = await settings();
    const v = await verifySlip(b.image, o, pay).catch((e) => ({ ok: false, reason: "ตรวจสลิปผิดพลาด: " + String(e).slice(0, 80) } as { ok: boolean; reason: string; ref?: string }));
    if (v.ok) { await markPaid(o, v.reason, v.ref); return json({ ok: true, status: "paid", dl_token: o.dl_token }); }
    await db.from("orders").update({ note: v.reason, slip_ref: v.ref || null }).eq("id", o.id);
    await lineAdmins(`🧾 สลิปรอตรวจ ${o.code} · ${baht(o.amount)}\n${o.email}\nเหตุผล: ${v.reason}\n${SITE}/admin/#orders`);
    if (o.line_uid) await linePush(o.line_uid, `⏳ ได้รับสลิปของคำสั่งซื้อ ${o.code} แล้ว กำลังตรวจสอบ ตรวจเสร็จจะแจ้งลิงก์ที่นี่ครับ`);
    try { for (const ad of await adminEmails()) await mail(ad, `มีสลิปรอตรวจ: ${o.code} (${baht(o.amount)})`, `<p>คำสั่งซื้อ <b>${o.code}</b> ยอด <b>${baht(o.amount)}</b> จาก ${esc(o.email)}</p><p>เหตุผลที่ยังไม่อนุมัติอัตโนมัติ: ${esc(v.reason)}</p><p><a href="${SITE}/admin/#orders">เปิดหลังบ้าน → คำสั่งซื้อ</a></p>`); } catch (_) {}
    return json({ ok: true, status: "review" });
  }

  // ---------- Opn (บัตร / พร้อมเพย์อัตโนมัติ) ----------
  if (a === "opn_card" || a === "opn_promptpay" || a === "opn_check") {
    if (!OPN) return json({ ok: false, error: "opn_off" }, 503);
    if (!isUuid(b.secret)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("*").eq("code", String(b.code || "")).eq("secret", b.secret).maybeSingle();
    if (!o) return json({ ok: false, error: "not_found" }, 404);
    if (o.status === "paid") return json({ ok: true, status: "paid" });
    const satang = Math.round(Number(o.total) * 100);
    const ret = `${SITE}/#/order/${o.code}?k=${o.secret}`;
    try {
      if (a === "opn_check") {
        if (!o.opn_charge) return json({ ok: true, status: o.status });
        const c = await opn("/charges/" + o.opn_charge);
        if (c.paid && c.status === "successful") { await markPaid(o, "ชำระผ่าน Opn (" + (c.card ? "บัตร" : "พร้อมเพย์") + ")", c.id, c.amount / 100); return json({ ok: true, status: "paid" }); }
        return json({ ok: true, status: o.status, opn: c.status });
      }
      if (a === "opn_card") {
        if (!/^tokn_/.test(String(b.token || ""))) return json({ ok: false, error: "token" }, 400);
        const c = await opn("/charges", { amount: satang, currency: "thb", card: b.token, return_uri: ret, description: "ManiDigitalTH " + o.code, metadata: { order_code: o.code } });
        await db.from("orders").update({ opn_charge: c.id }).eq("id", o.id);
        if (c.paid && c.status === "successful") { await markPaid(o, "ชำระผ่าน Opn (บัตร)", c.id, c.amount / 100); return json({ ok: true, status: "paid" }); }
        if (c.authorize_uri && c.status === "pending") return json({ ok: true, status: "redirect", url: c.authorize_uri });
        return json({ ok: false, error: "card_failed", message: c.failure_message || c.failure_code || "ชำระไม่สำเร็จ" }, 402);
      }
      // opn_promptpay
      const src = await opn("/sources", { type: "promptpay", amount: satang, currency: "thb" });
      const c = await opn("/charges", { amount: satang, currency: "thb", source: src.id, return_uri: ret, description: "ManiDigitalTH " + o.code, metadata: { order_code: o.code } });
      await db.from("orders").update({ opn_charge: c.id }).eq("id", o.id);
      return json({ ok: true, status: "pending", qr: c.source?.scannable_code?.image?.download_uri || null, amount: satang / 100 });
    } catch (e) { return json({ ok: false, error: "opn", message: String(e).slice(0, 160) }, 502); }
  }

  // Webhook จาก Opn (ตั้ง URL ใน Opn Dashboard → Webhooks)
  if (b.object === "event" && String(b.key || "").startsWith("charge.") && OPN) {
    try {
      const c = await opn("/charges/" + String(b.data?.id || "")); // ดึงจาก Opn ตรงเพื่อยืนยัน
      const code = c.metadata?.order_code;
      if (code && c.paid && c.status === "successful") {
        const { data: o } = await db.from("orders").select("*").eq("code", code).maybeSingle();
        if (o && o.status !== "paid") await markPaid(o, "ชำระผ่าน Opn (" + (c.card ? "บัตร" : "พร้อมเพย์") + ")", c.id, c.amount / 100);
      }
    } catch (_) {}
    return json({ ok: true });
  }

  // หน้าดาวน์โหลด: ลูกค้าขอให้ส่งลิงก์ไปที่อีเมลของคำสั่งซื้อ (ส่งได้เฉพาะอีเมลเดิม · เว้นอย่างน้อย 2 นาทีจากครั้งก่อน)
  // ตัวตั้งเวลา (pg_cron ทุกนาที): ตรวจซ้ำสลิปที่ค้างเพราะธนาคารยังไม่เสร็จ/EasySlip ช้า แม้ลูกค้าปิดหน้าไปแล้ว · จำกัดด้วยเวลา 40 วิ/30 นาทีใน recheckPending
  // ปุ่ม "แจ้งปัญหา" (หน้าออร์เดอร์/หน้าดาวน์โหลด) → แจ้งผู้ดูแลทาง LINE + อีเมล · ลูกค้าได้คำตอบทางอีเมลของคำสั่งซื้อ
  if (a === "report") {
    const msg = String(b.msg || "").trim().slice(0, 600);
    if (msg.length < 3 || b.website) return json({ ok: false, error: "msg" }, 400);
    const phone = String(b.phone || "").replace(/\D/g, "");
    if (!/^0\d{8,9}$/.test(phone)) return json({ ok: false, error: "phone" }, 400);
    const phoneFmt = phone.length === 10 ? `${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}` : `${phone.slice(0, 2)}-${phone.slice(2, 5)}-${phone.slice(5)}`;
    let o: any = null;
    if (isUuid(b.t)) ({ data: o } = await db.from("orders").select("code,email,status,amount").eq("dl_token", b.t).maybeSingle());
    else if (isUuid(b.secret)) ({ data: o } = await db.from("orders").select("code,email,status,amount").eq("code", String(b.code || "")).eq("secret", b.secret).maybeSingle());
    if (!o) return json({ ok: false, error: "not_found" }, 404);
    const ST: Record<string, string> = { pending: "รอชำระ", review: "รอตรวจสลิป", paid: "ชำระแล้ว", rejected: "ไม่ผ่าน" };
    await lineAdmins(`🆘 ลูกค้าแจ้งปัญหา ${o.code} (${ST[o.status] || o.status} · ${baht(o.amount)})\n${o.email}\n📞 ${phoneFmt}\n“${msg}”\n${SITE}/admin/#orders`);
    try { for (const ad of await adminEmails()) await mail(ad, `ลูกค้าแจ้งปัญหา: ${o.code}`, `<p>คำสั่งซื้อ <b>${o.code}</b> · ${ST[o.status] || o.status} · ${baht(o.amount)}</p><p>จาก ${esc(o.email)} · 📞 <a href="tel:${phone}">${phoneFmt}</a></p><blockquote style="border-left:3px solid #f59e0b;padding-left:10px">${esc(msg)}</blockquote><p>โทรกลับหรือตอบลูกค้าที่อีเมลด้านบน · <a href="${SITE}/admin/#orders">เปิดหลังบ้าน</a></p>`); } catch (_) {}
    return json({ ok: true });
  }
  if (a === "recheck_pending") {
    const since = new Date(Date.now() - 30 * 60e3).toISOString();
    const { data: rows } = await db.from("orders").select("code,note").eq("status", "review").gte("slip_at", since).limit(20);
    let paid = 0; for (const r of rows || []) { if (/SLIP_PENDING|API_SERVER_ERROR|\((5\d\d)\)/.test(String(r.note || ""))) { try { if (await recheckPending(r.code)) paid++; } catch (_) {} } }
    return json({ ok: true, checked: (rows || []).length, paid });
  }
  if (a === "dl_email") {
    if (!isUuid(b.t)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("*").eq("dl_token", b.t).maybeSingle();
    if (!o || o.status !== "paid") return json({ ok: false, error: "not_paid" }, 404);
    if (!BREVO) return json({ ok: false, error: "mail_off" }, 503);
    if (Date.now() - new Date(o.paid_at || 0).getTime() < 120e3) return json({ ok: false, error: "too_soon", mail: maskMail(o.email) });
    await db.from("orders").update({ status: "review" }).eq("id", o.id);
    await markPaid({ ...o }, o.note || "ส่งอีเมลซ้ำ", o.slip_ref, o.paid_amount ?? undefined, false);
    return json({ ok: true, mail: maskMail(o.email) });
  }
  // ลูกค้ากดลิงก์ไฟล์/วิชาในหน้าดาวน์โหลด → นับ (ไม่บล็อกการดาวน์โหลด)
  if (a === "dl_click") {
    if (!isUuid(b.t)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("id,dl_clicks,status").eq("dl_token", b.t).maybeSingle();
    if (o && o.status === "paid") await db.from("orders").update({ dl_clicks: (Number(o.dl_clicks) || 0) + 1, dl_last_at: new Date().toISOString() }).eq("id", o.id);
    return json({ ok: true });
  }
  // เตือนลูกค้าที่ยังไม่เปิดใช้รหัสห้องเรียน วันที่ 1/3/7 หลังชำระ (เรียกจาก pg_cron วันละครั้ง · ไม่ต้องล็อกอิน เพราะเรียกซ้ำไม่ส่งเกินรอบ)
  if (a === "remind_unused") return json({ ok: true, sent: await remindUnused() });
  if (a === "download") {
    if (!isUuid(b.t)) return json({ ok: false }, 400);
    const { data: o } = await db.from("orders").select("id,code,status,items,email,dl_views").eq("dl_token", b.t).maybeSingle();
    if (!o || o.status !== "paid") return json({ ok: false, error: "not_paid" }, 404);
    if (!b.admin) { try { await db.from("orders").update({ dl_views: (Number((o as any).dl_views) || 0) + 1, dl_last_at: new Date().toISOString() }).eq("id", (o as any).id); } catch (_) {} } // นับการเปิดหน้าดาวน์โหลด
    const ids = (o.items as any[]).map((i) => i.id);
    const { data: its } = await db.from("items").select("id,title,paid_file,plan,kit_group").in("id", ids);
    const files = [];
    const kc = (its || []).some((x: any) => x.kit_group) ? await kitCodesFor(o) : [];
    for (const it of its || []) {
      if (it.plan) { files.push({ title: it.title, url: null, member: true }); continue; } // บัตรสมาชิก: เข้าห้องเรียน ไม่มีไฟล์
      if ((it as any).kit_group) { const k = kc.find((x) => x.title === it.title); files.push({ title: it.title, url: null, kit: k ? { code: k.code, links: k.links } : null }); if (!it.paid_file) continue; } // ชุดออนไลน์ + PDF: แสดงรหัส แล้วต่อด้วยไฟล์
      if (!it.paid_file) { files.push({ title: it.title, url: null }); continue; }
      const parts = String(it.paid_file).split("|").map((x) => x.trim()).filter(Boolean); // หลายไฟล์ (ไฟล์ละ ≤ 50 MB) คั่นด้วย |
      for (let n = 0; n < parts.length; n++) {
        const s = await db.storage.from("products").createSignedUrl(parts[n], 3600, { download: parts[n].split("/").pop() });
        const subj = (it as any).kit_group ? fileSubject(parts[n]) : ""; // ชุดออนไลน์ + PDF: บอกชื่อวิชาจากชื่อไฟล์
        files.push({ title: subj ? `📘 ${subj} · ไฟล์ PDF` : parts.length > 1 ? `${it.title} · ไฟล์ ${n + 1}/${parts.length}` : it.title, url: s.data?.signedUrl || null });
      }
    }
    return json({ ok: true, code: o.code, files, mail: BREVO ? maskMail(o.email) : "", line: LINE_TOKEN ? await lineOa() : "" }); // line: ปุ่มรับลิงก์ทาง LINE ในหน้าดาวน์โหลด
  }

  // ---------- ผู้ดูแล ----------
  const agentKey = req.headers.get("x-agent-key") || "";
  const isAgent = AGENT_KEY.length >= 32 && agentKey.length === AGENT_KEY.length && agentKey === AGENT_KEY && AGENT_ACTS.includes(a);
  if (!isAgent && !(await isAdmin(req, a === "ping" ? "" : "orders"))) return json({ ok: false, error: "forbidden" }, 403);
  // รายการที่ควรดู: รอตรวจสลิป · จ่ายแล้ว 3 วันล่าสุดแต่ยังไม่เปิดลิงก์ดาวน์โหลด
  if (a === "orders_attention") {
    const since = new Date(Date.now() - 3 * 864e5).toISOString();
    const { data: rv } = await db.from("orders").select("code,total,created_at,slip_at").eq("status", "review").order("created_at", { ascending: false }).limit(30);
    const { data: pd } = await db.from("orders").select("code,total,paid_at,dl_views,line_uid").eq("status", "paid").gte("paid_at", since).order("paid_at", { ascending: false }).limit(50);
    return json({ ok: true, review: rv || [], paid_unopened: (pd || []).filter((x: any) => !x.dl_views).map((x: any) => ({ code: x.code, total: x.total, paid_at: x.paid_at, line_linked: !!x.line_uid })) });
  }
  if (a === "ping") return json({ ok: true, auto: !!SLIPKEY, mail: !!BREVO, opn: !!OPN, line: !!LINE_TOKEN });
  // ยกเลิกโค้ด (ลูกค้ายกเลิก/คืนเงินในตลาด): ปิดโค้ด · ถ้าแลกแล้ว → ปิดคำสั่งซื้อ 0 บาท (ลิงก์ดาวน์โหลดใช้ไม่ได้) และหักวันสมาชิกที่ได้จากโค้ดนี้
  if (a === "revoke_code") {
    const reason = String(b.reason || "ลูกค้ายกเลิก/คืนเงิน").slice(0, 120);
    let q = db.from("redeem_codes").select("*");
    if (b.code) q = q.eq("code", String(b.code).toUpperCase()); else if (b.mp_order && b.channel) q = q.eq("channel", String(b.channel)).eq("mp_order", String(b.mp_order).toUpperCase()); else return json({ ok: false, error: "args" }, 400);
    const { data: rcs } = await q;
    if (!rcs?.length) return json({ ok: false, error: "not_found" }, 404);
    const out = [];
    for (const rc of rcs) {
      await db.from("redeem_codes").update({ active: false, note: "ยกเลิก: " + reason + " · " + new Date().toISOString().slice(0, 10) }).eq("code", rc.code);
      let revoked = "";
      if (rc.order_code) {
        const { data: ro } = await db.from("orders").select("*").eq("code", rc.order_code).maybeSingle();
        if (ro && ro.status === "paid") {
          await db.from("orders").update({ status: "rejected", note: "ยกเลิกโค้ด " + rc.code + ": " + reason }).eq("id", ro.id);
          const { data: its } = await db.from("items").select("id,plan").in("id", (ro.items as any[]).map((i) => i.id));
          for (const it of its || []) {
            if (!it.plan) continue;
            const { data: pl } = await db.from("plans").select("days,kind").eq("id", it.plan).maybeSingle();
            const { data: m } = await db.from("memberships").select("id,expires_at").eq("email", String(ro.email).toLowerCase()).eq("plan", it.plan).maybeSingle();
            if (m && pl) { const left = pl.kind === "upgrade" ? Date.now() : Math.max(Date.now(), new Date(m.expires_at).getTime() - Number(pl.days) * 864e5); await db.from("memberships").update({ expires_at: new Date(left).toISOString(), note: "หักสิทธิ์: ยกเลิกโค้ด " + rc.code, updated_at: new Date().toISOString() }).eq("id", m.id); revoked = "หักวันสมาชิกแล้ว"; }
          }
          const { data: kr } = await db.from("kit_codes").update({ revoked: true, revoked_at: new Date().toISOString(), revoke_reason: "ยกเลิกโค้ด " + rc.code }).eq("channel", "web").eq("mp_order", ro.code).eq("revoked", false).select("code");
          if (kr?.length) revoked = (revoked ? revoked + " · " : "") + "ยกเลิกรหัสห้องเรียน " + kr.length + " รหัส";
          revoked = revoked || "ปิดลิงก์ดาวน์โหลดแล้ว";
        }
      }
      out.push({ code: rc.code, mp_order: rc.mp_order, redeemed: !!rc.redeemed_at, email: rc.email, revoked });
    }
    return json({ ok: true, codes: out });
  }
  const { data: o } = b.id ? await db.from("orders").select("*").eq("id", String(b.id)).maybeSingle() : await db.from("orders").select("*").eq("code", String(b.code || "").trim().toUpperCase()).maybeSingle();
  if (!o) return json({ ok: false, error: "not_found" }, 404);
  if (a === "order_info") {
    const { data: kc } = await db.from("kit_codes").select("kit,activated_at,revoked").eq("channel", "web").eq("mp_order", o.code);
    return json({ ok: true, order: { code: o.code, status: o.status, total: o.total, paid_amount: o.paid_amount, created_at: o.created_at, paid_at: o.paid_at, items: (o.items as any[]).map((i) => i.title), email: maskMail(o.email), line_linked: !!o.line_uid, dl_views: o.dl_views, dl_clicks: o.dl_clicks, dl_last_at: o.dl_last_at, note: o.note, kits: (kc || []).map((k: any) => ({ kit: k.kit, activated: !!k.activated_at, revoked: k.revoked })) } });
  }
  // ส่งลิงก์ดาวน์โหลดทาง LINE: ไป LINE ที่ผูกกับคำสั่งซื้อ หรือห้องแชท LINE ที่ระบุ (thread = line:U…)
  if (a === "dl_line") {
    if (o.status !== "paid") return json({ ok: false, error: "not_paid" }, 400);
    let to = o.line_uid || ""; let th: any = null;
    if (b.thread) { const r = await db.from("chat_threads").select("id,channel,uid").eq("id", String(b.thread)).maybeSingle(); th = r.data; if (!th || th.channel !== "line") return json({ ok: false, error: "thread_not_line" }, 400); to = th.uid; }
    if (!to) return json({ ok: false, error: "no_line" }, 400);
    if (!LINE_TOKEN) return json({ ok: false, error: "no_line_token" }, 400);
    const text = dlText(o);
    const r = await fetch("https://api.line.me/v2/bot/message/push", { method: "POST", headers: { Authorization: "Bearer " + LINE_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ to, messages: [{ type: "text", text }] }) });
    if (!r.ok) return json({ ok: false, error: "LINE " + r.status }, 502);
    const tid = th?.id || ("line:" + to);
    const { data: ex } = await db.from("chat_threads").select("id").eq("id", tid).maybeSingle();
    if (ex) { await db.from("chat_messages").insert({ thread_id: tid, role: "admin", text, meta: { kind: "dl_link", order: o.code, by: isAgent ? "agent" : "admin" } }); await db.from("chat_threads").update({ mode: "human", human_until: new Date(Date.now() + 12 * 3600e3).toISOString(), unread: 0, last_at: new Date().toISOString() }).eq("id", tid); }
    return json({ ok: true, via: isAgent ? "agent" : "admin" });
  }
  if (a === "approve") { await markPaid(o, "ผู้ดูแลอนุมัติ"); return json({ ok: true }); }
  if (a === "reject") {
    await db.from("orders").update({ status: "rejected", note: String(b.note || "ตรวจสอบการชำระเงินไม่ผ่าน").slice(0, 200) }).eq("id", o.id);
    if (o.line_uid) await linePush(o.line_uid, `คำสั่งซื้อ ${o.code} ตรวจสอบการชำระเงินไม่ผ่าน: ${String(b.note || "")}\nถ้าโอนแล้ว ส่งรูปสลิปในแชตนี้ ทีมงานจะตรวจให้ครับ`);
    try { await mail(o.email, `คำสั่งซื้อ ${o.code}: ตรวจสอบการชำระเงินไม่ผ่าน`, `<p>คำสั่งซื้อ <b>${o.code}</b> ยังตรวจสอบการชำระเงินไม่ผ่าน: ${esc(String(b.note || ""))}</p><p>ถ้าโอนแล้ว ตอบกลับอีเมลนี้พร้อมสลิป เราจะตรวจสอบให้ครับ</p>`); } catch (_) {}
    return json({ ok: true });
  }
  if (a === "resend") { if (o.status !== "paid") return json({ ok: false, error: "not_paid" }, 400); await db.from("orders").update({ status: "review" }).eq("id", o.id); await markPaid({ ...o }, o.note || "ส่งอีเมลซ้ำ", o.slip_ref, undefined, false); return json({ ok: true }); }
  if (a === "kit_remind") { const n = Number(o.remind_count) || 0; const m = await kitRemindMail(o, n + 1); if (!m) return json({ ok: false, error: "no_codes" }, 400); if (b.dry) return json({ ok: true, to: maskMail(o.email), subject: m.subject, html: m.html, codes: m.codes, nth: n + 1 }); await mail(o.email, m.subject, m.html); await db.from("orders").update({ remind_at: new Date().toISOString(), remind_count: n + 1 }).eq("id", o.id); return json({ ok: true, sent: maskMail(o.email), nth: n + 1 }); }
  if (a === "capi_send") return json({ ok: true, capi: await sendCapi(o.code) });
  if (a === "slip_url") { if (!o.slip_path) return json({ ok: false, error: "no_slip" }, 404); const s = await db.storage.from("slips").createSignedUrl(o.slip_path, 600); return json({ ok: true, url: s.data?.signedUrl }); }
  return json({ ok: false, error: "action" }, 400);
});
