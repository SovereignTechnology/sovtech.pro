# www.sovtech.pro

Security checks for small businesses, what I build and run, and how to reach me.

Three pages in two languages, served as they are by the Cloudflare Worker `sovtech-www`, with no build step:

| | English | Spanish (Salvadoran voseo) |
|---|---|---|
| Home | `public/index.html` (`/`) | `public/es/index.html` (`/es/`) |
| Security checks | `public/security/index.html` (`/security/`) | `public/es/seguridad/index.html` (`/es/seguridad/`) |
| Work | `public/work/index.html` (`/work/`) | `public/es/trabajo/index.html` (`/es/trabajo/`) |

Everything comes from this site: fonts, films, pictures. `public/_headers` sets a CSP that enforces that, and only the two
home pages may run a script (`public/shell.js`) or play a film. **Change both languages together**: same sections, same
links (`npm test` checks).

## The home page

Without scripts it is an ordinary page that scrolls. `public/shell.js` turns it into one window, and `public/shell.css`
draws it:

- **Screen 0 is the film**: five statements, each over its own 8-second reel (`public/film/`), one about
  the security checks and four about the projects. Every visit shuffles them; without the script, security comes first. A reel's end brings the next.
  If a film can't play (low power mode, slow line), its poster stays and a clock moves on instead.
- **Screens 1 to 4** (checks, fixes, work, Cam) sit in depth behind it. A wheel push, swipe, arrow key or link flies the camera one
  screen on. A screen taller than the window scrolls first, then steps. Each has its own address (`/#fixes`).
- **Reduced motion:** the same screens, changed at once; films start paused.
- **Old links** to the long home page (`/#self-hosting`) go to the same section on the work page: `data-old` on the film.

The idea of a film that opens into rooms in depth comes from ten31.xyz. The code, films, drawings and pictures here are our own;
nothing was copied from that site, whose code has no licence.

**The films** are made with Blender from `film/film.py` (how to run it is at the top of the file; it needs no GPU, about 17 seconds a
picture on eight threads), then `film/make.sh` turns the pictures into `public/film/<name>.mp4` and `.jpg`. Amber is a hole, teal is
fine. `film/engrave.py` draws Cam's portrait from `public/cam.jpg`. The fonts are Newsreader, Libre Franklin and Space Mono, under the
Open Font License (texts beside them).

The Worker code in `src/` runs for `/`, `/api/ask` and `/film/*` alone (`assets.run_worker_first`). Films go
through it because Safari only plays a film it can ask for in parts, and Cloudflare's static files don't do that. On `/`
it sends a browser that prefers Spanish to `/es/`, and the "EN · ES" switch on each
page goes through `/?lang=en|es` (`&page=security` or `&page=work` from those pages), which stores the
choice in a `lang` cookie so the switch sticks. Cloudflare does not apply
`public/_headers` to Worker responses, so the Worker sets the same security headers
itself: **change them in both places**.

Everything in `public/` is published as it sits on disk, including files git ignores.
`public/.assetsignore` keeps the usual secret and editor files out; don't park anything
else there.

## The contact form

The security pages end in a plain HTML form that posts to `/api/ask` (`src/ask.js`). It becomes one
plain-text email to services@sovtech.pro; nothing is stored or logged, and the visitor never gets
mail from it, so it can't be used to send mail to strangers.

It refuses anything that looks like a password, a key, a seed phrase or code, because Cloudflare
handles the form in the clear. The rules and their examples are in `src/ask.js` and
`test/ask.test.mjs`: add an example there with every new rule, and one ordinary message it must
still let through. `src/bip39-english.js` is the standard seed word list.

Only those two pages may post a form: `form-action 'self'` for them is in `public/_headers` and in
`FORM_PAGES` in `src/index.js`. Everywhere else it stays `'none'`.

**Turning it on.** Until the Worker has a mail binding, the form answers "isn't switched on yet" and
gives the address. To switch it on, set up sending for the domain once
(`npx wrangler email sending enable sovtech.pro`; it adds DNS records), then add this to
`wrangler.jsonc`, at the top level and under `env.staging`, and deploy:

```jsonc
"send_email": [{
  "name": "EMAIL",
  "destination_address": "services@sovtech.pro",
  "allowed_sender_addresses": ["form@sovtech.pro"]
}]
```

## Folded text

The work page is kept short: each entry shows one line and folds the rest away in a `<details>`,
with no JavaScript.

- **Projects and the two prose sections** ("Running my own stuff", "How I got here"): a
  one-line `<p>`, then `<details class="more">` with the full text. Its `<summary>` holds
  both labels, "Read more" in `.when-closed` and "Read less" in `.when-open`, and the
  stylesheet shows the one that fits. The `.vh` span after them says what the entry is, for
  screen readers only. A project's link row stays outside the fold.
- **"Smaller things"** is `<ul class="fold">`: each row's `<summary>` is the one-line
  version, and the explanation and links are inside.
- **"Work with me"** folds the service list and the sites I've built under their own labels.

When you add an entry, write its one-line version first. Search engines and the browser's
find-in-page read folded text, so it still counts as page content.

## Logo

The top bar on every page shows the Sovereign Technology wordmark, from the logo set's
`horizontal/svg/sovereign-technology_name-only_horizontal_black.svg`. The copy the site uses,
`public/logo/sovereign-technology-dark.svg`, has its coordinates rounded to whole units and a fill that
nearly matches `--text` in `style.css`: change both together. The site is dark only, so
`sovereign-technology.svg` (the same in black) is unused and kept for whoever links to it.

## Search and sharing

- **Structured data.** Each page ends its `<head>` with one `application/ld+json` block
  describing the site, the page, me and the company. On the work page the company's `makesOffer` lists the
  nine groups in "Work with me" → "Everything I do", in the same order and under the same
  names as the bold labels there: change the list and `makesOffer` together, on both pages.
  The home pages name the security checks alone. It is data, not script: the CSP does not apply to it.
  Keep the two languages' blocks in step, and only state what the page itself says
  (Google's rule; it also indexes the text inside the collapsed `<details>`). `@id`s are absolute (`https://www.sovtech.pro/#org` and so on) so both
  pages describe the same entities.
- **Titles and descriptions.** Titles stay within 60 characters and descriptions within
  155, so search results show them whole. `og:description` repeats the description.
- **Share card.** `public/share.jpg` (1200×630) is the link preview (`og:image`,
  `summary_large_image`): a picture of the home page's first statement at that size, without the buttons. `og.jpg` stays as the photo in the structured
  data, and `public/logo/sovereign-technology.png` is the company logo there.
- **Section anchors.** Each `h2` has an `id` (English and Spanish slugs), and the old
  `/services` URLs land on `/work/#work-with-me` (`public/_redirects`). `/seguridad` and
  `/es/security` land on the Spanish security page.
- **Caching.** Images get `max-age=86400` in `public/_headers`; HTML and CSS stay at
  `max-age=0` so a deploy shows at once.
- **IndexNow.** `npm run deploy` ends with `postdeploy`, which posts the six page URLs
  from `indexnow.json` to `api.indexnow.org` (shared with Bing, Yandex, Seznam and Naver).
  The key in `public/<key>.txt` is public by design; it only proves the ping comes from
  this site. If a new page is added, add it to `indexnow.json` and `sitemap.xml`.
- **robots.txt** is Cloudflare's managed one (search allowed, AI training blocked), with
  our `Sitemap:` line kept at the end. Indexing is watched in Google Search Console and
  Bing Webmaster Tools, as a domain property for `sovtech.pro` (Cam's accounts).

## Tests

```sh
npm test           # node --test, no dependencies, no network
```

They cover the form (what it refuses, what it lets through) and the pages: both languages in step,
links, anchors and redirects, title and description lengths, the structured data, what the home page's script needs,
and the security headers.

## Preview

```sh
npm ci
npm run dev        # wrangler dev on 0.0.0.0:3000, runs src/index.js, applies _headers and _redirects
```

Check the language pick with
`curl -sI -H 'Accept-Language: es-SV,es;q=0.9' http://127.0.0.1:3000/` (expect a 302 to `/es/`).

## Staging

`staging.sovtech.pro` is a second Worker, `sovtech-www-staging` (`env.staging` in
`wrangler.jsonc`), for looking at a branch before it goes to main. It serves the same
`public/`, but every path runs through `src/index.js`, which adds the security headers and
`X-Robots-Tag: noindex` so search engines leave the copy alone.

```sh
CLOUDFLARE_ACCOUNT_ID=<Sovereign IT> npm run deploy:staging   # any branch, committed tree only
```

It does not ping IndexNow. Staging keeps whatever was deployed last, so after a release it
may show an older or newer branch than www.

## Deploy

```sh
npx wrangler deployments list          # note the current version id first
CLOUDFLARE_ACCOUNT_ID=<Sovereign IT> npm run deploy   # refuses anything but a clean main
```

Roll back with `npx wrangler rollback <version id>`.

The apex `sovtech.pro` is served elsewhere and redirects here; it must not be attached to
this Worker.

## License

The code and configuration are MIT-licensed (see `LICENSE`): `src/`, `test/`,
`public/style.css`, `public/_headers`, `public/_redirects`, `wrangler.jsonc` and
`package.json`.

Everything else is © 2026 Sovereign Technology S.A.S. de C.V., all rights reserved. That
includes the text of the pages (every `.html` file in `public/`), the photos
(`public/cam.jpg`, `public/og.jpg`, `public/share.jpg`) and the logo (`public/logo/`). You
are welcome to read and fork the repo on GitHub, but please don't reuse those.
