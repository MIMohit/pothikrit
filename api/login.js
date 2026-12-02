"use strict";
const auth = require("./_lib/auth");
const { handler, readJson, send, HttpError } = require("./_lib/http");

module.exports = handler(["POST"], async function (req, res) {
  if (!auth.isConfigured()) throw new HttpError(503, "The admin panel is not configured yet. See the README.");
  auth.checkSameOrigin(req);
  const ip = auth.clientIp(req);
  if (auth.isThrottled(ip)) throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
  const body = await readJson(req, 4096);
  const user = auth.checkLogin(body.username, body.password);
  if (!user) {
    auth.recordFailure(ip);
    await new Promise(function (r) { setTimeout(r, 400); });
    throw new HttpError(401, "Wrong username or password.");
  }
  auth.clearFailures(ip);
  send(res, 200, { user: user }, { "Set-Cookie": auth.sessionCookie(req, user) });
});
