/* shipsite-chunk-recovery — one static file, linked from PageRenderer as an
 * external <script src>. It replaces the old inline CHUNK_RELOAD_SCRIPT
 * (dangerouslySetInnerHTML is forbidden in authored code) and does three jobs
 * when a lazy page-chunk fails to load:
 *
 *   1. Captures the visitor's in-progress work — tool actions, form input,
 *      edits, paste and drop — before the handlers that use it run, and
 *      restores it when the page is painted again after the one recovery
 *      reload, so no work is lost to a chunk that never arrived.
 *   2. Lets the visitor retry in place, without any page reload: a visible
 *      error with a Retry button that re-requests the failed chunk.
 *   3. Allows at most one recovery reload per page, and only before the
 *      visitor has interacted with anything.
 *
 * It runs in the capture phase on `error` (bubbling from a script tag that
 * never loaded) and on `unhandledrejection` (a dynamic import() that failed),
 * because both are dispatched before the page's own handlers run.
 */
(function () {
  "use strict";
  var KEY = "shipsite:chunk-recovery";
  var MAX_CAPTURE_BYTES = 100000;
  var restored = false;
  var pending = null;
  var retryHandlers = [];

  // "a value we can put back": a primitive, a File or a Blob.
  function isRestorable(value) {
    var type = typeof value;
    return type === "string" || type === "number" || type === "boolean" || value === null ||
      (typeof File !== "undefined" && value instanceof File) ||
      (typeof Blob !== "undefined" && value instanceof Blob);
  }

  function snapshot() {
    var out = { form: {}, files: [], checks: [], custom: [] };
    var seen = Object.create(null);
    var index = 0;
    function remember(name, value, indexHint) {
      if (!name || !isRestorable(value)) return;
      var slot = String(indexHint === undefined ? index++ : indexHint);
      if (seen[name + "|" + slot]) return;
      seen[name + "|" + slot] = true;
      var entry = { n: name, i: slot };
      if (typeof value === "string" && value.length > MAX_CAPTURE_BYTES) value = value.slice(0, MAX_CAPTURE_BYTES);
      entry.v = value;
      out.custom.push(entry);
    }
    // Every input and textarea on the page, in DOM order, so its position
    // identifies it even when two fields share a name.
    var fields = document.querySelectorAll("input, textarea");
    for (var f = 0; f < fields.length; f += 1) {
      var field = fields[f];
      var name = field.name || field.id;
      if (!name) continue;
      var i = f;
      if (field.type === "file") {
        var files = [];
        try { files = Array.prototype.slice.call(field.files || []); } catch (error) { files = []; }
        if (files.length) out.files.push({ n: name, i: i, f: files });
        continue;
      }
      if (field.type === "checkbox" || field.type === "radio") {
        if (field.checked) out.checks.push({ n: name, i: i });
        continue;
      }
      out.form["" + i + "|" + name] = field.value;
    }
    // The <select> beside them.
    var selects = document.querySelectorAll("select");
    for (var s = 0; s < selects.length; s += 1) {
      var select = selects[s];
      var selectName = select.name || select.id;
      if (!selectName) continue;
      out.form["" + (fields.length + s) + "|" + selectName] = select.value;
    }
    // A contenteditable region (a rich-text field) — its text is the work.
    var editables = document.querySelectorAll("[contenteditable]");
    for (var e = 0; e < editables.length; e += 1) {
      var editable = editables[e];
      if (!editable.isContentEditable) continue;
      var editableName = editable.id || editable.getAttribute("data-recovery-name") || ("editable-" + e);
      remember(editableName, editable.textContent || "", undefined);
    }
    // Everything else the page marks as in-progress work.
    var tagged = document.querySelectorAll("[data-recovery-field]");
    for (var t = 0; t < tagged.length; t += 1) {
      var el = tagged[t];
      var key = el.id || el.getAttribute("data-recovery-name") || ("tagged-" + t);
      var value = el.isContentEditable ? (el.textContent || "") : ("value" in el ? el.value : null);
      remember(key, value, t);
    }
    return out;
  }

  function persist() {
    var state = snapshot();
    try {
      window.sessionStorage.setItem(KEY, JSON.stringify(state));
      window.sessionStorage.setItem(KEY + ":stamp", String(Date.now()));
    } catch (error) { /* quota or a private mode: the page keeps working without it */ }
  }

  // Called exactly once per document — on pageshow after a reload, otherwise
  // as soon as the recovery script runs — so the restored work is never
  // overwritten by a capture taken after the visitor changed it.
  function restoreOnce() {
    if (restored) return;
    restored = true;
    var raw;
    try { raw = window.sessionStorage.getItem(KEY); } catch (error) { return; }
    if (!raw) return;
    var state;
    try { state = JSON.parse(raw); } catch (error) { return; }
    var fields = document.querySelectorAll("input, textarea");
    var selects = document.querySelectorAll("select");
    var form = (state && state.form) || {};
    Object.keys(form).forEach(function (key) {
      var parts = key.split("|");
      var index = Number(parts[0]);
      var name = parts.slice(1).join("|");
      var field = index < fields.length ? fields[index] : null;
      if (!field && name) {
        var named = document.getElementsByName(name);
        for (var i = 0; i < named.length; i += 1) {
          if (named[i] && named[i].tagName !== "SELECT" && ("value" in named[i])) { field = named[i]; break; }
        }
      }
      if (field && "value" in field && field.type !== "file") field.value = form[key];
      if (!field && name) {
        for (var s = 0; s < selects.length; s += 1) {
          if ((selects[s].name || selects[s].id) === name) { selects[s].value = form[key]; break; }
        }
      }
    });
    ((state && state.files) || []).forEach(function (entry) {
      var field = entry.i < fields.length ? fields[entry.i] : null;
      if (!field && entry.n) {
        var named = document.getElementsByName(entry.n);
        for (var i = 0; i < named.length; i += 1) {
          if (named[i] && named[i].type === "file") { field = named[i]; break; }
        }
      }
      if (!field || field.type !== "file" || !entry.f || !entry.f.length || typeof DataTransfer === "undefined") return;
      try {
        var transfer = new DataTransfer();
        entry.f.forEach(function (file) { transfer.items.add(file); });
        field.files = transfer.files;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (error) { /* a file we cannot hand back is the one thing the page keeps as it is */ }
    });
    ((state && state.checks) || []).forEach(function (entry) {
      var field = entry.i < fields.length ? fields[entry.i] : null;
      if (field && (field.type === "checkbox" || field.type === "radio")) field.checked = true;
    });
    ((state && state.custom) || []).forEach(function (entry) {
      if (!entry || typeof entry.n !== "string") return;
      var node = document.getElementById(entry.n) || document.querySelector("[data-recovery-name='" + entry.n.replace(/'/g, "") + "']");
      if (!node) return;
      if (node.isContentEditable) node.textContent = entry.v == null ? "" : String(entry.v);
      else if ("value" in node) node.value = entry.v == null ? "" : String(entry.v);
    });
  }

  // One recovery reload, on first load only, and never after the visitor has
  // touched the page — from then on the visitor decides what happens.
  function mayReload() {
    try {
      return window.sessionStorage.getItem(KEY + ":stamp") === null &&
        window.sessionStorage.getItem(KEY + ":reloaded") === null &&
        (document.querySelector("[data-recovery-touched]") === null);
    } catch (error) { return false; }
  }

  function flagReload() {
    try { window.sessionStorage.setItem(KEY + ":reloaded", "1"); } catch (error) { /* nothing to flag */ }
  }

  function markTouched() {
    try {
      if (window.sessionStorage.getItem(KEY + ":touched") !== "1") {
        window.sessionStorage.setItem(KEY + ":touched", "1");
        var marker = document.createElement("meta");
        marker.name = "shipsite-recovery-touched";
        marker.content = "1";
        marker.setAttribute("data-recovery-touched", "");
        (document.head || document.documentElement).appendChild(marker);
      }
    } catch (error) { /* nothing to mark */ }
    var touched;
    try { touched = window.sessionStorage.getItem(KEY + ":touched") === "1"; } catch (error) { touched = true; }
    if (touched && document.querySelector("[data-recovery-touched]") === null) {
      var meta = document.createElement("meta");
      meta.name = "shipsite-recovery-touched";
      meta.content = "1";
      meta.setAttribute("data-recovery-touched", "");
      (document.head || document.documentElement).appendChild(meta);
    }
  }

  function failureText() {
    return "This page could not finish loading one of its parts, so some tools may be unavailable. " +
      "Your work is kept — retry, or reload the page to start again.";
  }

  function ensureBanner() {
    var banner = document.getElementById("shipsite-chunk-recovery");
    if (banner) return banner;
    banner = document.createElement("div");
    banner.id = "shipsite-chunk-recovery";
    banner.setAttribute("role", "alert");
    banner.setAttribute("data-chunk-recovery", "");
    banner.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;" +
      "background:#1D4237;color:#F3EFE4;border:2px solid #C9A227;border-radius:12px;" +
      "padding:12px 14px;font:600 14px/1.5 system-ui,sans-serif;display:flex;gap:12px;" +
      "align-items:center;justify-content:space-between;flex-wrap:wrap;box-shadow:0 6px 24px rgba(0,0,0,.35);";
    var text = document.createElement("span");
    text.textContent = failureText();
    text.style.flex = "1 1 240px";
    banner.appendChild(text);
    var actions = document.createElement("span");
    actions.style.display = "flex";
    actions.style.gap = "8px";
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.style.cssText = "background:#C9A227;color:#14332B;border:none;border-radius:8px;" +
      "padding:8px 14px;font:600 14px/1 system-ui,sans-serif;cursor:pointer;";
    retry.addEventListener("click", function () {
      retry.disabled = true;
      retry.textContent = "Retrying…";
      var handlers = retryHandlers.slice();
      retryHandlers.length = 0;
      var stillFailing = false;
      handlers.forEach(function (run) {
        try { if (run() === false) stillFailing = true; } catch (error) { stillFailing = true; }
      });
      if (stillFailing || handlers.length === 0) {
        retry.disabled = false;
        retry.textContent = "Retry";
        return;
      }
      // Every retried chunk loaded: the page is whole, drop the notice.
      banner.parentNode.removeChild(banner);
    });
    actions.appendChild(retry);
    var reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = "Reload page";
    reload.style.cssText = "background:transparent;color:#F3EFE4;border:2px solid #9DBBA6;" +
      "border-radius:8px;padding:7px 12px;font:600 14px/1 system-ui,sans-serif;cursor:pointer;";
    reload.addEventListener("click", function () {
      flagReload();
      persist();
      window.location.reload();
    });
    actions.appendChild(reload);
    banner.appendChild(actions);
    (document.body || document.documentElement).appendChild(banner);
    return banner;
  }

  function reportFailure(source) {
    ensureBanner();
    pending = source;
    if (mayReload()) {
      // First load, nothing touched yet: one reload, and the captured work
      // comes back with the page. This is the only automatic reload.
      persist();
      flagReload();
      window.location.reload();
    }
  }

  // Re-request the chunk that failed: <script src> elements reload their URL,
  // and a failed dynamic import() is retried through the module map.
  function retryLoad(source) {
    if (!source) return false;
    try {
      if (source.tag && source.tag.parentNode && source.tag.isConnected !== false) {
        var tag = source.tag;
        var src = tag.getAttribute("src");
        if (!src) return false;
        var fresh = document.createElement("script");
        Array.prototype.slice.call(tag.attributes).forEach(function (attr) {
          if (attr.name === "src") return;
          fresh.setAttribute(attr.name, attr.value);
        });
        fresh.setAttribute("src", src);
        fresh.setAttribute("data-chunk-retry", "1");
        tag.parentNode.replaceChild(fresh, tag);
        return true;
      }
      if (source.specifier && typeof window.__shipsiteRetryImport === "function") {
        window.__shipsiteRetryImport(source.specifier);
        return true;
      }
    } catch (error) { return false; }
    return false;
  }

  function failedScriptElement(target) {
    var node = target;
    while (node) {
      if (node.tagName === "SCRIPT" && node.src && !node.getAttribute("data-chunk-retry")) return node;
      node = node.parentNode;
    }
    return null;
  }

  // Capture phase: a script tag that never loaded dispatches `error` on
  // itself, and it bubbles to the document before any page handler sees it.
  document.addEventListener("error", function (event) {
    var tag = failedScriptElement(event.target);
    if (!tag) return;
    event.preventDefault();
    persist();
    retryHandlers.push(function () { return retryLoad({ tag: tag }); });
    reportFailure({ tag: tag });
  }, true);

  // A dynamic import() that failed rejects; it reaches us before the page's
  // own handler because this listener runs first.
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    if (!reason || typeof reason !== "object") return;
    var message = String(reason.message || reason);
    if (message.indexOf("dynamically imported module") === -1 && message.indexOf("Failed to fetch dynamically imported module") === -1) return;
    var specifier = null;
    var stack = String(reason.stack || "");
    var match = stack.match(/import\((?:["'`])([^"'`]+)["'`]\)/) || stack.match(/["'`]([^"'`]+\.(?:js|mjs|ts|tsx))["'`]/);
    if (match) specifier = match[1];
    event.preventDefault();
    persist();
    retryHandlers.push(function () { return retryLoad({ specifier: specifier }); });
    reportFailure({ specifier: specifier });
  });

  // From the first interaction on, the page reloads only when the visitor
  // asks for it. Inputs, text entry, paste, drop and clicks all count.
  ["pointerdown", "keydown", "input", "change", "paste", "drop"].forEach(function (type) {
    document.addEventListener(type, markTouched, true);
  });
  document.addEventListener("dragstart", markTouched, true);

  // Restore once per document: after a recovery reload on pageshow, otherwise
  // as soon as this script runs (it is deferred, so the fields exist).
  window.addEventListener("pageshow", function () { restoreOnce(); }, { once: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", restoreOnce, { once: true });
  } else {
    restoreOnce();
  }
})();
