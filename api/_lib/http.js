"use strict";
// Small helpers shared by the admin API functions (Vercel Node runtime or tools/dev-server.js).

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (headers) for (const k of Object.keys(headers)) res.setHeader(k, headers[k]);
  res.end(JSON.stringify(body));
}

// Vercel may already have parsed the body (req.body); otherwise read the stream.
async function readJson(req, limitBytes) {
  const type = String(req.headers["content-type"] || "");
  if (!type.startsWith("application/json")) throw new HttpError(415, "Expected application/json.");
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
    const text = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body);
    if (Buffer.byteLength(text) > limitBytes) throw new HttpError(413, "Request is too large.");
    return parse(text);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw new HttpError(413, "Request is too large.");
    chunks.push(chunk);
  }
  return parse(Buffer.concat(chunks).toString("utf8"));
}

function parse(text) {
  try { return JSON.parse(text); } catch (e) { throw new HttpError(400, "Invalid JSON."); }
}

function query(req) {
  if (req.query && typeof req.query === "object") return req.query;
  const url = new URL(req.url, "http://localhost");
  return Object.fromEntries(url.searchParams);
}

// Wraps a handler: allowed methods, JSON errors, no stack traces to the client.
function handler(methods, fn) {
  return async function (req, res) {
    try {
      if (!methods.includes(req.method)) {
        return send(res, 405, { error: "Method not allowed." }, { Allow: methods.join(", ") });
      }
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      if (err && err.name === "ValidationError") return send(res, 400, { error: err.message });
      console.error(err);
      send(res, 500, { error: "Something went wrong on the server." });
    }
  };
}

module.exports = { HttpError, send, readJson, query, handler };
