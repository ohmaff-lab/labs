// ManiDigitalTH — จัดการบัญชีย่อย (Edge Function "team") · เฉพาะเจ้าของร้าน (role=owner) · ปิด Verify JWT
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const SITE = "https://manidigitalth.com";
const SENDER = { name: "ManiDigitalTH", email: "hello@manidigitalth.com" };
const PERMS = ["orders", "items", "leads", "aff", "news", "mail", "settings"];
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const BREVO = Deno.env.get("BREVO_API_KEY") || Deno.env.get("manidigitalth") || "";
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const cleanPerms = (p: unknown) => [...new Set((Array.isArray(p) ? p : []).map(String).filter((x) => PERMS.includes(x)))];

async function sendInvite(email: string, name: string, inviter: string, kind = "invite") {
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: SITE + "/admin/?to=account" } });
  if (error || !data?.properties?.action_link) throw new Error("link: " + (error?.message || "none"));
  if (!BREVO) throw new Error("no BREVO key");
  const html = `<div style="font-family:Tahoma,sans-serif;font-size:15px;line-height:1.65;color:#14213d;max-width:560px">
    <p>สวัสดีครับ${name ? " คุณ" + esc(name) : ""}</p><p>${kind === "login" ? "ลิงก์เข้าสู่หลังบ้านร้าน <b>ManiDigitalTH</b> ที่คุณขอไว้" : esc(inviter) + " เชิญคุณเป็นทีมงานในหลังบ้านร้าน <b>ManiDigitalTH</b>"}</p>
    <p><a href="${data.properties.action_link}" style="display:inline-block;background:#14213d;color:#fff;padding:11px 20px;border-radius:999px;text-decoration:none;font-weight:bold">เข้าสู่หลังบ้าน และตั้งรหัสผ่าน</a></p>
    <p style="font-size:13px;color:#555">ลิงก์ใช้ได้ครั้งเดียวและหมดอายุใน 1 ชั่วโมง · ครั้งต่อไปเข้าได้ที่ ${SITE}/admin/ ด้วยอีเมล + รหัสผ่าน หรือขอลิงก์ใหม่ทางอีเมล</p></div>`;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": BREVO, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: SENDER, to: [{ email }], subject: kind === "login" ? "ลิงก์เข้าสู่หลังบ้าน ManiDigitalTH" : "คำเชิญเข้าหลังบ้าน ManiDigitalTH", htmlContent: html }) });
  if (!r.ok) throw new Error("Brevo " + r.status);
  await db.from("mail_log").insert({ kind, email });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  // ลิงก์เข้าสู่ระบบสำหรับผู้ดูแล (ส่งผ่าน Brevo ไม่ติดเพดานอีเมลของ Supabase) — ไม่ต้องล็อกอิน
  const raw = await req.text();
  let b: Record<string, any> = {};
  try { b = JSON.parse(raw || "{}"); } catch { return json({ ok: false }, 400); }
  if (b.action === "login_link") {
    const email = String(b.email || "").trim().toLowerCase();
    const { data: a } = await db.from("admins").select("user_id,name").eq("email", email).maybeSingle();
    if (a) {
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await db.from("mail_log").select("id", { count: "exact", head: true }).eq("kind", "login").eq("email", email).gte("at", since);
      if ((count || 0) > 0) return json({ ok: false, error: "wait" }, 429);
      try { await sendInvite(email, a.name || "", "", "login"); } catch (e) { return json({ ok: false, error: "send", message: String(e).slice(0, 80) }, 500); }
    }
    return json({ ok: true }); // ตอบเหมือนกันเสมอ ไม่บอกว่าอีเมลนี้เป็นผู้ดูแลหรือไม่
  }
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(t);
  const me = u?.user;
  if (!me) return json({ ok: false, error: "auth" }, 401);
  const { data: mine } = await db.from("admins").select("role").eq("user_id", me.id).maybeSingle();
  if (mine?.role !== "owner") return json({ ok: false, error: "forbidden" }, 403);

  if (b.action === "list") {
    const { data } = await db.from("admins").select("user_id,role,perms,email,name,created_at").order("created_at");
    const out = [];
    for (const a of data || []) {
      const x = await db.auth.admin.getUserById(a.user_id);
      out.push({ ...a, email: a.email || x.data?.user?.email, last_sign_in: x.data?.user?.last_sign_in_at || null, me: a.user_id === me.id });
    }
    return json({ ok: true, team: out, perms: PERMS });
  }
  if (b.action === "invite") {
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, error: "email" }, 400);
    const name = String(b.name || "").trim().slice(0, 60);
    let uid: string | undefined;
    const c = await db.auth.admin.createUser({ email, email_confirm: true });
    if (c.data?.user) uid = c.data.user.id;
    else {
      // มีบัญชีอยู่แล้ว → หา id
      const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
      uid = list?.users?.find((x) => (x.email || "").toLowerCase() === email)?.id;
    }
    if (!uid) return json({ ok: false, error: "create", message: c.error?.message }, 500);
    const { error } = await db.from("admins").upsert({ user_id: uid, role: "staff", perms: cleanPerms(b.perms), email, name: name || null }, { onConflict: "user_id" });
    if (error) return json({ ok: false, error: "db", message: error.message }, 500);
    try { await sendInvite(email, name, me.email || "เจ้าของร้าน"); } catch (e) { return json({ ok: true, warn: "ส่งอีเมลเชิญไม่สำเร็จ: " + String(e).slice(0, 80) }); }
    return json({ ok: true });
  }
  if (b.action === "update") {
    if (b.user_id === me.id) return json({ ok: false, error: "self" }, 400);
    const { error } = await db.from("admins").update({ perms: cleanPerms(b.perms), name: String(b.name || "").slice(0, 60) || null }).eq("user_id", String(b.user_id)).eq("role", "staff");
    return json({ ok: !error });
  }
  if (b.action === "resend") {
    const { data: a } = await db.from("admins").select("email,name").eq("user_id", String(b.user_id)).maybeSingle();
    if (!a?.email) return json({ ok: false }, 404);
    try { await sendInvite(a.email, a.name || "", me.email || "เจ้าของร้าน"); return json({ ok: true }); } catch (e) { return json({ ok: false, message: String(e) }, 500); }
  }
  if (b.action === "remove") {
    if (b.user_id === me.id) return json({ ok: false, error: "self" }, 400);
    await db.from("admins").delete().eq("user_id", String(b.user_id)).eq("role", "staff");
    await db.auth.admin.deleteUser(String(b.user_id)).catch(() => {});
    return json({ ok: true });
  }
  return json({ ok: false, error: "action" }, 400);
});
