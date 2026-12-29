// ManiDigitalTH — ห้องเรียนออนไลน์ (Supabase Edge Function "learn") · ปิด Verify JWT (ตรวจเองในโค้ด)
// send_code: ส่งรหัสล็อกอิน 6 หลักทางอีเมล (Brevo) · me: สิทธิ์ของฉัน · data: ข้อมูลเต็มของบท (สมาชิกเท่านั้น)
// free: ชุดทดลองฟรีตามค่าที่ตั้งในหลังบ้าน · devices/forget: จัดการเครื่อง · admin_*: หลังบ้าน (สิทธิ์ learn)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { unzipSync, zipSync } from "npm:fflate@0.8.2";

const SITE = "https://manidigitalth.com";
const SENDER = { name: "ManiDigitalTH", email: "hello@manidigitalth.com" };
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const BREVO = Deno.env.get("BREVO_API_KEY") || Deno.env.get("manidigitalth") || "";
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const KIT_DEVICES = 3;
const KIT_PREFIX: Record<string, string> = { "m3": "M3", "ent4-sci": "SC", "ent4-math": "MA", "ent4-eng": "EN", "ent4-thai": "TH", "ent4-soc": "SO", "tu4-math": "UM", "tu4-sci": "US", "tu4-eng": "UE", "tu4-thai": "UT", "tu4-soc": "UC", "ent1-math": "PM", "ent1-sci": "PS", "ent1-eng": "PE", "ent1-thai": "PT", "ent1-soc": "PC", "sci-m1": "S1", "sci-m2": "S2", "sci-m3": "S3", "sci-ep-m1": "E1", "sci-ep-m2": "E2", "sci-ep-m3": "E3" };
const PRINT_KEY = Deno.env.get("PRINT_KEY") || "";
// ชุดออนไลน์ (ซื้อบนเว็บ): 1 รหัสเปิดได้ทุกวิชาในกลุ่ม · kit_codes.kit = รหัสกลุ่ม
const KIT_GROUPS: Record<string, string[]> = {
  "ent4-all": ["ent4-sci", "ent4-math", "ent4-eng", "ent4-thai", "ent4-soc"],
  "tu4-all": ["tu4-sci", "tu4-math", "tu4-eng", "tu4-thai", "tu4-soc"],
  "ent1-all": ["ent1-sci", "ent1-math", "ent1-eng", "ent1-thai", "ent1-soc"],
  "sci-m123": ["sci-m1", "sci-m2", "sci-m3"],
  "sciep-m123": ["sci-ep-m1", "sci-ep-m2", "sci-ep-m3"],
  // รหัสครอบครัว (ไม่ขาย · ออกเองในหลังบ้าน/SQL): ม.3 ทั้งหมด ไทย + EP + แล็บจำลอง · ไม่มีวันหมดอายุ
  "fam-m3": ["m3", "sci-m3", "sci-ep-m3"],
  "m4-all10": ["ent4-sci", "ent4-math", "ent4-eng", "ent4-thai", "ent4-soc", "tu4-sci", "tu4-math", "tu4-eng", "tu4-thai", "tu4-soc"],
};
Object.assign(KIT_PREFIX, { "vip1": "V1", "ent4-all": "G4", "tu4-all": "GU", "ent1-all": "GP", "sci-m123": "GS", "sciep-m123": "GE", "m4-all10": "GA", "fam-m3": "F3" });
// แล็บจำลองตัวเต็ม (ขายในไทยแบบรหัส เล่นออนไลน์ 1 ปี 3 เครื่อง · ไม่ส่งไฟล์ HTML): kit = sim-<name> · ไฟล์ courses/kit/_sim/<name>.html
const SIMS: Record<string, string> = { static: "Static_Lab", wave: "Wave_Lab", optics: "Optics_Lab", logic: "Logic_Lab", magnet: "Magnet_Lab", motion: "Motion_Lab", energy: "Energy_Lab", iv: "IV_Lab", motor: "Motor_Lab", junior: "Circuit_Lab_Junior", circuit: "Circuit_Lab" };
const SIM_PFX: Record<string, string> = { static: "LS", wave: "LW", optics: "LO", logic: "LG", magnet: "LM", motion: "LN", energy: "LE", iv: "LV", motor: "LR", junior: "LJ", circuit: "LC" };
for (const n of Object.keys(SIMS)) KIT_PREFIX["sim-" + n] = SIM_PFX[n];
KIT_PREFIX["sim-all"] = "LA";
KIT_GROUPS["sim-all"] = Object.keys(SIMS).map((n) => "sim-" + n);
KIT_GROUPS["fam-m3"].push(...KIT_GROUPS["sim-all"]);
const kitAllows = (codeKit: string, kit: string) => codeKit === kit || (KIT_GROUPS[codeKit] || []).includes(kit);

const KIT_AL = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newKitCode = (kit: string) => { const r = crypto.getRandomValues(new Uint8Array(8)); const c = Array.from(r, (x) => KIT_AL[x % 32]).join(""); return (KIT_PREFIX[kit] || kit.slice(0, 2).toUpperCase()) + "-" + c.slice(0, 4) + "-" + c.slice(4); };

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-print-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const okEmail = (e: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e);
const DEF = { free: { q: 5, learn_topics: 1, vocab: 20, tasks: 2, bal: 5, boss: false, exam: false, sim_presets: 3, sim_save: false, sim_print: false }, devices: 3, cache_days: 7 };

async function cfg() {
  const { data } = await db.from("settings").select("value").eq("key", "learn").maybeSingle();
  const v = (data?.value || {}) as any;
  return { ...DEF, ...v, free: { ...DEF.free, ...(v.free || {}) } };
}
async function mail(to: string, subject: string, inner: string, kind = "learn") {
  if (!BREVO) throw new Error("no BREVO key");
  const html = `<div style="font-family:Tahoma,sans-serif;font-size:15px;line-height:1.65;color:#14213d;max-width:560px">${inner}<hr style="border:0;border-top:1px solid #ddd;margin:24px 0 10px"><p style="font-size:12px;color:#777">ManiDigitalTH · สื่อการสอนภาษาไทย ป.1–ม.6 · <a href="${SITE}" style="color:#777">manidigitalth.com</a></p></div>`;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": BREVO, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: SENDER, to: [{ email: to }], subject, htmlContent: html }) });
  if (!r.ok) throw new Error("Brevo " + r.status);
  await db.from("mail_log").insert({ kind, email: to });
}
async function userOf(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t || t.split(".").length !== 3) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user || null;
}
async function isAdmin(req: Request) {
  const u = await userOf(req); if (!u) return false;
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", u.id).maybeSingle();
  return !!a && (a.role === "owner" || (a.perms || []).includes("learn"));
}
async function memberships(email: string) {
  const { data } = await db.from("memberships").select("plan,expires_at").ilike("email", email);
  return data || [];
}
// แผนทั้งหมด (ชั้นที่ครอบคลุม) — แคช 5 นาที
let planCache: { at: number; rows: any[] } | null = null;
async function plansAll() {
  if (planCache && Date.now() - planCache.at < 300e3) return planCache.rows;
  const { data } = await db.from("plans").select("id,name,price,days,grades,kind,active");
  planCache = { at: Date.now(), rows: data || [] }; return planCache.rows;
}
// สิทธิ์ของบทชั้นนี้: สมาชิกที่แผนครอบคลุมชั้น (เลือกตัวที่หมดอายุช้าที่สุด)
async function accessFor(ms: any[], grade: string) {
  const P = await plansAll(); const g = grade || "ม.3";
  const cover = ms.filter((m) => (P.find((p) => p.id === m.plan)?.grades || []).includes(g));
  if (!cover.length) return null;
  return cover.reduce((a, b) => (new Date(b.expires_at) > new Date(a.expires_at) ? b : a));
}
async function gradePrice(grade: string, fallbackPlan: string) {
  const P = await plansAll();
  const p = P.find((x) => x.active && x.kind === "year" && (x.grades || []).length === 1 && x.grades[0] === grade) || P.find((x) => x.id === fallbackPlan);
  return { price: Number(p?.price || 249), plan: p?.id || fallbackPlan };
}
async function fullText(unit: string) {
  const { data, error } = await db.storage.from("courses").download(unit + ".js");
  if (error || !data) throw new Error("no_file");
  return await data.text();
}
// ตัดข้อมูลเต็มให้เหลือชุดทดลองฟรีตามค่าที่ตั้ง
function trimFree(js: string, f: any, price: number) {
  // รูปแบบไฟล์: window.BOOK=<json>; แล้วตามด้วยบรรทัด \nwindow.IMGS= / \nwindow.MEDIA= / \nwindow.SIMS= (ถ้ามี)
  const parts = js.split("\nwindow.");
  const m0 = /^window\.BOOK=([\s\S]*);$/.exec(parts[0]);
  if (!m0) throw new Error("format");
  const B = JSON.parse(m0[1]); const ASSET: Record<string, any> = {};
  for (const p of parts.slice(1)) { const k = p.slice(0, p.indexOf("=")); if (k === "IMGS" || k === "MEDIA") ASSET[k] = JSON.parse(p.slice(k.length + 1).replace(/;\s*$/, "")); }
  const total = B.topics.reduce((a: number, t: any) => a + t.q.length, 0);
  const lock = [
    `<div class="mlock"><b>🔒 บทติวหัวข้อนี้สำหรับสมาชิก</b><br>สมาชิกรายปีปลดล็อกทุกหัวข้อ ทุกบท ม.1–ม.3<br><a class="btn" href="./#buy">สมัครสมาชิก ${price} บาท/ปี</a> <a class="btn ghost" href="./#login">เข้าสู่ระบบ</a></div>`,
    `<div class="mlock"><b>🔒 Members only</b><br>A yearly membership unlocks every topic and every unit for Grades 7–9<br><a class="btn" href="./#buy">Join — ${price} THB / year</a> <a class="btn ghost" href="./#login">Log in</a></div>`];
  B.free = { q: f.q, total, topics: B.topics.map((t: any) => t.q.length) };
  B.topics.forEach((t: any, i: number) => {
    if (f.q >= 0) t.q = t.q.slice(0, Math.max(1, f.q));
    if (i >= f.learn_topics) { t.learn = lock; ["ltab", "lbio", "lmed", "lfig", "mist"].forEach((k) => delete t[k]); }
  });
  B.vocab = B.vocab.slice(0, Math.max(4, f.vocab));
  if (B.sims) B.sims.forEach((s: any) => s.tasks = (s.tasks || []).slice(0, f.tasks));
  if (B.simTasks) B.simTasks = B.simTasks.slice(0, f.tasks);
  if (B.balance) B.balance = B.balance.slice(0, Math.max(1, f.bal));
  let out = "window.BOOK=" + JSON.stringify(B) + ";";
  const s = JSON.stringify(B);
  for (const k of ["IMGS", "MEDIA"]) {
    const A = ASSET[k]; if (!A) continue; const fm: Record<string, any> = {};
    for (const n in A) { if (s.includes('"' + n + '"') || s.includes('"' + n.replace(/\.\w+$/, "") + '"')) fm[n] = A[n]; }
    out += "\nwindow." + k + "=" + JSON.stringify(fm) + ";";
  }
  return out;
}
const freeCache = new Map<string, { at: number; js: string; key: string }>();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: any = {}; try { b = await req.json(); } catch (_) { return json({ ok: false }, 400); }
  const a = String(b.action || "");
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60);


  // ---------- พิมพ์ตามออเดอร์ (สคริปต์ auto print บนเครื่อง Data Center) · ยืนยันด้วย header x-print-key = secret PRINT_KEY ----------
  if (a.startsWith("pod_")) {
    const k = req.headers.get("x-print-key") || "";
    const same = (x: string, y: string) => { if (!x || x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i); return d === 0; };
    if (!PRINT_KEY || !same(k, PRINT_KEY)) { await new Promise((r) => setTimeout(r, 500)); return json({ ok: false, error: "forbidden" }, 403); }
    const CH = ["tiktok", "shopee", "lazada", "thaimart", "other"];
    const channel = CH.includes(String(b.channel || "").toLowerCase()) ? String(b.channel).toLowerCase() : "other";
    const order = String(b.order || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const shop = b.shop ? String(b.shop).slice(0, 80) : null;
    const cols = "code,kit,sku,seq,channel,shop,mp_order,created_at,printed_at,activated_at,revoked,revoked_at,revoke_reason";
    const listOf = async () => { const { data } = await db.from("kit_codes").select(cols).eq("channel", channel).eq("mp_order", order).order("kit").order("seq"); return data || []; };
    if (a === "pod_ping") return json({ ok: true, kits: Object.keys(KIT_PREFIX) });
    if (!order) return json({ ok: false, error: "order" }, 400);
    // ยอดขายแพลตฟอร์ม: เก็บข้อมูลออเดอร์จาก BigSeller (ถ้าสคริปต์ส่ง meta มา) · พลาดไม่กระทบการออกรหัส
    const num = (v: any) => { const n = Number(String(v ?? "").replace(/[^0-9.\-]/g, "")); return isFinite(n) && String(v ?? "").trim() !== "" ? n : null; };
    const saveMp = async (status?: string) => { try {
      const m = b.meta || {}; const row: any = { channel, mp_order: order, updated_at: new Date().toISOString() };
      if (shop) row.shop = shop; if (status) row.status = status;
      const amt = num(m.amount ?? b.amount); if (amt !== null) row.amount = amt;
      if (m.tracking) row.tracking = String(m.tracking).slice(0, 60); if (m.carrier) row.carrier = String(m.carrier).slice(0, 60);
      if (Array.isArray(m.lines)) row.lines = m.lines.slice(0, 50).map((x: any) => ({ sku: String(x?.sku || "").slice(0, 60), qty: Number(x?.qty) || 1 }));
      if (m.ordered_at && !isNaN(Date.parse(m.ordered_at))) row.ordered_at = new Date(m.ordered_at).toISOString();
      await db.from("mp_orders").upsert(row, { onConflict: "channel,mp_order" });
    } catch (_) { /* ยังไม่ได้รัน mp_orders.sql */ } };
    if (a === "pod_order") { await saveMp(b.status ? String(b.status).slice(0, 20) : undefined); return json({ ok: true }); }

    // ออกรหัส: items = รายเล่มที่แตกแพ็ก × จำนวนแล้ว [{kit, sku}] · ออกซ้ำได้รหัสเดิม (เรียงตาม kit + ลำดับ)
    if (a === "pod_issue") {
      const items = Array.isArray(b.items) ? b.items.slice(0, 200) : [];
      if (!items.length) return json({ ok: false, error: "items" }, 400);
      const bad = items.filter((it: any) => !KIT_PREFIX[String(it?.kit || "")]).map((it: any) => String(it?.kit || ""));
      if (bad.length) return json({ ok: false, error: "unknown_kit", kits: bad }, 400);
      const have = (await listOf()).filter((r: any) => !r.revoked);
      const seen: Record<string, number> = {}; const out: any[] = []; const add: any[] = [];
      for (const it of items) {
        const kit = String(it.kit); const n = (seen[kit] = (seen[kit] || 0) + 1);
        const ex = have.find((r: any) => r.kit === kit && r.seq === n);
        if (ex) { out.push({ kit, sku: ex.sku, seq: n, code: ex.code, new: false }); continue; }
        const row = { code: newKitCode(kit), kit, scope: "all", batch: "pod " + channel + " " + new Date().toISOString().slice(0, 10), note: "พิมพ์ตามออเดอร์", channel, shop, mp_order: order, sku: it.sku ? String(it.sku).slice(0, 40) : null, seq: n };
        add.push(row); out.push({ kit, sku: row.sku, seq: n, code: row.code, new: true });
      }
      if (add.length) {
        const { error } = await db.from("kit_codes").insert(add);
        if (error) {
          // ชนกันเพราะสคริปต์ส่งซ้ำพร้อมกัน → อ่านรหัสที่มีอยู่แล้วตอบกลับแทน
          const again = (await listOf()).filter((r: any) => !r.revoked); const s2: Record<string, number> = {}; const o2: any[] = [];
          for (const it of items) { const kit = String(it.kit); const n = (s2[kit] = (s2[kit] || 0) + 1); const ex = again.find((r: any) => r.kit === kit && r.seq === n); if (!ex) return json({ ok: false, error: error.message }, 500); o2.push({ kit, sku: ex.sku, seq: n, code: ex.code, new: false }); }
          await saveMp("issued"); return json({ ok: true, channel, order, codes: o2 });
        }
      }
      await saveMp("issued"); return json({ ok: true, channel, order, codes: out });
    }
    // บันทึกว่าพิมพ์แล้ว (ไว้แสดงในประวัติ / กันพิมพ์ซ้ำ)
    if (a === "pod_printed") {
      const { error } = await db.from("kit_codes").update({ printed_at: new Date().toISOString() }).eq("channel", channel).eq("mp_order", order).eq("revoked", false).is("printed_at", null);
      if (error) return json({ ok: false, error: error.message }, 500);
      await saveMp("printed"); return json({ ok: true, codes: await listOf() });
    }
    // ยกเลิกรหัสทุกเล่มของออเดอร์ (ออเดอร์ถูกยกเลิก / คืนเงิน) · ตอบกลับว่ารหัสไหนพิมพ์แล้ว/ลูกค้าใช้แล้ว
    if (a === "pod_cancel") {
      const reason = String(b.reason || "ออเดอร์ถูกยกเลิก").slice(0, 120);
      const { error } = await db.from("kit_codes").update({ revoked: true, revoked_at: new Date().toISOString(), revoke_reason: reason }).eq("channel", channel).eq("mp_order", order).eq("revoked", false);
      if (error) return json({ ok: false, error: error.message }, 500);
      await saveMp("canceled"); const rows = await listOf();
      return json({ ok: true, codes: rows, printed: rows.some((r: any) => r.printed_at), activated: rows.some((r: any) => r.activated_at) });
    }
    if (a === "pod_list") return json({ ok: true, codes: await listOf() });
    return json({ ok: false, error: "action" }, 400);
  }

  // ---------- หลังบ้าน: ยอดขายแพลตฟอร์ม (ออเดอร์ MDS จาก BigSeller ผ่านสคริปต์พิมพ์) ----------
  if (a === "mp_sales" || a === "mp_prices_set") {
    if (!(await isAdmin(req))) return json({ ok: false, error: "forbidden" }, 403);
    if (a === "mp_prices_set") {
      const p: Record<string, number> = {}; for (const [k, v] of Object.entries(b.prices || {})) { const n = Number(v); if (/^MDS-[A-Z0-9-]{2,40}$/.test(k) && isFinite(n) && n >= 0) p[k] = n; }
      await db.from("settings").upsert({ key: "mp_prices", value: p }); return json({ ok: true, prices: p });
    }
    const since = new Date(Date.now() - 120 * 864e5).toISOString();
    const [{ data: codes }, { data: mo, error: me }, { data: st }] = await Promise.all([
      db.from("kit_codes").select("kit,sku,seq,channel,shop,mp_order,created_at,printed_at,activated_at,revoked").not("mp_order", "is", null).gte("created_at", since).limit(5000),
      db.from("mp_orders").select("*").gte("created_at", since).limit(2000),
      db.from("settings").select("value").eq("key", "mp_prices").maybeSingle()]);
    return json({ ok: true, codes: codes || [], orders: mo || [], table: !me, prices: (st?.value as any) || {} });
  }

  // ---------- ขอรหัสล็อกอิน ----------
  if (a === "send_code") {
    const email = String(b.email || "").trim().toLowerCase();
    if (!okEmail(email)) return json({ ok: false, error: "email" }, 400);
    const since = new Date(Date.now() - 15 * 60e3).toISOString();
    const { count: c1 } = await db.from("login_codes").select("id", { count: "exact", head: true }).eq("email", email).gte("at", since);
    const { count: c2 } = await db.from("login_codes").select("id", { count: "exact", head: true }).eq("ip", ip).gte("at", since);
    if ((c1 || 0) >= 3 || (ip && (c2 || 0) >= 10)) return json({ ok: false, error: "too_many" }, 429);
    await db.from("login_codes").insert({ email, ip });
    // สร้างบัญชีถ้ายังไม่มี (ไม่ต้องเปิดการสมัครสาธารณะ)
    const cu = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { member: true } });
    if (cu.error && !/already|registered|exists/i.test(cu.error.message)) return json({ ok: false, error: "auth" }, 500);
    const g = await db.auth.admin.generateLink({ type: "magiclink", email });
    const code = (g.data as any)?.properties?.email_otp;
    if (g.error || !code) return json({ ok: false, error: "auth" }, 500);
    try {
      await mail(email, `รหัสเข้าสู่ระบบห้องเรียน: ${code} — ManiDigitalTH`,
        `<p>รหัสเข้าสู่ระบบห้องเรียนออนไลน์ของคุณคือ</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#14213d">${code}</p><p>นำรหัสนี้ไปกรอกในหน้าเว็บภายใน 1 ชั่วโมง · ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</p>`, "login");
    } catch (_) { return json({ ok: false, error: "mail" }, 502); }
    return json({ ok: true });
  }

  // ---------- ชุดทดลองฟรี (ไม่ต้องล็อกอิน) ----------
  if (a === "free") {
    const unit = String(b.unit || "");
    const { data: c } = await db.from("courses").select("id,ver,free,active,plan,grade").eq("id", unit).maybeSingle();
    if (!c || !c.active) return json({ ok: false, error: "unit" }, 404);
    const conf = await cfg(); const gp = await gradePrice(c.grade, c.plan);
    const f = { ...conf.free, ...(c.free || {}) }; const price = gp.price;
    const key = (c.ver || "") + JSON.stringify(f) + price;
    let hit = freeCache.get(unit);
    if (!hit || hit.key !== key || Date.now() - hit.at > 10 * 60e3) {
      try { hit = { at: Date.now(), key, js: trimFree(await fullText(unit), f, price) }; freeCache.set(unit, hit); } catch (_) { return json({ ok: false, error: "no_file" }, 404); }
    }
    return json({ ok: true, js: hit.js, cfg: { boss: !!f.boss, exam: !!f.exam, sim_presets: Number(f.sim_presets ?? 3), sim_save: !!f.sim_save, sim_print: !!f.sim_print, price, plan: gp.plan, grade: c.grade || "ม.3" } });
  }

  // ---------- ห้องผู้ซื้อชุดติวพิมพ์: รหัสไม่ซ้ำต่อชุด (สติกเกอร์ในชุด) · อายุ 1 ปีนับจากใช้ครั้งแรก · ไม่เกิน 3 เครื่อง · ไม่ต้องล็อกอิน ----------
  if (a === "kit") {
    const kit = String(b.kit || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);
    const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
    const dev = String(b.device || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
    const fmt = code.length === 10 ? code.slice(0, 2) + "-" + code.slice(2, 6) + "-" + code.slice(6) : code;
    const { data: k } = await db.from("kit_codes").select("*").eq("code", fmt).maybeSingle();
    if (!k || k.revoked || !kitAllows(String(k.kit), kit)) { await new Promise((r) => setTimeout(r, 700)); return json({ ok: false, error: "code" }, 403); }
    const now = new Date();
    if (k.expires_at && new Date(k.expires_at) < now) return json({ ok: false, error: "expired", until: k.expires_at }, 403);
    const devs: string[] = [...(k.devices || [])];
    if (dev && !devs.includes(dev)) {
      if (devs.length >= KIT_DEVICES) return json({ ok: false, error: "devices", max: KIT_DEVICES }, 403);
      devs.push(dev);
    }
    const up: Record<string, unknown> = { devices: devs };
    let until = k.expires_at;
    if (!k.activated_at) { until = /^(vip\d+|fam-.+)$/.test(String(k.kit)) ? null : new Date(now.getTime() + 365 * 864e5).toISOString(); up.activated_at = now.toISOString(); up.expires_at = until; } // ห้อง VIP ไม่มีวันหมดอายุ
    if (!k.activated_at || devs.length !== (k.devices || []).length) await db.from("kit_codes").update(up).eq("code", fmt);
    const units = k.scope === "all" ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [Number(String(k.scope).replace(/\D/g, "")) || 0];
    const g = String(b.get || "check");
    // แล็บจำลองตัวเต็มแบบรหัส: get=file → ลิงก์ชั่วคราว 10 นาที
    const sm = kit.match(/^sim-([a-z]+)$/);
    if (sm && SIMS[sm[1]]) {
      if (g === "file") {
        const { data: su, error } = await db.storage.from("courses").createSignedUrl(`kit/_sim/${sm[1]}.html`, 600);
        if (error || !su?.signedUrl) return json({ ok: false, error: "no_file" }, 404);
        return json({ ok: true, url: su.signedUrl, until });
      }
      return json({ ok: true, until, sim: sm[1] });
    }
    // ห้องส่วนตัว VIP (ไม่ขาย): รายการไฟล์ courses/kit/<vip>/index.json · ไฟล์ courses/kit/<vip>/<id>.html
    if (/^vip\d+$/.test(kit)) {
      if (g === "file") {
        const f = String(b.file || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60);
        if (!f) return json({ ok: false, error: "file" }, 400);
        const { data: su, error } = await db.storage.from("courses").createSignedUrl(`kit/${kit}/${f}.html`, 600);
        if (error || !su?.signedUrl) return json({ ok: false, error: "no_file" }, 404);
        return json({ ok: true, url: su.signedUrl, until });
      }
      const { data: f, error } = await db.storage.from("courses").download(`kit/${kit}/index.json`);
      if (error || !f) return json({ ok: false, error: "no_file" }, 404);
      return json({ ok: true, list: JSON.parse(await f.text()), until });
    }
    if (g === "quiz") {
      const { data: f, error } = await db.storage.from("courses").download(`kit/${kit}/quiz.json`);
      if (error || !f) return json({ ok: false, error: "no_file" }, 404);
      const q = JSON.parse(await f.text()); q.units = (q.units || []).filter((u: any) => units.includes(Number(u.unit)));
      return json({ ok: true, quiz: q, units, until });
    }
    if (g === "lab") {
      const f = String(b.file || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
      // ชุดแนวข้อสอบวิทย์ (ent4-sci, tu4-sci) ใช้คลังแล็บกลาง ม.1–ม.3 ที่ courses/kit/_lab/<id>.html
      const SHARED_LAB_KITS = ["ent4-sci", "tu4-sci"];
      let path = "";
      const GRADE_LAB_KITS: Record<string, string> = { "sci-m1": "m1", "sci-m2": "m2", "sci-m3": "m3", "sci-ep-m1": "m1", "sci-ep-m2": "m2", "sci-ep-m3": "m3" };
      if (SHARED_LAB_KITS.includes(kit)) {
        if (k.scope !== "all" || !/^m[123]-[a-z]+-\d$/.test(f)) return json({ ok: false, error: "scope" }, 403);
        path = `kit/_lab/${f}.html`;
      } else if (GRADE_LAB_KITS[kit]) {
        // เก่งวิทย์ ม.x: เปิดได้เฉพาะแล็บของชั้นตัวเองจากคลังกลาง
        if (k.scope !== "all" || !new RegExp("^" + GRADE_LAB_KITS[kit] + "-[a-z]+-\\d(-en)?$").test(f)) return json({ ok: false, error: "scope" }, 403);
        path = `kit/_lab/${f}.html`;
      } else {
        const LU: Record<string, number> = { eco: 1, gen: 2, mat: 3, chem: 4, elec: 5, wave: 6, light: 7, space: 8 };
        if (!units.includes(LU[f.split("-")[0]] || 0)) return json({ ok: false, error: "scope" }, 403);
        path = `kit/${kit}/lab/${f}.html`;
      }
      const { data: su, error } = await db.storage.from("courses").createSignedUrl(path, 600);
      if (error || !su?.signedUrl) return json({ ok: false, error: "no_file" }, 404);
      return json({ ok: true, url: su.signedUrl, until });
    }
    return json({ ok: true, units, until, scope: k.scope });
  }

  // ---------- ต้องล็อกอิน ----------
  const u = await userOf(req);
  if (a === "me" || a === "data" || a === "devices" || a === "forget") {
    if (!u?.email) return json({ ok: false, error: "login" }, 401);
    const email = u.email.toLowerCase();
    const ms = await memberships(email);
    const now = Date.now();
    if (a === "me") {
      const { data: courses } = await db.from("courses").select("id,plan,unit,ic,title,title_en,grade,q,topics,vocab,sims,page,sort").eq("active", true).order("sort");
      const { data: plans } = await db.from("plans").select("id,name,price,days,grades,kind").eq("active", true);
      const { data: devs } = await db.from("member_devices").select("device,ua,last_seen").eq("email", email).order("last_seen", { ascending: false });
      return json({ ok: true, email, memberships: ms, courses: courses || [], plans: plans || [], devices: devs || [] });
    }
    if (a === "devices") { const { data: devs } = await db.from("member_devices").select("device,ua,last_seen").eq("email", email); return json({ ok: true, devices: devs || [] }); }
    if (a === "forget") { await db.from("member_devices").delete().eq("email", email).eq("device", String(b.device || "")); return json({ ok: true }); }
    // data
    const unit = String(b.unit || "");
    const { data: c } = await db.from("courses").select("id,plan,ver,active,grade").eq("id", unit).maybeSingle();
    if (!c || !c.active) return json({ ok: false, error: "unit" }, 404);
    const m = await accessFor(ms, c.grade);
    if (!m) { const gp = await gradePrice(c.grade, c.plan); return json({ ok: false, error: ms.length ? "grade" : "not_member", grade: c.grade || "ม.3", plan: gp.plan, price: gp.price }, 403); }
    if (new Date(m.expires_at).getTime() < now) return json({ ok: false, error: "expired", until: m.expires_at }, 403);
    const conf = await cfg(); const dev = String(b.device || "").slice(0, 64);
    if (dev) {
      const { data: devs } = await db.from("member_devices").select("device,last_seen").eq("email", email);
      const active = (devs || []).filter((d: any) => now - new Date(d.last_seen).getTime() < 30 * 864e5);
      const known = (devs || []).some((d: any) => d.device === dev);
      if (!known && active.length >= conf.devices) return json({ ok: false, error: "devices", devices: active.length, until: m.expires_at }, 409);
      await db.from("member_devices").upsert({ email, device: dev, ua: (req.headers.get("user-agent") || "").slice(0, 160), last_seen: new Date().toISOString() });
    }
    if (b.ver && b.ver === c.ver) return json({ ok: true, same: true, until: m.expires_at });
    // ไฟล์ใหญ่ (มีแล็บ ภาพ เสียง) → ส่งลิงก์ดาวน์โหลดชั่วคราวแทนการส่งข้อมูลผ่านฟังก์ชัน
    if (b.url) { const { data: su, error: se } = await db.storage.from("courses").createSignedUrl(unit + ".js", 600); if (se || !su?.signedUrl) return json({ ok: false, error: "no_file" }, 404); return json({ ok: true, url: su.signedUrl, ver: c.ver, until: m.expires_at }); }
    try { return json({ ok: true, js: await fullText(unit), ver: c.ver, until: m.expires_at }); } catch (_) { return json({ ok: false, error: "no_file" }, 404); }
  }

  // ---------- ผู้ดูแล (สิทธิ์ learn) ----------
  if (!(await isAdmin(req))) return json({ ok: false, error: "forbidden" }, 403);
  if (a === "admin_list") {
    const { data } = await db.from("memberships").select("*").order("expires_at", { ascending: false }).limit(1000);
    return json({ ok: true, rows: data || [] });
  }
  if (a === "admin_grant") {
    const email = String(b.email || "").trim().toLowerCase(); const plan = String(b.plan || "m3-year"); const days = Math.max(-3650, Math.min(3650, Number(b.days) || 0));
    if (!okEmail(email) || !days) return json({ ok: false, error: "input" }, 400);
    const until = await grant(email, plan, days, b.note ? String(b.note).slice(0, 200) : "ผู้ดูแลเพิ่ม/ปรับ");
    if (b.notify) { try { await welcome(email, until); } catch (_) {} }
    return json({ ok: true, until });
  }
  if (a === "admin_cfg") {
    const conf = await cfg();
    if (b.cfg && typeof b.cfg === "object") {
      const f = b.cfg.free || {}; const n = (v: any, lo: number, hi: number, d: number) => { const x = Math.round(Number(v)); return isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
      const v = { free: { q: n(f.q, 1, 999, 5), learn_topics: n(f.learn_topics, 0, 99, 1), vocab: n(f.vocab, 4, 999, 20), tasks: n(f.tasks, 0, 99, 2), bal: n(f.bal, 1, 999, 5), boss: !!f.boss, exam: !!f.exam, sim_presets: n(f.sim_presets, 0, 99, 3), sim_save: !!f.sim_save, sim_print: !!f.sim_print }, devices: n(b.cfg.devices, 1, 20, 3), cache_days: n(b.cfg.cache_days, 1, 60, 7) };
      await db.from("settings").upsert({ key: "learn", value: v, updated_at: new Date().toISOString() });
      freeCache.clear();
    }
    if (b.price != null && Number(b.price) > 0) { const p = Math.round(Number(b.price) * 100) / 100; await db.from("plans").update({ price: p, updated_at: new Date().toISOString() }).eq("id", String(b.plan || "m3-year")); await db.from("items").update({ price: p }).eq("plan", String(b.plan || "m3-year")); freeCache.clear(); planCache = null; }
    return json({ ok: true, cfg: await cfg() });
  }
  if (a === "admin_course") {
    const id = String(b.id || ""); const up: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ("active" in b) up.active = !!b.active;
    if ("free" in b) up.free = b.free && typeof b.free === "object" ? b.free : null;
    if (b.ver) up.ver = String(b.ver).slice(0, 40);
    await db.from("courses").update(up).eq("id", id); freeCache.delete(id);
    return json({ ok: true });
  }
  if (a === "admin_kit_gen") {
    const kit = String(b.kit || "m3").replace(/[^a-z0-9-]/g, "").slice(0, 20); const scope = /^(all|u[1-8])$/.test(String(b.scope)) ? String(b.scope) : "all";
    const n = Math.max(1, Math.min(500, Math.round(Number(b.n) || 0))); const batch = new Date().toISOString().slice(0, 16).replace("T", " ") + " " + scope;
    const AL = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; const rows: any[] = []; const seen = new Set<string>();
    while (rows.length < n) { const r = crypto.getRandomValues(new Uint8Array(8)); const c = Array.from(r, (x) => AL[x % 32]).join(""); const code = (KIT_PREFIX[kit] || kit.slice(0, 2).toUpperCase()) + "-" + c.slice(0, 4) + "-" + c.slice(4); if (seen.has(code)) continue; seen.add(code); rows.push({ code, kit, scope, batch, note: b.note ? String(b.note).slice(0, 200) : null }); }
    const { error } = await db.from("kit_codes").insert(rows); if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, batch, rows });
  }
  if (a === "admin_kit_list") {
    const { data } = await db.from("kit_codes").select("*").order("created_at", { ascending: false }).limit(2000);
    return json({ ok: true, rows: data || [] });
  }
  if (a === "admin_kit_set") {
    const code = String(b.code || "").toUpperCase(); const up: Record<string, unknown> = {};
    if ("revoked" in b) up.revoked = !!b.revoked;
    if (b.reset_devices) up.devices = [];
    if (b.note != null) up.note = String(b.note).slice(0, 200);
    await db.from("kit_codes").update(up).eq("code", code); return json({ ok: true });
  }
  // แยกไฟล์ zip ตัวเต็มเดิม (products/<name>-full/*.zip) → ซิม HTML ไปที่ courses/kit/_sim/<name>.html (ส่วนตัว) + zip ใบงาน PDF อย่างเดียว
  if (a === "admin_sim_split") {
    const name = String(b.name || "").replace(/[^a-z]/g, ""); const S = SIMS[name];
    if (!S) return json({ ok: false, error: "name" }, 400);
    const { data: it } = await db.from("items").select("paid_file").eq("id", name + "-full").maybeSingle();
    const src = String(b.src || it?.paid_file || "").split("|")[0];
    if (!/\.zip$/i.test(src)) return json({ ok: false, error: "src", src }, 400);
    const { data: f, error } = await db.storage.from("products").download(src);
    if (error || !f) return json({ ok: false, error: "dl", msg: error?.message }, 500);
    const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
    let html: Uint8Array | null = null; const pdf: Record<string, Uint8Array> = {};
    for (const [p, u] of Object.entries(files)) { if (/\.html?$/i.test(p)) html = u; else if (/\.pdf$/i.test(p)) pdf[p] = u; }
    if (!html) return json({ ok: false, error: "no_html" }, 500);
    const up1 = await db.storage.from("courses").upload(`kit/_sim/${name}.html`, html, { contentType: "text/html; charset=utf-8", upsert: true });
    const dst = `${name}-full/${S}_Worksheets_TH-EN.zip`;
    const up2 = await db.storage.from("products").upload(dst, zipSync(pdf, { level: 0 }), { contentType: "application/zip", upsert: true });
    return json({ ok: !up1.error && !up2.error, html: html.length, pdfs: Object.keys(pdf).length, dst, e1: up1.error?.message || null, e2: up2.error?.message || null });
  }
  if (a === "admin_devices") { await db.from("member_devices").delete().eq("email", String(b.email || "").toLowerCase()); return json({ ok: true }); }
  return json({ ok: false, error: "action" }, 400);
});

async function grant(email: string, plan: string, days: number, note: string, order?: string) {
  const { data: m } = await db.from("memberships").select("id,expires_at").eq("email", email).eq("plan", plan).maybeSingle();
  const base = m && new Date(m.expires_at).getTime() > Date.now() ? new Date(m.expires_at).getTime() : Date.now();
  const until = new Date(base + days * 864e5).toISOString();
  if (m) await db.from("memberships").update({ expires_at: until, note, last_order: order ?? undefined, updated_at: new Date().toISOString() }).eq("id", m.id);
  else await db.from("memberships").insert({ email, plan, expires_at: until, note, last_order: order || null });
  return until;
}
async function welcome(email: string, until: string) {
  const d = new Date(until).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });
  await mail(email, "ยินดีต้อนรับสู่ห้องเรียนออนไลน์ ManiDigitalTH",
    `<p>บัญชี <b>${esc(email)}</b> เป็นสมาชิกห้องเรียนออนไลน์แล้ว ใช้ได้ถึง <b>${d}</b></p><p><a href="${SITE}/learn/" style="display:inline-block;background:#3fc98a;color:#073a24;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">เข้าห้องเรียนของฉัน</a></p><p style="font-size:13px;color:#555">เข้าสู่ระบบด้วยอีเมลนี้ ระบบจะส่งรหัส 6 หลักให้ ไม่ต้องจำรหัสผ่าน</p>`);
}
