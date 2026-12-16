// GET /.netlify/functions/jobs-adzuna?q=chauffeur&scope=lyon|france&page=1
// Adzuna job search. Lyon: offers within ~20 km of Lyon. France: the whole country.
// Docs: https://developer.adzuna.com/
import { getScope, result, fail, missingKeys, fetchWithTimeout, env, clip, readBody } from "../lib/common.mjs";

const SOURCE = "jobs-adzuna";

// Adzuna sends salary numbers WITHOUT a period (hour / month / year). We infer it from realistic ranges
// per currency: below HOUR_MAX = hourly, below MONTH_MAX = monthly, else yearly.
// Example bug fixed (16/12/2026): an offer at "1970 EUR MONTHLY" was shown as "1 970 €/an".
const RANGES = { // [HOUR_MAX, MONTH_MAX] in local currency
  EUR:[300,10000], GBP:[300,10000], USD:[300,10000], CAD:[300,10000], AUD:[300,12000], NZD:[300,12000],
  SGD:[300,15000], CHF:[300,15000], PLN:[400,30000], ZAR:[1500,120000], BRL:[500,40000], MXN:[1500,120000], INR:[5000,400000]
};
const CODE = { fr:"EUR",de:"EUR",es:"EUR",it:"EUR",be:"EUR",nl:"EUR",at:"EUR",ie:"EUR",gb:"GBP",us:"USD",ca:"CAD",au:"AUD",nz:"NZD",sg:"SGD",ch:"CHF",pl:"PLN",in:"INR",za:"ZAR",br:"BRL",mx:"MXN" };
const frNum = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export function salaryPeriod(amount, code) {
  const [h, m] = RANGES[code] || RANGES.EUR;
  return amount < h ? "hour" : amount < m ? "month" : "year";
}
export function formatSalary(j, cur = "€", code = "EUR") {
  const min = j.salary_min, max = j.salary_max || j.salary_min;
  if (!min) return null;
  const est = j.salary_is_predicted === "1" ? " (estimé)" : "";
  const period = salaryPeriod(min, code);
  if (period === "hour") {
    const lo = min.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
    const hi = max.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
    return `${lo === hi ? lo : lo + "–" + hi} ${cur}/h${est}`;
  }
  const label = period === "month" ? "mois" : "an";
  return `${frNum(min) === frNum(max) ? frNum(min) : frNum(min) + "–" + frNum(max)} ${cur}/${label}${est}`;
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
  // Filters (whitelisted values only)
  const contract = url.searchParams.get("contract");          // permanent | contract
  if (contract === "permanent") p.set("permanent", "1"); else if (contract === "contract") p.set("contract", "1");
  const hours = url.searchParams.get("hours");                // full_time | part_time
  if (hours === "full_time") p.set("full_time", "1"); else if (hours === "part_time") p.set("part_time", "1");
  const days = parseInt(url.searchParams.get("max_days_old") || "", 10);
  if (days >= 1 && days <= 365) p.set("max_days_old", String(days));
  const sort = url.searchParams.get("sort");                  // date | salary | relevance
  if (["date", "salary", "relevance"].includes(sort)) p.set("sort_by", sort);
  const per = parseInt(url.searchParams.get("per_page") || "", 10);
  if (per >= 1 && per <= 50) p.set("results_per_page", String(per));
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
        salary: formatSalary(j, cur, CODE[country]),
        salary_min: j.salary_min || null,
        salary_max: j.salary_max || j.salary_min || null,
        salary_currency: CODE[country] || null,
        salary_period: j.salary_min ? salaryPeriod(j.salary_min, CODE[country]) : null,
        salary_estimated: j.salary_is_predicted === "1",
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
