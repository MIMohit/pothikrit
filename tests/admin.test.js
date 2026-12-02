"use strict";
// node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");

const ROOT = path.resolve(__dirname, "..");
const auth = require("../api/_lib/auth");
const { validate } = require("../api/_lib/schema");
const render = require("../api/_lib/render");
const { githubStore, blobSha } = require("../api/_lib/store");

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const content = (c) => JSON.parse(read("content/" + c + ".json"));

/* ---------- helpers ------------------------------------------------------ */
function setEnv(vars) {
  const saved = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  return () => { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
}

function call(handler, { method = "GET", url = "/", body, headers = {} } = {}) {
  const buf = body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
  const req = Readable.from(buf.length ? [buf] : []);
  Object.assign(req, { method, url, headers: Object.assign({ host: "localhost:3000", "content-type": "application/json" }, headers) });
  req.socket = { remoteAddress: "127.0.0.1" };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(data) { resolve({ status: this.statusCode, headers: this.headers, body: data ? JSON.parse(data) : null }); },
    };
    handler(req, res);
  });
}

test("titles with $ patterns and bad cookies or bodies do not break anything", async () => {
  const doc = validate("awareness", { posts: [{ slug: "a", title: "Pay $' now [x](https://a.org)", summary: "S" }] });
  const files = render.renderCollection("awareness", doc, doc, read, "2026-12-02");
  assert.match(files["awareness/a.html"], /<title>Pay \$&#39; now x — Pothikrit/);
  assert.match(files["awareness.html"], /<span class="programme__title">Pay \$&#39; now x<\/span>/);
});

const PASSWORD = "correct horse battery staple";
const HASH = auth.hashPassword(PASSWORD, { N: 1024 });
const ADMIN_ENV = { ADMIN_USERS: JSON.stringify({ rani: HASH }), SESSION_SECRET: "x".repeat(40) };

function freshHandlers() {
  for (const k of Object.keys(require.cache)) if (k.includes(path.join(ROOT, "api"))) delete require.cache[k];
  return {
    login: require("../api/login"), session: require("../api/session"),
    content: require("../api/content"), upload: require("../api/upload"),
  };
}

async function signIn(h) {
  const res = await call(h.login, { method: "POST", url: "/api/login", body: { username: "rani", password: PASSWORD }, headers: { "x-admin-request": "1" } });
  assert.equal(res.status, 200);
  return res.headers["set-cookie"].split(";")[0];
}

/* ---------- auth ----------------------------------------------------------- */
test("passwords verify and wrong ones fail", () => {
  assert.equal(auth.verifyPassword(PASSWORD, HASH), true);
  assert.equal(auth.verifyPassword("wrong", HASH), false);
  assert.equal(auth.verifyPassword(PASSWORD, "plain-text"), false);
});

test("session tokens reject tampering and expiry", () => {
  const restore = setEnv(ADMIN_ENV);
  try {
    const t = auth.sign({ u: "rani", exp: Date.now() + 60000 });
    assert.equal(auth.verifyToken(t).u, "rani");
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "admin", exp: Date.now() + 60000 })).toString("base64url") + "." + mac;
    assert.equal(auth.verifyToken(forged), null);
    assert.equal(auth.verifyToken(body + ".AAAA"), null);
    assert.equal(auth.verifyToken(auth.sign({ u: "rani", exp: Date.now() - 1 })), null);
  } finally { restore(); }
});

/* ---------- schema --------------------------------------------------------- */
test("validation blocks unsafe links, paths and slugs", () => {
  const item = { id: "a", title: "T", type: "Report", url: "javascript:alert(1)" };
  assert.throws(() => validate("research", { items: [item] }), /link/);
  assert.throws(() => validate("research", { items: [Object.assign({}, item, { url: "https://x.org", id: "Bad Id" })] }), /id/);
  const team = { groups: [{ name: "G", members: [{ name: "A", photo: "assets/../vercel.json" }] }] };
  assert.throws(() => validate("team", team), /assets folder/);
  const post = { slug: "a", title: "T", summary: "S" };
  assert.throws(() => validate("awareness", { posts: [post, post] }), /already used/);
  assert.equal(validate("research", { items: [Object.assign({}, item, { url: "https://example.org/a" })] }).items[0].url, "https://example.org/a");
});

test("existing content files are valid", () => {
  for (const c of ["team", "research", "awareness"]) validate(c, content(c));
});

/* ---------- rendering ------------------------------------------------------ */
test("team rendering escapes HTML", () => {
  const html = render.renderTeam(validate("team", { groups: [{ name: "<b>G</b>", members: [{ name: '<img src=x onerror=alert(1)>', role: "R" }] }] }));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});

test("story markdown renders headings, quotes, images and safe links only", () => {
  const html = render.renderBody("Lead para\n\n## Head\n\n> Quote\n\n![Alt](assets/x.webp \"Cap\")\n\n[ok](https://a.org) [bad](javascript:alert(1)) <script>x</script>");
  assert.match(html, /<p class="initiative__lead">Lead para<\/p>/);
  assert.match(html, /<h2>Head<\/h2>/);
  assert.match(html, /<blockquote class="initiative__quote"><p>Quote<\/p><\/blockquote>/);
  assert.match(html, /<img src="\/assets\/x.webp" alt="Alt"/);
  assert.match(html, /<a href="https:\/\/a.org" rel="noopener">ok<\/a>/);
  assert.ok(!html.includes("javascript:"));
  assert.ok(!html.includes("<script>"));
});

test("research page shows coming soon until something is published", () => {
  assert.match(render.renderResearch({ items: [] }), /Coming soon/);
  const doc = validate("research", { items: [{ id: "a", title: "Paper A", type: "Report", date: "2026-11-01", url: "assets/uploads/research/202611/a-1234abcd.pdf", published: true }] });
  const html = render.renderResearch(doc);
  assert.match(html, /Paper A/);
  assert.match(html, /Download PDF/);
  assert.match(html, /1 November 2026/);
});

test("awareness renders list, post pages and sitemap; removed posts are deleted", () => {
  const doc = validate("awareness", content("awareness"));
  const files = render.renderCollection("awareness", doc, { posts: [{ slug: "old-post" }] }, read, "2026-12-02");
  const page = files["awareness/kalenji-khasia-punji.html"];
  assert.match(page, /<h1 class="initiative__title" id="post-title">Every great journey begins with <em>a small step<\/em><\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/pothikrit.org\/awareness\/kalenji-khasia-punji">/);
  assert.ok(!/(src|href)="assets\//.test(page), "post page must use root-relative asset links");
  assert.match(page, /data-gallery/);
  assert.equal(files["awareness/old-post.html"], null);
  assert.match(files["awareness.html"], /href="\/awareness\/kalenji-khasia-punji"/);
  assert.match(files["sitemap.xml"], /<loc>https:\/\/pothikrit.org\/awareness\/kalenji-khasia-punji<\/loc>/);
  const none = render.renderCollection("awareness", { posts: [] }, doc, read, "2026-12-02");
  assert.match(none["awareness.html"], /Coming soon/);
  assert.ok(!none["sitemap.xml"].includes("/awareness/kalenji"));
});

test("committed pages match what the content renders to", () => {
  for (const c of ["team", "research", "awareness"]) {
    const doc = validate(c, content(c));
    const files = render.renderCollection(c, doc, doc, read, "2026-12-02");
    for (const p of Object.keys(files)) {
      if (p === "sitemap.xml" || files[p] === null) continue;
      assert.equal(files[p], read(p), p + " is out of date: run node tools/render-content.js");
    }
  }
});

/* ---------- API, local files ---------------------------------------------- */
function tempSite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pothikrit-"));
  for (const f of ["index.html", "research.html", "awareness.html", "sitemap.xml", "content/team.json", "content/research.json", "content/awareness.json", "awareness/kalenji-khasia-punji.html"]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  return dir;
}

test("API: login, edit team, conflicts, auth and CSRF checks (local files)", async () => {
  const dir = tempSite();
  const restore = setEnv(Object.assign({ CMS_LOCAL: "1", CMS_ROOT: dir, GITHUB_TOKEN: undefined, VERCEL: undefined }, ADMIN_ENV));
  try {
    const h = freshHandlers();
    const bad = await call(h.login, { method: "POST", body: { username: "rani", password: "nope" }, headers: { "x-admin-request": "1" } });
    assert.equal(bad.status, 401);
    const cookie = await signIn(h);
    assert.equal((await call(h.session, { headers: { cookie: "bad=%E0%A4%A; " + cookie } })).body.user, "rani");
    assert.equal((await call(h.login, { method: "POST", body: null, headers: { "x-admin-request": "1" } })).status, 400);
    const sess = await call(h.session, { headers: { cookie } });
    assert.deepEqual(sess.body, { configured: true, storage: "local", user: "rani" });

    assert.equal((await call(h.content, { url: "/api/content?c=team" })).status, 401);
    const got = await call(h.content, { url: "/api/content?c=team", headers: { cookie } });
    assert.equal(got.status, 200);
    const doc = got.body.doc;
    doc.groups[0].members.push({ name: "New Person", role: "Volunteer" });

    const noHeader = await call(h.content, { method: "PUT", url: "/api/content?c=team", body: { doc, version: got.body.version }, headers: { cookie } });
    assert.equal(noHeader.status, 403);
    const crossSite = await call(h.content, { method: "PUT", url: "/api/content?c=team", body: { doc, version: got.body.version }, headers: { cookie, "x-admin-request": "1", origin: "https://evil.example" } });
    assert.equal(crossSite.status, 403);

    const put = await call(h.content, { method: "PUT", url: "/api/content?c=team", body: { doc, version: got.body.version }, headers: { cookie, "x-admin-request": "1", origin: "http://localhost:3000" } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /<p class="member__name">New Person<\/p>/);
    assert.equal(put.body.version, blobSha(fs.readFileSync(path.join(dir, "content/team.json"))));

    const stale = await call(h.content, { method: "PUT", url: "/api/content?c=team", body: { doc, version: got.body.version }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(stale.status, 409);

    // Upload a tiny WebP and use it in a post; then delete the Kalenji post.
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(8)]);
    const up = await call(h.upload, { method: "POST", body: { collection: "awareness", name: "Photo 1.JPG", type: "image/webp", data: webp.toString("base64") }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.match(up.body.path, /^assets\/uploads\/awareness\/\d{6}\/photo-1-[0-9a-f]{8}\.webp$/);
    assert.ok(fs.existsSync(path.join(dir, up.body.path)));
    const fake = await call(h.upload, { method: "POST", body: { collection: "awareness", name: "x", type: "image/webp", data: Buffer.from("<html>").toString("base64") }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(fake.status, 415);

    const aw = await call(h.content, { url: "/api/content?c=awareness", headers: { cookie } });
    const posts = [{ slug: "school-visit", title: "School visit", summary: "We visited a school.", cover: { src: up.body.path, thumb: up.body.path, alt: "Pupils", width: 800, height: 600 }, body: "Hello", gallery: [] }];
    const put2 = await call(h.content, { method: "PUT", url: "/api/content?c=awareness", body: { doc: { posts }, version: aw.body.version, uploads: [up.body] }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(put2.status, 200, JSON.stringify(put2.body));
    assert.ok(fs.existsSync(path.join(dir, "awareness/school-visit.html")));
    assert.ok(!fs.existsSync(path.join(dir, "awareness/kalenji-khasia-punji.html")));
    assert.match(fs.readFileSync(path.join(dir, "awareness.html"), "utf8"), /School visit/);

    const invalid = await call(h.content, { method: "PUT", url: "/api/content?c=awareness", body: { doc: { posts: [{ slug: "x", title: "", summary: "s" }] }, version: put2.body.version }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(invalid.status, 400);
    assert.match(invalid.body.error, /title is required/);
  } finally { restore(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("API: not configured means no login", async () => {
  const restore = setEnv({ ADMIN_USERS: undefined, SESSION_SECRET: undefined });
  try {
    const h = freshHandlers();
    const res = await call(h.login, { method: "POST", body: { username: "a", password: "b" }, headers: { "x-admin-request": "1" } });
    assert.equal(res.status, 503);
    assert.equal((await call(h.session)).body.configured, false);
  } finally { restore(); }
});

test("API: login is throttled after repeated failures", async () => {
  const restore = setEnv(ADMIN_ENV);
  try {
    const h = freshHandlers();
    const headers = { "x-admin-request": "1", "x-forwarded-for": "203.0.113.9" };
    for (let i = 0; i < 5; i++) assert.equal((await call(h.login, { method: "POST", body: { username: "rani", password: "x" }, headers })).status, 401);
    assert.equal((await call(h.login, { method: "POST", body: { username: "rani", password: PASSWORD }, headers })).status, 429);
  } finally { restore(); }
});

/* ---------- GitHub store against a fake GitHub ---------------------------- */
function fakeGitHub(files) {
  const blobs = {}, trees = {}, commits = {};
  let n = 0;
  const id = () => (++n).toString(16).padStart(40, "0");
  const treeId = id();
  trees[treeId] = Object.assign({}, files);
  let head = id();
  commits[head] = { tree: treeId };
  const calls = [];
  const json = (status, data) => ({ ok: status < 300, status, json: async () => data });
  async function fetchImpl(url, opts) {
    const u = new URL(url);
    const p = u.pathname.replace("/repos/MIMohit/pothikrit", "");
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push(opts.method + " " + p);
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    if (opts.method === "GET" && p === "/git/ref/heads/main") return json(200, { object: { sha: head } });
    if (opts.method === "GET" && p.startsWith("/contents/")) {
      const file = decodeURIComponent(p.slice(10));
      const tree = trees[commits[u.searchParams.get("ref")].tree];
      if (!(file in tree)) return json(404, {});
      return json(200, { content: Buffer.from(tree[file]).toString("base64"), sha: blobSha(tree[file]) });
    }
    if (opts.method === "GET" && p.startsWith("/git/commits/")) return json(200, { tree: { sha: commits[p.slice(13)].tree } });
    if (opts.method === "POST" && p === "/git/blobs") { const s = id(); blobs[s] = Buffer.from(body.content, "base64"); return json(201, { sha: s }); }
    if (opts.method === "POST" && p === "/git/trees") {
      const t = Object.assign({}, trees[body.base_tree]);
      for (const e of body.tree) {
        if (e.sha === null) {
          if (!(e.path in t)) return json(422, { message: "GitRPC::BadObjectState" }); // like GitHub
          delete t[e.path];
        } else t[e.path] = e.content !== undefined ? e.content : blobs[e.sha];
      }
      const s = id(); trees[s] = t; return json(201, { sha: s });
    }
    if (opts.method === "POST" && p === "/git/commits") { const s = id(); commits[s] = { tree: body.tree, parents: body.parents, message: body.message }; return json(201, { sha: s }); }
    if (opts.method === "PATCH" && p === "/git/refs/heads/main") {
      if (commits[body.sha].parents[0] !== head) return json(422, { message: "Update is not a fast forward" });
      head = body.sha; return json(200, {});
    }
    return json(500, { message: "unexpected " + opts.method + " " + p });
  }
  return { fetchImpl, calls, tree: () => trees[commits[head].tree], commit: () => commits[head], moveHead() { const s = id(); commits[s] = { tree: commits[head].tree, parents: [head] }; head = s; } };
}

test("GitHub store: a save is one commit with the content, pages and uploads", async () => {
  const site = {};
  for (const f of ["index.html", "research.html", "awareness.html", "sitemap.xml", "content/team.json", "content/research.json", "content/awareness.json"]) site[f] = read(f);
  const gh = fakeGitHub(site);
  const restore = setEnv(Object.assign({ GITHUB_TOKEN: "test-token", GITHUB_REPO: "MIMohit/pothikrit", GITHUB_BRANCH: "main", CMS_LOCAL: undefined }, ADMIN_ENV));
  const realFetch = global.fetch;
  global.fetch = gh.fetchImpl;
  try {
    const h = freshHandlers();
    const cookie = await signIn(h);
    const got = await call(h.content, { url: "/api/content?c=research", headers: { cookie } });
    assert.equal(got.status, 200);
    const pdf = Buffer.from("%PDF-1.4 test");
    const up = await call(h.upload, { method: "POST", body: { collection: "research", name: "Brief.pdf", type: "application/pdf", data: pdf.toString("base64") }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(up.status, 200);
    const doc = { items: [{ id: "brief", title: "Cyber safety brief", type: "Policy brief", date: "2026-12-01", url: up.body.path, published: true }] };
    const put = await call(h.content, { method: "PUT", url: "/api/content?c=research", body: { doc, version: got.body.version, uploads: [up.body] }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    const tree = gh.tree();
    assert.match(String(tree["research.html"]), /Cyber safety brief/);
    assert.equal(String(tree[up.body.path]), "%PDF-1.4 test");
    assert.match(gh.commit().message, /Admin: update research & publications \(rani\)/);
    assert.equal(put.body.version, blobSha(tree["content/research.json"]));

    // Someone else pushes between our read and our ref update -> 409, nothing lost.
    const got2 = await call(h.content, { url: "/api/content?c=research", headers: { cookie } });
    const realPatch = gh.fetchImpl;
    global.fetch = async (url, opts) => { if (opts.method === "PATCH") gh.moveHead(); return realPatch(url, opts); };
    const raced = await call(h.content, { method: "PUT", url: "/api/content?c=research", body: { doc: { items: [] }, version: got2.body.version }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(raced.status, 409);
    assert.match(String(gh.tree()["research.html"]), /Cyber safety brief/);

    // Drafts have no page: adding one, saving again, then deleting it must not try to delete a missing file.
    global.fetch = gh.fetchImpl;
    let aw = await call(h.content, { url: "/api/content?c=awareness", headers: { cookie } });
    const draft = { slug: "draft-visit", title: "Draft", summary: "Not yet.", published: false };
    const withDraft = { posts: aw.body.doc.posts.concat([draft]) };
    for (let i = 0; i < 2; i++) {
      const r = await call(h.content, { method: "PUT", url: "/api/content?c=awareness", body: { doc: withDraft, version: aw.body.version }, headers: { cookie, "x-admin-request": "1" } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      aw = { body: { version: r.body.version } };
    }
    assert.ok(!("awareness/draft-visit.html" in gh.tree()));
    const del = await call(h.content, { method: "PUT", url: "/api/content?c=awareness", body: { doc: { posts: withDraft.posts.slice(0, -1) }, version: aw.body.version }, headers: { cookie, "x-admin-request": "1" } });
    assert.equal(del.status, 200, JSON.stringify(del.body));
  } finally { global.fetch = realFetch; restore(); }
});
