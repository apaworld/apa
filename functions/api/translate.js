// Cloudflare Pages Function: GET /api/translate?text=informaticien&from=fr&to=en&country=us
// Translates a short job search (keywords) into the language of the chosen country.
// Uses Cloudflare Workers AI (binding named AI, free daily quota). Nothing is stored.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const NAMES = { en: "English", fr: "French", de: "German", es: "Spanish", it: "Italian", nl: "Dutch", pl: "Polish", pt: "Portuguese", zh: "Chinese", ar: "Arabic", ja: "Japanese", ko: "Korean" };
const LANGS = new Set(Object.keys(NAMES));
// First line only, no quotes or trailing dot, short.
const clean = (x) => String(x || "").split("\n")[0].replace(/["«»“”]/g, "").replace(/\.$/, "").replace(/\s+/g, " ").trim().slice(0, 60);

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
  const country = String(url.searchParams.get("country") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  let where = ""; try { where = country ? new Intl.DisplayNames(["en"], { type: "region" }).of(country) : ""; } catch (e) {}
  if (!env.AI) return reply({ ok: false, error: "AI binding missing" }, 503, origin);
  // 1) A chat model that knows job titles ("informaticien" → "IT technician", not "computerized").
  try {
    const r = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: `A job seeker typed job search keywords, in any language (often ${NAMES[from]}). Give the job title that employers${where ? " in " + where : ""} actually use in job ads, in ${NAMES[to]}. Every title MUST be in ${NAMES[to]}; keep the typed words only if they are already a ${NAMES[to]} job title. Give the 3 most likely job titles (each at most 4 words), most likely first, separated by " | ", with no quotes, no numbering and no explanation.` },
        { role: "user", content: text }
      ],
      max_tokens: 40, temperature: 0
    });
    const seen = new Set(), alts = [];
    for (const part of String((r && r.response) || "").split("\n")[0].split("|")) {
      const t = clean(part).replace(/^\d+[.)]\s*/, ""); const k = t.toLowerCase();
      if (!t || t.split(" ").length > 5 || seen.has(k)) continue;
      if (from !== to && k === text.toLowerCase()) continue;   // the typed word in another language (e.g. "Informaticien" for the USA) is not a title there
      seen.add(k); alts.push(t);
    }
    if (alts.length) return reply({ ok: true, text: alts[0], alts: alts.slice(0, 3) }, 200, origin);
  } catch (e) { /* fall back below */ }
  // 2) Fallback: plain translation model.
  try {
    if (from === to) return reply({ ok: true, text }, 200, origin);
    const r = await env.AI.run("@cf/meta/m2m100-1.2b", { text, source_lang: from, target_lang: to });
    const out = clean(r && r.translated_text);
    if (out) return reply({ ok: true, text: out }, 200, origin);
  } catch (e) { /* below */ }
  return reply({ ok: false, error: "Translation failed" }, 502, origin);
}
