"use strict";
// Validates and normalises the three content documents before anything is rendered or saved.

class ValidationError extends Error {
  constructor(message) { super(message); this.name = "ValidationError"; }
}

const COLLECTIONS = ["team", "research", "awareness"];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ASSET = /^assets\/[A-Za-z0-9][A-Za-z0-9._\/-]*$/;
const POSITION = /^\d{1,3}% \d{1,3}%$/;
const RESEARCH_TYPES = ["Research paper", "Policy brief", "Report", "Article", "Publication"];

function fail(where, msg) { throw new ValidationError(where + " " + msg); }

function str(value, where, opts) {
  const o = opts || {};
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") fail(where, "must be text.");
  const v = o.multiline ? value.replace(/\r\n?/g, "\n").trim() : value.replace(/\s+/g, " ").trim();
  if (o.required && !v) fail(where, "is required.");
  if (v.length > (o.max || 200)) fail(where, "is too long (max " + (o.max || 200) + " characters).");
  return v;
}

function asset(value, where, required) {
  const v = str(value, where, { max: 300, required: required });
  if (!v) return "";
  if (!ASSET.test(v) || v.includes("..") || v.includes("//")) fail(where, "must be a file inside the site's assets folder.");
  return v;
}

function link(value, where) {
  const v = str(value, where, { max: 500 });
  if (!v) return "";
  if (ASSET.test(v) && !v.includes("..")) return v;
  let u;
  try { u = new URL(v); } catch (e) { fail(where, "must be a full web address starting with https://."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") fail(where, "must start with https://.");
  return u.toString();
}

function date(value, where) {
  const v = str(value, where, { max: 10 });
  if (v && !DATE.test(v)) fail(where, "must be a date like 2026-12-02.");
  return v;
}

function list(value, where, max) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(where, "must be a list.");
  if (value.length > max) fail(where, "has too many entries (max " + max + ").");
  return value;
}

function obj(value, where) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(where, "is missing.");
  return value;
}

function team(doc) {
  obj(doc, "Team");
  const groups = list(doc.groups, "Team groups", 20).map(function (g, gi) {
    const gw = "Group " + (gi + 1);
    obj(g, gw);
    return {
      name: str(g.name, gw + " name", { required: true, max: 80 }),
      members: list(g.members, gw + " members", 60).map(function (m, mi) {
        const mw = gw + ", member " + (mi + 1);
        obj(m, mw);
        const pos = str(m.photoPosition, mw + " photo position", { max: 9 }) || "50% 20%";
        if (!POSITION.test(pos)) fail(mw + " photo position", "must look like 50% 20%.");
        return {
          name: str(m.name, mw + " name", { required: true, max: 160 }),
          role: str(m.role, mw + " role", { max: 200 }),
          photo: asset(m.photo, mw + " photo"),
          photoPosition: pos,
          badge: str(m.badge, mw + " badge", { max: 4 }),
          badgeLabel: str(m.badgeLabel, mw + " badge label", { max: 80 }),
        };
      }),
    };
  });
  return { meta: str(doc.meta, "Team subtitle", { max: 120 }), groups: groups };
}

function research(doc) {
  obj(doc, "Research");
  const ids = new Set();
  const items = list(doc.items, "Publications", 300).map(function (it, i) {
    const w = "Publication " + (i + 1);
    obj(it, w);
    const id = str(it.id, w + " id", { required: true, max: 80 });
    if (!SLUG.test(id)) fail(w + " id", "may only use lowercase letters, numbers and hyphens.");
    if (ids.has(id)) fail(w + " id", "is used twice.");
    ids.add(id);
    const type = str(it.type, w + " type", { max: 40 }) || "Publication";
    if (!RESEARCH_TYPES.includes(type)) fail(w + " type", "is not one of: " + RESEARCH_TYPES.join(", ") + ".");
    return {
      id: id,
      title: str(it.title, w + " title", { required: true, max: 200 }),
      type: type,
      date: date(it.date, w + " date"),
      authors: str(it.authors, w + " authors", { max: 300 }),
      summary: str(it.summary, w + " summary", { max: 1200, multiline: true }),
      url: link(it.url, w + " link"),
      published: it.published !== false,
    };
  });
  return { items: items };
}

function image(img, where, required) {
  if (!img || (typeof img === "object" && !img.src && !required)) return null;
  obj(img, where);
  return {
    src: asset(img.src, where + " file", true),
    thumb: asset(img.thumb, where + " thumbnail") || asset(img.src, where + " file", true),
    alt: str(img.alt, where + " description (alt text)", { required: true, max: 300 }),
    caption: str(img.caption, where + " caption", { max: 300 }),
    width: dim(img.width), height: dim(img.height),
  };
}

function dim(v) { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 20000 ? n : 0; }

function awareness(doc) {
  obj(doc, "Awareness programmes");
  const slugs = new Set();
  const posts = list(doc.posts, "Programmes", 200).map(function (p, i) {
    const w = "Programme " + (i + 1);
    obj(p, w);
    const slug = str(p.slug, w + " web address", { required: true, max: 80 });
    if (!SLUG.test(slug)) fail(w + " web address", "may only use lowercase letters, numbers and hyphens.");
    if (slugs.has(slug)) fail(w + " web address", "is already used by another programme.");
    slugs.add(slug);
    return {
      slug: slug,
      title: str(p.title, w + " title", { required: true, max: 200 }),
      subtitle: str(p.subtitle, w + " subtitle", { max: 300 }),
      date: date(p.date, w + " date"),
      location: str(p.location, w + " location", { max: 160 }),
      audience: str(p.audience, w + " participants", { max: 160 }),
      focus: str(p.focus, w + " focus", { max: 160 }),
      summary: str(p.summary, w + " summary", { required: true, max: 400, multiline: true }),
      cover: image(p.cover, w + " cover photo", false),
      body: str(p.body, w + " story", { max: 40000, multiline: true }),
      gallery: list(p.gallery, w + " gallery", 60).map(function (g, gi) { return image(g, w + " gallery photo " + (gi + 1), true); }),
      published: p.published !== false,
    };
  });
  return { posts: posts };
}

function validate(collection, doc) {
  if (collection === "team") return team(doc);
  if (collection === "research") return research(doc);
  if (collection === "awareness") return awareness(doc);
  throw new ValidationError("Unknown section.");
}

module.exports = { COLLECTIONS, RESEARCH_TYPES, ValidationError, validate, SLUG, ASSET };
