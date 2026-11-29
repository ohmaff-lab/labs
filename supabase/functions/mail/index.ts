// ManiDigitalTH — ระบบอีเมล (Supabase Edge Function "mail")
// ตั้ง Secret: BREVO_API_KEY (ผู้ใช้วางเองใน Supabase → Edge Functions → Secrets)
// ปิด "Verify JWT" ของฟังก์ชันนี้ (ตรวจสิทธิ์ผู้ดูแลเองในโค้ด)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const SITE = "https://manidigitalth.com";
const SENDER = { name: "ManiDigitalTH", email: "hello@manidigitalth.com" };
const DAILY_CAP = 290; // Brevo ฟรี 300/วัน เผื่อไว้ 10
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const BREVO = Deno.env.get("BREVO_API_KEY") || Deno.env.get("manidigitalth") || ""; // secret ถูกบันทึกชื่อ "manidigitalth"
const FN = URL_ + "/functions/v1/mail";
const db = createClient(URL_, KEY, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const page = (t: string, m: string) => new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title><body style="font-family:Tahoma,sans-serif;max-width:520px;margin:60px auto;padding:0 16px;color:#14213d;text-align:center"><h2>${t}</h2><p>${m}</p><p><a href="${SITE}" style="color:#2563c9">กลับไปหน้าร้าน ManiDigitalTH</a></p></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });

async function sentToday() {
  const d = new Date(); const bkk = new Date(d.getTime() + 7 * 3600e3); bkk.setUTCHours(0, 0, 0, 0);
  const since = new Date(bkk.getTime() - 7 * 3600e3).toISOString();
  const { count } = await db.from("mail_log").select("*", { count: "exact", head: true }).gte("at", since).eq("ok", true);
  return count || 0;
}
async function brevo(body: Record<string, unknown>) {
  if (!BREVO) throw new Error("ยังไม่ได้ตั้ง BREVO_API_KEY");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": BREVO, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: SENDER, ...body }) });
  if (!r.ok) throw new Error("Brevo " + r.status + ": " + (await r.text()).slice(0, 200));
}
const shell = (inner: string, unsub: string) => `<div style="font-family:Tahoma,sans-serif;font-size:15px;line-height:1.65;color:#14213d;max-width:560px">${inner}<hr style="border:0;border-top:1px solid #ddd;margin:24px 0 10px"><p style="font-size:12px;color:#777">ManiDigitalTH · สื่อการสอนภาษาไทย ป.1–ม.6 · <a href="${SITE}" style="color:#777">manidigitalth.com</a><br>${unsub}</p></div>`;

async function sendDownload(lead: { email: string; name: string | null; token: string; consent: boolean }, item: { title: string; file: string }) {
  const url = SITE + "/" + item.file.replace(/^\//, "");
  const unsub = lead.consent ? `คุณยินยอมรับข่าวสารจากเรา ยกเลิกได้ทุกเมื่อ: <a href="${FN}?unsub=${lead.token}" style="color:#777">ยกเลิกรับข่าว</a>` : "เราจะไม่ส่งข่าวสารให้คุณ เนื่องจากไม่ได้ยินยอมรับข่าว";
  const html = shell(`<p>สวัสดีครับ${lead.name ? " คุณ" + esc(lead.name) : ""}</p><p>ขอบคุณที่ดาวน์โหลด <b>${esc(item.title)}</b> จาก ManiDigitalTH ครับ กดปุ่มด้านล่างเพื่อดาวน์โหลดไฟล์</p>
    <p><a href="${url}" download style="display:inline-block;background:#ffc94d;color:#4a3500;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">⬇ ดาวน์โหลด</a></p>
    <p style="font-size:14px">วิธีใช้: เปิดไฟล์ด้วย Chrome หรือ Edge ใช้ได้แม้ไม่มีอินเทอร์เน็ต · ดูสื่อฟรีอื่น ๆ ได้ที่ <a href="${SITE}" style="color:#2563c9">manidigitalth.com</a></p>`, unsub);
  await brevo({ to: [{ email: lead.email, name: lead.name || undefined }], subject: "ลิงก์ดาวน์โหลด: " + item.title + " — ManiDigitalTH", htmlContent: html,
    headers: lead.consent ? { "List-Unsubscribe": `<${FN}?unsub=${lead.token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined });
}

async function isAdmin(req: Request, perm = "") {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return false;
  const { data } = await db.auth.getUser(t); const uid = data?.user?.id;
  if (!uid) return false;
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", uid).maybeSingle();
  return !!a && (!perm || a.role === "owner" || (a.perms || []).includes(perm));
}
const promoHtml = (body: string, token: string) => shell(body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#2563c9">$1</a>')}</p>`).join(""),
  `คุณได้รับอีเมลนี้เพราะยินยอมรับข่าวจากเรา · <a href="${FN}?unsub=${token}" style="color:#777">ยกเลิกรับข่าว</a>`);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url);

  // ยกเลิกรับข่าว (ลิงก์ในอีเมล + one-click)
  const unsub = u.searchParams.get("unsub");
  if (unsub) {
    if (!/^[0-9a-f-]{36}$/.test(unsub)) return page("ลิงก์ไม่ถูกต้อง", "ลองกดลิงก์จากอีเมลอีกครั้ง");
    const { data } = await db.from("leads").select("email").eq("token", unsub).maybeSingle();
    if (!data) return page("ไม่พบข้อมูล", "ลิงก์นี้อาจหมดอายุแล้ว");
    await db.from("leads").update({ unsubscribed: true }).ilike("email", data.email);
    return page("ยกเลิกรับข่าวเรียบร้อย ✓", "เราจะไม่ส่งข่าวสารไปที่อีเมลนี้อีก ขอบคุณที่ติดตามครับ");
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }

  // ผู้เยี่ยมชม: ขอไฟล์ฟรีทางอีเมล
  if (b.action === "lead") {
    if (b.website) return json({ ok: true });
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return json({ ok: false, error: "email" }, 400);
    const { data: item, error: ie } = await db.from("items").select("id,title,file,price,status").eq("id", String(b.item || "")).maybeSingle();
    if (!item || item.status !== "published" || Number(item.price) !== 0 || !item.file) return json({ ok: false, error: "item", detail: ie?.message || (item ? "not free" : "not found") }, 400);
    const since = new Date(Date.now() - 10 * 60e3).toISOString();
    const { data: dup } = await db.from("leads").select("id").ilike("email", email).eq("item_id", item.id).gte("created_at", since).limit(1);
    if (dup && dup.length) return json({ ok: true, dup: true });
    const { data: lead, error } = await db.from("leads").insert({ email, name: String(b.name || "").trim().slice(0, 80) || null, item_id: item.id, consent: !!b.consent, mail_status: "queued" }).select("id,email,name,token,consent").single();
    if (error) return json({ ok: false, error: "db" }, 500);
    if ((await sentToday()) >= DAILY_CAP) return json({ ok: true, queued: true });
    try {
      await sendDownload(lead, item);
      await db.from("leads").update({ mail_status: "sent" }).eq("id", lead.id);
      await db.from("mail_log").insert({ kind: "download", email, ok: true });
      return json({ ok: true });
    } catch (e) {
      await db.from("leads").update({ mail_status: "error" }).eq("id", lead.id);
      await db.from("mail_log").insert({ kind: "download", email, ok: false, note: String(e).slice(0, 300) });
      return json({ ok: true, queued: true });
    }
  }

  // ผู้ดูแลเท่านั้น
  if (!(await isAdmin(req, "mail"))) return json({ ok: false, error: "forbidden" }, 403);
  const left = Math.max(0, DAILY_CAP - (await sentToday()));

  if (b.action === "status") {
    const { count: q } = await db.from("leads").select("*", { count: "exact", head: true }).in("mail_status", ["queued", "error"]);
    return json({ ok: true, left, cap: DAILY_CAP, queued: q || 0, key: !!BREVO });
  }
  if (b.action === "queue") { // ส่งอีเมลดาวน์โหลดที่ค้าง
    const { data } = await db.from("leads").select("id,email,name,token,consent,item_id").in("mail_status", ["queued", "error"]).order("created_at").limit(left);
    let n = 0;
    for (const l of data || []) {
      const { data: it } = await db.from("items").select("title,file").eq("id", l.item_id).maybeSingle();
      if (!it?.file) { await db.from("leads").update({ mail_status: "skip" }).eq("id", l.id); continue; }
      try { await sendDownload(l, it); await db.from("leads").update({ mail_status: "sent" }).eq("id", l.id); await db.from("mail_log").insert({ kind: "download", email: l.email }); n++; }
      catch (e) { await db.from("mail_log").insert({ kind: "download", email: l.email, ok: false, note: String(e).slice(0, 300) }); break; }
    }
    return json({ ok: true, sent: n });
  }
  if (b.action === "promo_test") {
    const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = await db.auth.getUser(t); const me = data?.user?.email;
    if (!me) return json({ ok: false, error: "no email" }, 400);
    try { await brevo({ to: [{ email: me }], subject: "[ทดสอบ] " + String(b.subject || ""), htmlContent: promoHtml(String(b.body || ""), "00000000-0000-0000-0000-000000000000") }); }
    catch (e) { return json({ ok: false, error: String(e) }, 500); }
    await db.from("mail_log").insert({ kind: "test", email: me });
    return json({ ok: true, to: me });
  }
  if (b.action === "promo_send") { // ส่ง/ส่งต่อ โปรโมชันตามโควตาที่เหลือวันนี้
    const p = (await db.from("promos").select("*").eq("id", Number(b.id)).single()).data;
    if (!p || p.status === "stopped") return json({ ok: false, error: "promo" }, 400);
    const { data: subs } = await db.rpc("subscriber_count");
    const { data: rcpt } = await db.rpc("promo_pending", { p_promo: p.id, p_limit: left });
    let n = 0;
    for (const r of rcpt || []) {
      try { await brevo({ to: [{ email: r.email, name: r.name || undefined }], subject: p.subject, htmlContent: promoHtml(p.body, r.token), headers: { "List-Unsubscribe": `<${FN}?unsub=${r.token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
        await db.from("promo_sends").insert({ promo_id: p.id, email: r.email }); await db.from("mail_log").insert({ kind: "promo", email: r.email }); n++; }
      catch (e) { await db.from("mail_log").insert({ kind: "promo", email: r.email, ok: false, note: String(e).slice(0, 300) }); break; }
    }
    const { count: done } = await db.from("promo_sends").select("*", { count: "exact", head: true }).eq("promo_id", p.id);
    const status = (done || 0) >= Number(subs || 0) ? "done" : "sending";
    await db.from("promos").update({ sent: done || 0, total: Number(subs || 0), status }).eq("id", p.id);
    return json({ ok: true, sent: n, done, total: subs, status, left: left - n });
  }
  return json({ ok: false, error: "action" }, 400);
});

// one-click unsubscribe (POST ไปที่ ?unsub=...) จัดการในบล็อก unsub ด้านบนแล้ว
