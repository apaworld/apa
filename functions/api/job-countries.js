// Cloudflare Pages Function: GET /api/job-countries → which countries have a job source.
// { ok, adzuna: [...19 codes], jooble: [codes that have a key] } — lets the page grey out countries without a source.
// Only country codes are returned, never keys.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const ADZUNA = ["fr","gb","de","es","it","be","ch","nl","at","pl","us","ca","au","nz","in","sg","za","br","mx"];

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin");
  const jooble = [];
  if (env.JOOBLE_API_KEY) jooble.push("us");
  for (const k of Object.keys(env || {})) { const m = /^JOOBLE_KEY_([A-Z]{2})$/.exec(k); if (m && env[k]) { const c = m[1].toLowerCase(); if (!jooble.includes(c)) jooble.push(c); } }
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify({ ok: true, adzuna: ADZUNA, jooble: jooble.sort() }), { status: 200, headers: h });
}
