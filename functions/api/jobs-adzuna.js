// Cloudflare Pages Function: GET /api/jobs-adzuna?q=...&country=fr&where=Lyon
// Reuses the Netlify function unchanged. Cloudflare gives the secret keys in
// context.env; we expose them through the same "Netlify.env.get" call that
// netlify/lib/common.mjs already uses, so no shared code has to change.
import handler from "../../netlify/functions/jobs-adzuna.mjs";

export async function onRequestGet(context) {
  globalThis.Netlify = { env: { get: (k) => context.env[k] } };
  return handler(context.request);
}
