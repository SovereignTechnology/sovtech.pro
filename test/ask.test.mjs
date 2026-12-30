// The contact form. Run with `npm test` (no network, no Cloudflare).
// Every secret below is made up or a published example.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { looksSecret, visitorKey } from "../src/ask.js";

const ORIGIN = "https://www.sovtech.pro";
const good = { name: "Ana", email: "ana@example.com", what: "website", site: "example.com", message: "Hola, tengo una tienda." };

function makeEnv(over = {}) {
  const sent = [];
  const pass = { limit: async () => ({ success: true }) };
  return {
    sent,
    ASSETS: { fetch: async () => new Response("asset") },
    ASK_PER_VISITOR: pass,
    ASK_TOTAL: pass,
    EMAIL: { send: async (m) => void sent.push(m) },
    ...over,
  };
}
function post(fields, { lang = "en", headers = {}, body, method = "POST" } = {}) {
  return new Request(`${ORIGIN}/api/ask?lang=${lang}`, {
    method,
    headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "203.0.113.7", ...headers },
    body: method === "POST" ? (body ?? new URLSearchParams(fields).toString()) : undefined,
  });
}

test("a normal request becomes one mail to us, and the visitor is sent to the thank-you page", async () => {
  for (const [lang, page] of [["en", "/security/sent/"], ["es", "/es/seguridad/enviado/"]]) {
    const env = makeEnv();
    const res = await worker.fetch(post(good, { lang }), env);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), page);
    assert.equal(env.sent.length, 1);
    const [mail] = env.sent;
    assert.equal(mail.to, "services@sovtech.pro");
    assert.equal(mail.from.email, "form@sovtech.pro");
    assert.equal(mail.replyTo, "ana@example.com");
    assert.equal(mail.subject, "Security check request");
    assert.match(mail.text, /What they need: website/);
    assert.match(mail.text, /Hola, tengo una tienda\./);
  }
});

test("staging says so in the subject", async () => {
  const env = makeEnv({ NOINDEX: "1" });
  await worker.fetch(post(good), env);
  assert.equal(env.sent[0].subject, "[staging] Security check request");
});

test("typed text cannot add lines, headers or unindented text to the mail", async () => {
  const env = makeEnv();
  await worker.fetch(post({ ...good, name: "Ana\r\nBcc: x@example.com", message: "one\r\nWhat they need: server\u2028two" }), env);
  const { text, subject } = env.sent[0];
  assert.equal(subject, "Security check request");
  assert.match(text, /^ {4}Name: Ana Bcc: x@example\.com$/m);
  assert.match(text, /^ {4}What they need: server$/m);
  assert.equal(text.match(/^What they need:/gm).length, 1);
  assert.match(text, /^ {4}two$/m);
});

test("without the mail binding it says the form is off and sends nothing", async () => {
  const env = makeEnv({ EMAIL: undefined });
  const res = await worker.fetch(post(good), env);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /isn't switched on yet/);
});

test("a failed send is reported as failed", async () => {
  const env = makeEnv({ EMAIL: { send: async () => { throw new Error("no"); } } });
  assert.equal((await worker.fetch(post(good), env)).status, 502);
});

test("wrong callers are refused before anything is read", async () => {
  const cases = [
    [post(good, { headers: { Origin: "https://evil.example" } }), 403],
    [post(good, { headers: { Origin: "null" } }), 403],
    [post(good, { method: "GET" }), 405],
    [post(good, { headers: { "Content-Type": "multipart/form-data; boundary=x" }, body: "--x--" }), 415],
    [post(good, { headers: { "Content-Type": "application/json" }, body: "{}" }), 415],
    [post({ ...good, message: "a".repeat(9000) }), 413],
  ];
  for (const [req, status] of cases) {
    const env = makeEnv();
    assert.equal((await worker.fetch(req, env)).status, status);
    assert.equal(env.sent.length, 0);
  }
});

test("both limits stop mail, and a missing limiter closes the form", async () => {
  const stop = { limit: async () => ({ success: false }) };
  for (const [over, status] of [[{ ASK_PER_VISITOR: stop }, 429], [{ ASK_TOTAL: stop }, 429], [{ ASK_PER_VISITOR: undefined }, 503], [{ ASK_TOTAL: undefined }, 503]]) {
    const env = makeEnv(over);
    assert.equal((await worker.fetch(post(good), env)).status, status);
    assert.equal(env.sent.length, 0);
  }
});

test("incomplete or overlong fields are refused", async () => {
  const bad = [
    { ...good, name: "" }, { ...good, name: " \u200b " }, { ...good, email: "ana" }, { ...good, email: "ana@example" },
    { ...good, email: "a@example.com, b@example.com" }, { ...good, what: "toString" }, { ...good, what: "" },
    { ...good, name: "Ana ".repeat(21) }, { ...good, message: "hola ".repeat(101) },
  ];
  for (const fields of bad) {
    const env = makeEnv();
    assert.equal((await worker.fetch(post(fields), env)).status, 400, JSON.stringify(fields).slice(0, 80));
    assert.equal(env.sent.length, 0);
  }
});

test("the hidden field stops the message without claiming it was sent", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ ...good, website_2: "x" }), env);
  assert.equal(res.status, 400);
  assert.equal(env.sent.length, 0);
  assert.doesNotMatch(await res.text(), /I got it/);
});

const WORDS12 = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const SECRETS = {
  "private key": "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk",
  "age key": "AGE-SECRET-KEY-1" + "Q".repeat(40),
  nsec: "here it is nsec1" + "q".repeat(58),
  xprv: "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi",
  "aws id": "AKIAIOSFODNN7EXAMPLE",
  "github token": "ghp_" + "a1B2".repeat(9),
  "gitlab token": "glpat-" + "a1B2".repeat(5),
  "api key": "sk-" + "a1b2".repeat(8),
  "slack token": "xoxb-123456789012-abcdefghij",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc",
  "url with a password": "https://admin:hunter2@example.com/wp-admin",
  "env line": "DB_PASSWORD=hunter2",
  "password label": "user admin password: Tr0ub4dor",
  "spanish password label": "la contraseña: perrito123",
  "password in a sentence": "the password is hunter22",
  "full-width password label": "ｐａｓｓｗｏｒｄ： Tr0ub4dor",
  "hidden characters": "pass\u200bword: Tr0ub4dor",
  "hex key": "0123456789abcdef0123456789abcdef",
  "seed phrase": WORDS12,
  "numbered seed phrase": WORDS12.split(" ").map((w, i) => `${i + 1}. ${w}`).join("\n"),
  "fenced code": "```\nhello\n```",
  php: "<?php echo 1;",
  javascript: "const a = 1\nconsole.log(a)",
  python: "def main():\n    return 1",
  sql: "SELECT * FROM users WHERE id=1",
  "code by shape": "if (a) {\n  b(c);\n}\nelse {\n  d(e);\n}",
};
test("it refuses keys, passwords, seed phrases and code, in every field", async () => {
  for (const [what, text] of Object.entries(SECRETS)) {
    assert.equal(looksSecret(text), true, what);
    for (const field of ["message", "site", "name"]) {
      if (field !== "message" && text.includes("\n")) continue;
      const env = makeEnv();
      const res = await worker.fetch(post({ ...good, [field]: text }), env);
      assert.equal(res.status, 422, `${what} in ${field}`);
      assert.equal(env.sent.length, 0);
      assert.ok(!(await res.text()).includes(text.slice(0, 24)), `${what}: the answer must not repeat it`);
    }
  }
});

const NORMAL = [
  "Hi, I run a small bakery and my website feels slow. Can you check if somebody got in?",
  "Tengo una tienda en WordPress y creo que alguien entró. ¿Me podés ayudar?",
  "We use Shopify + a custom checkout (built in 2021). About 300 orders a month.",
  "Mi sitio: https://www.ejemplo.com/tienda/ropa-de-mujer/vestidos-de-verano-2026",
  "I forgot my password and can't log in to the admin page. Is that something you do?",
  "Olvidé la contraseña del panel. ¿También ayudás con eso?",
  "The password is broken on my login page, it lets everybody in.",
  "Tengo tres cosas: un sitio web;\nun servidor en Hostinger;\ny el correo de la empresa;",
  "My budget is $600-900. Phone: +503 7000-0000, after 5pm (San Salvador time).",
  "Our IP is 203.0.113.10 and the site is on nginx 1.24 / Ubuntu 22.04.",
  "Please check these: shop.example.com, blog.example.com & mail.example.com",
  "Somos una clínica pequeña. Los pacientes hacen citas en línea y nos preocupa que se vean sus datos.",
  "Can you sign an NDA first? Our lawyer asks for one.",
  "I got an email saying my site was hacked and I should pay 0.05 BTC. Is it real?",
  "Me interesa la revisión de $250. ¿Cuándo podrías empezar?",
  "Our developer left. We don't know who has access to the server; we want someone to look.",
  "Do you also check mobile apps? We have one for Android and one for iPhone.",
  "Google dice que mi página no es segura. No sé qué hacer <- ayuda por favor",
  "We take cards through Stripe and Bitcoin through BTCPay. Is that in scope?",
  "It's a church site. Volunteers run it, so please keep it simple :)",
  "Más información sobre nosotros: https://www.facebook.com/people/Panaderia-La-Bendicion/100064512345678/",
  "",
];
test("it lets ordinary messages through, in both languages", async () => {
  for (const message of NORMAL) {
    const env = makeEnv();
    assert.equal((await worker.fetch(post({ ...good, message }), env)).status, 303, message);
    assert.equal(env.sent.length, 1);
  }
});

test("hostile input cannot make the checks slow", () => {
  for (const bit of ["(;", "SELECT ", "{ ", "https://", "password", "a=", "abandon ", " ", "\n", "A1b"]) {
    const start = performance.now();
    looksSecret(bit.repeat(Math.ceil(8192 / bit.length)));
    assert.ok(performance.now() - start < 100, JSON.stringify(bit));
  }
});

test("every answer carries the security headers and no script", async () => {
  const res = await worker.fetch(post({ ...good, name: "<b>x</b>", email: "x" }), makeEnv());
  assert.match(res.headers.get("Content-Security-Policy"), /default-src 'none'.*form-action 'none'/);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const html = await res.text();
  assert.ok(!html.includes("<b>x</b>") && !/<script/i.test(html));
});

test("an IPv6 visitor is counted by /64", () => {
  assert.equal(visitorKey("203.0.113.7"), "203.0.113.7");
  assert.equal(visitorKey("2001:db8:1:2:3:4:5:6"), visitorKey("2001:db8:1:2::9"));
  assert.notEqual(visitorKey("2001:db8:1:2::1"), visitorKey("2001:db8:1:3::1"));
  assert.equal(visitorKey(null), "unknown");
});
