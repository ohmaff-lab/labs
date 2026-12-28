// ManiDigitalTH — LINE OA (Supabase Edge Function "line") · ปิด Verify JWT
// 1) Webhook จาก LINE Messaging API (มี X-Line-Signature): ลูกค้าส่ง "รับลิงก์ MD-XXXXXX #xxxxxxxx" → ผูก LINE กับคำสั่งซื้อ แล้วตอบสถานะ/ลิงก์
//    ผู้ดูแลส่ง "admin 123456" → รับแจ้งเตือนออร์เดอร์/สลิป · ข้อความตอบกลับ (Reply API) ไม่นับโควตาข้อความของ OA
// ข้อความทั่วไปของลูกค้า → ส่งต่อให้ฟังก์ชัน chat (บอท AI) ตอบ แล้ว reply กลับ (ไม่นับโควตา)
// 2) หลังบ้าน (Bearer ของผู้ดูแล): status · admin_code · admin_clear · test
// Secrets: LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN (ผู้ใช้ใส่เองใน Supabase → Edge Functions → Secrets)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const SITE = "https://manidigitalth.com";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const SECRET = Deno.env.get("LINE_CHANNEL_SECRET") || "";
const TOKEN = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") || "";
const db = createClient(URL_, KEY, { auth: { persistSession: false } });

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const baht = (n: number) => "฿" + Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const maskMail = (e: string) => String(e || "").replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + "*".repeat(Math.min(6, b.length)) + c);

async function line(path: string, body?: unknown, method = body ? "POST" : "GET") {
  const r = await fetch("https://api.line.me" + path, { method, headers: { Authorization: "Bearer " + TOKEN, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) as any };
}
const reply = (token: string, texts: string[]) => line("/v2/bot/message/reply", { replyToken: token, messages: texts.filter(Boolean).slice(0, 5).map((t) => ({ type: "text", text: t.slice(0, 4900) })) });

async function verifySig(raw: string, sig: string) {
  if (!SECRET || !sig) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)));
  const b64 = btoa(String.fromCharCode(...mac));
  if (b64.length !== sig.length) return false;
  let d = 0; for (let i = 0; i < b64.length; i++) d |= b64.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}
async function lineCfg() { const { data } = await db.from("settings").select("value").eq("key", "line").maybeSingle(); return (data?.value || {}) as Record<string, string>; }
async function isAdmin(req: Request, perm = "") {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return false;
  const { data } = await db.auth.getUser(t); const uid = data?.user?.id;
  if (!uid) return false;
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", uid).maybeSingle();
  return !!a && (!perm || a.role === "owner" || (a.perms || []).includes(perm));
}

// ข้อความสถานะคำสั่งซื้อ (ตรงกับที่ shop ส่งตอนชำระสำเร็จ)
async function orderText(o: any) {
  const list = (o.items as any[]).map((i) => "• " + i.title).join("\n");
  if (o.status === "paid") {
    const { data: its } = await db.from("items").select("id,plan").in("id", (o.items as any[]).map((i) => i.id));
    const member = (its || []).some((x) => x.plan), files = (its || []).some((x) => !x.plan);
    return `✅ คำสั่งซื้อ ${o.code} ชำระเรียบร้อยแล้ว\n${list}` +
      (files ? `\n\n⬇ ดาวน์โหลดไฟล์ (กดซ้ำได้):\n${SITE}/#/dl/${o.dl_token}` : "") +
      (member ? `\n\n🎓 เข้าห้องเรียน:\n${SITE}/learn/\nเข้าสู่ระบบด้วยอีเมล ${maskMail(o.email)} ระบบจะส่งรหัส 6 หลักไปที่อีเมล` : "");
  }
  if (o.status === "review") return `⏳ ได้รับสลิปของคำสั่งซื้อ ${o.code} แล้ว กำลังตรวจสอบ\nตรวจเสร็จจะส่งลิงก์ให้ทางแชตนี้และทางอีเมล`;
  if (o.status === "rejected") return `คำสั่งซื้อ ${o.code} ตรวจสอบการชำระเงินไม่ผ่าน${o.note ? ": " + o.note : ""}\nถ้าโอนแล้ว ส่งรูปสลิปในแชตนี้ได้เลย ทีมงานจะตรวจให้ครับ`;
  return `🧾 คำสั่งซื้อ ${o.code} ยอด ${baht(o.amount)}\n${list}\n\nชำระเงินและแนบสลิปได้ที่:\n${SITE}/#/order/${o.code}?k=${o.secret}\nเมื่อชำระสำเร็จ ระบบจะส่งลิงก์ดาวน์โหลดให้ทางแชตนี้อัตโนมัติ`;
}

async function onEvent(ev: any, cfg: Record<string, string>) {
  const uid = ev.source?.type === "user" ? String(ev.source.userId || "") : "";
  if (!uid) return;
  if (ev.type === "unfollow") { await db.from("line_admins").delete().eq("uid", uid); return; }
  if (ev.type === "follow") {
    await reply(ev.replyToken, [`สวัสดีครับ ขอบคุณที่เพิ่มเพื่อน ManiDigitalTH 🙏\n\nรับลิงก์ดาวน์โหลดและแจ้งเตือนคำสั่งซื้อทาง LINE: เปิดหน้าคำสั่งซื้อบนเว็บ แล้วกดปุ่ม "รับลิงก์ทาง LINE" ระบบจะพิมพ์รหัสให้ กดส่งได้เลย\n\nดูสินค้าทั้งหมด: ${SITE}`]);
    return;
  }
  if (ev.type !== "message" || ev.message?.type !== "text") return;
  const text = String(ev.message.text || "").trim();

  // ผู้ดูแล: admin 123456
  const am = /^(?:admin|แอดมิน)\s*(\d{6})$/i.exec(text);
  if (am) {
    const { data: c } = await db.from("line_codes").select("code,expires_at").eq("code", am[1]).maybeSingle();
    if (!c || new Date(c.expires_at).getTime() < Date.now()) { await reply(ev.replyToken, ["รหัสผู้ดูแลไม่ถูกต้องหรือหมดอายุ สร้างรหัสใหม่ในหลังบ้าน → ตั้งค่าร้าน → LINE"]); return; }
    await db.from("line_codes").delete().eq("code", am[1]);
    const p = await line("/v2/bot/profile/" + uid);
    await db.from("line_admins").upsert({ uid, name: p.data?.displayName || null });
    await reply(ev.replyToken, ["✅ เชื่อม LINE นี้เป็นผู้ดูแลแล้ว จะได้รับแจ้งเตือนเมื่อมีสลิปรอตรวจและเมื่อมีการชำระสำเร็จ\nพิมพ์ \"หยุดแจ้งเตือน\" เพื่อยกเลิก"]);
    return;
  }
  if (/^หยุดแจ้งเตือน$/.test(text)) {
    const { data } = await db.from("line_admins").delete().eq("uid", uid).select("uid");
    if (data?.length) await reply(ev.replyToken, ["ยกเลิกแจ้งเตือนผู้ดูแลแล้ว"]);
    return;
  }

  // ลูกค้า: รับลิงก์ MD-XXXXXX #xxxxxxxx (รหัสยืนยัน 8 ตัวแรกของ secret ในลิงก์หน้าคำสั่งซื้อ)
  const m = /\b(MD-[A-Z2-9]{6})\b[\s\S]*?#([0-9a-f]{8})\b/i.exec(text);
  if (m) {
    const { data: o } = await db.from("orders").select("*").eq("code", m[1].toUpperCase()).maybeSingle();
    if (!o || !String(o.secret).toLowerCase().startsWith(m[2].toLowerCase())) { await reply(ev.replyToken, ["ไม่พบคำสั่งซื้อนี้ ลองกดปุ่ม \"รับลิงก์ทาง LINE\" จากหน้าคำสั่งซื้อบนเว็บอีกครั้งครับ"]); return; }
    await db.from("orders").update({ line_uid: uid }).eq("id", o.id);
    const out = [await orderText(o)];
    const p = await line("/v2/bot/profile/" + uid); // 404 = ยังไม่ได้เพิ่มเพื่อน → ส่งแจ้งเตือนภายหลังไม่ได้
    if (!p.ok && o.status !== "paid" && cfg.oa) out.push(`📌 กดเพิ่มเพื่อน ManiDigitalTH เพื่อรับลิงก์อัตโนมัติเมื่อชำระสำเร็จ:\nhttps://line.me/R/ti/p/${encodeURIComponent(cfg.oa)}`);
    await reply(ev.replyToken, out);
    return;
  }
  // ลูกค้าที่มีแค่อีเมล/หน้าดาวน์โหลด: รับลิงก์ MD-XXXXXX @xxxxxxxx (8 ตัวแรกของ dl_token) · ใช้ได้เฉพาะคำสั่งซื้อที่ชำระแล้ว
  const d = /\b(MD-[A-Z2-9]{6})\b[\s\S]*?@([0-9a-f]{8})\b/i.exec(text);
  if (d) {
    const { data: o } = await db.from("orders").select("*").eq("code", d[1].toUpperCase()).maybeSingle();
    if (!o || o.status !== "paid" || !String(o.dl_token).toLowerCase().startsWith(d[2].toLowerCase())) { await reply(ev.replyToken, ["ไม่พบคำสั่งซื้อนี้ ลองกดปุ่ม \"ส่งลิงก์เข้า LINE\" จากหน้าดาวน์โหลดอีกครั้งครับ"]); return; }
    await db.from("orders").update({ line_uid: uid }).eq("id", o.id);
    await reply(ev.replyToken, [await orderText(o)]);
    return;
  }
  // ข้อความอื่น (รวมเลขคำสั่งซื้อที่ไม่มีรหัสยืนยัน): ส่งให้บอทตอบ (ฟังก์ชัน chat) · ผู้ดูแลที่เชื่อม LINE ไว้ไม่ถูกบอทตอบ
  const { data: isAdm } = await db.from("line_admins").select("uid").eq("uid", uid).maybeSingle();
  if (isAdm) return;
  try {
    const r = await fetch(URL_ + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + KEY }, body: JSON.stringify({ action: "answer", channel: "line", uid, text }) });
    const j = await r.json().catch(() => ({}));
    if (j?.reply) {
      const q: string[] = Array.isArray(j.quick) ? j.quick.slice(0, 13) : [];
      const msgs: any[] = [{ type: "text", text: String(j.reply).slice(0, 4900) }]; // ข้อความปกติ (ลิงก์กดได้)
      if (q.length) { // การ์ด Flex ปุ่มสี ให้ลูกค้าแตะแทนพิมพ์
        const COL = ["#1d4ed8", "#ea580c", "#16a34a", "#7c3aed", "#0891b2", "#db2777"];
        const btn = q.slice(0, 6).map((t, i) => ({ type: "button", style: "primary", height: "sm", color: /แอดมิน/.test(t) ? "#64748b" : COL[i % COL.length], action: { type: "message", label: String(t).slice(0, 40), text: String(t).slice(0, 300) } }));
        msgs.push({ type: "flex", altText: "เลือกได้เลยครับ: " + q.join(" / ").slice(0, 300), contents: { type: "bubble", size: "kilo", body: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "12px", contents: [{ type: "text", text: "แตะเลือกได้เลยครับ 👇", size: "sm", color: "#64748b" }, ...btn] } } });
      }
      const rr = await line("/v2/bot/message/reply", { replyToken: ev.replyToken, messages: msgs });
      if (!rr.ok && msgs.length > 1) await line("/v2/bot/message/reply", { replyToken: ev.replyToken, messages: [msgs[0]] }); // การ์ดมีปัญหา → ส่งข้อความอย่างเดียว
      return;
    }
    if (j?.ok) return; // ทีมงานดูแลอยู่ / ปิดบอท → ไม่ตอบ
  } catch (_) { /* บอทขัดข้อง → ใช้ข้อความเดิม */ }
  if (/\bMD-[A-Z2-9]{6}\b/i.test(text)) {
    await reply(ev.replyToken, ["เพื่อความปลอดภัย กรุณากดปุ่ม \"รับลิงก์ทาง LINE\" ในหน้าคำสั่งซื้อบนเว็บ (ระบบจะใส่รหัสยืนยันให้) แล้วกดส่งครับ"]);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  const raw = await req.text();
  const sig = req.headers.get("x-line-signature") || "";

  // ---------- Webhook จาก LINE ----------
  if (sig) {
    if (!(await verifySig(raw, sig))) return new Response("bad signature", { status: 401 });
    let b: any = {}; try { b = JSON.parse(raw); } catch { return new Response("ok"); }
    const cfg = await lineCfg();
    for (const ev of b.events || []) { try { await onEvent(ev, cfg); } catch (_) { /* ตอบ 200 เสมอ ไม่ให้ LINE ส่งซ้ำ */ } }
    return new Response("ok");
  }

  // ---------- หลังบ้าน ----------
  let b: Record<string, any> = {}; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: "bad json" }, 400); }
  if (!(await isAdmin(req, "orders"))) return json({ ok: false, error: "forbidden" }, 403);
  const a = b.action;
  if (a === "status") {
    let bot: any = null;
    if (TOKEN) { const r = await line("/v2/bot/info"); if (r.ok) bot = { basicId: r.data.basicId, name: r.data.displayName, picture: r.data.pictureUrl || "" }; }
    if (bot?.basicId) { const cfg = await lineCfg(); if (cfg.oa !== bot.basicId) await db.from("settings").upsert({ key: "line", value: { ...cfg, oa: bot.basicId, name: bot.name }, updated_at: new Date().toISOString() }); }
    let quota: any = null;
    if (bot) { const q = await line("/v2/bot/message/quota"), u = await line("/v2/bot/message/quota/consumption"); if (q.ok) quota = { type: q.data.type, limit: q.data.value ?? null, used: u.ok ? u.data.totalUsage : null }; }
    const { data: admins } = await db.from("line_admins").select("name,created_at").order("created_at");
    return json({ ok: true, secret: !!SECRET, token: !!TOKEN, tokenOk: !!bot, bot, quota, admins: admins || [], webhook: URL_ + "/functions/v1/line" });
  }
  if (a === "admin_code") {
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    await db.from("line_codes").delete().lt("expires_at", new Date().toISOString());
    await db.from("line_codes").insert({ code, expires_at: new Date(Date.now() + 15 * 60e3).toISOString() });
    return json({ ok: true, code, oa: (await lineCfg()).oa || "" });
  }
  if (a === "admin_clear") { await db.from("line_admins").delete().neq("uid", ""); return json({ ok: true }); }
  if (a === "test") {
    const { data } = await db.from("line_admins").select("uid");
    if (!data?.length) return json({ ok: false, error: "no_admins" }, 400);
    const r = await line("/v2/bot/message/multicast", { to: data.map((x) => x.uid), messages: [{ type: "text", text: "🔔 ทดสอบแจ้งเตือนจากหลังบ้าน ManiDigitalTH ✓" }] });
    return json({ ok: r.ok, error: r.ok ? undefined : (r.data?.message || "HTTP " + r.status) });
  }
  return json({ ok: false, error: "action" }, 400);
});
