// ManiDigitalTH — ดึงข้อมูลโฆษณา Meta มาเก็บใน Supabase (Edge Function "ads") · ใช้กับแท็บ "📊 โฆษณา" ในหลังบ้าน
// ตาราง ads_config / ad_daily / ad_objects (supabase/ads.sql) · Verify JWT ปิด (ตรวจสิทธิ์เองในโค้ด)
// Secrets (ใส่เองใน Dashboard › Edge Functions › Secrets — ห้ามใส่ในโค้ด/GitHub):
//   META_ADS_TOKEN = token ที่มีสิทธิ์ ads_read ของบัญชีโฆษณา (System user ใน Business portfolio แนะนำ)
//   (ถ้าไม่มี จะลอง META_CAPI_TOKEN แล้ว FB_USER_TOKEN ตามลำดับ)
// ฟังก์ชันนี้ "อ่านอย่างเดียว" — ไม่มีโค้ดแก้งบ/เปิดปิดโฆษณา
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const GRAPH = "https://graph.facebook.com/v21.0";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const TOKENS: [string, string][] = ["META_ADS_TOKEN", "META_CAPI_TOKEN", "FB_USER_TOKEN"]
  .map((k) => [k, (Deno.env.get(k) || "").trim()] as [string, string]).filter(([, v]) => v);
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });

async function g(path: string, params: Record<string, string>, token: string): Promise<any> {
  const u = new URL(path.startsWith("http") ? path : `${GRAPH}/${path}`);
  if (!path.startsWith("http")) { for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); u.searchParams.set("access_token", token); }
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || `HTTP ${r.status}`);
  return j;
}
async function all(path: string, params: Record<string, string>, token: string, max = 20): Promise<any[]> {
  const out: any[] = []; let j = await g(path, params, token);
  for (let i = 0; i < max; i++) { out.push(...(j.data || [])); const nx = j.paging?.next; if (!nx) break; j = await g(nx, {}, token); }
  return out;
}
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
function act(list: any[] | undefined, types: string[]): number {
  if (!list) return 0;
  for (const t of types) { const a = list.find((x) => x.action_type === t); if (a) return num(a.value); } // ใช้ชนิดแรกที่เจอ กันนับซ้ำ
  return 0;
}
const PUR = ["offsite_conversion.fb_pixel_purchase", "purchase", "omni_purchase"];
const ymd = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });

async function sync(force: boolean) {
  const { data: cfg } = await db.from("ads_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.account) return { ok: false, error: "ยังไม่ได้ใส่เลขบัญชีโฆษณาในหลังบ้าน" };
  if (!force && cfg.synced_at && Date.now() - new Date(cfg.synced_at).getTime() < 10 * 60e3) return { ok: true, skipped: true };
  const acc = String(cfg.account).trim().replace(/^(?!act_)/, "act_");
  if (!TOKENS.length) { await db.from("ads_config").update({ sync_error: "ยังไม่มี token (META_ADS_TOKEN)", updated_at: new Date().toISOString() }).eq("id", 1); return { ok: false, error: "no token" }; }
  let token = "", src = "", info: any = null, lastErr = "";
  for (const [k, v] of TOKENS) {
    try { info = await g(acc, { fields: "name,currency,timezone_name,account_status,amount_spent,spend_cap" }, v); token = v; src = k; break; }
    catch (e) { lastErr = `${k}: ${(e as Error).message}`; }
  }
  if (!token) { await db.from("ads_config").update({ sync_error: lastErr.slice(0, 500), synced_at: new Date().toISOString() }).eq("id", 1); return { ok: false, error: lastErr }; }
  try {
    const until = ymd(new Date()), since = ymd(new Date(Date.now() - 7 * 864e5));
    const rows = await all(`${acc}/insights`, {
      level: "ad", time_increment: "1", limit: "500",
      time_range: JSON.stringify({ since, until }),
      fields: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,reach,frequency,inline_link_clicks,actions,action_values",
    }, token);
    const now = new Date().toISOString();
    const up = rows.map((r) => ({
      day: r.date_start, ad_id: r.ad_id, ad_name: r.ad_name, adset_id: r.adset_id, adset_name: r.adset_name,
      campaign_id: r.campaign_id, campaign_name: r.campaign_name,
      spend: num(r.spend), impressions: num(r.impressions), reach: num(r.reach), frequency: r.frequency ? num(r.frequency) : null,
      link_clicks: num(r.inline_link_clicks),
      lpv: act(r.actions, ["landing_page_view", "omni_landing_page_view"]),
      video3s: act(r.actions, ["video_view"]),
      atc: act(r.actions, ["offsite_conversion.fb_pixel_add_to_cart", "add_to_cart", "omni_add_to_cart"]),
      ic: act(r.actions, ["offsite_conversion.fb_pixel_initiate_checkout", "initiate_checkout", "omni_initiated_checkout"]),
      purchases: act(r.actions, PUR), purchase_value: act(r.action_values, PUR), updated_at: now,
    }));
    for (let i = 0; i < up.length; i += 500) { const { error } = await db.from("ad_daily").upsert(up.slice(i, i + 500)); if (error) throw new Error(error.message); }

    const [cs, as, ads] = await Promise.all([
      all(`${acc}/campaigns`, { fields: "id,name,status,effective_status,daily_budget,bid_strategy,start_time,stop_time", limit: "200" }, token, 5),
      all(`${acc}/adsets`, { fields: "id,name,campaign_id,status,effective_status,daily_budget,bid_strategy,start_time,end_time", limit: "300" }, token, 5),
      all(`${acc}/ads`, { fields: "id,name,adset_id,campaign_id,status,effective_status,ad_review_feedback", limit: "500" }, token, 5),
    ]);
    const bud = (v: unknown) => (v == null || v === "" ? null : num(v) / 100); // Meta ส่งงบเป็นหน่วยย่อย (สตางค์)
    const obj = [
      ...cs.map((c) => ({ id: c.id, level: "campaign", name: c.name, parent_id: null, campaign_id: c.id, status: c.status, effective_status: c.effective_status, daily_budget: bud(c.daily_budget), bid_strategy: c.bid_strategy || null, start_time: c.start_time || null, end_time: c.stop_time || null, review: null, updated_at: now })),
      ...as.map((s) => ({ id: s.id, level: "adset", name: s.name, parent_id: s.campaign_id, campaign_id: s.campaign_id, status: s.status, effective_status: s.effective_status, daily_budget: bud(s.daily_budget), bid_strategy: s.bid_strategy || null, start_time: s.start_time || null, end_time: s.end_time || null, review: null, updated_at: now })),
      ...ads.map((a) => ({ id: a.id, level: "ad", name: a.name, parent_id: a.adset_id, campaign_id: a.campaign_id, status: a.status, effective_status: a.effective_status, daily_budget: null, bid_strategy: null, start_time: null, end_time: null, review: a.ad_review_feedback || null, updated_at: now })),
    ];
    for (let i = 0; i < obj.length; i += 500) { const { error } = await db.from("ad_objects").upsert(obj.slice(i, i + 500)); if (error) throw new Error(error.message); }

    const acct = { name: info.name, currency: info.currency, tz: info.timezone_name, status: info.account_status, amount_spent: num(info.amount_spent) / 100, spend_cap: info.spend_cap ? num(info.spend_cap) / 100 : null };
    await db.from("ads_config").update({ acct, token_src: src, synced_at: now, sync_error: null, updated_at: now }).eq("id", 1);
    return { ok: true, rows: up.length, objects: obj.length, since, until, token: src };
  } catch (e) {
    const m = String((e as Error).message).slice(0, 500);
    await db.from("ads_config").update({ sync_error: m, token_src: src, synced_at: new Date().toISOString() }).eq("id", 1);
    return { ok: false, error: m };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  // รอบอัตโนมัติ (pg_cron) — ไม่ต้องล็อกอิน, เว้นอย่างน้อย 10 นาที, อ่านข้อมูลอย่างเดียว
  if (b.action === "sync") return json(await sync(false));

  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(t);
  if (!u?.user) return json({ ok: false, error: "auth" }, 401);
  const { data: a } = await db.from("admins").select("role,perms").eq("user_id", u.user.id).maybeSingle();
  if (!a || !(a.role === "owner" || (a.perms || []).includes("ads"))) return json({ ok: false, error: "forbidden" }, 403);
  if (b.action === "ping") return json({ ok: true, tokens: TOKENS.map(([k]) => k) });
  if (b.action === "sync_now") return json(await sync(true));
  return json({ ok: false, error: "unknown action" }, 400);
});
