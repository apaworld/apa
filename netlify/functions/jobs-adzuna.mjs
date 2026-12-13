// GET /.netlify/functions/jobs-adzuna?q=chauffeur&scope=lyon|france&page=1
// Adzuna job search. Lyon: offers within ~20 km of Lyon. France: the whole country.
// Docs: https://developer.adzuna.com/
import { getScope, result, fail, missingKeys, fetchWithTimeout, env, clip, readBody } from "../lib/common.mjs";

const SOURCE = "jobs-adzuna";

// Adzuna returns salary as annual for permanent roles, but hourly for many temp/interim roles.
// Detect which and label in French. Below ~300 means an hourly rate, not a yearly wage.
const frNum = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
function formatSalary(j, cur = "€") {
  const min = j.salary_min, max = j.salary_max || j.salary_min;
  if (!min) return null;
  const est = j.salary_is_predicted === "1" ? " (estimé)" : "";
  if (min < 300) {
    const lo = min.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
    const hi = max.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
    return `${lo === hi ? lo : lo + "–" + hi} ${cur}/h${est}`;
  }
  return `${frNum(min) === frNum(max) ? frNum(min) : frNum(min) + "–" + frNum(max)} ${cur}/an${est}`;
}
// Translate Adzuna's English contract fields to plain French labels.
function frContract(j) {
  const map = { permanent: "CDI", contract: "CDD / Intérim", full_time: "Temps plein", part_time: "Temps partiel" };
  const parts = [j.contract_type, j.contract_time].filter(Boolean).map(v => map[v] || null).filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export default async (req) => {
  const started = Date.now();
  const url = new URL(req.url);
  const scope = getScope(url);
  const id = env("ADZUNA_APP_ID"), key = env("ADZUNA_APP_KEY");
  if (!id || !key) return missingKeys(SOURCE, ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"]);

  const q = url.searchParams.get("q") || "";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10));

  // Country: Adzuna has one endpoint per country. Default France. Whitelist to keep the URL safe.
  const COUNTRIES = new Set(["fr","gb","de","es","it","be","ch","nl","at","ie","pl","ca","us","au","nz","in","sg","za","br","mx"]);
  let country = (url.searchParams.get("country") || "fr").toLowerCase();
  if (!COUNTRIES.has(country)) country = "fr";
  const CUR = { fr:"€",de:"€",es:"€",it:"€",be:"€",nl:"€",at:"€",ie:"€",gb:"£",us:"$",ca:"$",au:"$",nz:"$",sg:"$",ch:"CHF",pl:"zł",in:"₹",za:"R",br:"R$",mx:"$" };
  const cur = CUR[country] || "€";

  const where = (url.searchParams.get("where") || "").trim();
  const distance = String(Math.min(100, Math.max(1, parseInt(url.searchParams.get("distance") || "25", 10))));

  const p = new URLSearchParams({
    app_id: id, app_key: key, results_per_page: "20", what: q, "content-type": "application/json", sort_by: "date"
  });
  if (where) { p.set("where", where); p.set("distance", distance); }
  else if (!url.searchParams.has("country") && scope.key === "lyon") { p.set("where", "Lyon"); p.set("distance", "20"); } // legacy default

  const placeApplied = where ? `${where} + ${distance} km` : country.toUpperCase();

  try {
    const res = await fetchWithTimeout(`https://api.adzuna.com/v1/api/jobs/${country}/search/${page}?${p}`);
    const { data, text } = await readBody(res);
    if (!res.ok || !data) return fail(SOURCE, `Adzuna answered ${res.status}`, clip(text, 400), res.status === 401 ? 401 : 502);
    const items = (data.results || []).map(j => ({
      title: j.title ? clip(j.title, 140) : "",
      subtitle: j.company?.display_name || "",
      location: j.location?.display_name || "",
      date: j.created || null,
      url: j.redirect_url || null,
      extra: {
        salary: formatSalary(j, cur),
        contract: frContract(j),
        category: (j.category?.label && j.category.label !== "Unknown") ? j.category.label : null,
        summary: clip(j.description, 240)
      }
    }));
    return result({
      source: SOURCE, scopeRequested: where || country, scopeApplied: placeApplied,
      note: `Total matching offers: ${data.count ?? "unknown"}`,
      items, raw: data, started, wantRaw: url.searchParams.has("raw")
    });
  } catch (e) {
    return fail(SOURCE, e.name === "AbortError" ? "Adzuna took too long" : e.message);
  }
};
