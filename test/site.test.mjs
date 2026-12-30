// The pages: both languages in step, links that lead somewhere, and the policies that keep other scripts out.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import worker from "../src/index.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const HOME = ["public/index.html", "public/es/index.html"];
const WORK = ["public/work/index.html", "public/es/trabajo/index.html"];
const PAIRS = [HOME, ["public/security/index.html", "public/es/seguridad/index.html"], WORK];
const PAGES = PAIRS.flat();
const all = (html, re) => [...html.matchAll(re)].map((m) => m[1]);
const count = (html, re) => (html.match(re) ?? []).length;
const text = (s) => s.replace(/&amp;/g, "&");
const ld = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

test("the two languages have the same shape and the same outside links", () => {
  for (const [en, es] of PAIRS) {
    const [a, b] = [read(en), read(es)];
    for (const tag of ["h1", "h2", "h3", "details", "li", "p", "dt", "dd", "input", "option", "form", "section", "video", "button"]) {
      assert.equal(count(a, new RegExp(`<${tag}[ >]`, "g")), count(b, new RegExp(`<${tag}[ >]`, "g")), `${en}: <${tag}>`);
    }
    const outside = (h) => all(h, /<a [^>]*href="(https?:[^"]+)"/g).sort();
    assert.deepEqual(outside(a), outside(b));
    assert.deepEqual(all(a, / name="([a-z_0-9]+)" (?:type|rows|required)/g), all(b, / name="([a-z_0-9]+)" (?:type|rows|required)/g));
  }
});

test("titles and descriptions fit a search result, and the copies of them agree", () => {
  for (const page of PAGES) {
    const html = read(page);
    const title = text(html.match(/<title>([^<]+)/)[1]);
    const description = text(html.match(/name="description" content="([^"]+)/)[1]);
    assert.ok([...title].length <= 60, `${page}: title ${title.length}`);
    assert.ok([...description].length <= 155, `${page}: description ${description.length}`);
    assert.equal(text(html.match(/og:description" content="([^"]+)/)[1]), description);
    const node = ld(html)["@graph"].find((n) => /Page$/.test(n["@type"]));
    assert.equal(node.name, title);
    assert.equal(node.description, description);
    assert.equal(count(html, /<h1[ >]/g), 1, `${page}: one h1`);
  }
});

test("the services in the structured data are the ones on the page, in the same order", () => {
  for (const page of WORK) {
    const html = read(page);
    const org = ld(html)["@graph"].find((n) => n["@type"] === "Organization");
    const offers = org.makesOffer.map((o) => o.itemOffered.name);
    const list = html.slice(html.indexOf('<details class="services">'), html.indexOf('<details class="sites">'));
    assert.deepEqual(all(list, /<li><strong>([^<]+)<\/strong>/g), offers);
  }
});

test("links inside the site lead to a page and an id that exist", () => {
  for (const page of PAGES) {
    const html = read(page);
    for (const href of all(html, /<a [^>]*href="([/#][^"]*)"/g)) {
      const [path, id] = href.split("#");
      if (path.startsWith("/?")) continue;
      const file = path === "" ? page : `public${path}index.html`;
      assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${page}: ${href}`);
      if (id) assert.ok(read(file).includes(` id="${id}"`), `${page}: ${href}`);
    }
    const ids = all(html, / id="([^"]+)"/g);
    assert.equal(new Set(ids).size, ids.length, `${page}: ids are unique`);
  }
});

test("one script, on the home pages only; no inline code or styles; nothing from another site", () => {
  for (const page of [...PAGES, "public/404.html", "public/es/404.html", "public/security/sent/index.html", "public/es/seguridad/enviado/index.html"]) {
    const html = read(page);
    const scripts = html.match(/<script(?! type="application\/ld\+json")[^>]*>[^<]*/g) ?? [];
    assert.deepEqual(scripts, HOME.includes(page) ? ['<script src="/shell.js">'] : [], page);
    assert.equal(count(html, / style="| on[a-z]+="|<iframe|<style/g), 0, page);
    for (const src of all(html, /<(?:img|source|link|video)[^>]* (?:src|srcset|poster|href)="([^"]+)"/g)) {
      if (src.startsWith("https://www.sovtech.pro/")) continue; // canonical and language links
      assert.match(src, /^\/(?!\/)/, page);
      assert.ok(existsSync(new URL(`../public${src}`, import.meta.url)), `${page}: ${src}`);
    }
  }
  for (const css of ["public/style.css", "public/shell.css"]) {
    for (const url of all(read(css), /url\(([^)]+)\)/g)) assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), url);
  }
  assert.doesNotMatch(read("public/shell.js"), /https?:|fetch\(|XMLHttp|sendBeacon|innerHTML|localStorage|cookie|eval\(/);
});

test("the home pages carry what /shell.js needs, and old links still have a target", () => {
  for (const [i, page] of HOME.entries()) {
    const html = read(page);
    assert.equal(count(html, /class="reel /g), 5);
    assert.equal(count(html, /class="screen"/g), 4);
    const words = JSON.parse(html.match(/data-words='([^']+)'/)[1]);
    assert.equal(words.lanes.length, 3);
    assert.equal(words.holes.length, 3);
    for (const id of all(html, /class="screen" id="([^"]+)"/g)) assert.ok(html.includes(`href="#${id}"`), id);
    const work = html.match(/data-work="([^"]+)"/)[1];
    assert.equal(`public${work}index.html`, WORK[i]);
    for (const id of html.match(/data-old="([^"]+)"/)[1].split(" ")) assert.ok(read(WORK[i]).includes(` id="${id}"`), id);
  }
});

test("redirects lead to a page and an id that exist", () => {
  for (const [, to] of read("public/_redirects").matchAll(/^\/\S+ (\/\S+)  301$/gm)) {
    const [path, id] = to.split("#");
    assert.ok(read(`public${path}index.html`).includes(id ? ` id="${id}"` : "<html"), to);
  }
});

test("the language switch stays on the page, and only the form pages may post", async () => {
  const env = { NOINDEX: "1", ASSETS: { fetch: async () => new Response("x") } };
  const go = (p) => worker.fetch(new Request(`https://staging.sovtech.pro${p}`), env);
  assert.equal((await go("/?lang=es&page=security")).headers.get("Location"), "/es/seguridad/");
  assert.equal((await go("/?lang=en&page=security")).headers.get("Location"), "/security/");
  assert.equal((await go("/?lang=es&page=work")).headers.get("Location"), "/es/trabajo/");
  assert.equal((await go("/?lang=es&page=constructor")).headers.get("Location"), "/es/");
  assert.equal((await go("/?lang=es&page=https://evil.example")).headers.get("Location"), "/es/");
  for (const [p, action] of [["/security/", "'self'"], ["/es/seguridad/", "'self'"], ["/es/", "'none'"], ["/security/sent/", "'none'"]]) {
    const res = await go(p);
    assert.ok(res.headers.get("Content-Security-Policy").includes(`form-action ${action}`), p);
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  }
  for (const [p, scripts] of [["/", true], ["/es/", true], ["/security/", false], ["/es/seguridad/", false], ["/work/", false], ["/api/ask", false]]) {
    assert.equal((await go(p)).headers.get("Content-Security-Policy").includes("script-src"), scripts, p);
  }
});

test("public/_headers and the Worker set the same policies", async () => {
  const headers = read("public/_headers");
  const block = (path) => headers.split("\n").slice(headers.split("\n").indexOf(path) + 1).join("\n").match(/^ {2}Content-Security-Policy: (.+)$/m)[1];
  const env = { NOINDEX: "1", ASSETS: { fetch: async () => new Response("x") } };
  for (const [rule, path] of [["/*", "/work/"], ["/es/", "/es/"], ["/es/", "/"], ["/security/", "/security/"], ["/es/seguridad/", "/es/seguridad/"]]) {
    const res = await worker.fetch(new Request(`https://staging.sovtech.pro${path}`), env);
    assert.equal(res.headers.get("Content-Security-Policy"), block(rule), rule);
  }
});

test("films come in parts, as Safari asks for them", async () => {
  const file = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
  const env = { ASSETS: { fetch: async () => new Response(file, { headers: { "Content-Type": "video/mp4", ETag: '"a"' } }) } };
  const ask = (headers, method = "GET") => worker.fetch(new Request("https://www.sovtech.pro/film/doors.mp4", { headers, method }), env);
  for (const [range, status, from, to] of [
    ["bytes=0-1", 206, 0, 1], ["bytes=990-", 206, 990, 999], ["bytes=-10", 206, 990, 999], ["bytes=0-5000", 206, 0, 999],
    ["bytes=-5000", 206, 0, 999], ["bytes=0-1,5-6", 200, 0, 999], ["bytes=-", 200, 0, 999], ["lines=1-2", 200, 0, 999],
  ]) {
    const r = await ask({ Range: range });
    assert.equal(r.status, status, range);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), file.slice(from, to + 1), range);
    assert.equal(r.headers.get("Content-Range"), status === 206 ? `bytes ${from}-${to}/1000` : null, range);
    assert.equal(r.headers.get("Content-Type"), "video/mp4");
    assert.ok(r.headers.get("X-Content-Type-Options"));
  }
  for (const range of ["bytes=1000-", "bytes=5-2", "bytes=-0"]) assert.equal((await ask({ Range: range })).status, 416, range);
  assert.equal((await ask({ Range: "bytes=0-1", "If-Range": '"b"' })).status, 200, "the file changed meanwhile");
  assert.equal((await ask({ Range: "bytes=0-1", "If-Range": '"a"' })).status, 206);
  const head = await ask({}, "HEAD");
  assert.deepEqual([head.status, head.headers.get("Accept-Ranges"), head.headers.get("Content-Length")], [200, "bytes", "1000"]);
  const none = { ASSETS: { fetch: async () => new Response("no", { status: 404 }) } };
  assert.equal((await worker.fetch(new Request("https://www.sovtech.pro/film/x.mp4"), none)).status, 404);
});

test("the sitemap and IndexNow list every page", () => {
  const urls = PAGES.map((p) => read(p).match(/rel="canonical" href="([^"]+)/)[1]).sort();
  assert.deepEqual(all(read("public/sitemap.xml"), /<loc>([^<]+)/g).sort(), urls);
  assert.deepEqual(JSON.parse(read("indexnow.json")).urlList.sort(), urls);
});

test("nothing on the site promises what nobody can", () => {
  for (const page of PAGES) {
    assert.doesNotMatch(read(page), /unhackable|100% (?:safe|secure|segur)|military.grade|nobody can ever see|coming soon|próximamente|homelab/i, page);
  }
});
