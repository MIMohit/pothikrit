"use strict";
// Where content is read from and saved to.
//
// Production (GITHUB_TOKEN set): every save is one commit on the site's branch through the
// GitHub API. Vercel then redeploys the static site from that commit.
//   GITHUB_TOKEN   fine-grained token with "Contents: Read and write" on this repository only
//   GITHUB_REPO    owner/name (default MIMohit/pothikrit)
//   GITHUB_BRANCH  branch to commit to (default main)
//
// Local development (CMS_LOCAL=1, never on Vercel): reads and writes files in this checkout.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { HttpError } = require("./http");

function blobSha(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "utf8");
  return crypto.createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");
}

/* ---------- GitHub ---------------------------------------------------------- */
function githubStore(env) {
  const repo = env.GITHUB_REPO || "MIMohit/pothikrit";
  const branch = env.GITHUB_BRANCH || "main";
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const fetchImpl = env.fetch || fetch;

  async function gh(method, url, body) {
    const res = await fetchImpl(api + "/repos/" + repo + url, {
      method: method,
      headers: {
        Authorization: "Bearer " + env.GITHUB_TOKEN,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "pothikrit-admin",
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method === "GET") return null;
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      const err = new Error("GitHub " + method + " " + url + " failed: " + res.status + " " + (data.message || ""));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    kind: "github",
    async head() {
      const ref = await gh("GET", "/git/ref/heads/" + encodeURIComponent(branch));
      if (!ref) throw new HttpError(500, "The site branch could not be found on GitHub.");
      return ref.object.sha;
    },
    async read(paths, at) {
      const out = {};
      await Promise.all(paths.map(async function (p) {
        const file = await gh("GET", "/contents/" + p.split("/").map(encodeURIComponent).join("/") + "?ref=" + at);
        out[p] = file ? { text: Buffer.from(file.content, "base64").toString("utf8"), sha: file.sha } : null;
      }));
      return out;
    },
    async putBlob(buf) {
      const blob = await gh("POST", "/git/blobs", { content: buf.toString("base64"), encoding: "base64" });
      return blob.sha;
    },
    // files: { path: text | null }, blobs: [{ path, sha }] uploaded earlier with putBlob.
    async commit(parent, files, blobs, message, author) {
      const parentCommit = await gh("GET", "/git/commits/" + parent);
      const tree = Object.keys(files).map(function (p) {
        return files[p] === null
          ? { path: p, mode: "100644", type: "blob", sha: null }
          : { path: p, mode: "100644", type: "blob", content: files[p] };
      }).concat(blobs.map(function (b) { return { path: b.path, mode: "100644", type: "blob", sha: b.sha }; }));
      const newTree = await gh("POST", "/git/trees", { base_tree: parentCommit.tree.sha, tree: tree });
      const commit = await gh("POST", "/git/commits", {
        message: message, tree: newTree.sha, parents: [parent],
        author: { name: author + " (Pothikrit admin)", email: "admin@pothikrit.org" },
      });
      try {
        await gh("PATCH", "/git/refs/heads/" + encodeURIComponent(branch), { sha: commit.sha, force: false });
      } catch (err) {
        if (err.status === 422) throw new HttpError(409, "The site changed while you were saving. Reload and try again.");
        throw err;
      }
      return commit.sha;
    },
  };
}

/* ---------- Local files ----------------------------------------------------- */
function localStore(root) {
  function full(p) {
    const f = path.resolve(root, p);
    if (!f.startsWith(path.resolve(root) + path.sep)) throw new HttpError(400, "Bad path.");
    return f;
  }
  return {
    kind: "local",
    async head() { return "local"; },
    async read(paths) {
      const out = {};
      paths.forEach(function (p) {
        const f = full(p);
        if (!fs.existsSync(f)) { out[p] = null; return; }
        const buf = fs.readFileSync(f);
        out[p] = { text: buf.toString("utf8"), sha: blobSha(buf) };
      });
      return out;
    },
    // Locally the upload is written straight to its final path.
    async putBlob(buf, p) {
      const f = full(p);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, buf);
      return blobSha(buf);
    },
    async commit(parent, files) {
      Object.keys(files).forEach(function (p) {
        const f = full(p);
        if (files[p] === null) { if (fs.existsSync(f)) fs.unlinkSync(f); return; }
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, files[p]);
      });
      return "local";
    },
  };
}

function getStore(env) {
  const e = env || process.env;
  if (e.GITHUB_TOKEN) return githubStore(e);
  if (e.CMS_LOCAL === "1" && !e.VERCEL) return localStore(e.CMS_ROOT || path.resolve(__dirname, "..", ".."));
  return null;
}

module.exports = { getStore, githubStore, localStore, blobSha };
