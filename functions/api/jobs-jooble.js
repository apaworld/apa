// Cloudflare Pages Function: GET /api/jobs-jooble?q=plombier&where=Lyon&page=1
// Jooble job search (60+ countries). Key in Cloudflare secret JOOBLE_API_KEY.
// Docs: https://jooble.org/api/about  — request: POST https://jooble.org/api/<key> with JSON body.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const clip = (s, n) => { s = String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

function reply(body, status, origin) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers: h });
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin");
  const key = env.JOOBLE_API_KEY;
  if (!key) return reply({ ok: false, source: "jobs-jooble", error: "Missing environment variable(s): JOOBLE_API_KEY" }, 503, origin);
  const url = new URL(request.url);
  const q = clip(url.searchParams.get("q"), 100);
  const where = clip(url.searchParams.get("where"), 80);
  const page = Math.min(20, Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const radius = parseInt(url.searchParams.get("distance") || "", 10);
  if (!q) return reply({ ok: false, source: "jobs-jooble", error: "Missing q" }, 400, origin);

  const body = { keywords: q, page: String(page), ResultOnPage: "20" };
  if (where) body.location = where;
  // Jooble accepts only these radius values (km): 0, 4, 8, 16, 26, 40, 80. Any other value returns 0 offers.
  // APA's choices map to the nearest LARGER Jooble value, so no nearby offer is missed.
  const JR = { 5: "8", 10: "16", 25: "26", 50: "80", 100: "80" };
  if (JR[radius]) body.radius = JR[radius];

  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch("https://jooble.org/api/" + encodeURIComponent(key), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal
    });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (e) {}
    if (!res.ok || !data) return reply({ ok: false, source: "jobs-jooble", error: `Jooble answered ${res.status}`, detail: clip(text, 300) }, 502, origin);
    const items = (data.jobs || []).map(j => ({
      title: clip(j.title, 140),
      subtitle: clip(j.company, 80),
      location: clip(j.location, 80),
      date: j.updated || null,
      url: /^https:\/\//.test(j.link || "") ? j.link : null,
      extra: {
        salary: clip(j.salary, 60) || null,
        contract: clip(j.type, 40) || null,
        summary: clip(j.snippet, 240),
        source: "Jooble"
      }
    }));
    return reply({ ok: true, source: "jobs-jooble", note: `Total matching offers: ${data.totalCount ?? items.length}`, items }, 200, origin);
  } catch (e) {
    return reply({ ok: false, source: "jobs-jooble", error: e.name === "AbortError" ? "Jooble took too long" : "Jooble request failed" }, 502, origin);
  } finally { clearTimeout(timer); }
}
