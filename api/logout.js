"use strict";
const auth = require("./_lib/auth");
const { handler, send } = require("./_lib/http");

module.exports = handler(["POST"], async function (req, res) {
  auth.checkSameOrigin(req);
  send(res, 200, { ok: true }, { "Set-Cookie": auth.clearCookie(req) });
});
