// POST /api/ask: the "Ask for a check" form on /security/ and /es/seguridad/.
//
// It turns one short form into one plain-text email to services@sovtech.pro and keeps nothing.
//
// - It never mails the visitor, so it cannot be used to send mail to strangers. The recipient is
//   fixed here and again in the send_email binding (destination_address).
// - It refuses anything that looks like a password, a key, a seed phrase or code (looksSecret).
//   Cloudflare handles the form in the clear, so those have no business being in it.
// - It writes no logs, and no reply page repeats what was typed.
// - With no EMAIL binding (see README, "The contact form") it says so and gives the address.

import WORDS from "./bip39-english.js";

const TO = "services@sovtech.pro";
const FROM = { email: "form@sovtech.pro", name: "sovtech.pro form" };
const MAX_BODY = 8 * 1024;
const LIMITS = { name: 80, email: 120, site: 200, message: 500 };
const SENT = { en: "/security/sent/", es: "/es/seguridad/enviado/" };
const WHAT = {
  website: "website", server: "servers or network", both: "website, and servers or network", app: "app",
  fix: "help fixing something", contract: "a yearly contract", unsure: "not sure",
};

export async function handleAsk(request, env) {
  const url = new URL(request.url);
  // From the form's own address (/api/ask?lang=es), so every answer is in the visitor's language.
  const lang = url.searchParams.get("lang") === "es" ? "es" : "en";
  if (request.method !== "POST") return reply(lang, 405, "method", { Allow: "POST" });
  // Browsers send Origin with every form POST; another site's form carries that site's.
  if (request.headers.get("Origin") !== url.origin) return reply(lang, 403, "failed");
  const type = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return reply(lang, 415, "failed");

  // No limiter, no form: a missing binding must not mean "unlimited".
  if (!env.ASK_PER_VISITOR || !env.ASK_TOTAL) return reply(lang, 503, "off");
  const mine = await env.ASK_PER_VISITOR.limit({ key: visitorKey(request.headers.get("CF-Connecting-IP")) });
  if (!mine.success) return reply(lang, 429, "slow");

  const body = await readCapped(request, MAX_BODY);
  if (body === null) return reply(lang, 413, "invalid");
  const form = new URLSearchParams(body);

  // The hidden field people never see. Say it failed, never "sent": if a browser filled it in for a
  // real person, they still get the address to write to.
  if ((form.get("website_2") ?? "") !== "") return reply(lang, 400, "failed");

  const fields = {
    name: oneLine(form.get("name")),
    email: oneLine(form.get("email")),
    what: form.get("what") ?? "",
    site: oneLine(form.get("site")),
    message: manyLines(form.get("message")),
  };
  // Before the length checks, so a pasted key gets the answer that matters.
  if (looksSecret([fields.name, fields.email, fields.site, fields.message].join("\n"))) {
    return reply(lang, 422, "secret");
  }
  const tooLong = Object.entries(LIMITS).some(([k, max]) => [...fields[k]].length > max);
  if (tooLong || !fields.name || !isEmail(fields.email) || !Object.hasOwn(WHAT, fields.what)) {
    return reply(lang, 400, "invalid");
  }

  if (!env.EMAIL) return reply(lang, 503, "off");
  const total = await env.ASK_TOTAL.limit({ key: "all" });
  if (!total.success) return reply(lang, 429, "slow");
  try {
    await env.EMAIL.send(buildEmail(fields, lang, env.NOINDEX === "1"));
  } catch {
    return reply(lang, 502, "failed");
  }
  return new Response(null, { status: 303, headers: { Location: SENT[lang], "Cache-Control": "no-store" } });
}

export function buildEmail(fields, lang, staging) {
  const quoted = fields.message ? fields.message.split("\n").map((l) => `    ${l}`).join("\n") : "    (empty)";
  return {
    to: TO,
    from: FROM,
    replyTo: fields.email,
    subject: `${staging ? "[staging] " : ""}Security check request`,
    text: [
      "Someone asked for a security check on the website.",
      "",
      `Language: ${lang}`,
      `What they need: ${WHAT[fields.what]}`,
      "",
      "The indented lines are what the visitor typed. Nobody has checked who they are.",
      "",
      `    Name: ${fields.name}`,
      `    Email: ${fields.email}`,
      `    Site: ${fields.site || "(empty)"}`,
      "    Message:",
      quoted,
      "",
      "Nothing gets tested until the owner has signed.",
    ].join("\n"),
  };
}

// ---- What the form refuses ----

const SECRETS = [
  /-----BEGIN [A-Z0-9 ]{3,40}-----/,
  /\bAGE-SECRET-KEY-1[0-9A-Z]{20,}/i,
  /\bnsec1[02-9ac-hj-np-z]{20,}/i,
  /\b[xyztuv](?:prv|pub)[1-9A-HJ-NP-Za-km-z]{40,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_\w{20,}/,
  /\bglpat-[\w-]{16,}/,
  /\bsk[-_][\w-]{16,}/,
  /\b[rp]k_(?:live|test)_\w{10,}/,
  /\bxox[abeoprs]-[\w-]{10,}/,
  /\bAIza[\w-]{30,}/,
  /\bnpm_[A-Za-z0-9]{20,}/,
  /\beyJ[\w-]{8,}\.[\w-]{8,}/,
  /:\/\/[^\s/:@]{1,80}:[^\s/@]{1,200}@/, // https://user:password@host
  /^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]{2,40}=\S/m, // a line out of a .env file
  // "password: x", "contraseña = x"
  /(?<!\p{L})(?:password|passwd|passphrase|pass|pwd|contrase[ñn]a|clave|secret|secreto|token|api[ _-]?key)[ \t]*[:=][ \t]*\S{6,}/iu,
  // "the password is hunter2", only when the word after it has a digit in it
  /(?<!\p{L})(?:password|passphrase|contrase[ñn]a|clave|pin)[ \t]+(?:is|es)[ \t]+(?=\S{0,60}\d)\S{4,}/iu,
];

const CODE = [
  /```|~~~/,
  /<\?php|<\?=|<\/?script\b/i,
  /^#![ \t]*\//m,
  /^[ \t]*(?:const|let|var)[ \t]+[\w$]+[ \t]*=/m,
  /^[ \t]*(?:async[ \t]+)?(?:def|function|fn|func)[ \t]+\w+[ \t]*\(/m,
  /^[ \t]*import[ \t].{1,80}[ \t]from[ \t]*['"]/m,
  /^[ \t]*#include[ \t]*[<"]/m,
  /^[ \t]*\$\w+[ \t]*=/m,
  /\b(?:SELECT[ \t].{1,200}[ \t]FROM|INSERT[ \t]+INTO|DELETE[ \t]+FROM|DROP[ \t]+TABLE)[ \t]/,
];

const SEED_WORDS = new Set(WORDS);

/** True when the text looks like it holds a password, a key, a seed phrase or code. */
export function looksSecret(raw) {
  const text = clean(raw);
  if (SECRETS.some((re) => re.test(text)) || CODE.some((re) => re.test(text))) return true;
  if (hasLongToken(text) || hasSeedPhrase(text)) return true;

  // Two lines that end like code, or a text that is mostly brackets and operators.
  const codeLines = text.split("\n").filter((l) => /[{}]$/.test(l.trimEnd()) || (l.trimEnd().endsWith(";") && /[=()]/.test(l))).length;
  if (codeLines >= 2) return true;
  const symbols = (text.match(/[{}()[\]<>=;$|&\\]/g) ?? []).length;
  return text.length >= 80 && symbols / text.length > 0.06;
}

// 32 characters or more of hex, or of mixed upper case, lower case and digits. Links are cut into
// their parts first, so a long address with ordinary words in it is fine.
function hasLongToken(text) {
  const parts = [];
  const rest = text.replace(/https?:\/\/\S+/gi, (link) => {
    parts.push(...link.split(/[/?&=#.:-]/));
    return " ";
  });
  parts.push(...(rest.match(/[A-Za-z0-9+/_=]{32,}/g) ?? []));
  return parts.some(
    (p) => p.length >= 32 && (/^[0-9a-f]+$/i.test(p) || (/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p))),
  );
}

// Twelve words in a row from the BIP-39 English list, however they are numbered or separated.
// Ordinary English breaks the run: "the", "a", "and", "is", "to", "my" are not on the list.
function hasSeedPhrase(text) {
  let run = 0;
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    run = SEED_WORDS.has(word) ? run + 1 : 0;
    if (run >= 12) return true;
  }
  return false;
}

// ---- Small helpers ----

// Full-width letters and invisible characters must not hide a key from the patterns above.
function clean(value) {
  return (value ?? "")
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g, "\n")
    .replace(/[^\P{Cc}\n\t]/gu, "");
}

const oneLine = (value) => clean(value).replace(/\s+/g, " ").trim();
const manyLines = (value) => clean(value).replace(/\n{3,}/g, "\n\n").trim();

const isEmail = (s) =>
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}\.)+[A-Za-z]{2,24}$/.test(s);

// One person can hold a whole IPv6 /64, so count those together.
export function visitorKey(ip) {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(gap).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

async function readCapped(request, max) {
  if (Number(request.headers.get("Content-Length") ?? 0) > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

// ---- The pages it answers with ----

const TEXT = {
  en: {
    home: "/",
    back: "/security/#ask",
    backText: "Go back to the form",
    or: "or email me at",
    invalid: ["That didn't go through", "I need your name, an email address I can answer, and what you need. The message can be up to 500 characters."],
    secret: ["I didn't keep that", "It looked like it had a password, a key or code in it, so I threw it away. If it was a real password or key, change it. Then write to me again without it."],
    slow: ["Too many at once", "I got several messages in a short time. Wait a minute and try again."],
    off: ["The form isn't switched on yet", "Nothing was sent. For now, please email me."],
    failed: ["I couldn't send that", "Something went wrong on my side and your message didn't reach me."],
    method: ["Nothing here", "This address only takes the form."],
  },
  es: {
    home: "/es/",
    back: "/es/seguridad/#pedir",
    backText: "Volver al formulario",
    or: "o escribime a",
    invalid: ["No se pudo enviar", "Necesito tu nombre, un correo al que te pueda responder y qué necesitás. El mensaje puede tener hasta 500 caracteres."],
    secret: ["Eso no lo guardé", "Parecía tener una contraseña, una llave o código, así que lo descarté. Si era una contraseña o una llave de verdad, cambiala. Después escribime de nuevo sin eso."],
    slow: ["Demasiados mensajes seguidos", "Me llegaron varios mensajes en poco tiempo. Esperá un minuto y probá de nuevo."],
    off: ["El formulario todavía no está activado", "No se envió nada. Por ahora, escribime por correo."],
    failed: ["No pude enviar eso", "Algo falló de mi lado y tu mensaje no me llegó."],
    method: ["Aquí no hay nada", "Esta dirección solo recibe el formulario."],
  },
};

function reply(lang, status, key, headers = {}) {
  const t = TEXT[lang];
  const [title, text] = t[key];
  const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="robots" content="noindex">
  <title>${title} · sovtech.pro</title>
  <link rel="icon" type="image/png" href="/favicon.png">
  <link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="masthead">
  <a class="brand" href="${t.home}">
    <img src="/logo/sovereign-technology-dark.svg" width="190" height="22" alt="Sovereign Technology">
  </a>
</header>
<main>
  <h1 class="notfound">${title}</h1>
  <p>${text}</p>
  <p><a href="${t.back}">${t.backText}</a>, ${t.or} <a href="mailto:${TO}">${TO}</a>.</p>
</main>
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...headers },
  });
}
