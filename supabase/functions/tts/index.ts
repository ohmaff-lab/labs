// ManiDigitalTH — เสียงพากย์ไทยด้วย Microsoft Azure Speech (Edge Function "tts") · เฉพาะผู้ดูแล · ปิด Verify JWT
// Secrets: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION (เช่น southeastasia)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const AZ_KEY = Deno.env.get("AZURE_SPEECH_KEY") || "";
const AZ_REGION = (Deno.env.get("AZURE_SPEECH_REGION") || "southeastasia").trim().toLowerCase();
const VOICES = ["th-TH-PremwadeeNeural", "th-TH-NiwatNeural", "th-TH-AcharaNeural"];
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(t);
  if (!u?.user) return json({ ok: false, error: "auth" }, 401);
  const { data: a } = await db.from("admins").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!a) return json({ ok: false, error: "forbidden" }, 403);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return json({ ok: false }, 400); }
  if (b.action === "ping") return json({ ok: true, ready: !!AZ_KEY, region: AZ_REGION, voices: VOICES });
  if (!AZ_KEY) return json({ ok: false, error: "no_key", message: "ยังไม่ได้ใส่ AZURE_SPEECH_KEY ใน Supabase Secrets" }, 500);
  const text = String(b.text || "").trim().slice(0, 800);
  if (!text) return json({ ok: false, error: "text" }, 400);
  const voice = VOICES.includes(b.voice) ? b.voice : VOICES[0];
  const rate = /^[+-]?\d{1,2}%$/.test(String(b.rate || "")) ? String(b.rate) : "+0%";
  const ssml = `<speak version="1.0" xml:lang="th-TH"><voice name="${voice}"><prosody rate="${rate}">${esc(text)}</prosody></voice></speak>`;
  const r = await fetch(`https://${AZ_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": AZ_KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3", "User-Agent": "manidigitalth" },
    body: ssml,
  });
  if (!r.ok) return json({ ok: false, error: "azure", status: r.status, message: (await r.text()).slice(0, 200) }, 502);
  return new Response(await r.arrayBuffer(), { headers: { ...cors, "content-type": "audio/mpeg", "cache-control": "no-store" } });
});
