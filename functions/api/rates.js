// Cloudflare Pages Function: GET /api/rates  → { ok, date, rates: { USD: 1.05, GBP: 0.83, ... } } (1 EUR = x)
// Source: European Central Bank daily reference rates (free, no key). Cached 6 hours.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

function reply(body, status, origin) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=21600" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers: h });
}

export async function onRequestGet({ request }) {
  const origin = request.headers.get("Origin");
  try {
    const res = await fetch(ECB, { cf: { cacheTtl: 21600, cacheEverything: true } });
    if (!res.ok) throw new Error("ECB " + res.status);
    const xml = await res.text();
    const rates = {};
    for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[m[1]] = Number(m[2]);
    const d = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml);
    if (!Object.keys(rates).length) throw new Error("no rates");
    // Not in the ECB list but fixed to the US dollar: UAE dirham (3.6725 per USD), Saudi riyal (3.75 per USD).
    if (rates.USD) { rates.AED = +(rates.USD * 3.6725).toFixed(4); rates.SAR = +(rates.USD * 3.75).toFixed(4); }
    return reply({ ok: true, date: d ? d[1] : null, source: "European Central Bank", rates }, 200, origin);
  } catch (e) {
    return reply({ ok: false, error: "Rates not available" }, 502, origin);
  }
}
