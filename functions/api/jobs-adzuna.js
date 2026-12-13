// Cloudflare Pages Function: GET /api/jobs-adzuna?q=...&country=fr&where=Lyon
// Reuses the Netlify function unchanged. Cloudflare gives the secret keys in
// context.env; we expose them through the same "Netlify.env.get" call that
// netlify/lib/common.mjs already uses, so no shared code has to change.
import handler from "../../netlify/functions/jobs-adzuna.mjs";

// Only APA's own sites may call this search from a browser.
const ALLOWED = new Set(["https://apaworld.org", "https://www.apaworld.org", "https://demo.apaworld.org"]);

export async function onRequestGet(context) {
  globalThis.Netlify = { env: { get: (k) => context.env[k] } };
  const res = await handler(context.request);
  const origin = context.request.headers.get("Origin");
  if (origin && ALLOWED.has(origin)) {
    const out = new Response(res.body, res);
    out.headers.set("Access-Control-Allow-Origin", origin);
    out.headers.set("Vary", "Origin");
    return out;
  }
  return res;
}
