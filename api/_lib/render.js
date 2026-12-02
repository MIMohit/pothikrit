"use strict";
// Turns the content documents into the site's static HTML.
// Pages keep their hand-written layout; only the regions between
// <!-- cms:NAME --> and <!-- /cms:NAME --> markers are regenerated.

const SITE = "https://pothikrit.org";

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function assetUrl(path) { return "/" + String(path).replace(/^\/+/, ""); }

function safeHref(url) {
  const u = String(url || "").trim();
  if (/^assets\//.test(u)) return assetUrl(u);
  if (/^(https?:|mailto:|tel:)/i.test(u) || /^\/(?!\/)/.test(u) || /^#/.test(u)) return u;
  return "";
}

// Inline formatting on already-escaped text: **bold**, *italic*, [text](url).
function inline(text) {
  let out = esc(text);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, url) {
    const href = safeHref(url.replace(/&amp;/g, "&"));
    if (!href) return label;
    const external = /^https?:/i.test(href);
    return '<a href="' + esc(href) + '"' + (external ? ' rel="noopener"' : "") + ">" + label + "</a>";
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  return out;
}

function plain(text) { return String(text || "").replace(/\*\*?([^*]+)\*\*?/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); }

function formatDate(iso) {
  if (!iso) return "";
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const [y, m, d] = iso.split("-").map(Number);
  return d + " " + months[m - 1] + " " + y;
}

function replaceRegion(html, name, inner, file) {
  const start = "<!-- cms:" + name + " -->";
  const end = "<!-- /cms:" + name + " -->";
  const a = html.indexOf(start);
  const b = html.indexOf(end);
  if (a < 0 || b < a) throw new Error("Missing " + start + " markers in " + file + ".");
  return html.slice(0, a + start.length) + "\n" + inner + "\n" + html.slice(b);
}

function img(attrs) {
  return "<img " + Object.keys(attrs).filter(function (k) { return attrs[k] !== "" && attrs[k] != null && attrs[k] !== false; })
    .map(function (k) { return attrs[k] === true ? k : k + '="' + esc(attrs[k]) + '"'; }).join(" ") + ">";
}

/* ---------- Team (index.html) ---------------------------------------------- */
function initials(name) {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 3).map(function (w) { return w[0]; }).join("").toUpperCase();
}

function renderTeam(team) {
  const out = [];
  out.push('    <div class="section-head reveal">');
  out.push('      <div>');
  out.push('        <p class="eyebrow">Our people</p>');
  out.push('        <h2 class="h2" id="people-title">Team</h2>');
  out.push('      </div>');
  if (team.meta) out.push('      <p class="section-head__meta">' + esc(team.meta) + '</p>');
  out.push('    </div>');
  team.groups.forEach(function (g) {
    out.push("");
    out.push('    <div class="team-group reveal">');
    out.push('      <h3 class="team-group__label">' + esc(g.name) + '</h3>');
    out.push('      <ul class="team-list">');
    g.members.forEach(function (m) {
      const media = m.photo
        ? img({ class: "member__photo", src: assetUrl(m.photo), alt: "Portrait of " + m.name, width: 84, height: 84, loading: "lazy", style: "object-position:" + m.photoPosition })
        : '<span class="member__badge" role="img" aria-label="' + esc(m.badgeLabel || m.role || m.name) + '">' + esc(m.badge || initials(m.name)) + "</span>";
      out.push('        <li class="member">' + media + '<p class="member__name">' + esc(m.name) + '</p>' +
        (m.role ? '<p class="member__role">' + esc(m.role) + "</p>" : "") + "</li>");
    });
    out.push("      </ul>");
    out.push("    </div>");
  });
  return out.join("\n");
}

/* ---------- Coming-soon block (shared) ------------------------------------- */
function soon(text, primary) {
  return [
    '<section class="section soon" aria-labelledby="soon-title">',
    '  <div class="container soon__inner">',
    '    <p class="soon__ornament" aria-hidden="true"><span></span></p>',
    '    <h2 class="soon__title" id="soon-title">Coming soon</h2>',
    '    <p class="soon__text">' + esc(text) + '</p>',
    '    <div class="soon__actions">',
    '      ' + primary,
    '      <a class="btn btn--line btn--lg" href="/#about">About Pothikrit</a>',
    '    </div>',
    '  </div>',
    '</section>',
  ].join("\n");
}

/* ---------- Research & Publications (research.html) ------------------------ */
function byDateDesc(a, b) { return (b.date || "").localeCompare(a.date || ""); }

function renderResearch(doc) {
  const items = doc.items.filter(function (i) { return i.published; }).sort(byDateDesc);
  if (!items.length) {
    return soon("We are preparing this section. In the meantime, get in touch and we will keep you informed.",
      '<a class="btn btn--green btn--lg" href="/contact?subject=general">Get notified — contact us →</a>');
  }
  const out = [
    '<section class="section" aria-labelledby="pubs-title">',
    '  <div class="container">',
    '    <div class="section-head">',
    '      <div>',
    '        <p class="eyebrow">Library</p>',
    '        <h2 class="h2" id="pubs-title">Latest <em>publications</em></h2>',
    '      </div>',
    '      <p class="section-head__aside">Our research, policy briefs and reports on digital rights, cyber safety and the law in Bangladesh.</p>',
    '    </div>',
    '    <ol class="pubs">',
  ];
  items.forEach(function (it) {
    const href = safeHref(it.url);
    const isPdf = /\.pdf$/i.test(it.url);
    const meta = '<span class="pub__type">' + esc(it.type) + "</span>" + (it.date ? '<time datetime="' + esc(it.date) + '">' + esc(formatDate(it.date)) + "</time>" : "");
    const title = href ? '<a href="' + esc(href) + '"' + (/^https?:/i.test(href) ? ' rel="noopener"' : "") + ">" + esc(it.title) + "</a>" : esc(it.title);
    out.push('      <li class="pub" id="' + esc(it.id) + '">');
    out.push('        <p class="pub__meta">' + meta + "</p>");
    out.push('        <h3 class="pub__title">' + title + "</h3>");
    if (it.authors) out.push('        <p class="pub__authors">' + esc(it.authors) + "</p>");
    if (it.summary) out.push('        <p class="pub__summary">' + esc(it.summary) + "</p>");
    if (href) out.push('        <a class="link-arrow" href="' + esc(href) + '"' + (/^https?:/i.test(href) ? ' rel="noopener"' : "") + ">" + (isPdf ? "Download PDF →" : "Read more →") + "</a>");
    out.push("      </li>");
  });
  out.push("    </ol>", "  </div>", "</section>");
  return out.join("\n");
}

/* ---------- Awareness programmes ------------------------------------------- */
function published(doc) { return doc.posts.filter(function (p) { return p.published; }); }

function numbered(doc) {
  return published(doc).map(function (p, i) { return { post: p, n: String(i + 1).padStart(2, "0") }; });
}

function eyebrow(entry) {
  return "Initiative " + entry.n + (entry.post.date ? " · " + formatDate(entry.post.date) : "");
}

function renderAwarenessList(doc) {
  const entries = numbered(doc).reverse();
  if (!entries.length) {
    return soon("We are preparing this section. In the meantime, get in touch and we will keep you informed.",
      '<a class="btn btn--green btn--lg" href="/contact?subject=programme">Request a session →</a>');
  }
  const out = [
    '<section class="section" aria-labelledby="programmes-title">',
    '  <div class="container">',
    '    <div class="section-head">',
    '      <div>',
    '        <p class="eyebrow">Programmes</p>',
    '        <h2 class="h2" id="programmes-title">Stories from <em>the field</em></h2>',
    '      </div>',
    '      <p class="section-head__aside">What we did, who we met and what we learned at each awareness session.</p>',
    '    </div>',
    '    <ul class="programmes">',
  ];
  entries.forEach(function (e) {
    const p = e.post;
    const cover = p.cover || p.gallery[0];
    out.push('      <li class="programme">');
    out.push('        <a class="programme__link" href="/awareness/' + esc(p.slug) + '">');
    if (cover) out.push("          " + img({ class: "programme__img", src: assetUrl(cover.thumb || cover.src), alt: "", width: 800, height: 600, loading: "lazy", decoding: "async" }));
    out.push('          <span class="programme__body">');
    out.push('            <span class="programme__meta">' + esc(eyebrow(e)) + (p.location ? " · " + esc(p.location) : "") + "</span>");
    out.push('            <span class="programme__title">' + inline(p.title.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")) + "</span>"); // no links inside the card link
    out.push('            <span class="programme__summary">' + esc(p.summary) + "</span>");
    out.push('            <span class="programme__more">Read the story →</span>');
    out.push("          </span>");
    out.push("        </a>");
    out.push("      </li>");
  });
  out.push("    </ul>", "  </div>", "</section>");
  return out.join("\n");
}

function figure(image, cls) {
  const portrait = image.width && image.height && image.height > image.width;
  const attrs = { src: assetUrl(image.src), alt: image.alt, loading: "lazy", decoding: "async" };
  if (image.width && image.height) { attrs.width = image.width; attrs.height = image.height; }
  return '<figure class="' + cls + (portrait ? " initiative__figure--portrait" : "") + '">' + img(attrs) +
    (image.caption ? "<figcaption>" + esc(image.caption) + "</figcaption>" : "") + "</figure>";
}

// Story text: blank-line separated blocks. "## Heading", "> Quote", "![alt](path "caption")", else paragraphs.
function renderBody(md, gallery) {
  const known = {};
  (gallery || []).forEach(function (g) { known[g.src] = g; });
  let first = true;
  return String(md || "").split(/\n\s*\n/).map(function (block) {
    block = block.trim();
    if (!block) return "";
    let m;
    if ((m = block.match(/^#{2,3}\s+(.+)$/))) return "<h2>" + inline(m[1]) + "</h2>";
    if (/^>\s?/.test(block)) {
      const text = block.split("\n").map(function (l) { return l.replace(/^>\s?/, ""); }).join(" ");
      return '<blockquote class="initiative__quote"><p>' + inline(text) + "</p></blockquote>";
    }
    if ((m = block.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/))) {
      const src = m[2].replace(/^\//, "");
      if (!/^assets\/[A-Za-z0-9._\/-]+$/.test(src) || src.includes("..")) return "";
      const meta = known[src] || {};
      return figure({ src: src, alt: m[1], caption: m[3] || "", width: meta.width, height: meta.height }, "initiative__figure");
    }
    const html = "<p" + (first ? ' class="initiative__lead"' : "") + ">" + inline(block.replace(/\n/g, " ")) + "</p>";
    first = false;
    return html;
  }).filter(Boolean).join("\n      ");
}

function renderPostMain(entry) {
  const p = entry.post;
  const facts = [["Where", p.location], ["Who", p.audience], ["Focus", p.focus], ["When", formatDate(p.date)]]
    .filter(function (f) { return f[1]; })
    .map(function (f) { return "<div><dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd></div>"; });
  const out = [
    '<main id="main">',
    '<article class="initiative" aria-labelledby="post-title">',
    '  <header class="section initiative__head initiative__head--post">',
    '    <div class="container">',
    '      <p class="initiative__back"><a href="/awareness">← All awareness programmes</a></p>',
    '      <p class="eyebrow">' + esc(eyebrow(entry)) + "</p>",
    '      <h1 class="initiative__title" id="post-title">' + inline(p.title) + "</h1>",
  ];
  if (p.subtitle) out.push('      <p class="initiative__sub">' + inline(p.subtitle) + "</p>");
  if (facts.length) out.push('      <dl class="initiative__facts">' + facts.join("") + "</dl>");
  out.push("    </div>", "  </header>");
  if (p.cover) {
    out.push('  <figure class="initiative__cover container">' +
      img({ src: assetUrl(p.cover.src), alt: p.cover.alt, width: p.cover.width || "", height: p.cover.height || "", fetchpriority: "high" }) +
      (p.cover.caption ? "<figcaption>" + esc(p.cover.caption) + "</figcaption>" : "") + "</figure>");
  }
  if (p.body) {
    out.push('  <div class="section initiative__body-wrap">');
    out.push('    <div class="container initiative__body">');
    out.push("      " + renderBody(p.body, [p.cover].concat(p.gallery).filter(Boolean)));
    out.push("    </div>", "  </div>");
  }
  if (p.gallery.length) {
    out.push('  <section class="section section--sand gallery-section" aria-labelledby="gallery-title">');
    out.push('    <div class="container">');
    out.push('      <div class="section-head">');
    out.push('        <div>');
    out.push('          <p class="eyebrow">Photographs</p>');
    out.push('          <h2 class="h2" id="gallery-title">From the <em>day</em></h2>');
    out.push("        </div>");
    out.push('        <p class="section-head__aside">Select a photo to see it larger.</p>');
    out.push("      </div>");
    out.push('      <ul class="gallery" data-gallery>');
    p.gallery.forEach(function (g, i) {
      const portrait = g.width && g.height && g.height > g.width;
      const big = p.gallery.length >= 5; // a large first tile only looks right in a fuller grid
      const cls = "gallery__item" + (big && i === 0 ? " gallery__item--feature" : big && portrait ? " gallery__item--tall" : "");
      out.push('        <li class="' + cls + '"><a href="' + esc(assetUrl(g.src)) + '">' +
        img({ src: assetUrl(g.thumb || g.src), alt: g.alt, loading: "lazy", decoding: "async" }) + "</a></li>");
    });
    out.push("      </ul>", "    </div>", "  </section>");
  }
  out.push("</article>");
  out.push(
    "",
    '<section class="section soon" aria-labelledby="next-title">',
    '  <div class="container soon__inner">',
    '    <p class="soon__ornament" aria-hidden="true"><span></span></p>',
    '    <h2 class="initiative__next-title" id="next-title">Bring a session to <em>your community</em></h2>',
    '    <p class="soon__text">We run awareness sessions for schools, campuses and communities, within our available resources. Tell us about your group and we will get back to you.</p>',
    '    <div class="soon__actions">',
    '      <a class="btn btn--green btn--lg" href="/contact?subject=programme">Request a session →</a>',
    '      <a class="btn btn--line btn--lg" href="/awareness">All programmes</a>',
    "    </div>",
    "  </div>",
    "</section>",
    "</main>"
  );
  if (p.gallery.length) {
    out.push(
      "",
      '<dialog class="lightbox" aria-label="Photo viewer">',
      '  <figure class="lightbox__figure">',
      '    <img class="lightbox__img" alt="">',
      '    <figcaption class="lightbox__caption"></figcaption>',
      "  </figure>",
      '  <button class="lightbox__btn lightbox__close" type="button" aria-label="Close">×</button>',
      '  <button class="lightbox__btn lightbox__prev" type="button" aria-label="Previous photo">‹</button>',
      '  <button class="lightbox__btn lightbox__next" type="button" aria-label="Next photo">›</button>',
      '  <p class="lightbox__count" aria-live="polite"></p>',
      "</dialog>"
    );
  }
  return out.join("\n");
}

// Builds a full post page from awareness.html's shell (head, header, footer).
function renderPostPage(entry, shell) {
  const p = entry.post;
  const url = SITE + "/awareness/" + p.slug;
  const title = plain(p.title) + " — Pothikrit (পথিকৃৎ)";
  const desc = p.summary.replace(/\s+/g, " ");
  const share = p.cover || p.gallery[0];
  const headEnd = shell.indexOf("</head>");
  const mainStart = shell.indexOf('<main id="main">');
  const mainEnd = shell.indexOf("</main>");
  if (headEnd < 0 || mainStart < 0 || mainEnd < 0) throw new Error("awareness.html does not have the expected layout.");
  let head = shell.slice(0, headEnd);
  const setMeta = function (re, value) { head = head.replace(re, function (m, a, b) { return a + esc(value) + b; }); };
  head = head.replace(/<title>[^<]*<\/title>/, function () { return "<title>" + esc(title) + "</title>"; });
  setMeta(/(<meta name="description" content=")[^"]*(">)/, desc);
  setMeta(/(<link rel="canonical" href=")[^"]*(">)/, url);
  setMeta(/(<meta property="og:type" content=")[^"]*(">)/, "article");
  setMeta(/(<meta property="og:title" content=")[^"]*(">)/, title);
  setMeta(/(<meta property="og:description" content=")[^"]*(">)/, desc);
  setMeta(/(<meta property="og:url" content=")[^"]*(">)/, url);
  setMeta(/(<meta name="twitter:title" content=")[^"]*(">)/, title);
  setMeta(/(<meta name="twitter:description" content=")[^"]*(">)/, desc);
  if (share) {
    const shareUrl = SITE + assetUrl(share.src);
    setMeta(/(<meta property="og:image" content=")[^"]*(">)/, shareUrl);
    setMeta(/(<meta name="twitter:image" content=")[^"]*(">)/, shareUrl);
    setMeta(/(<meta property="og:image:alt" content=")[^"]*(">)/, share.alt);
    head = head.replace(/<meta property="og:image:width" content="[^"]*">\n?/, "").replace(/<meta property="og:image:height" content="[^"]*">\n?/, "");
  }
  head = head.replace(/<!-- TODO: canonical[^>]*-->\n?/, "");
  const header = shell.slice(headEnd, mainStart);
  const footer = shell.slice(shell.indexOf("\n", mainEnd) + 1).replace(/\n<dialog class="lightbox"[\s\S]*?<\/dialog>\n/, "\n");
  const page = head + header + renderPostMain(entry) + "\n" + footer;
  // The page lives one level down (/awareness/slug), so make relative asset links root-relative.
  return page.replace(/(\s(?:src|href)=")assets\//g, "$1/assets/");
}

/* ---------- Sitemap -------------------------------------------------------- */
function renderSitemap(xml, doc, today) {
  let out = xml.replace(/\n?\s*<url><loc>https:\/\/pothikrit\.org\/awareness\/[^<]+<\/loc>[^\n]*<\/url>/g, "");
  const lines = published(doc).map(function (p) {
    return "  <url><loc>" + SITE + "/awareness/" + p.slug + "</loc><lastmod>" + (p.date || today) + "</lastmod><priority>0.6</priority></url>";
  });
  if (lines.length) out = out.replace("</urlset>", lines.join("\n") + "\n</urlset>");
  return out;
}

/* ---------- Entry point ---------------------------------------------------- */
// Which existing files a save of `collection` needs to read.
function inputsFor(collection) {
  if (collection === "team") return ["index.html"];
  if (collection === "research") return ["research.html"];
  return ["awareness.html", "sitemap.xml"];
}

// Returns { path: newText | null (delete) } for everything a save changes.
function renderCollection(collection, doc, previousDoc, read, today) {
  const files = {};
  files["content/" + collection + ".json"] = JSON.stringify(doc, null, 2) + "\n";
  if (collection === "team") {
    files["index.html"] = replaceRegion(read("index.html"), "team", renderTeam(doc), "index.html");
  } else if (collection === "research") {
    files["research.html"] = replaceRegion(read("research.html"), "research", renderResearch(doc), "research.html");
  } else {
    const shell = read("awareness.html");
    files["awareness.html"] = replaceRegion(shell, "awareness", renderAwarenessList(doc), "awareness.html");
    const live = {};
    numbered(doc).forEach(function (e) {
      live[e.post.slug] = true;
      files["awareness/" + e.post.slug + ".html"] = renderPostPage(e, files["awareness.html"]);
    });
    // Only pages that exist (previously published posts) can be deleted.
    ((previousDoc && previousDoc.posts) || []).forEach(function (p) {
      if (p.published !== false && !live[p.slug]) files["awareness/" + p.slug + ".html"] = null;
    });
    files["sitemap.xml"] = renderSitemap(read("sitemap.xml"), doc, today);
  }
  return files;
}

module.exports = { esc, inline, renderBody, renderTeam, renderResearch, renderAwarenessList, renderPostPage, renderCollection, inputsFor, replaceRegion };
