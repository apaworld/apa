// Cloudflare Pages Function: GET /api/translate?text=informaticien&from=fr&to=en
// Translates a short job search (keywords) into the language of the chosen country.
// Uses Cloudflare Workers AI (binding named AI, free daily quota). Nothing is stored.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const LANGS = new Set(["en", "fr", "de", "es", "it", "nl", "pl", "pt", "zh", "ar"]);

function reply(body, status, origin) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers: h });
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin");
  const url = new URL(request.url);
  const text = String(url.searchParams.get("text") || "").replace(/\s+/g, " ").trim().slice(0, 100);
  const from = (url.searchParams.get("from") || "").toLowerCase();
  const to = (url.searchParams.get("to") || "").toLowerCase();
  if (!text || !LANGS.has(from) || !LANGS.has(to)) return reply({ ok: false, error: "Need text, from, to" }, 400, origin);
  if (from === to) return reply({ ok: true, text }, 200, origin);
  if (!env.AI) return reply({ ok: false, error: "AI binding missing" }, 503, origin);
  try {
    const r = await env.AI.run("@cf/meta/m2m100-1.2b", { text, source_lang: from, target_lang: to });
    const out = String((r && r.translated_text) || "").replace(/\s+/g, " ").trim().slice(0, 100);
    if (!out) return reply({ ok: false, error: "No translation" }, 502, origin);
    return reply({ ok: true, text: out }, 200, origin);
  } catch (e) {
    return reply({ ok: false, error: "Translation failed" }, 502, origin);
  }
}
