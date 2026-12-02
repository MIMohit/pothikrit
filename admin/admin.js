/* Pothikrit admin panel. Talks to /api/*; every save regenerates the public pages. */
(function () {
  "use strict";

  var app = document.getElementById("app");
  var state = {
    user: null,
    storage: null,
    section: "team",
    docs: {},
    versions: {},
    uploads: { team: [], research: [], awareness: [] },
    previews: {},     // uploaded path -> object URL, until the site redeploys
    editing: null,    // awareness editor state
    dirty: false,
  };
  var SECTIONS = [
    { id: "team", label: "Team" },
    { id: "research", label: "Research & Publications" },
    { id: "awareness", label: "Awareness Programmes" },
  ];
  var RESEARCH_TYPES = ["Research paper", "Policy brief", "Report", "Article", "Publication"];

  /* ---------- Helpers ---------------------------------------------------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "style") el.style.cssText = v; // CSSOM, allowed by the admin CSP
      else if (k === "checked") el.checked = Boolean(v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) return child.forEach(function (c) { append(el, c); });
    el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function src(path) { return state.previews[path] || "/" + path; }
  function slugify(s) {
    return String(s || "").toLowerCase().replace(/\*/g, "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
  }
  function plain(s) { return String(s || "").replace(/\*/g, ""); }

  var toastTimer;
  function toast(msg, isError) {
    var old = document.querySelector(".toast");
    if (old) old.remove();
    var t = h("div", { class: "toast" + (isError ? " toast--error" : ""), role: isError ? "alert" : "status", text: msg });
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, isError ? 7000 : 4500);
  }

  function api(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Admin-Request": "1" },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || "Request failed (" + res.status + ").");
          err.status = res.status;
          if (res.status === 401 && url !== "/api/login") { state.user = null; renderLogin("Your session ended. Please sign in again."); }
          throw err;
        }
        return data;
      });
    });
  }

  function withBusy(el, promise) {
    el.classList.add("busy");
    return promise.finally(function () { el.classList.remove("busy"); });
  }

  /* ---------- Images and files ------------------------------------------ */
  function readBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(",")[1]); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  function resize(file, maxW, maxH, quality) {
    return createImageBitmap(file).then(function (bmp) {
      var scale = Math.min(1, maxW / bmp.width, maxH / bmp.height);
      var w = Math.round(bmp.width * scale), hgt = Math.round(bmp.height * scale);
      var canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = hgt;
      canvas.getContext("2d").drawImage(bmp, 0, 0, w, hgt);
      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) {
          if (blob && blob.type === "image/webp") return resolve({ blob: blob, width: w, height: hgt });
          canvas.toBlob(function (jpg) { resolve({ blob: jpg, width: w, height: hgt }); }, "image/jpeg", quality);
        }, "image/webp", quality);
      });
    });
  }

  function uploadBlob(collection, blob, name) {
    return readBase64(blob).then(function (data) {
      return api("POST", "/api/upload", { collection: collection, name: name, type: blob.type, data: data });
    }).then(function (res) {
      state.uploads[collection].push({ path: res.path, sha: res.sha });
      state.previews[res.path] = URL.createObjectURL(blob);
      return res.path;
    });
  }

  // Returns { src, thumb, width, height } for a story/gallery photo.
  function uploadPhoto(collection, file) {
    if (!/^image\//.test(file.type)) return Promise.reject(new Error(file.name + " is not an image."));
    var base = file.name.replace(/\.[^.]+$/, "");
    return Promise.all([resize(file, 1600, 1600, 0.78), resize(file, 800, 800, 0.72)]).then(function (out) {
      return uploadBlob(collection, out[0].blob, base).then(function (full) {
        return uploadBlob(collection, out[1].blob, base + "-thumb").then(function (thumb) {
          return { src: full, thumb: thumb, width: out[0].width, height: out[0].height };
        });
      });
    });
  }

  function pickFiles(accept, multiple) {
    return new Promise(function (resolve) {
      var input = h("input", { type: "file", accept: accept, multiple: multiple || null });
      input.addEventListener("change", function () { resolve(Array.prototype.slice.call(input.files)); });
      input.click();
    });
  }

  /* ---------- Saving ----------------------------------------------------- */
  function save(collection, doc, message) {
    return api("PUT", "/api/content?c=" + collection, {
      doc: doc, version: state.versions[collection], uploads: state.uploads[collection],
    }).then(function (res) {
      state.docs[collection] = res.doc;
      state.versions[collection] = res.version;
      state.uploads[collection] = [];
      toast((message || "Saved.") + (state.storage === "github" ? " The live site updates in about a minute." : ""));
      return res;
    }).catch(function (err) {
      toast(err.message, true);
      throw err;
    });
  }

  function load(collection) {
    return api("GET", "/api/content?c=" + collection).then(function (res) {
      state.docs[collection] = res.doc;
      state.versions[collection] = res.version;
    });
  }

  /* ---------- Modal ------------------------------------------------------ */
  // fields: [{ name, label, type, value, hint, required, options, render }]
  function modal(title, fields, onSubmit, submitLabel) {
    var dlg = h("dialog", { class: "modal", "aria-labelledby": "modal-title" });
    var err = h("p", { class: "error", role: "alert", hidden: true });
    var form = h("form", { method: "dialog", novalidate: true });
    var inputs = {};
    var body = h("div", { class: "modal__body" }, err);
    fields.forEach(function (f) {
      if (f.render) { body.appendChild(f.render(inputs)); return; }
      var id = "f-" + f.name;
      var input;
      if (f.type === "textarea") input = h("textarea", { id: id, rows: f.rows || 4, maxlength: f.max || null }, f.value || "");
      else if (f.type === "select") input = h("select", { id: id }, f.options.map(function (o) { return h("option", { value: o, selected: o === f.value || null }, o); }));
      else if (f.type === "checkbox") {
        input = h("input", { type: "checkbox", id: id, checked: f.value });
        inputs[f.name] = input;
        body.appendChild(h("label", { class: "check", for: id }, input, f.label));
        return;
      } else input = h("input", { type: f.type || "text", id: id, value: f.value || "", maxlength: f.max || null, required: f.required || null, autocomplete: "off" });
      if (f.type === "textarea" && f.value) input.value = f.value;
      inputs[f.name] = input;
      body.appendChild(h("div", { class: "field" }, h("label", { for: id, text: f.label + (f.required ? " *" : "") }), input, f.hint ? h("p", { class: "hint", text: f.hint }) : null));
    });
    var submit = h("button", { class: "btn btn--primary", type: "submit", text: submitLabel || "Save" });
    form.appendChild(h("div", { class: "modal__head" }, h("h2", { id: "modal-title", text: title }),
      h("button", { class: "btn btn--ghost btn--icon", type: "button", "aria-label": "Close", onclick: function () { dlg.close(); } }, "×")));
    form.appendChild(body);
    form.appendChild(h("div", { class: "modal__foot" }, h("button", { class: "btn", type: "button", text: "Cancel", onclick: function () { dlg.close(); } }), submit));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var values = {};
      Object.keys(inputs).forEach(function (k) { values[k] = inputs[k].type === "checkbox" ? inputs[k].checked : inputs[k].value.trim(); });
      var missing = fields.filter(function (f) { return f.required && !values[f.name]; })[0];
      if (missing) { err.textContent = missing.label + " is required."; err.hidden = false; inputs[missing.name].focus(); return; }
      err.hidden = true;
      submit.disabled = true;
      Promise.resolve(onSubmit(values, inputs)).then(function () { dlg.close(); }).catch(function (e2) {
        err.textContent = e2.message; err.hidden = false;
      }).finally(function () { submit.disabled = false; });
    });
    dlg.appendChild(form);
    dlg.addEventListener("close", function () { dlg.remove(); });
    document.body.appendChild(dlg);
    dlg.showModal();
    var first = form.querySelector("input, textarea, select");
    if (first) first.focus();
    return dlg;
  }

  function move(list, i, delta) {
    var j = i + delta;
    if (j < 0 || j >= list.length) return false;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    return true;
  }

  /* ---------- Login ------------------------------------------------------ */
  function renderLogin(message, notConfigured) {
    var err = h("p", { class: "error", role: "alert", hidden: !message, text: message || "" });
    var user = h("input", { id: "u", type: "text", autocomplete: "username", required: true, autocapitalize: "off", spellcheck: "false" });
    var pass = h("input", { id: "p", type: "password", autocomplete: "current-password", required: true });
    var btn = h("button", { class: "btn btn--primary", type: "submit", text: "Sign in", disabled: notConfigured || null });
    var form = h("form", {
      onsubmit: function (e) {
        e.preventDefault();
        btn.disabled = true;
        api("POST", "/api/login", { username: user.value, password: pass.value }).then(function (res) {
          state.user = res.user;
          start();
        }).catch(function (e2) {
          err.textContent = e2.message; err.hidden = false; pass.value = ""; pass.focus();
        }).finally(function () { btn.disabled = false; });
      },
    },
      err,
      h("div", { class: "field" }, h("label", { for: "u", text: "Username" }), user),
      h("div", { class: "field" }, h("label", { for: "p", text: "Password" }), pass),
      btn
    );
    app.replaceChildren(h("main", { class: "login" }, h("div", { class: "login__card" },
      h("div", { class: "login__brand" }, h("img", { src: "/assets/img/logo-160.jpg", alt: "" }),
        h("div", null, h("strong", { text: "POTHIKRIT" }), h("span", { text: "Website admin" }))),
      h("h1", { text: "Sign in" }),
      notConfigured ? h("p", { class: "banner", text: "The admin panel is not set up yet. Add ADMIN_USERS and SESSION_SECRET in Vercel (see the README)." }) : null,
      form
    )));
    if (!notConfigured) user.focus();
  }

  /* ---------- Shell ------------------------------------------------------ */
  function renderShell() {
    var nav = h("ul", null, SECTIONS.map(function (s) {
      return h("li", null, h("button", {
        type: "button", "aria-current": state.section === s.id ? "page" : null, text: s.label,
        onclick: function () { go(s.id); },
      }));
    }));
    var main = h("main", { class: "main", id: "main" });
    app.replaceChildren(
      h("header", { class: "topbar" },
        h("a", { class: "topbar__brand", href: "/admin" }, h("img", { src: "/assets/img/logo-160.jpg", alt: "" }), h("span", null, "POTHIKRIT ", h("small", { text: "Admin" }))),
        h("span", { class: "topbar__spacer" }),
        h("span", { class: "topbar__user", text: "Signed in as " + state.user }),
        h("a", { class: "btn btn--small", href: "/", target: "_blank", rel: "noopener", text: "View site ↗" }),
        h("button", { class: "btn btn--small", type: "button", text: "Sign out", onclick: logout })
      ),
      h("div", { class: "layout" },
        h("nav", { class: "sidenav", "aria-label": "Sections" }, nav,
          h("p", { class: "sidenav__note", text: state.storage === "github" ? "Changes go live about a minute after you save." : "Local mode: saves write to the files on this computer." })),
        main
      )
    );
    return main;
  }

  function go(section) {
    if (state.dirty && !confirm("Leave without saving your changes?")) return;
    state.dirty = false;
    state.editing = null;
    state.section = section;
    history.replaceState(null, "", "#" + section);
    renderSection();
  }

  function renderSection() {
    var main = renderShell();
    var id = state.section;
    var draw = function () {
      main.replaceChildren();
      if (id === "team") renderTeam(main);
      else if (id === "research") renderResearch(main);
      else if (state.editing) renderAwarenessEditor(main);
      else renderAwareness(main);
    };
    if (state.docs[id]) return draw();
    main.appendChild(h("p", { class: "boot", text: "Loading…" }));
    load(id).then(draw).catch(function (err) {
      main.replaceChildren(h("p", { class: "error", text: err.message }));
    });
  }

  function head(title, sub, actions) {
    return h("div", { class: "main__head" }, h("div", null, h("h1", { text: title }), sub ? h("p", { text: sub }) : null), h("div", { class: "row__actions" }, actions));
  }

  function logout() {
    api("POST", "/api/logout").finally(function () { state.user = null; state.docs = {}; renderLogin(); });
  }

  /* ---------- Team ------------------------------------------------------- */
  function saveTeam(mutate, message) {
    var doc = clone(state.docs.team);
    if (mutate(doc) === false) return Promise.resolve();
    return save("team", doc, message).then(renderSection);
  }

  function memberFields(m) {
    m = m || { photoPosition: "50% 20%" };
    var photoPath = m.photo || "";
    var preview = h("img", { alt: "", class: "portrait", src: photoPath ? src(photoPath) : "", hidden: !photoPath });
    var hidden = h("input", { type: "hidden", value: photoPath });
    return [
      { name: "name", label: "Name", required: true, value: m.name, max: 160 },
      { name: "role", label: "Role", value: m.role, max: 200 },
      { name: "photo", render: function (inputs) {
        inputs.photo = hidden;
        var removeBtn = h("button", { class: "btn btn--small btn--danger", type: "button", text: "Remove photo", hidden: !photoPath, onclick: function () {
          hidden.value = ""; preview.hidden = true; removeBtn.hidden = true;
        } });
        var choose = h("button", { class: "btn btn--small", type: "button", text: "Choose photo…", onclick: function () {
          pickFiles("image/*").then(function (files) {
            if (!files[0]) return;
            choose.disabled = true; choose.textContent = "Uploading…";
            return resize(files[0], 480, 600, 0.8).then(function (r) { return uploadBlob("team", r.blob, files[0].name); }).then(function (p) {
              hidden.value = p; preview.src = src(p); preview.hidden = false; removeBtn.hidden = false;
            });
          }).catch(function (e) { toast(e.message, true); }).finally(function () { choose.disabled = false; choose.textContent = "Choose photo…"; });
        } });
        return h("div", { class: "field" }, h("span", { class: "label", text: "Photo" }),
          h("div", { class: "photo-pick" }, preview, choose, removeBtn),
          h("p", { class: "hint", text: "A portrait works best. Without a photo, a badge with initials (or the text below) is shown." }));
      } },
      { name: "photoPosition", label: "Photo focus", type: "select", value: m.photoPosition || "50% 20%",
        options: ["50% 10%", "50% 15%", "50% 20%", "50% 25%", "50% 35%", "50% 50%"],
        hint: "Which part of the photo stays visible in the small square: lower % keeps more of the top (the face)." },
      { name: "badge", label: "Badge text (when there is no photo)", value: m.badge, max: 4, hint: "Up to 4 letters, e.g. DSU." },
      { name: "badgeLabel", label: "Badge meaning (for screen readers)", value: m.badgeLabel, max: 80, hint: "e.g. Digital Safety Unit" },
    ];
  }

  function memberFrom(v) {
    return { name: v.name, role: v.role, photo: v.photo, photoPosition: v.photoPosition, badge: v.badge.toUpperCase(), badgeLabel: v.badgeLabel };
  }

  function renderTeam(main) {
    var doc = state.docs.team;
    main.appendChild(head("Team", "Shown in the Team section of the homepage, in this order.", [
      h("button", { class: "btn", type: "button", text: "Edit subtitle", onclick: function () {
        modal("Team subtitle", [{ name: "meta", label: "Subtitle", value: doc.meta, max: 120, hint: "Small line next to the Team heading, e.g. Leadership · Advisory Board · Units" }],
          function (v) { return saveTeam(function (d) { d.meta = v.meta; }); });
      } }),
      h("button", { class: "btn btn--primary", type: "button", text: "+ Add group", onclick: function () {
        modal("New group", [{ name: "name", label: "Group name", required: true, max: 80, hint: "e.g. Volunteers" }],
          function (v) { return saveTeam(function (d) { d.groups.push({ name: v.name, members: [] }); }, "Group added."); });
      } }),
    ]));
    if (!doc.groups.length) main.appendChild(h("p", { class: "empty card", text: "No groups yet. Add one to start." }));
    doc.groups.forEach(function (g, gi) {
      var card = h("section", { class: "card", "aria-label": g.name });
      card.appendChild(h("div", { class: "card__head" },
        h("h2", { text: g.name }),
        h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move group up", disabled: gi === 0 || null, text: "↑", onclick: function () { saveTeam(function (d) { return move(d.groups, gi, -1); }); } }),
        h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move group down", disabled: gi === doc.groups.length - 1 || null, text: "↓", onclick: function () { saveTeam(function (d) { return move(d.groups, gi, 1); }); } }),
        h("button", { class: "btn btn--small", type: "button", text: "Rename", onclick: function () {
          modal("Rename group", [{ name: "name", label: "Group name", required: true, value: g.name, max: 80 }],
            function (v) { return saveTeam(function (d) { d.groups[gi].name = v.name; }); });
        } }),
        h("button", { class: "btn btn--small btn--danger", type: "button", text: "Delete group", onclick: function () {
          if (!confirm("Delete the group “" + g.name + "” and its " + g.members.length + " member(s)?")) return;
          saveTeam(function (d) { d.groups.splice(gi, 1); }, "Group deleted.");
        } })
      ));
      var rows = h("ul", { class: "rows" });
      if (!g.members.length) rows.appendChild(h("li", { class: "empty", text: "No members in this group yet." }));
      g.members.forEach(function (m, mi) {
        rows.appendChild(h("li", { class: "row" },
          m.photo ? h("img", { class: "row__media", src: src(m.photo), alt: "", style: "object-position:" + m.photoPosition }) : h("span", { class: "row__media", text: m.badge || "—" }),
          h("div", { class: "row__text" }, h("div", { class: "row__title", text: m.name }), h("div", { class: "row__sub", text: m.role || "" })),
          h("div", { class: "row__actions" },
            h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move " + m.name + " up", disabled: mi === 0 || null, text: "↑", onclick: function () { saveTeam(function (d) { return move(d.groups[gi].members, mi, -1); }); } }),
            h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move " + m.name + " down", disabled: mi === g.members.length - 1 || null, text: "↓", onclick: function () { saveTeam(function (d) { return move(d.groups[gi].members, mi, 1); }); } }),
            h("button", { class: "btn btn--small", type: "button", text: "Edit", onclick: function () {
              modal("Edit member", memberFields(m), function (v) { return saveTeam(function (d) { d.groups[gi].members[mi] = memberFrom(v); }); });
            } }),
            h("button", { class: "btn btn--small btn--danger", type: "button", text: "Delete", onclick: function () {
              if (!confirm("Remove " + m.name + " from the team?")) return;
              saveTeam(function (d) { d.groups[gi].members.splice(mi, 1); }, "Member removed.");
            } })
          )
        ));
      });
      card.appendChild(rows);
      card.appendChild(h("div", { class: "card__foot" }, h("button", { class: "btn btn--small", type: "button", text: "+ Add member", onclick: function () {
        modal("New member in " + g.name, memberFields(), function (v) { return saveTeam(function (d) { d.groups[gi].members.push(memberFrom(v)); }, "Member added."); });
      } })));
      main.appendChild(card);
    });
  }

  /* ---------- Research --------------------------------------------------- */
  function saveResearch(mutate, message) {
    var doc = clone(state.docs.research);
    mutate(doc);
    return save("research", doc, message).then(renderSection);
  }

  function researchModal(item, index) {
    var isNew = index === undefined;
    item = item || { type: "Research paper", published: true };
    var linkInput;
    modal(isNew ? "New publication" : "Edit publication", [
      { name: "title", label: "Title", required: true, value: item.title, max: 200 },
      { name: "type", label: "Type", type: "select", value: item.type, options: RESEARCH_TYPES },
      { name: "date", label: "Date", type: "date", value: item.date },
      { name: "authors", label: "Authors", value: item.authors, max: 300, hint: "e.g. Hossain Sayer Sabit, Nasrin Akter Rani" },
      { name: "summary", label: "Summary", type: "textarea", value: item.summary, max: 1200 },
      { name: "url", render: function (inputs) {
        linkInput = h("input", { type: "text", id: "f-url", value: item.url || "", placeholder: "https://… or upload a PDF" });
        inputs.url = linkInput;
        var up = h("button", { class: "btn btn--small", type: "button", text: "Upload PDF…", onclick: function () {
          pickFiles("application/pdf").then(function (files) {
            if (!files[0]) return;
            if (files[0].size > 3 * 1024 * 1024) throw new Error("The PDF is larger than 3 MB. Link to it instead (e.g. Google Drive).");
            up.disabled = true; up.textContent = "Uploading…";
            return uploadBlob("research", files[0], files[0].name).then(function (p) { linkInput.value = p; });
          }).catch(function (e) { toast(e.message, true); }).finally(function () { up.disabled = false; up.textContent = "Upload PDF…"; });
        } });
        return h("div", { class: "field" }, h("label", { for: "f-url", text: "Link or PDF" }), linkInput, h("div", null, up),
          h("p", { class: "hint", text: "A web address, or upload a PDF (max 3 MB)." }));
      } },
      { name: "published", label: "Published (visible on the website)", type: "checkbox", value: item.published !== false },
    ], function (v) {
      return saveResearch(function (d) {
        var next = { id: item.id || uniqueId(d.items, slugify(v.title) || "publication"), title: v.title, type: v.type, date: v.date, authors: v.authors, summary: v.summary, url: v.url, published: v.published };
        if (isNew) d.items.unshift(next); else d.items[index] = next;
      }, isNew ? "Publication added." : "Publication saved.");
    });
  }

  function uniqueId(items, base) {
    var id = base, n = 2;
    var taken = items.map(function (i) { return i.id || i.slug; });
    while (taken.indexOf(id) >= 0) id = base + "-" + n++;
    return id;
  }

  function renderResearch(main) {
    var doc = state.docs.research;
    main.appendChild(head("Research & Publications", "Shown on the Research & Publications page, newest first. With nothing published, the page shows “Coming soon”.", [
      h("button", { class: "btn btn--primary", type: "button", text: "+ New publication", onclick: function () { researchModal(); } }),
    ]));
    var card = h("section", { class: "card" });
    var rows = h("ul", { class: "rows" });
    if (!doc.items.length) rows.appendChild(h("li", { class: "empty", text: "No publications yet." }));
    doc.items.forEach(function (it, i) {
      rows.appendChild(h("li", { class: "row" },
        h("div", { class: "row__text" },
          h("div", { class: "row__title" }, it.title, h("span", { class: "tag" + (it.published ? "" : " tag--draft"), text: it.published ? "Published" : "Draft" })),
          h("div", { class: "row__sub", text: [it.type, it.date, it.authors].filter(Boolean).join(" · ") })),
        h("div", { class: "row__actions" },
          h("button", { class: "btn btn--small", type: "button", text: "Edit", onclick: function () { researchModal(it, i); } }),
          h("button", { class: "btn btn--small btn--danger", type: "button", text: "Delete", onclick: function () {
            if (!confirm("Delete “" + it.title + "”?")) return;
            saveResearch(function (d) { d.items.splice(i, 1); }, "Publication deleted.");
          } })
        )
      ));
    });
    card.appendChild(rows);
    main.appendChild(card);
  }

  /* ---------- Awareness programmes -------------------------------------- */
  function renderAwareness(main) {
    var doc = state.docs.awareness;
    main.appendChild(head("Awareness Programmes", "Each programme gets its own page at /awareness/…, listed newest first.", [
      h("button", { class: "btn btn--primary", type: "button", text: "+ New programme", onclick: function () {
        state.editing = { index: -1, post: { slug: "", title: "", subtitle: "", date: "", location: "", audience: "", focus: "", summary: "", cover: null, body: "", gallery: [], published: true }, slugTouched: false };
        renderSection();
      } }),
    ]));
    var card = h("section", { class: "card" });
    var rows = h("ul", { class: "rows" });
    if (!doc.posts.length) rows.appendChild(h("li", { class: "empty", text: "No programmes yet." }));
    doc.posts.slice().reverse().forEach(function (p) {
      var i = doc.posts.indexOf(p);
      var cover = p.cover || p.gallery[0];
      rows.appendChild(h("li", { class: "row" },
        cover ? h("img", { class: "row__media row__media--wide", src: src(cover.thumb || cover.src), alt: "" }) : h("span", { class: "row__media row__media--wide", text: "—" }),
        h("div", { class: "row__text" },
          h("div", { class: "row__title" }, plain(p.title), h("span", { class: "tag" + (p.published ? "" : " tag--draft"), text: p.published ? "Published" : "Draft" })),
          h("div", { class: "row__sub", text: ["/awareness/" + p.slug, p.location, p.date].filter(Boolean).join(" · ") })),
        h("div", { class: "row__actions" },
          p.published ? h("a", { class: "btn btn--small", href: "/awareness/" + p.slug, target: "_blank", rel: "noopener", text: "View ↗" }) : null,
          h("button", { class: "btn btn--small", type: "button", text: "Edit", onclick: function () {
            state.editing = { index: i, post: clone(p), slugTouched: true };
            renderSection();
          } }),
          h("button", { class: "btn btn--small btn--danger", type: "button", text: "Delete", onclick: function () {
            if (!confirm("Delete “" + plain(p.title) + "”? Its page will be removed from the website.")) return;
            var d = clone(doc);
            d.posts.splice(i, 1);
            withBusy(main, save("awareness", d, "Programme deleted.")).then(renderSection);
          } })
        )
      ));
    });
    card.appendChild(rows);
    main.appendChild(card);
  }

  function field(label, input, hint, id) {
    return h("div", { class: "field" }, h("label", { for: id, text: label }), input, hint ? h("p", { class: "hint", text: hint }) : null);
  }

  function renderAwarenessEditor(main) {
    var ed = state.editing;
    var p = ed.post;
    var isNew = ed.index < 0;
    var markDirty = function () { state.dirty = true; };
    function text(key, opts) {
      var o = opts || {};
      var input = o.multiline
        ? h("textarea", { id: "a-" + key, rows: o.rows || 3, maxlength: o.max || null, class: o.cls || null })
        : h("input", { id: "a-" + key, type: o.type || "text", value: p[key] || "", maxlength: o.max || null });
      if (o.multiline) input.value = p[key] || "";
      input.addEventListener("input", function () { p[key] = input.value; markDirty(); if (o.oninput) o.oninput(); });
      return input;
    }
    var slugInput = text("slug", { max: 80 });
    slugInput.addEventListener("input", function () { ed.slugTouched = true; });
    var titleInput = text("title", { max: 200, oninput: function () {
      if (!ed.slugTouched) { p.slug = uniqueId(state.docs.awareness.posts.filter(function (x, i) { return i !== ed.index; }), slugify(p.title)); slugInput.value = p.slug; }
    } });

    var coverBox = h("div");
    function drawCover() {
      var c = p.cover;
      coverBox.replaceChildren(
        h("div", { class: "photo-pick" },
          c ? h("img", { src: src(c.thumb || c.src), alt: "", class: c.height > c.width ? "portrait" : null }) : null,
          h("button", { class: "btn btn--small", type: "button", text: c ? "Replace cover photo…" : "Choose cover photo…", onclick: function (e) {
            var b = e.currentTarget;
            pickFiles("image/*").then(function (files) {
              if (!files[0]) return;
              b.disabled = true; b.textContent = "Uploading…";
              return uploadPhoto("awareness", files[0]).then(function (img) {
                p.cover = Object.assign({ alt: c ? c.alt : "", caption: c ? c.caption : "" }, img);
                markDirty(); drawCover();
              });
            }).catch(function (err) { toast(err.message, true); drawCover(); });
          } }),
          c ? h("button", { class: "btn btn--small btn--danger", type: "button", text: "Remove", onclick: function () { p.cover = null; markDirty(); drawCover(); } }) : null
        ),
        c ? h("div", { class: "grid2" },
          field("Photo description (alt text) *", (function () { var i = h("input", { id: "a-cover-alt", type: "text", value: c.alt, maxlength: 300 }); i.addEventListener("input", function () { c.alt = i.value; markDirty(); }); return i; })(), "Describe the photo for people who cannot see it.", "a-cover-alt"),
          field("Caption", (function () { var i = h("input", { id: "a-cover-cap", type: "text", value: c.caption, maxlength: 300 }); i.addEventListener("input", function () { c.caption = i.value; markDirty(); }); return i; })(), "Shown under the photo (optional).", "a-cover-cap")
        ) : null
      );
    }
    drawCover();

    var story = text("body", { multiline: true, rows: 18, max: 40000, cls: "story" });
    function wrap(before, after, placeholder) {
      var s = story.selectionStart, e = story.selectionEnd;
      var sel = story.value.slice(s, e) || placeholder;
      story.setRangeText(before + sel + after, s, e, "end");
      story.focus();
      p.body = story.value; markDirty();
    }
    function block(prefix, placeholder) {
      var s = story.selectionStart;
      var lead = s > 0 && story.value[s - 1] !== "\n" ? "\n\n" : "";
      story.setRangeText(lead + prefix + placeholder + "\n\n", s, story.selectionEnd, "end");
      story.focus();
      p.body = story.value; markDirty();
    }
    var toolbar = h("div", { class: "toolbar", role: "toolbar", "aria-label": "Story formatting" },
      h("button", { class: "btn btn--small", type: "button", text: "Heading", onclick: function () { block("## ", "Section heading"); } }),
      h("button", { class: "btn btn--small", type: "button", text: "Quote", onclick: function () { block("> ", "A sentence to highlight"); } }),
      h("button", { class: "btn btn--small", type: "button", "aria-label": "Bold", onclick: function () { wrap("**", "**", "bold text"); } }, h("strong", { text: "B" })),
      h("button", { class: "btn btn--small", type: "button", "aria-label": "Italic", onclick: function () { wrap("*", "*", "italic text"); } }, h("em", { text: "I" })),
      h("button", { class: "btn btn--small", type: "button", text: "Link", onclick: function () {
        var url = prompt("Web address (https://…)");
        if (url) wrap("[", "](" + url.trim() + ")", "link text");
      } }),
      h("button", { class: "btn btn--small", type: "button", text: "Insert photo…", onclick: function (e) {
        var b = e.currentTarget;
        pickFiles("image/*").then(function (files) {
          if (!files[0]) return;
          var alt = prompt("Describe the photo (alt text):", "");
          if (alt === null) return;
          var caption = prompt("Caption (optional):", "") || "";
          b.disabled = true; b.textContent = "Uploading…";
          return uploadPhoto("awareness", files[0]).then(function (img) {
            block("", "![" + alt.replace(/[\[\]]/g, "") + "](" + img.src + (caption ? ' "' + caption.replace(/"/g, "'") + '"' : "") + ")");
          });
        }).catch(function (err) { toast(err.message, true); }).finally(function () { b.disabled = false; b.textContent = "Insert photo…"; });
      } })
    );

    var galleryList = h("ul", { class: "gallery-edit" });
    function drawGallery() {
      galleryList.replaceChildren();
      if (!p.gallery.length) galleryList.appendChild(h("li", { class: "empty", text: "No photos yet." }));
      p.gallery.forEach(function (g, i) {
        var alt = h("textarea", { "aria-label": "Description of photo " + (i + 1), placeholder: "Describe the photo (required)", maxlength: 300 });
        alt.value = g.alt || "";
        alt.addEventListener("input", function () { g.alt = alt.value; markDirty(); });
        galleryList.appendChild(h("li", null,
          h("img", { src: src(g.thumb || g.src), alt: "" }),
          alt,
          h("div", { class: "row__actions" },
            h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move photo " + (i + 1) + " earlier", disabled: i === 0 || null, text: "←", onclick: function () { move(p.gallery, i, -1); markDirty(); drawGallery(); } }),
            h("button", { class: "btn btn--small btn--icon", type: "button", "aria-label": "Move photo " + (i + 1) + " later", disabled: i === p.gallery.length - 1 || null, text: "→", onclick: function () { move(p.gallery, i, 1); markDirty(); drawGallery(); } }),
            h("button", { class: "btn btn--small btn--danger", type: "button", text: "Remove", onclick: function () { p.gallery.splice(i, 1); markDirty(); drawGallery(); } })
          )
        ));
      });
    }
    drawGallery();
    var addPhotos = h("button", { class: "btn btn--small", type: "button", text: "+ Add photos…", onclick: function () {
      pickFiles("image/*", true).then(function (files) {
        if (!files.length) return;
        addPhotos.disabled = true;
        var done = 0;
        return files.reduce(function (chain, f) {
          return chain.then(function () {
            addPhotos.textContent = "Uploading " + (++done) + " of " + files.length + "…";
            return uploadPhoto("awareness", f).then(function (img) { p.gallery.push(Object.assign({ alt: "", caption: "" }, img)); markDirty(); drawGallery(); });
          });
        }, Promise.resolve());
      }).catch(function (err) { toast(err.message, true); }).finally(function () { addPhotos.disabled = false; addPhotos.textContent = "+ Add photos…"; });
    } });

    var published = h("input", { type: "checkbox", id: "a-pub", checked: p.published });
    published.addEventListener("change", function () { p.published = published.checked; markDirty(); });

    var err = h("p", { class: "error", role: "alert", hidden: true });
    var saveBtn = h("button", { class: "btn btn--primary", type: "submit", text: isNew ? "Publish programme" : "Save changes" });
    var form = h("form", { novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var problems = [];
      if (!p.title.trim()) problems.push("Title is required.");
      if (!p.slug.trim()) problems.push("Web address is required.");
      if (!p.summary.trim()) problems.push("Summary is required.");
      if (p.cover && !p.cover.alt.trim()) problems.push("Describe the cover photo.");
      if (p.gallery.some(function (g) { return !String(g.alt || "").trim(); })) problems.push("Describe every gallery photo.");
      if (problems.length) { err.textContent = problems.join(" "); err.hidden = false; err.scrollIntoView({ block: "center" }); return; }
      err.hidden = true;
      saveBtn.disabled = true;
      var d = clone(state.docs.awareness);
      if (isNew) d.posts.push(clone(p)); else d.posts[ed.index] = clone(p);
      save("awareness", d, isNew ? "Programme published." : "Programme saved.").then(function () {
        state.dirty = false; state.editing = null; renderSection();
      }).catch(function (e2) { err.textContent = e2.message; err.hidden = false; }).finally(function () { saveBtn.disabled = false; });
    } },
      err,
      h("section", { class: "panel" }, h("h2", { text: "Basics" }),
        field("Title *", titleInput, "Wrap words in *stars* to show them in gold italics, e.g. Every great journey begins with *a small step*", "a-title"),
        field("Subtitle", text("subtitle", { max: 300 }), null, "a-subtitle"),
        h("div", { class: "grid2" },
          field("Web address *", slugInput, "pothikrit.org/awareness/" + (p.slug || "…") + " — lowercase letters, numbers and hyphens.", "a-slug"),
          field("Date", text("date", { type: "date" }), null, "a-date")),
        h("div", { class: "grid2" },
          field("Location", text("location", { max: 160 }), "e.g. Kalenji Khasia Punji, Kamalganj, Moulvibazar", "a-location"),
          field("Participants", text("audience", { max: 160 }), "e.g. Children of the community", "a-audience")),
        field("Focus", text("focus", { max: 160 }), "e.g. Digital rights, cyber safety and legal awareness", "a-focus"),
        field("Summary *", text("summary", { multiline: true, rows: 3, max: 400 }), "One or two sentences for the programme list and for link previews on social media.", "a-summary"),
        h("label", { class: "check", for: "a-pub" }, published, "Published (visible on the website)")
      ),
      h("section", { class: "panel" }, h("h2", { text: "Cover photo" }), coverBox),
      h("section", { class: "panel" }, h("h2", { text: "Story" }),
        h("p", { class: "help" }, "Leave an empty line between paragraphs. The first paragraph is shown larger. ",
          h("code", { text: "## Heading" }), " starts a section, ", h("code", { text: "> text" }), " makes a highlighted quote, ",
          h("code", { text: "**bold**" }), ", ", h("code", { text: "*italic*" }), ", ", h("code", { text: "[text](https://…)" }), " for links. Use “Insert photo” to place a photo inside the story."),
        toolbar,
        h("div", { class: "field" }, h("label", { for: "a-body", class: "visually-hidden", text: "Story" }), story)
      ),
      h("section", { class: "panel" }, h("h2", { text: "Photo gallery" }),
        h("p", { class: "help", text: "Shown at the end of the page. The first photo is shown largest. Photos are resized automatically." }),
        galleryList, h("div", { class: "field" }, h("div", null, addPhotos))
      ),
      h("div", { class: "sticky-actions" },
        saveBtn,
        h("button", { class: "btn", type: "button", text: "Cancel", onclick: function () {
          if (state.dirty && !confirm("Discard your changes?")) return;
          state.dirty = false; state.editing = null; renderSection();
        } })
      )
    );
    main.appendChild(head(isNew ? "New awareness programme" : "Edit programme", null, [
      h("button", { class: "btn btn--small", type: "button", text: "← Back to list", onclick: function () {
        if (state.dirty && !confirm("Discard your changes?")) return;
        state.dirty = false; state.editing = null; renderSection();
      } }),
    ]));
    main.appendChild(form);
  }

  /* ---------- Start ------------------------------------------------------ */
  window.addEventListener("beforeunload", function (e) { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });

  function start() {
    var hash = location.hash.slice(1);
    if (SECTIONS.some(function (s) { return s.id === hash; })) state.section = hash;
    renderSection();
  }

  api("GET", "/api/session").then(function (s) {
    state.storage = s.storage;
    if (!s.configured) return renderLogin(null, true);
    if (!s.user) return renderLogin();
    state.user = s.user;
    start();
  }).catch(function () {
    app.replaceChildren(h("p", { class: "boot error", text: "The admin service is not reachable. Try again in a moment." }));
  });
})();
