"use strict";
// GET  /api/content?c=team|research|awareness  -> { doc, version }
// PUT  /api/content?c=...  { doc, version, uploads: [{ path, sha }] }  -> validates, re-renders, commits.
const auth = require("./_lib/auth");
const { getStore, blobSha } = require("./_lib/store");
const { validate, COLLECTIONS } = require("./_lib/schema");
const render = require("./_lib/render");
const { handler, readJson, query, send, HttpError } = require("./_lib/http");

const UPLOAD_PATH = /^assets\/uploads\/[a-z]+\/\d{6}\/[a-z0-9-]+\.(webp|jpg|png|pdf)$/;
const LABELS = { team: "team", research: "research & publications", awareness: "awareness programmes" };

function store() {
  const s = getStore();
  if (!s) throw new HttpError(503, "Saving is not configured yet (GITHUB_TOKEN is missing). See the README.");
  return s;
}

module.exports = handler(["GET", "PUT"], async function (req, res) {
  const user = auth.requireAdmin(req);
  const collection = query(req).c;
  if (!COLLECTIONS.includes(collection)) throw new HttpError(400, "Unknown section.");
  const s = store();
  const docPath = "content/" + collection + ".json";

  if (req.method === "GET") {
    const head = await s.head();
    const files = await s.read([docPath], head);
    if (!files[docPath]) throw new HttpError(500, docPath + " is missing from the site.");
    return send(res, 200, { doc: JSON.parse(files[docPath].text), version: files[docPath].sha });
  }

  const body = await readJson(req, 1024 * 1024);
  const doc = validate(collection, body.doc);
  const uploads = Array.isArray(body.uploads) ? body.uploads : [];
  if (uploads.length > 100) throw new HttpError(400, "Too many new files in one save.");
  uploads.forEach(function (u) {
    if (!u || !UPLOAD_PATH.test(String(u.path)) || !/^[0-9a-f]{40}$/.test(String(u.sha))) throw new HttpError(400, "Bad upload reference.");
  });

  const head = await s.head();
  const inputs = render.inputsFor(collection);
  const files = await s.read([docPath].concat(inputs), head);
  if (!files[docPath]) throw new HttpError(500, docPath + " is missing from the site.");
  if (files[docPath].sha !== body.version) {
    throw new HttpError(409, "Someone else changed this section since you opened it. Reload to see their changes, then try again.");
  }
  const previous = JSON.parse(files[docPath].text);
  const today = new Date().toISOString().slice(0, 10);
  const changes = render.renderCollection(collection, doc, previous, function (p) {
    if (!files[p]) throw new HttpError(500, p + " is missing from the site.");
    return files[p].text;
  }, today);
  // Only keep uploads the saved content actually uses.
  const text = changes[docPath];
  const blobs = uploads.filter(function (u) { return text.includes('"' + u.path + '"') || text.includes("(" + u.path); });
  const commit = await s.commit(head, changes, blobs, "Admin: update " + LABELS[collection] + " (" + user + ")", user);
  send(res, 200, { ok: true, commit: commit, version: blobSha(text), doc: doc });
});
