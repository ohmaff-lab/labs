// ManiDigitalTH — เสียงพากย์ไทยด้วย Microsoft Azure Speech (Edge Function "tts") · เฉพาะผู้ดูแล · ปิด Verify JWT
// Secrets: GEMINI_API_KEY (+GEMINI_TTS_MODEL ไม่บังคับ) และ/หรือ AZURE_SPEECH_KEY, AZURE_SPEECH_REGION
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const AZ_KEY = Deno.env.get("AZURE_SPEECH_KEY") || "";
const AZ_REGION = (Deno.env.get("AZURE_SPEECH_REGION") || "southeastasia").trim().toLowerCase();
const VOICES = ["th-TH-PremwadeeNeural", "th-TH-NiwatNeural", "th-TH-AcharaNeural"];
const GM_KEY = Deno.env.get("GEMINI_API_KEY") || "";
// คีย์ที่ 2 (โปรเจกต์ Google อื่น = โควตาแยก) ใช้เมื่อคีย์แรกติดโควตา 429 · โมเดลและเสียงเหมือนเดิม
const GM_KEYS = [GM_KEY, Deno.env.get("GEMINI_API_KEY_2") || ""].filter(Boolean);
const GM_MODEL = (Deno.env.get("GEMINI_TTS_MODEL") || "gemini-3.8-flash-tts").trim();
const GM_VOICES = ["Zephyr","Puck","Charon","Kore","Fenrir","Leda","Orus","Aoede","Callirrhoe","Autonoe","Enceladus","Iapetus","Umbriel","Algieba","Despina","Erinome","Algenib","Rasalgethi","Laomedeia","Achernar","Alnilam","Schedar","Gacrux","Pulcherrima","Achird","Zubenelgenubi","Vindemiatrix","Sadachbia","Sadaltager","Sulafat"];
function b64ToBytes(b: string) { const bin = atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function wavWrap(pcm: Uint8Array, rate = 24000) { const h = new ArrayBuffer(44), v = new DataView(h); const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h), 0); out.set(pcm, 44); return out; }
async function gemini(text: string, voice: string, style: string) {
  const models = [GM_MODEL, "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"].filter((m, i, a) => a.indexOf(m) === i);
  let last = "";
  for (const m of models) {
    const legacy = m.startsWith("gemini-2.5");
    const part: Record<string, unknown> = legacy ? { text: style ? `${style}: ${text}` : text } : { text, ...(style ? { speech_metadata: { style } } : {}) };
    const body = { contents: [{ role: "user", parts: [part] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: legacy ? { prebuiltVoiceConfig: { voiceName: voice } } : { voice } } } };
    let quota = false;
    for (let ki = 0; ki < GM_KEYS.length; ki++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", headers: { "x-goog-api-key": GM_KEYS[ki], "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) {
        const t = await r.text(); const q = (t.match(/"quotaId":\s*"([^"]+)"/) || [])[1] || "";
        last = `${m} key${ki + 1} ${r.status}${q ? " " + q : ""}: ${t.slice(0, 160)}`;
        if (r.status === 429) { quota = true; continue; } // ลองคีย์ถัดไป
        break;
      }
      const j = await r.json(); const d = j?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
      if (!d?.data) { last = `${m}: no audio`; break; }
      const bytes = b64ToBytes(d.data); const mt = String(d.mimeType || "");
      const isWav = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
      const rate = Number((mt.match(/rate=(\d+)/) || [])[1] || 24000);
      return { audio: isWav ? bytes : wavWrap(bytes, rate), model: m, key: ki + 1 };
    }
    if (quota) break; // ทุกคีย์ติดโควตา: ไม่สลับไปโมเดลอื่น (เสียงจะต่างจากเดิม)
    if (/ (400|404)|no audio/.test(last)) continue;
    break;
  }
  throw new Error(last || "gemini failed");
}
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
  if (b.action === "ping") return json({ ok: true, azure: !!AZ_KEY, gemini: !!GM_KEY, gemini_keys: GM_KEYS.length, region: AZ_REGION, model: GM_MODEL, voices: VOICES, gemini_voices: GM_VOICES });
  if (b.provider === "gemini") {
    if (!GM_KEY) return json({ ok: false, error: "no_key", message: "ยังไม่ได้ใส่ GEMINI_API_KEY ใน Supabase Secrets" }, 500);
    const text = String(b.text || "").trim().slice(0, 800); if (!text) return json({ ok: false, error: "text" }, 400);
    const voice = GM_VOICES.includes(b.voice) ? b.voice : "Kore";
    const style = String(b.style || "").slice(0, 200);
    try { const g = await gemini(text, voice, style); return new Response(g.audio, { headers: { ...cors, "content-type": "audio/wav", "x-tts-model": g.model, "x-tts-key": String(g.key), "cache-control": "no-store" } }); }
    catch (e) { const msg = String(e); return json({ ok: false, error: /429/.test(msg) ? "quota" : "gemini", message: msg.slice(0, 400) }, /429/.test(msg) ? 429 : 502); }
  }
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
