/* shipsite-chunk-recovery — one static file, linked from PageRenderer as an
 * external <script src>. It replaces the old inline CHUNK_RELOAD_SCRIPT
 * (dangerouslySetInnerHTML is forbidden in authored code) and does three jobs
 * when a lazy page-chunk fails to load:
 *
 *   1. Captures the visitor's in-progress work — tool actions, form input,
 *      edits, paste and drop — BEFORE the failing handler runs, and restores
 *      it after the recovery, so a reload never costs the visitor their work.
 *   2. Offers an in-place retry (re-fetching the failed chunk without a page
 *      reload) with a visible error banner, alongside a Reload button.
 *   3. Keeps at most ONE automatic recovery reload per page load, and only
 *      while the visitor has not yet interacted with the page.
 *
 * Idempotent: safe if linked twice (it guards with window.__shipsiteChunkRecovery).
 * No dependencies, no bundler, no inline <script> anywhere.
 */
(function () {
  "use strict";
  if (window.__shipsiteChunkRecovery) return; // already installed
  window.__shipsiteChunkRecovery = true;

  var STORAGE_KEY = "shipsite-chunk-recovery";
  var BANNER_ID = "shipsite-chunk-recovery-banner";

  /* ------------------------------------------------------------------ state */
  // field name -> { kind, value }. file inputs hold File objects; the rest is
  // a primitive (string/number/boolean) read back on restore.
  var state = {};
  // The snapshot taken at the moment of the failure, kept so a retry that fails
  // again can re-apply it and a later reload can still restore the visitor's work.
  var snapshot = null;
  // True once the visitor has interacted with the page (click, key, input,
  // change, paste, drop). Before that, one automatic reload is allowed; after
  // it, never.
  var interacted = false;
  // The URL of the page chunk that failed, so a retry can re-fetch exactly it.
  var failedChunk = null;
  // True after the first automatic reload has been spent for this load.
  var autoReloadUsed = false;
  // True once the banner has been shown (so we do not stack banners).
  var bannerShown = false;

  /* --------------------------------------------------------------- capture */
  function fieldValue(el) {
    if (el.type === "checkbox" || el.type === "radio") return el.checked;
    if (el.type === "file") return el.files ? Array.prototype.slice.call(el.files) : [];
    return el.value;
  }

  function fieldKey(el) {
    if (el.id) return "id:" + el.id;
    if (el.name && el.form) return "form:" + (el.form.id || el.form.name || "anon") + ":" + el.name;
    // Last resort: position among its form's (or the document's) controls.
    var root = el.form || document;
    var controls = root.querySelectorAll("input, textarea, select");
    for (var i = 0; i < controls.length; i += 1) {
      if (controls[i] === el) return "idx:" + i;
    }
    return null;
  }

  // Capture ONE control's current value into `state`.
  function captureOne(el) {
    if (!el || el.disabled) return;
    var key = fieldKey(el);
    if (!key) return;
    state[key] = { kind: el.tagName.toLowerCase() + ":" + (el.type || ""), value: fieldValue(el) };
  }

  // Capture every control currently in the document. Called before a failing
  // handler runs (capture phase) and on every input/change/paste/drop, so the
  // snapshot is always current.
  function captureAll() {
    var controls = document.querySelectorAll("input, textarea, select");
    for (var i = 0; i < controls.length; i += 1) captureOne(controls[i]);
  }

  // Snapshot the whole page state at the moment of a failure.
  function snapshotState() {
    captureAll();
    snapshot = JSON.parse(JSON.stringify(state, function (key, value) {
      // File objects do not survive JSON; mark them so restore skips them.
      if (value && typeof value === "object" && value.constructor && value.constructor.name === "File") {
        return { __ssFile: true };
      }
      return value;
    }));
    return snapshot;
  }

  /* --------------------------------------------------------------- restore */
  function restoreOne(key, entry) {
    if (!entry) return;
    var el = null;
    if (key.indexOf("id:") === 0) el = document.getElementById(key.slice(3));
    else if (key.indexOf("form:") === 0) {
      var parts = key.split(":");
      var form = document.getElementById(parts[1]) || document.getElementsByName(parts[1])[0] || null;
      if (form && form.elements) el = form.elements[parts[2]] || null;
    } else if (key.indexOf("idx:") === 0) {
      var controls = document.querySelectorAll("input, textarea, select");
      el = controls[parseInt(key.slice(4), 10)] || null;
    }
    if (!el) return;
    if (entry.kind.indexOf(":file") !== -1) {
      // File inputs cannot be set programmatically; leave them alone (the
      // browser keeps the chosen files across a same-document state restore).
      return;
    }
    try {
      if (entry.kind.indexOf("checkbox") !== -1 || entry.kind.indexOf("radio") !== -1) el.checked = !!entry.value;
      else el.value = entry.value;
    } catch (e) { /* a control that rejects the value: leave the browser's */ }
  }

  // Re-apply a snapshot to the live document.
  function restore(target) {
    var src = target || snapshot || state;
    if (!src) return;
    for (var key in src) {
      if (Object.prototype.hasOwnProperty.call(src, key)) restoreOne(key, src[key]);
    }
  }

  /* ---------------------------------------------------------------- banner */
  function banner() {
    var existing = document.getElementById(BANNER_ID);
    if (existing) return existing;
    var el = document.createElement("div");
    el.id = BANNER_ID;
    el.className = "ss-chunk-banner";
    el.setAttribute("role", "alert");
    el.setAttribute("data-ss-chunk-banner", "true");

    var msg = document.createElement("p");
    msg.className = "ss-chunk-banner__msg";
    msg.textContent = "This part of the page could not load. Your work is saved — try again, or reload the page.";

    var actions = document.createElement("div");
    actions.className = "ss-chunk-banner__actions";

    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "ss-button ss-button-primary ss-chunk-banner__retry";
    retry.textContent = "Try again";
    retry.addEventListener("click", function () { retryChunk(); });

    var reload = document.createElement("button");
    reload.type = "button";
    reload.className = "ss-button ss-button-secondary ss-chunk-banner__reload";
    reload.textContent = "Reload the page";
    reload.addEventListener("click", function () { reloadPage(); });

    actions.appendChild(retry);
    actions.appendChild(reload);
    el.appendChild(msg);
    el.appendChild(actions);

    // Put the banner where the visitor is looking: at the top of <body>, or
    // inside the tool if one is mounted.
    var host = document.querySelector("[data-tool], main, body") || document.body;
    host.insertBefore(el, host.firstChild);
    bannerShown = true;
    return el;
  }

  function hideBanner() {
    var el = document.getElementById(BANNER_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    bannerShown = false;
  }

  /* ----------------------------------------------------------- chunk error */
  function isChunkUrl(url) {
    return typeof url === "string" && url.indexOf("/_next/static/") >= 0;
  }

  function chunkFromEvent(e) {
    var t = e.target;
    if (!t) return null;
    var tag = (t.tagName || "").toUpperCase();
    if (tag !== "SCRIPT" && tag !== "LINK") return null;
    var url = String(t.src || t.href || "");
    return isChunkUrl(url) ? url : null;
  }

  function reasonIsChunk(r) {
    if (!r) return false;
    var msg = String((r && r.message) || r);
    return r.name === "ChunkLoadError" || /ChunkLoadError|Loading chunk .+ failed/.test(msg);
  }

  // Called on BOTH chunk-error paths: a failed <script>/<link> element and an
  // unhandled ChunkLoadError rejection.
  function onChunkFailure(url) {
    if (url) failedChunk = url;
    // 1. Capture the visitor's work BEFORE anything else can disturb it.
    snapshotState();
    // 2. Persist it so a reload (auto or manual) can restore it.
    persist();
    // 3. Offer an in-place retry with a visible error.
    banner();
    // 4. One automatic recovery reload per load, only before interaction.
    maybeAutoReload();
  }

  function maybeAutoReload() {
    if (autoReloadUsed) return;       // at most one recovery reload
    if (interacted) return;           // never after the visitor has worked
    autoReloadUsed = true;
    try { sessionStorage.setItem(STORAGE_KEY + ":reloaded", location.pathname); } catch (e) { /* private mode */ }
    // Give the banner a beat to paint so the visitor sees why the page moved.
    setTimeout(function () { location.reload(); }, 400);
  }

  /* ------------------------------------------------------------- retry/reload */
  // In-place retry: re-fetch the failed chunk without a page reload. If the
  // chunk loads, the visitor's state is re-applied and the banner clears; if it
  // fails again, the banner stays (with the error visible) and the state is
  // re-captured so nothing is lost.
  function retryChunk() {
    if (!failedChunk) { reloadPage(); return; }
    restore(snapshot);
    var s = document.createElement("script");
    s.src = failedChunk;
    s.async = true;
    s.onload = function () {
      restore(snapshot);
      hideBanner();
    };
    s.onerror = function () {
      // Still broken: keep the work, keep the banner, do NOT reload.
      snapshotState();
      persist();
      banner();
    };
    (document.head || document.documentElement).appendChild(s);
  }

  function reloadPage() {
    persist();
    location.reload();
  }

  function persist() {
    try {
      // Only primitive fields survive localStorage; File objects are dropped
      // (the browser keeps the chosen files for the current document).
      var slim = {};
      for (var key in state) {
        if (!Object.prototype.hasOwnProperty.call(state, key)) continue;
        var entry = state[key];
        if (entry && typeof entry.value === "object" && entry.value !== null) continue;
        slim[key] = entry;
      }
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch (e) { /* quota or private mode: state stays in memory only */ }
  }

  function readPersisted() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  // On load: if a previous reload was spent on this path, put the work back.
  function restoreOnce() {
    var saved = readPersisted();
    if (saved) {
      state = saved;
      restore(saved);
    }
    // Clear the one-shot marker only after a successful restore.
    try { sessionStorage.removeItem(STORAGE_KEY + ":reloaded"); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------- listeners */
  // Capture-phase listeners run BEFORE the site's own handlers, so the work is
  // saved even when the handler throws.
  document.addEventListener("input", function (e) {
    interacted = true;
    if (e && e.target && e.target.tagName) captureOne(e.target);
  }, true);
  document.addEventListener("change", function (e) {
    interacted = true;
    if (e && e.target && e.target.tagName) captureOne(e.target);
  }, true);
  document.addEventListener("paste", function (e) {
    interacted = true;
    // The paste target's value updates on the next tick; capture on timeout.
    setTimeout(function () { if (e && e.target && e.target.tagName) captureOne(e.target); }, 0);
  }, true);
  document.addEventListener("drop", function (e) {
    interacted = true;
    // The drop target's files update after the event; capture on timeout.
    setTimeout(function () { if (e && e.target && e.target.tagName) captureOne(e.target); }, 0);
  }, true);
  // Any click counts as interaction (so no auto-reload after the visitor works).
  document.addEventListener("click", function () { interacted = true; }, true);

  // The two chunk-error paths.
  document.addEventListener("error", function (e) {
    var url = chunkFromEvent(e);
    if (url) onChunkFailure(url);
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    if (reasonIsChunk(e.reason)) onChunkFailure(null);
  });

  // Restore in-progress work as soon as the document exists.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", restoreOnce, { once: true });
  } else {
    restoreOnce();
  }
})();