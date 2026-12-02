#!/usr/bin/env node
"use strict";
// Local preview of the whole site including /admin and /api, like Vercel does it.
//   ADMIN_USERS='{"admin":"<hash>"}' SESSION_SECRET=... node tools/dev-server.js [port]
// Without GITHUB_TOKEN, saves are written to the files in this checkout (CMS_LOCAL mode).
const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const port = Number(process.argv[2] || process.env.PORT || 3000);
if (!process.env.GITHUB_TOKEN) process.env.CMS_LOCAL = "1";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".pdf": "application/pdf",
  ".xml": "application/xml", ".txt": "text/plain", ".ico": "image/x-icon" };

function resolveStatic(urlPath) {
  const clean = decodeURIComponent(urlPath).replace(/\/+$/, "") || "/";
  const base = path.join(root, clean);
  if (base !== root && !base.startsWith(root + path.sep)) return null;
  const candidates = clean === "/" ? [path.join(root, "index.html")] : [base, base + ".html", path.join(base, "index.html")];
  return candidates.find(function (f) { return fs.existsSync(f) && fs.statSync(f).isFile(); }) || null;
}

http.createServer(async function (req, res) {
  const url = new URL(req.url, "http://localhost");
  const api = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (api && fs.existsSync(path.join(root, "api", api[1] + ".js"))) {
    req.query = Object.fromEntries(url.searchParams);
    return require(path.join(root, "api", api[1] + ".js"))(req, res);
  }
  if (url.pathname.startsWith("/api/")) { res.statusCode = 404; return res.end("Not found"); }
  const file = resolveStatic(url.pathname);
  if (!file) {
    res.statusCode = 404;
    res.setHeader("Content-Type", TYPES[".html"]);
    return res.end(fs.readFileSync(path.join(root, "404.html")));
  }
  res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  fs.createReadStream(file).pipe(res);
}).listen(port, function () {
  console.log("Pothikrit dev server on http://localhost:" + port + "  (admin: /admin, storage: " + (process.env.GITHUB_TOKEN ? "GitHub" : "local files") + ")");
});
