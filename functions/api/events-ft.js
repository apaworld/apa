// Cloudflare Pages Function: GET /api/events-ft?cp=69002&rayon=20&type=14&days=60&page=0
// France Travail "Mes Événements Emploi" v1.1: job fairs, job datings, information sessions (France only).
// Keys: Cloudflare secrets FT_CLIENT_ID, FT_CLIENT_SECRET (one pair per francetravail.io application).
// Docs (17/12/2026): POST https://api.francetravail.io/partenaire/evenements/v1/mee/evenements
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);
const TOKEN_URL = "https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire";
const SEARCH_URL = "https://api.francetravail.io/partenaire/evenements/v1/mee/evenements";
// The scope name is not shown in the public docs: try the usual names, keep the first that works.
const SCOPES = ["api_evenementsv1 evenements", "api_evenementsv1", "api_mesevenementsemploiv1 mesevenementsemploi", "api_mesevenementsemploiv1"];
let cached = null;   // { token, until, scope } — reused while valid (per worker instance)

function reply(body, status, origin) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (origin && ALLOWED.has(origin)) { h["Access-Control-Allow-Origin"] = origin; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers: h });
}
async function getToken(env) {
  if (cached && cached.until > Date.now() + 30000) return cached;
  const tried = [];
  for (const scope of (cached && cached.scope ? [cached.scope] : SCOPES)) {
    const r = await fetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.FT_CLIENT_ID, client_secret: env.FT_CLIENT_SECRET, scope }) });
    if (r.ok) { const j = await r.json(); if (j.access_token) { cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 1200) * 1000, scope }; return cached; } }
    tried.push(scope + " → " + r.status);
  }
  throw new Error("token: " + tried.join("; "));
}
const clip = (s, n) => { s = String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin");
  if (!env.FT_CLIENT_ID || !env.FT_CLIENT_SECRET) return reply({ ok: false, error: "Missing FT_CLIENT_ID / FT_CLIENT_SECRET" }, 503, origin);
  const url = new URL(request.url), p = url.searchParams;
  const body = {};
  const today = new Date(), days = Math.min(365, Math.max(1, parseInt(p.get("days") || "90", 10) || 90));
  body.dateDebut = today.toISOString().slice(0, 10);
  body.dateFin = new Date(today.getTime() + days * 864e5).toISOString().slice(0, 10);
  const lat = parseFloat(p.get("lat")), lon = parseFloat(p.get("lon"));
  if (isFinite(lat) && isFinite(lon)) { body.latitude = lat; body.longitude = lon; body.rayon = Math.min(200, Math.max(1, parseInt(p.get("rayon") || "20", 10) || 20)); }
  else if (/^\d[\dAB]\d{3}$/.test(p.get("cp") || "")) body.codePostal = [p.get("cp")];
  else if (/^(\d{2,3}|2A|2B)$/.test(p.get("dep") || "")) body.departements = [p.get("dep")];
  const type = parseInt(p.get("type") || "", 10); if ([13,14,15,16,17,18,31,32].includes(type)) body.typeEvenement = type;
  const mod = p.get("modalite"); if (mod === "ADIST" || mod === "ENPHY") body.modalite = mod;
  const page = Math.min(50, Math.max(0, parseInt(p.get("page") || "0", 10) || 0));
  try {
    const tk = await getToken(env);
    const r = await fetch(`${SEARCH_URL}?page=${page}&size=30`, { method: "POST", headers: { "Authorization": "Bearer " + tk.token, "content-type": "application/json", "accept": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 204) return reply({ ok: true, source: "events-ft", total: 0, items: [] }, 200, origin);
    if (!r.ok) { const t = await r.text(); return reply({ ok: false, source: "events-ft", error: "France Travail " + r.status, detail: clip(t, 300) }, 502, origin); }
    const j = await r.json();
    const items = (j.content || []).map(e => ({
      id: e.id, title: clip(e.titre, 140), date: e.dateEvenement || null, start: e.heureDebut || null, end: e.heureFin || null, tz: e.timezone || null,
      city: e.ville || "", cp: e.codePostal || "", type: e.type || "", modes: e.modalites || [], goals: e.objectifs || [], publics: e.publics || [],
      organizer: clip(e.libelleOrganisateurPrincipal || e.libelleEtablissement, 80), summary: clip(e.description, 300),
      places: (e.nombrePlaceTotalPresentiel || 0) + (e.nombrePlaceTotalDistance || 0), taken: (e.nombreInscritPresentiel || 0) + (e.nombreInscritDistance || 0),
      url: /^https:\/\//.test(e.urlDetailEvenement || "") ? e.urlDetailEvenement : `https://mesevenementsemploi.francetravail.fr/mes-evenements-emploi/evenement/${encodeURIComponent(e.id)}`
    }));
    return reply({ ok: true, source: "events-ft", total: j.totalElements || items.length, items }, 200, origin);
  } catch (e) {
    return reply({ ok: false, source: "events-ft", error: String(e.message || e).slice(0, 300) }, 502, origin);
  }
}
