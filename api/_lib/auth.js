"use strict";
// Username + password login with a signed, HttpOnly session cookie.
//
// Environment:
//   ADMIN_USERS     JSON object of username -> password hash, e.g. {"rani":"scrypt$16384$8$1$<salt>$<hash>"}
//                   Create a hash with: node tools/hash-password.js
//   SESSION_SECRET  Random string, at least 32 characters (e.g. `openssl rand -base64 48`).

const crypto = require("crypto");
const { HttpError } = require("./http");

const COOKIE = "pk_admin";
const SESSION_HOURS = 8;

function users() {
  const raw = process.env.ADMIN_USERS;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function secret() {
  const s = process.env.SESSION_SECRET || "";
  return s.length >= 32 ? s : null;
}

function isConfigured() {
  const u = users();
  return Boolean(u && Object.keys(u).length && secret());
}

function hashPassword(password, opts) {
  const N = (opts && opts.N) || 16384, r = 8, p = 1;
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", N, r, p, salt.toString("base64"), hash.toString("base64")].join("$");
}

// A fixed hash so unknown usernames take as long to reject as wrong passwords.
const DUMMY = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (!Number.isInteger(N) || N < 1024 || N > 1048576 || r !== 8 || p !== 1) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (!expected.length) return false;
  const actual = crypto.scryptSync(String(password), salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(actual, expected);
}

function checkLogin(username, password) {
  const list = users() || {};
  const name = typeof username === "string" ? username.trim() : "";
  const known = Object.prototype.hasOwnProperty.call(list, name);
  const ok = verifyPassword(typeof password === "string" ? password : "", known ? list[name] : DUMMY);
  return known && ok ? name : null;
}

function b64url(buf) { return Buffer.from(buf).toString("base64url"); }

function sign(payload) {
  const body = b64url(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return body + "." + mac;
}

function verifyToken(token) {
  const key = secret();
  if (!key || typeof token !== "string") return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", key).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch (e) { return null; }
  if (!data || typeof data.u !== "string" || typeof data.exp !== "number" || data.exp < Date.now()) return null;
  return data;
}

function cookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(function (part) {
    const i = part.indexOf("=");
    if (i <= 0) return;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* ignore malformed cookies */ }
  });
  return out;
}

function isLocalRequest(req) {
  const host = String(req.headers.host || "");
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
}

function sessionCookie(req, username) {
  const token = sign({ u: username, exp: Date.now() + SESSION_HOURS * 3600 * 1000 });
  const secure = isLocalRequest(req) ? "" : "; Secure";
  return COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + SESSION_HOURS * 3600 + secure;
}

function clearCookie(req) {
  const secure = isLocalRequest(req) ? "" : "; Secure";
  return COOKIE + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + secure;
}

// Returns the signed-in username, or null. A user removed from ADMIN_USERS loses access at once.
function currentUser(req) {
  const data = verifyToken(cookies(req)[COOKIE]);
  if (!data) return null;
  const list = users() || {};
  return Object.prototype.hasOwnProperty.call(list, data.u) ? data.u : null;
}

// State-changing requests must come from our own pages: a custom header (needs a CORS
// preflight cross-site, which we never allow) and, when the browser sends it, a matching Origin.
function checkSameOrigin(req) {
  if (req.headers["x-admin-request"] !== "1") throw new HttpError(403, "Missing admin request header.");
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch (e) { host = ""; }
    if (host !== req.headers.host) throw new HttpError(403, "Cross-site request blocked.");
  }
}

function requireAdmin(req) {
  if (!isConfigured()) throw new HttpError(503, "The admin panel is not configured yet.");
  if (req.method !== "GET") checkSameOrigin(req);
  const user = currentUser(req);
  if (!user) throw new HttpError(401, "Please sign in.");
  return user;
}

// Best-effort brute-force brake. Serverless instances do not share memory, so this
// slows guessing per instance; strong passwords are the real protection.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;

function clientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || "unknown";
}

function isThrottled(ip) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() - a.first > WINDOW_MS) { attempts.delete(ip); return false; }
  return a.count >= MAX_FAILS;
}

function recordFailure(ip) {
  const a = attempts.get(ip);
  if (!a || Date.now() - a.first > WINDOW_MS) attempts.set(ip, { first: Date.now(), count: 1 });
  else a.count += 1;
}

function clearFailures(ip) { attempts.delete(ip); }

module.exports = {
  COOKIE, isConfigured, hashPassword, verifyPassword, checkLogin, sign, verifyToken,
  sessionCookie, clearCookie, currentUser, requireAdmin, checkSameOrigin,
  clientIp, isThrottled, recordFailure, clearFailures,
};
