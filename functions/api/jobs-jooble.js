// Cloudflare Pages Function: GET /api/jobs-jooble?q=plombier&where=Lyon&country=fr&page=1
// Jooble job search (60+ countries). Key in Cloudflare secret JOOBLE_API_KEY.
// Docs: https://jooble.org/api/about  — request: POST https://<country site>/api/<key> with JSON body.
// Jooble gives ONE KEY PER COUNTRY, each from that country's site (e.g. de.jooble.org for Germany).
// To enable a country: get its key on <cc>.jooble.org/api/about and add Cloudflare secret JOOBLE_KEY_<CC>.
// USA uses jooble.org with the older secret name JOOBLE_API_KEY; UK uses uk.jooble.org, Japan ja.jooble.org.
function siteFor(cc) {
  if (cc === "us") return { host: "jooble.org", secret: "JOOBLE_API_KEY" };
  if (!/^[a-z]{2}$/.test(cc)) return null;
  const HOST = { gb: "uk", jp: "ja" };   // sites whose name is not the country code (checked 17/12/2026)
  return { host: (HOST[cc] || cc) + ".jooble.org", secret: "JOOBLE_KEY_" + cc.toUpperCase() };
}
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const clip = (s, n) => { s = String(s || "").replace(/<[^>]*>/g, " ").replace(/\\[nrt]/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

function reply(body, status, origin) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers: h });
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin");
  const url = new URL(request.url);
  const country = (url.searchParams.get("country") || "fr").toLowerCase();
  const site = siteFor(country);
  // No Jooble key for this country yet: answer "no offers" so the page simply shows Adzuna.
  if (!site || !env[site.secret]) return reply({ ok: true, source: "jobs-jooble", note: "Total matching offers: 0", items: [], skipped: `no Jooble key for ${country}` }, 200, origin);
  const key = env[site.secret];
  const q = clip(url.searchParams.get("q"), 100);
  const where = clip(url.searchParams.get("where"), 80);
  const page = Math.min(20, Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const radius = parseInt(url.searchParams.get("distance") || "", 10);
  if (!q) return reply({ ok: false, source: "jobs-jooble", error: "Missing q" }, 400, origin);

  const body = { keywords: q, page: String(page), ResultOnPage: "20" };
  if (where) body.location = where;
  // No radius sent: live test 16/12/2026 — with ANY radius (even Jooble's documented "26") Lyon gave 0 offers;
  // without radius, Jooble searches the city area itself and returns offers.
  void radius;

  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch(`https://${site.host}/api/` + encodeURIComponent(key), {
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
