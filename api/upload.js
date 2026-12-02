"use strict";
// POST /api/upload { collection, name, type, data(base64) } -> { path, sha }
// Production: stores a Git blob; the file is committed with the next save that uses it.
const crypto = require("crypto");
const auth = require("./_lib/auth");
const { getStore } = require("./_lib/store");
const { COLLECTIONS } = require("./_lib/schema");
const { handler, readJson, send, HttpError } = require("./_lib/http");

const TYPES = {
  "image/webp": { ext: "webp", max: 3 * 1024 * 1024, magic: function (b) { return b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WEBP"; } },
  "image/jpeg": { ext: "jpg", max: 3 * 1024 * 1024, magic: function (b) { return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; } },
  "image/png": { ext: "png", max: 3 * 1024 * 1024, magic: function (b) { return b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])); } },
  "application/pdf": { ext: "pdf", max: 3 * 1024 * 1024, magic: function (b) { return b.slice(0, 5).toString("latin1") === "%PDF-"; } },
};

function safeName(name) {
  return String(name || "file").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "file";
}

module.exports = handler(["POST"], async function (req, res) {
  auth.requireAdmin(req);
  const store = getStore();
  if (!store) throw new HttpError(503, "Saving is not configured yet (GITHUB_TOKEN is missing).");
  const body = await readJson(req, 4.4 * 1024 * 1024);
  if (!COLLECTIONS.includes(body.collection)) throw new HttpError(400, "Unknown section.");
  const type = TYPES[body.type];
  if (!type) throw new HttpError(415, "Only WebP, JPEG, PNG images and PDF files can be uploaded.");
  const buf = Buffer.from(String(body.data || ""), "base64");
  if (!buf.length) throw new HttpError(400, "The file is empty.");
  if (buf.length > type.max) throw new HttpError(413, "The file is too large (max 3 MB).");
  if (!type.magic(buf)) throw new HttpError(415, "The file does not match its type.");
  const month = new Date().toISOString().slice(0, 7).replace("-", "");
  const p = "assets/uploads/" + body.collection + "/" + month + "/" + safeName(body.name) + "-" + crypto.randomBytes(4).toString("hex") + "." + type.ext;
  const sha = await store.putBlob(buf, p);
  send(res, 200, { path: p, sha: sha });
});
