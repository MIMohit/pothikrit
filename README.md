# Pothikrit (পথিকৃৎ) — website

Static website for **Pothikrit — Organisation for Digital Rights, Cyber Safety & Legal Awareness (ODRCSLA)**, an independent, non-governmental organisation in Bangladesh (est. 30 October 2026).

Plain HTML + one CSS file + one small vanilla JS file. No framework, no build step, no external JavaScript — the only external resource is Google Fonts (Cormorant Garamond, Inter, Noto Serif Bengali). The public pages are static; the admin panel at `/admin` uses a few small Vercel functions in `api/` (see **Admin panel** below).

## File structure

```
index.html          Homepage (hero, about, areas of focus, founder's message, team, helplines, contact form)
contact.html        Contact page (form, email, helplines, disclaimer)
digital-safety.html Digital Safety guide (For you)
know-your-rights.html Know Your Rights guide (For you)
research.html       Research & Publications (coming soon)
awareness.html      Awareness Programmes list (generated from content/awareness.json)
awareness/*.html    One page per awareness programme (generated)
admin/              Admin panel (/admin)
api/                Vercel functions for the admin panel (login, content, uploads)
content/*.json      Editable content: team, research, awareness
tools/              render-content.js, dev-server.js, hash-password.js, version-assets.py
tests/              node --test tests/
terms.html          Terms & Conditions
privacy.html        Privacy Policy
disclaimer.html     Legal Disclaimer
legal.html          Index of the three legal pages
404.html            Not-found page (uses root-relative /assets/… paths so it works at any URL depth)
robots.txt
sitemap.xml         Base URL https://pothikrit.org
vercel.json         Vercel config: no build, static output from root, security headers
.gitignore
assets/
  css/styles.css    All styles; colours/fonts are CSS custom properties at the top
  js/main.js        Mobile menu, nav dropdowns, scroll reveal, contact-form handling
  img/logo.jpg                 512px circular-cropped logo
  img/favicon-64.png           Favicon
  img/apple-touch-icon.png     180px touch icon
  img/team/*.jpg               Web-optimised team portraits (max 900px)
  img/initiatives/<name>/      Initiative photos as WebP (1600px + 800px thumbs) and one JPEG for social previews
```

The original source images (`logo.jpg`, `Soily.png`, `Rani.jpeg`, …) in the repository root are kept untouched; the site only uses the optimised copies in `assets/img/`. They can be moved out of the deployed folder if you want a smaller upload.

## Admin panel (`/admin`)

Admins sign in with a username and password and can add, edit, reorder and delete:

- **Team** — groups and members (with photo upload) on the homepage
- **Research & Publications** — items with a link or an uploaded PDF (the page shows "Coming soon" until one is published)
- **Awareness Programmes** — each programme gets its own page at `/awareness/<web-address>` with cover photo, story, photo gallery; drafts are supported

### How it works

Content lives in `content/*.json`. When an admin saves, the API validates the content, regenerates the affected HTML (only the parts between `<!-- cms:… -->` markers, plus `awareness/*.html` and `sitemap.xml`) and commits everything in **one commit to `main`** through the GitHub API. Vercel then redeploys as usual, so changes are live about a minute later. Every change is in the Git history and can be reverted like any other commit. Photos are resized in the browser to WebP before upload.

### Setup (one time, in Vercel → Project → Settings → Environment Variables, Production)

| Variable | Value |
| --- | --- |
| `ADMIN_USERS` | JSON of username → password hash. Create each entry with `node tools/hash-password.js <username>` and combine them: `{"rani":"scrypt$…","sabit":"scrypt$…"}` |
| `SESSION_SECRET` | A long random string, e.g. the output of `openssl rand -base64 48` |
| `GITHUB_TOKEN` | A GitHub **fine-grained personal access token** with access to only the `MIMohit/pothikrit` repository and **Contents: Read and write** permission |
| `GITHUB_REPO` | Optional, default `MIMohit/pothikrit` |
| `GITHUB_BRANCH` | Optional, default `main` |

Redeploy after adding them. To remove an admin, delete their entry from `ADMIN_USERS` and redeploy; their session stops working immediately. To sign everyone out, change `SESSION_SECRET`.

Security notes: passwords are stored only as scrypt hashes; sessions are signed, HttpOnly, `SameSite=Strict` cookies that last 8 hours; write requests require a same-origin header; `/admin` is `noindex` with a strict Content-Security-Policy; uploads are limited to WebP/JPEG/PNG/PDF up to 3 MB and checked by content. Failed logins are slowed down per server instance, so use strong passwords (12+ characters).

### Working on it locally

```sh
node tools/hash-password.js admin          # make a hash
ADMIN_USERS='{"admin":"<hash>"}' SESSION_SECRET=$(openssl rand -hex 32) node tools/dev-server.js
# open http://localhost:3000/admin — without GITHUB_TOKEN, saves write to the files in this folder
node --test tests/                         # tests
node tools/render-content.js               # regenerate pages after editing content/*.json by hand
```

If you edit a generated region by hand, the next admin save overwrites it: change `content/*.json` (or the renderer in `api/_lib/render.js`) instead.

## Preview locally

```sh
cd /path/to/Pothikrit
npx serve .          # supports clean URLs like /contact, same as Vercel
# open http://localhost:3000/
```

Links use clean URLs (`/contact`, `/digital-safety`, …) and `vercel.json` sets `cleanUrls: true`, so a plain `python3 -m http.server` will not resolve them; use `npx serve` instead.

## Contact form

The form in `index.html` and `contact.html` has a `data-endpoint` attribute, empty by default.

- **No endpoint (default):** on submit, the script validates the fields and then opens the visitor's email app with a message to `info@pothikrit.org` pre-filled (subject + body). The page says clearly that the message has **not** been sent until they press Send in their email app.
- **With an endpoint:** the script POSTs the form data (as `FormData`, `Accept: application/json`) and only shows "sent" when the endpoint returns a success status. On failure it says nothing was delivered and offers the email fallback.

To connect a form service, edit the `<form … data-endpoint="">` in both pages:

- **Formspree:** create a form at formspree.io, then `data-endpoint="https://formspree.io/f/YOUR_FORM_ID"`.
- **Web3Forms:** get an access key at web3forms.com, set `data-endpoint="https://api.web3forms.com/submit"` and add `<input type="hidden" name="access_key" value="YOUR_ACCESS_KEY">` inside the form.

Optionally also change the form's `action` (currently a `mailto:` fallback for visitors without JavaScript) to the same URL.

Tip: `contact.html?subject=programme` pre-selects "Request an awareness programme" (also `general`, `partnership`, `media`, `volunteering`).

## Deploy on Vercel

The site is hosted on Vercel from the GitHub repo [`MIMohit/pothikrit`](https://github.com/MIMohit/pothikrit).

1. In Vercel, **Add New… → Project** and import `MIMohit/pothikrit`.
2. **Framework Preset:** Other.
3. **Build Command:** leave empty / off (there is no build step). **Install Command:** none.
4. **Output Directory:** `.` (the repository root). **Root Directory:** leave as the repo root.
5. Deploy. Every push to `main` redeploys; pull requests get preview URLs.
6. Add the custom domain `pothikrit.org` under **Settings → Domains**.

`vercel.json` keeps this explicit (no build, output from the root), leaves `cleanUrls` off so the site's `.html` links keep working exactly as written, and adds security headers to every response (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`). Vercel serves `404.html` automatically for unknown paths.

Note: the original full-size images in the repo root (`logo.jpg`, `Soily.png`, …) are not used by the site but will be publicly reachable once deployed; move them out of the repo (or add a `.vercelignore`) if that matters.

## Other hosts

- **Netlify / Cloudflare Pages:** publish the repository root; `404.html` is picked up automatically.
- **GitHub Pages:** serve from the repository root. With a custom domain (pothikrit.org) everything works as-is. If served from a project sub-path (`user.github.io/repo/`), update the root-relative paths in `404.html`.
- If the final domain is not `https://pothikrit.org`, update the canonical / Open Graph URLs in each page's `<head>`, the JSON-LD in `index.html`, `robots.txt` and `sitemap.xml`.

## TODO

- [ ] Social links in the footer (Website, LinkedIn, Facebook) are `href="#"` placeholders — marked with a `TODO` comment in every page.
- [ ] Team photos missing for **Sumaya Yesmin, Sneha Chakma, Kuspean Dewan** (Digital Safety & Multidisciplinary Unit) and **Aong Ching Marma** (Community Outreach Unit); they currently show unit badges (DSU / COU). Add them in the admin panel.
- [ ] Legal text (Terms, Privacy Policy, Disclaimer) should be reviewed by a lawyer before launch.
- [ ] Connect the contact form to an endpoint (see above), if direct submissions are wanted.
- [ ] Researched content for digital-safety.html and know-your-rights.html (placeholders marked `<!-- CONTENT:… -->`).
- [ ] Set the admin panel environment variables in Vercel (see **Admin panel**).

## After editing CSS or JS

Browsers cache files in `assets/` for a day. After changing `styles.css`, `main.js` or `consent.js`, run `python3 tools/version-assets.py` and commit the updated HTML, so visitors get the new files straight away.
