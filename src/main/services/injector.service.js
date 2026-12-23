"use strict";

const fs = require("fs");
const path = require("path");
const store = require("./store.service");

const EXT_ROOT = path.join(__dirname, "../../extension");

const PAGE_SCRIPTS = [
  "js/content/main-world-hotkeys.js",
  "js/content/main-world-extractor.js",
  "js/core/flank-align.js",
  "js/content/main-world-snap.js",
  "js/content/main-world-camera-bridge.js",
  "js/content/login-autofill.js",
  "js/frame-counter/api-source.js",
  "js/frame-counter/page-api.js",
  "js/frame-counter/source-recovery.js",
  "js/frame-counter/annotation-reader.js",
  "js/shared/constants.js",
  "js/core/dom-selectors.js",
  "js/core/relation-rules.js",
  "js/core/key-remap.js",
  "js/logic-core.js",
  "js/content/runtime.js",
  "js/content/auto-valid.js",
  "js/content/attribute-hotkeys.js",
  "js/content/main.js",
  "js/content/submit-guard.js",
  "js/content/relation/constants.js",
  "js/content/relation/dom-bridge.js",
  "js/content/relation/api-analyzer.js",
  "js/content/relation/actions.js",
  "js/content/relation/ui-qa-report.js",
  "js/content/relation/ui-templates.js",
  "js/content/relation/ui.js",
  "js/content/relation/index.js"
];

let cachedScriptsBody = null;
let cachedCatDataUri = "";
let cachedRelationCss = "";

function getScriptsBody() {
  if (cachedScriptsBody !== null) return cachedScriptsBody;
  try {
    const catBuf = fs.readFileSync(path.join(EXT_ROOT, "icons/cat-hammer.png"));
    cachedCatDataUri = "data:image/png;base64," + catBuf.toString("base64");
  } catch {
    cachedCatDataUri = "";
  }
  try {
    cachedRelationCss = fs.readFileSync(path.join(EXT_ROOT, "css/relation-checker.css"), "utf8");
  } catch {
    cachedRelationCss = "";
  }
  const parts = [];
  for (const rel of PAGE_SCRIPTS) {
    const full = path.join(EXT_ROOT, rel);
    if (fs.existsSync(full)) {
      parts.push(`\n/* --- ${rel} --- */\n` + fs.readFileSync(full, "utf8"));
    }
  }
  cachedScriptsBody = parts.join("\n");
  return cachedScriptsBody;
}

function buildContentBundle() {
  const scriptsBody = getScriptsBody();
  const initialStore = store.get(null) || {};

  const shim = `
(function() {
  if (window.__LH_INJECTED__) return;
  window.__LH_INJECTED__ = true;
  if (/\\/appen\\/mashup\\/|task-start/i.test(location.href)) {
    window.close = function() {
      var b = window.electronBridge;
      if (b && typeof b.closeSelfTab === "function") {
        b.closeSelfTab();
        return;
      }
      var fallbackUrl = location.origin + "/appen/ui#/worker-jobs/tasks/in-progress";
      try {
        if (document.referrer && /\\/appen\\/ui/i.test(document.referrer)) {
          fallbackUrl = document.referrer;
        }
      } catch (e) {}
      location.replace(fallbackUrl);
    };
  }
  if (${JSON.stringify(cachedRelationCss)} && !document.getElementById("__lh_relation_css__")) {
    var stEl = document.createElement("style");
    stEl.id = "__lh_relation_css__";
    stEl.textContent = ${JSON.stringify(cachedRelationCss)};
    (document.head || document.documentElement).appendChild(stEl);
  }
  var memStore = ${JSON.stringify(initialStore)};
  var bridge = window.electronBridge || null;
  var storageListeners = [];

  window.__LH_APPLY_STORE_CHANGES__ = function(changes) {
    if (!changes || typeof changes !== "object") return;
    Object.keys(changes).forEach(function(k) {
      if (changes[k] && changes[k].newValue === undefined) delete memStore[k];
      else if (changes[k]) memStore[k] = changes[k].newValue;
    });
    storageListeners.forEach(function(fn) { try { fn(changes, "local"); } catch (e) {} });
  };

  function pickKeys(keys) {
    if (keys === null || keys === undefined) return Object.assign({}, memStore);
    if (typeof keys === "string") {
      return Object.prototype.hasOwnProperty.call(memStore, keys) ? (function(){ var o={}; o[keys]=memStore[keys]; return o; })() : {};
    }
    if (Array.isArray(keys)) {
      var out = {};
      keys.forEach(function(k){ if (Object.prototype.hasOwnProperty.call(memStore, k)) out[k] = memStore[k]; });
      return out;
    }
    if (typeof keys === "object") {
      var res = {};
      Object.keys(keys).forEach(function(k){
        res[k] = Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : keys[k];
      });
      return res;
    }
    return {};
  }

  function wrap(p, cb) {
    if (typeof cb === "function") { p.then(function(r){ cb(r); }, function(){ cb(undefined); }); return; }
    return p;
  }

  window.chrome = window.chrome || {};
  window.chrome.runtime = {
    id: "labeling-helper-desktop",
    lastError: null,
    getURL: function(p) {
      if (String(p || "").includes("cat-hammer.png")) return ${JSON.stringify(cachedCatDataUri)};
      return p;
    },
    sendMessage: function(msg, cb) {
      if (msg && msg.type === "FC_GET_LICENSE_STATUS") {
        if (bridge && bridge.getLicenseStatus) return wrap(bridge.getLicenseStatus(), cb);
        var st = memStore.frameCounterLicenseState || { valid: false };
        return wrap(Promise.resolve({ state: st }), cb);
      }
      return wrap(Promise.resolve(null), cb);
    },
    onMessage: { addListener: function() {} }
  };
  window.chrome.storage = {
    local: {
      get: function(keys, cb) {
        if (bridge && bridge.storageGet) return wrap(bridge.storageGet(keys), cb);
        return wrap(Promise.resolve(pickKeys(keys)), cb);
      },
      set: function(items, cb) {
        if (items && typeof items === "object") Object.assign(memStore, items);
        if (bridge && bridge.storageSet) return wrap(bridge.storageSet(items), cb);
        return wrap(Promise.resolve(true), cb);
      },
      remove: function(keys, cb) {
        var list = Array.isArray(keys) ? keys : [keys];
        list.forEach(function(k){ delete memStore[k]; });
        if (bridge && bridge.storageRemove) return wrap(bridge.storageRemove(keys), cb);
        return wrap(Promise.resolve(true), cb);
      }
    },
    onChanged: {
      addListener: function(fn) { if (typeof fn === "function") storageListeners.push(fn); }
    }
  };
})();
`;

  return shim + "\n" + scriptsBody;
}

async function injectIntoXiaomiWebView(webContents) {
  if (!webContents || webContents.isDestroyed()) return;
  const frames = webContents.mainFrame ? webContents.mainFrame.framesInSubtree : [];
  let bundle = null;
  for (const frame of frames) {
    const url = frame.url || "";
    if (!/^https?:\/\/([a-z0-9-]+\.)*xiaomi\.srv\//i.test(url)) continue;
    try {
      const already = await frame.executeJavaScript("Boolean(window.__LH_INJECTED__)", true);
      if (already) continue;
      if (bundle === null) bundle = buildContentBundle();
      await frame.executeJavaScript(bundle, true);
    } catch (err) {
      console.error("[Injector] Frame failed:", url, err && err.message ? err.message : err);
    }
  }
}

module.exports = { injectIntoXiaomiWebView, buildContentBundle };
