"use strict";
const auth = require("./_lib/auth");
const { getStore } = require("./_lib/store");
const { handler, send } = require("./_lib/http");

module.exports = handler(["GET"], async function (req, res) {
  const store = getStore();
  send(res, 200, {
    configured: auth.isConfigured(),
    storage: store ? store.kind : null,
    user: auth.isConfigured() ? auth.currentUser(req) : null,
  });
});
