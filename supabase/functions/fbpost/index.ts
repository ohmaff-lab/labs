// ManiDigitalTH — โพสต์ Facebook Reels ลงเพจ Mani Digital TH (Edge Function "fbpost") · เฉพาะผู้ดูแลที่มีสิทธิ์ news
// ใช้กับแท็บ "📣 โพสต์ Facebook" ในหลังบ้าน · ตาราง fb_posts + bucket fbclips (supabase/fbpost.sql)
// Secrets (ใส่เองใน Dashboard › Edge Functions › Secrets — ห้ามใส่ในโค้ด/GitHub):
//   FB_PAGE_TOKEN  = Page token ของเพจ Mani Digital TH  (หรือ)
//   FB_USER_TOKEN  = User token แบบ long-lived ของแอป easy-Post-1 ที่ติ๊กเพจนี้ไว้ (ฟังก์ชันขอ Page token ให้เอง)
// เพจถูกล็อกไว้ในโค้ด: โพสต์เพจอื่นไม่ได้
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const PAGE_ID = "1448996904968154"; // Mani Digital TH สื่อการสอนดิจิทัล
const GRAPH = "https://graph.facebook.com/v21.0";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const PAGE_TOKEN = (Deno.env.get("FB_PAGE_TOKEN") || "").trim();
const USER_TOKEN = (Deno.env.get("FB_USER_TOKEN") || "").trim();
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });

// คำ/รูปแบบที่ห้ามหรือต้องเตือน (กติกาของร้าน)
const BANNED = ["ข้อสอบจริง", "ข้อสอบเก่า"];
function checkCaption(c: string) {
  const errors: string[] = [], warns: string[] = [];
  for (const w of BANNED) if (c.includes(w)) errors.push(`ห้ามใช้คำ "${w}"`);
  if (/฿\s*\d/.test(c.replace(/ราคา\s*฿/g, ""))) warns.push('ราคาควรเขียนว่า "ราคา ฿…"');
  if (/https?:\/\/[^\s]*(qr|promptpay)/i.test(c)) errors.push("ห้ามใส่ลิงก์ QR/พร้อมเพย์ในโพสต์");
  return { errors, warns };
}

let pageTokenCache = "";
async function pageToken(): Promise<string> {
  if (PAGE_TOKEN) return PAGE_TOKEN;
  if (pageTokenCache) return pageTokenCache;
  if (!USER_TOKEN) throw new Error("ยังไม่ได้ตั้ง Secret FB_PAGE_TOKEN หรือ FB_USER_TOKEN");
  const r = await fetch(`${GRAPH}/${PAGE_ID}?fields=access_token,name&access_token=${encodeURIComponent(USER_TOKEN)}`).then((x) => x.json());
  if (!r.access_token) throw new Error("ขอ Page token ไม่ได้: " + (r.error?.message || "token นี้ไม่มีสิทธิ์เพจ Mani Digital TH"));
  pageTokenCache = r.access_token;
  return pageTokenCache;
}
async function fb(path: string, params: Record<string, string>, method = "POST") {
  const tok = await pageToken();
  const body = new URLSearchParams({ ...params, access_token: tok });
  const r = method === "GET" ? await fetch(`${GRAPH}/${path}?${body}`) : await fetch(`${GRAPH}/${path}`, { method, body });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
  return j;
}

// Reels: start → อัปโหลดด้วย file_url (Facebook ดึงไฟล์เอง) → finish (PUBLISHED หรือ SCHEDULED)
async function publishReel(row: any, when: number | null) {
  if (!row.video_path) throw new Error("ยังไม่มีไฟล์คลิป");
  const { data: s, error } = await db.storage.from("fbclips").createSignedUrl(row.video_path, 3600);
  if (error || !s?.signedUrl) throw new Error("สร้างลิงก์ไฟล์คลิปไม่ได้");
  const start = await fb(`${PAGE_ID}/video_reels`, { upload_phase: "start" });
  const vid = String(start.video_id || "");
  if (!vid) throw new Error("เริ่มอัปโหลด Reel ไม่ได้");
  const tok = await pageToken();
  const up = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/v21.0/${vid}`, { method: "POST", headers: { Authorization: `OAuth ${tok}`, file_url: s.signedUrl } });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new Error("อัปโหลดคลิปไม่สำเร็จ: " + (uj.debug_info?.message || uj.error?.message || up.status));
  let caption = String(row.caption || "").trim();
  if (row.link && !caption.includes(row.link)) caption += `\n\n👉 ${row.link}`;
  const fin: Record<string, string> = { upload_phase: "finish", video_id: vid, description: caption };
  if (when) { fin.video_state = "SCHEDULED"; fin.scheduled_publish_time = String(when); } else fin.video_state = "PUBLISHED";
  const f = await fb(`${PAGE_ID}/video_reels`, fin);
  if (f.success === false) throw new Error("ปิดการอัปโหลดไม่สำเร็จ");
  return vid;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: any = {}; try { b = await req.clone().json(); } catch { /* ว่าง */ }
  // ⏱ tick: pg_cron เรียกทุก 5 นาที — โพสต์รายการ "queued" ที่ถึงเวลา ครั้งละ 1 รายการ แล้วบันทึกผล (ไม่ต้องล็อกอิน: ทำได้แค่โพสต์สิ่งที่แอดมินอนุมัติเข้าคิวแล้ว)
  if (b.action === "tick") {
    const now = new Date().toISOString(), ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
    await db.from("fb_posts").update({ status: "error", error: "ค้างสถานะกำลังโพสต์เกิน 20 นาที — ตรวจที่เพจก่อนลองใหม่", updated_at: now }).eq("status", "posting").lt("updated_at", ago(20));
    await db.from("fb_posts").update({ status: "error", error: "เลยเวลาโพสต์เกิน 12 ชม. (ระบบไม่ได้ทำงานช่วงนั้น) — ตั้งเวลาใหม่", updated_at: now }).eq("status", "queued").lt("run_at", ago(720));
    const { data: due } = await db.from("fb_posts").select("*").eq("status", "queued").lte("run_at", now).not("video_path", "is", null).order("run_at").limit(1);
    const row = due?.[0];
    if (!row) return json({ ok: true, posted: 0 });
    const { data: claimed } = await db.from("fb_posts").update({ status: "posting", updated_at: now }).eq("id", row.id).eq("status", "queued").select("id");
    if (!claimed?.length) return json({ ok: true, posted: 0, note: "claimed by another run" });
    const chk = checkCaption(row.caption || "");
    if (chk.errors.length) { await db.from("fb_posts").update({ status: "error", error: chk.errors.join(" · "), updated_at: new Date().toISOString() }).eq("id", row.id); return json({ ok: false, id: row.id, error: chk.errors }); }
    try {
      const vid = await publishReel(row, null);
      await db.from("fb_posts").update({ fb_video_id: vid, fb_url: `https://www.facebook.com/reel/${vid}`, status: "posted", error: null, posted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", row.id);
      return json({ ok: true, posted: 1, id: row.id, vid });
    } catch (e) {
      await db.from("fb_posts").update({ status: "error", error: String((e as Error).message).slice(0, 500), updated_at: new Date().toISOString() }).eq("id", row.id);
      return json({ ok: false, id: row.id, error: String((e as Error).message) });
    }
  }
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(t);
  if (!u?.user) return json({ ok: false, error: "auth" }, 401);
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", u.user.id).maybeSingle();
  if (!a || !(a.role === "owner" || (a.perms || []).includes("news"))) return json({ ok: false, error: "forbidden" }, 403);
  const act = String(b.action || "");
  try {
    if (act === "ping") {
      const p = await fb(PAGE_ID, { fields: "id,name" }, "GET");
      return json({ ok: true, page: p.name, id: p.id, source: PAGE_TOKEN ? "FB_PAGE_TOKEN" : "FB_USER_TOKEN" });
    }
    if (act === "check") return json({ ok: true, ...checkCaption(String(b.caption || "")) });

    const { data: row } = await db.from("fb_posts").select("*").eq("id", b.id).maybeSingle();
    if (!row) return json({ ok: false, error: "ไม่พบรายการ" }, 404);

    if (act === "publish") { // mode: now | schedule
      if (["posted", "scheduled", "posting"].includes(row.status)) return json({ ok: false, error: "รายการนี้ส่งไปแล้ว" }, 400);
      const chk = checkCaption(row.caption || "");
      if (chk.errors.length) return json({ ok: false, error: chk.errors.join(" · ") }, 400);
      let when: number | null = null;
      if (b.mode === "schedule") {
        const ts = Math.floor(new Date(row.run_at).getTime() / 1000), now = Math.floor(Date.now() / 1000);
        if (!row.run_at || isNaN(ts)) return json({ ok: false, error: "ยังไม่ได้ตั้งวันเวลา" }, 400);
        if (ts < now + 15 * 60) return json({ ok: false, error: "ตั้งเวลาต้องล่วงหน้าอย่างน้อย 15 นาที" }, 400);
        if (ts > now + 29 * 86400) return json({ ok: false, error: "ตั้งเวลาล่วงหน้าได้ไม่เกิน 29 วัน" }, 400);
        when = ts;
      }
      try {
        const vid = await publishReel(row, when);
        const upd = { fb_video_id: vid, fb_url: `https://www.facebook.com/reel/${vid}`, status: when ? "scheduled" : "posted", error: null, posted_at: when ? null : new Date().toISOString(), updated_at: new Date().toISOString() };
        await db.from("fb_posts").update(upd).eq("id", row.id);
        return json({ ok: true, ...upd, warns: chk.warns });
      } catch (e) {
        await db.from("fb_posts").update({ status: "error", error: String((e as Error).message).slice(0, 500), updated_at: new Date().toISOString() }).eq("id", row.id);
        throw e;
      }
    }
    if (act === "status") {
      if (!row.fb_video_id) return json({ ok: false, error: "ยังไม่ได้ส่งไป Facebook" }, 400);
      const v = await fb(row.fb_video_id, { fields: "status,permalink_url,published,scheduled_publish_time" }, "GET");
      const st = v.status?.video_status || "";
      const live = v.published === true || st === "ready" && !v.scheduled_publish_time;
      const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (v.permalink_url) upd.fb_url = String(v.permalink_url).startsWith("http") ? v.permalink_url : `https://www.facebook.com${v.permalink_url}`;
      if (live && row.status === "scheduled") { upd.status = "posted"; upd.posted_at = new Date().toISOString(); }
      if (st === "error") { upd.status = "error"; upd.error = JSON.stringify(v.status).slice(0, 500); }
      await db.from("fb_posts").update(upd).eq("id", row.id);
      return json({ ok: true, fb: v, ...upd });
    }
    if (act === "cancel") { // ยกเลิกรายการที่ตั้งเวลาไว้ (ลบวิดีโอที่ยังไม่เผยแพร่ออกจาก Facebook)
      if (row.status !== "scheduled" || !row.fb_video_id) return json({ ok: false, error: "ยกเลิกได้เฉพาะรายการที่ตั้งเวลาไว้" }, 400);
      await fb(row.fb_video_id, {}, "DELETE");
      await db.from("fb_posts").update({ status: "draft", fb_video_id: null, fb_url: null, updated_at: new Date().toISOString() }).eq("id", row.id);
      return json({ ok: true });
    }
    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
