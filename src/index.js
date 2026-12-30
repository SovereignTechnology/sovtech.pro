// sovtech-www: picks the language for "/", takes the contact form at /api/ask (src/ask.js), and
// serves the films in parts. wrangler.jsonc routes only those here (assets.run_worker_first); every
// other page, the stylesheet, images and 404s are served straight from public/.
//
//   /?lang=en|es  the language switch on each page: remember the choice in a cookie, then go to
//                 that language's page (&page=security or work: that page instead of the home page)
//   /             cookie lang=es -> /es/, lang=en -> English; no cookie -> /es/ only when
//                 Accept-Language ranks Spanish above English (no header, as crawlers send: English)
//
// Cloudflare does not apply public/_headers to responses a Worker returns, so the same security
// headers are set here. Keep SECURITY_HEADERS in step with the /* block in public/_headers, and
// FORM_PAGES and FILM_PAGES with the blocks there for single pages.
//
// staging.sovtech.pro (wrangler.jsonc env.staging, NOINDEX = "1") sends EVERY path through here, so
// each response gets the security headers plus X-Robots-Tag: noindex, keeping the copy out of search.

import { handleAsk } from "./ask.js";

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

// The pages with the contact form: the only ones that may submit a form, and only to this site.
const FORM_PAGES = new Set(["/security/", "/es/seguridad/"]);

// The two home pages: the only ones with a script (/shell.js) and films (/film/).
const FILM_PAGES = new Set(["/", "/es/"]);

// Redirect targets are fixed, never built from the request.
const HOME = { en: "/", es: "/es/" };
const SWITCH = { security: { en: "/security/", es: "/es/seguridad/" }, work: { en: "/work/", es: "/es/trabajo/" } };
const ONE_YEAR = 60 * 60 * 24 * 365;

export default {
  async fetch(request, env) {
    const response = await route(request, env);
    if (env.NOINDEX !== "1") return response;
    const staged = withHeaders(new Response(response.body, response), new URL(request.url).pathname);
    staged.headers.set("X-Robots-Tag", "noindex");
    return staged;
  },
};

async function route(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/ask") return withHeaders(await handleAsk(request, env));
  if (/^\/film\/[a-z]+\.mp4$/.test(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    return film(request, env);
  }
  if (url.pathname !== "/" || (request.method !== "GET" && request.method !== "HEAD")) {
    return env.ASSETS.fetch(request);
  }

  const chosen = url.searchParams.get("lang");
  const page = url.searchParams.get("page") ?? "";
  if (chosen === "en" || chosen === "es") {
    return redirect(
      (Object.hasOwn(SWITCH, page) ? SWITCH[page] : HOME)[chosen],
      `lang=${chosen}; Path=/; Max-Age=${ONE_YEAR}; Secure; HttpOnly; SameSite=Lax`,
    );
  }

  const lang = cookieLang(request.headers.get("Cookie")) ?? preferredLang(request.headers.get("Accept-Language"));
  if (lang === "es") return redirect(HOME.es);

  const home = await env.ASSETS.fetch(request);
  return withHeaders(new Response(home.body, home), "/");
}

// Safari plays a film only from a server that answers "Range: bytes=…" with 206, and Cloudflare's
// static assets always send the whole file with 200. The films are about 1 MB, so cutting one here is cheap.
async function film(request, env) {
  const whole = await env.ASSETS.fetch(new Request(request.url));
  if (whole.status !== 200) return whole;
  const bytes = await whole.arrayBuffer();
  const headers = new Headers(whole.headers);
  headers.set("Accept-Ranges", "bytes");
  let status = 200;
  let part = bytes;
  const ifRange = request.headers.get("If-Range");
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "");
  if (asked && (asked[1] || asked[2]) && (!ifRange || ifRange === whole.headers.get("ETag"))) {
    const size = bytes.byteLength;
    const from = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
    const to = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
    if (from > to || from >= size) {
      return withHeaders(new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } }));
    }
    status = 206;
    part = bytes.slice(from, to + 1);
    headers.set("Content-Range", `bytes ${from}-${to}/${size}`);
  }
  headers.set("Content-Length", String(part.byteLength));
  return withHeaders(new Response(request.method === "HEAD" ? null : part, { status, headers }));
}

function cookieLang(header) {
  for (const part of (header ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === "lang" && (value === "en" || value === "es")) return value;
  }
  return null;
}

// The highest q-value wins; a tie, or no Spanish at all, stays English.
function preferredLang(header) {
  let en = 0;
  let es = 0;
  for (const item of (header ?? "").split(",")) {
    const [tag, ...params] = item.trim().toLowerCase().split(";");
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const q = qParam === undefined ? 1 : Number(qParam.slice(2));
    if (!(q > 0 && q <= 1)) continue; // q=0 means "not acceptable"; NaN is junk
    const primary = tag.split("-")[0];
    if (primary === "en") en = Math.max(en, q);
    else if (primary === "es") es = Math.max(es, q);
  }
  return es > en ? "es" : "en";
}

function redirect(location, cookie) {
  const headers = new Headers({ Location: location, "Cache-Control": "private, no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return withHeaders(new Response(null, { status: 302, headers }));
}

function withHeaders(response, pathname) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  const csp = SECURITY_HEADERS["Content-Security-Policy"];
  if (FORM_PAGES.has(pathname)) {
    response.headers.set("Content-Security-Policy", csp.replace("form-action 'none'", "form-action 'self'"));
  }
  if (FILM_PAGES.has(pathname)) {
    response.headers.set("Content-Security-Policy", csp.replace("style-src", "script-src 'self'; media-src 'self'; style-src"));
  }
  response.headers.set("Vary", "Accept-Language, Cookie");
  return response;
}
