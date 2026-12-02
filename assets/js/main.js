/* Pothikrit — small progressive-enhancement script (no dependencies).
   Everything on the site works without it; this adds the mobile menu,
   nav dropdowns, scroll reveal and friendlier contact-form handling. */
(function () {
  "use strict";

  var root = document.documentElement;
  root.classList.add("js");

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- Navigation: mobile menu + dropdowns (disclosure pattern) ---------- */
  var header = document.querySelector(".site-header");
  var toggle = document.querySelector(".nav-toggle");
  var panel = document.getElementById("nav-panel");
  var triggers = Array.prototype.slice.call(document.querySelectorAll(".nav__trigger"));
  var desktopMq = window.matchMedia ? window.matchMedia("(min-width: 900px)") : { matches: true };
  var hoverMq = window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)") : { matches: false };

  function setDropdown(btn, open) {
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }
  function closeDropdowns(except) {
    triggers.forEach(function (b) { if (b !== except) setDropdown(b, false); });
  }

  function setMenu(open) {
    if (!header || !toggle) return;
    header.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    if (!open) closeDropdowns();
  }

  triggers.forEach(function (btn) {
    var item = btn.parentNode;
    // <button> fires click on Enter/Space, so this covers mouse, touch and keyboard.
    // If hover has just opened it, the click that follows should keep it open
    // rather than toggle it shut.
    var openedByHover = false;
    btn.addEventListener("click", function () {
      var open = openedByHover || btn.getAttribute("aria-expanded") !== "true";
      openedByHover = false;
      closeDropdowns(btn);
      setDropdown(btn, open);
    });
    // Desktop with a real pointer: also open on hover.
    var hoverTimer;
    item.addEventListener("mouseenter", function () {
      if (!desktopMq.matches || !hoverMq.matches) return;
      clearTimeout(hoverTimer);
      if (btn.getAttribute("aria-expanded") !== "true") openedByHover = true;
      closeDropdowns(btn);
      setDropdown(btn, true);
    });
    item.addEventListener("mouseleave", function () {
      if (!desktopMq.matches || !hoverMq.matches) return;
      openedByHover = false;
      hoverTimer = setTimeout(function () { setDropdown(btn, false); }, 150);
    });
    // Close when keyboard focus leaves the dropdown (desktop).
    item.addEventListener("focusout", function (e) {
      if (desktopMq.matches && e.relatedTarget && !item.contains(e.relatedTarget)) setDropdown(btn, false);
    });
  });

  document.addEventListener("click", function (e) {
    if (!e.target.closest(".nav__item--has-menu")) closeDropdowns();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var openBtn = triggers.filter(function (b) { return b.getAttribute("aria-expanded") === "true"; })[0];
    if (openBtn) {
      setDropdown(openBtn, false);
      openBtn.focus();
    } else if (toggle && toggle.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      toggle.focus();
    }
  });

  if (toggle && panel) {
    toggle.addEventListener("click", function () {
      setMenu(toggle.getAttribute("aria-expanded") !== "true");
    });
    // Close after choosing a link (useful for same-page anchors).
    panel.addEventListener("click", function (e) {
      if (e.target.closest("a")) setMenu(false);
    });
    window.addEventListener("resize", function () {
      if (desktopMq.matches && toggle.getAttribute("aria-expanded") === "true") setMenu(false);
    });
  }

  /* ---- Smart header ------------------------------------------------------
     Hides while scrolling down, comes back when scrolling up, when the
     pointer moves near the top of the window, or when it holds focus. */
  if (header) {
    var lastY = window.pageYOffset;
    var pointerNearTop = false;

    var REVEAL_ZONE = 80; // px from the top of the window

    function headerBusy() {
      return header.classList.contains("is-open") ||
        header.matches(":hover") ||
        header.contains(document.activeElement) ||
        triggers.some(function (b) { return b.getAttribute("aria-expanded") === "true"; });
    }

    function updateHeader() {

      var y = window.pageYOffset;
      var h = header.offsetHeight;
      var nearPageTop = y <= h;
      header.classList.toggle("is-scrolled", !nearPageTop);
      if (nearPageTop || pointerNearTop || headerBusy()) {
        header.classList.remove("is-hidden");
      } else if (y > lastY + 4) {
        header.classList.add("is-hidden");
        closeDropdowns();
      } else if (y < lastY - 4) {
        header.classList.remove("is-hidden");
      }
      lastY = y;
    }

    // Run on every scroll event (cheap: one class toggle), so the header
    // reacts immediately even where animation frames are throttled.
    window.addEventListener("scroll", updateHeader, { passive: true });

    // Desktop: reveal when the cursor moves to the top edge of the window.
    document.addEventListener("mousemove", function (e) {
      var near = e.clientY <= REVEAL_ZONE;
      if (near === pointerNearTop) return;
      pointerNearTop = near;
      if (near) {
        header.classList.remove("is-hidden");
      } else if (window.pageYOffset > header.offsetHeight && !headerBusy()) {
        // Pointer left the top area: tuck the header away again.
        setTimeout(function () {
          if (!pointerNearTop && !headerBusy() && window.pageYOffset > header.offsetHeight) {
            header.classList.add("is-hidden");
          }
        }, 400);
      }
    });

    // Keyboard users tabbing into the header always see it.
    header.addEventListener("focusin", function () { header.classList.remove("is-hidden"); });

    updateHeader();
  }

  /* ---- Reveal on scroll -------------------------------------------------- */
  var revealEls = document.querySelectorAll(".reveal");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("is-visible"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  /* ---- Photo gallery lightbox ------------------------------------------- */
  var gallery = document.querySelector("[data-gallery]");
  var lightbox = document.querySelector(".lightbox");
  if (gallery && lightbox && typeof lightbox.showModal === "function") {
    var links = Array.prototype.slice.call(gallery.querySelectorAll("a"));
    var lbImg = lightbox.querySelector(".lightbox__img");
    var lbCap = lightbox.querySelector(".lightbox__caption");
    var lbCount = lightbox.querySelector(".lightbox__count");
    var current = 0;
    var show = function (i) {
      current = (i + links.length) % links.length;
      var link = links[current];
      var alt = link.querySelector("img").alt;
      lbImg.src = link.href;
      lbImg.alt = alt;
      lbCap.textContent = alt;
      lbCount.textContent = (current + 1) + " / " + links.length;
    };
    links.forEach(function (link, i) {
      link.addEventListener("click", function (e) {
        e.preventDefault();
        show(i);
        lightbox.showModal();
      });
    });
    lightbox.querySelector(".lightbox__close").addEventListener("click", function () { lightbox.close(); });
    lightbox.querySelector(".lightbox__prev").addEventListener("click", function () { show(current - 1); });
    lightbox.querySelector(".lightbox__next").addEventListener("click", function () { show(current + 1); });
    lightbox.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") show(current - 1);
      else if (e.key === "ArrowRight") show(current + 1);
    });
    // Click on the dark area (not the photo or a button) closes the viewer.
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox || e.target.classList.contains("lightbox__figure")) lightbox.close();
    });
    lightbox.addEventListener("close", function () { links[current].focus(); });
  }

  /* ---- Contact form ------------------------------------------------------ */
  var CONTACT_EMAIL = "info@pothikrit.org";
  var form = document.querySelector("form[data-contact-form]");
  if (!form) return;

  form.noValidate = true; // we show our own inline messages instead of browser bubbles

  var statusEl = form.querySelector(".form__status");
  var submitBtn = form.querySelector('[type="submit"]');

  // Pre-select a subject from ?subject=... (e.g. contact.html?subject=programme)
  var subjectSelect = form.querySelector("#cf-topic");
  try {
    var wanted = new URLSearchParams(window.location.search).get("subject");
    if (wanted && subjectSelect) {
      Array.prototype.forEach.call(subjectSelect.options, function (opt) {
        if (opt.dataset.key === wanted) subjectSelect.value = opt.value;
      });
    }
  } catch (err) { /* older browsers: ignore */ }

  var messages = {
    "cf-name": { valueMissing: "Please tell us your name." },
    "cf-email": {
      valueMissing: "Please enter your email address so we can reply.",
      typeMismatch: "That email address doesn’t look right — please check it (e.g. you@example.com)."
    },
    "cf-msg": { valueMissing: "Please write a short message." },
    "cf-consent": { valueMissing: "Please tick this box so we can use your details to reply." }
  };

  function errorFor(field) {
    var v = field.validity;
    var m = messages[field.id] || {};
    if (v.valid) return "";
    if (v.valueMissing) return m.valueMissing || "This field is required.";
    if (v.typeMismatch) return m.typeMismatch || "Please check this field.";
    if (v.tooLong) return "This is a little too long.";
    return field.validationMessage || "Please check this field.";
  }

  function showError(field) {
    var errEl = document.getElementById(field.id + "-error");
    var msg = errorFor(field);
    if (msg) {
      field.setAttribute("aria-invalid", "true");
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
    } else {
      field.removeAttribute("aria-invalid");
      if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
    }
    return !msg;
  }

  var validated = Array.prototype.filter.call(form.elements, function (el) {
    return el.willValidate && el.type !== "submit";
  });

  validated.forEach(function (field) {
    // Validate on blur; once a field has been flagged, re-check as the user types.
    field.addEventListener("blur", function () {
      if (field.value || field.hasAttribute("aria-invalid")) showError(field);
    });
    field.addEventListener(field.type === "checkbox" ? "change" : "input", function () {
      if (field.hasAttribute("aria-invalid")) showError(field);
    });
  });

  function setStatus(html, isError) {
    if (!statusEl) return;
    statusEl.innerHTML = html;
    statusEl.classList.toggle("form__status--error", !!isError);
    statusEl.hidden = false;
  }

  function value(id) {
    var el = form.querySelector("#" + id);
    return el ? el.value.trim() : "";
  }

  function buildMailto() {
    var topic = value("cf-topic") || "General enquiry";
    var subject = "[Website] " + topic + " — " + value("cf-name");
    var lines = [
      "Name: " + value("cf-name"),
      "Email: " + value("cf-email"),
      "Organisation: " + (value("cf-org") || "—"),
      "Subject: " + topic,
      "",
      value("cf-msg"),
      "",
      "— Sent via the contact form on pothikrit.org. I agree that Pothikrit may use these details to respond to my enquiry."
    ];
    return "mailto:" + CONTACT_EMAIL +
      "?subject=" + encodeURIComponent(subject) +
      "&body=" + encodeURIComponent(lines.join("\n"));
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (statusEl) statusEl.hidden = true;

    var firstInvalid = null;
    validated.forEach(function (field) {
      if (!showError(field) && !firstInvalid) firstInvalid = field;
    });
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    var endpoint = (form.getAttribute("data-endpoint") || "").trim();

    // No endpoint configured: hand the message to the visitor's email app.
    if (!endpoint) {
      var href = buildMailto();
      window.location.href = href;
      setStatus(
        "Your email app should now open with your message ready. <strong>It has not been sent yet</strong> — " +
        "please press <em>Send</em> in your email app. If nothing opened, " +
        '<a href="' + href.replace(/"/g, "&quot;") + '">try this link</a> or write to us directly at ' +
        '<a href="mailto:' + CONTACT_EMAIL + '">' + CONTACT_EMAIL + "</a>."
      );
      statusEl && statusEl.focus();
      return;
    }

    // Endpoint configured (e.g. Formspree / Web3Forms): POST the form data.
    if (submitBtn) { submitBtn.disabled = true; submitBtn.dataset.label = submitBtn.textContent; submitBtn.textContent = "Sending…"; }
    fetch(endpoint, {
      method: "POST",
      body: new FormData(form),
      headers: { Accept: "application/json" }
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      form.reset();
      validated.forEach(function (f) { f.removeAttribute("aria-invalid"); });
      setStatus("<strong>Thank you — your message has been sent.</strong> Our team will reply to the email address you provided.");
    }).catch(function () {
      setStatus(
        "<strong>Sorry, your message could not be sent.</strong> Nothing was delivered. Please try again, or " +
        '<a href="' + buildMailto().replace(/"/g, "&quot;") + '">send it by email instead</a> to ' + CONTACT_EMAIL + ".",
        true
      );
    }).then(function () {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = submitBtn.dataset.label || "Send message →"; }
      statusEl && statusEl.focus();
    });
  });
})();
