#!/usr/bin/env node
"use strict";
// Re-generates the pages from content/*.json in this checkout, exactly as an admin save would.
//   node tools/render-content.js            all sections
//   node tools/render-content.js team       one section
const fs = require("fs");
const path = require("path");
const { validate, COLLECTIONS } = require("../api/_lib/schema");
const { renderCollection } = require("../api/_lib/render");

const root = path.resolve(__dirname, "..");
const read = function (p) { return fs.readFileSync(path.join(root, p), "utf8"); };
const which = process.argv.slice(2).length ? process.argv.slice(2) : COLLECTIONS;
const today = new Date().toISOString().slice(0, 10);

which.forEach(function (c) {
  const doc = validate(c, JSON.parse(read("content/" + c + ".json")));
  const files = renderCollection(c, doc, doc, read, today);
  Object.keys(files).forEach(function (p) {
    const f = path.join(root, p);
    if (files[p] === null) { if (fs.existsSync(f)) fs.unlinkSync(f); return; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const before = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    if (before !== files[p]) { fs.writeFileSync(f, files[p]); console.log("updated", p); }
  });
});
