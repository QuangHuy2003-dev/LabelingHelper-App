"use strict";

const { BaseWindow, BrowserWindow, WebContentsView } = require("electron");
const path = require("path");
const CH = require("../shared/ipc-channels");
const store = require("./services/store.service");
const { injectIntoXiaomiWebView } = require("./services/injector.service");

const TARGET_URL = "http://global-autolabeling-service.evad.xiaomi.srv/appen/ui#/user/login";
const TASKS_LIST_URL = "http://global-autolabeling-service.evad.xiaomi.srv/appen/ui#/worker-jobs/tasks/in-progress";
const TOOLBAR_HEIGHT = 86;
const SIDEPANEL_WIDTH = 390;
const WIN_IDLE_REPAINT_MS = 90 * 1000;
const WIN_REPAINT_SETTLE_MS = 80;

let nextTabId = 1;

function isTaskStartUrl(u) {
  return typeof u === "string" && /\/appen\/mashup\/|task-start/i.test(u);
}

function isTasksListUrl(u) {
  return typeof u === "string" && /\/appen\/ui#\//i.test(u) && !/\/user\/login/i.test(u);
}

const windows = new Set();
const wcToCtx = new Map();
let lastUpdaterStatus = null;

function setViewVisible(view, visible) {
  if (view && typeof view.setVisible === "function") {
    view.setVisible(visible);
  }
}

function showView(view, bounds) {
  if (!isViewAlive(view)) return;
  // Show first: Windows ignores bounds changes while a WebContentsView is hidden.
  setViewVisible(view, true);
  view.setBounds(bounds);
}

function hideViewKeepSurface(view, parkX, parkY) {
  if (!isViewAlive(view)) return;
  setViewVisible(view, false);
  // Keep a 1x1 compositor surface. A 0x0 WebContentsView on Windows often stays blank after restore.
  view.setBounds({
    x: Math.max(0, parkX),
    y: Math.max(0, parkY),
    width: 1,
    height: 1
  });
}

function layoutWindow(ctx) {
  if (!ctx || !ctx.mainWindow || ctx.mainWindow.isDestroyed()) return;
  const [width, height] = ctx.mainWindow.getContentSize();
  if (width <= 0 || height <= 0) return;
  const full = ctx.isHtmlFullscreen || ctx.isWinFullscreen;
  const barH = full ? 0 : TOOLBAR_HEIGHT;
  const panelW = (ctx.sidePanelOpen && !full) ? SIDEPANEL_WIDTH : 0;
  const contentW = Math.max(1, width - panelW);
  const contentH = Math.max(1, height - barH);
  const contentBounds = { x: 0, y: barH, width: contentW, height: contentH };

  if (isViewAlive(ctx.toolbarView)) {
    if (full) {
      hideViewKeepSurface(ctx.toolbarView, 0, 0);
    } else {
      showView(ctx.toolbarView, { x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, barH) });
    }
  }
  for (const tab of ctx.tabs) {
    if (!isViewAlive(tab.webView)) continue;
    const isActive = tab.id === ctx.activeTabId;
    if (isActive) {
      showView(tab.webView, contentBounds);
    } else {
      // Keep the live content size so the compositor surface survives tab switches.
      setViewVisible(tab.webView, false);
      tab.webView.setBounds(contentBounds);
    }
  }
  if (isViewAlive(ctx.sidePanelView)) {
    if (panelW > 0) {
      showView(ctx.sidePanelView, { x: contentW, y: barH, width: panelW, height: contentH });
    } else {
      hideViewKeepSurface(ctx.sidePanelView, Math.max(0, width - 1), Math.max(0, barH));
    }
  }
}

function forceRepaintActiveWebView(ctx) {
  if (process.platform !== "win32") return;
  if (!ctx || !ctx.mainWindow || ctx.mainWindow.isDestroyed()) return;
  const active = getActiveTab(ctx);
  if (!active || !isViewAlive(active.webView)) return;
  const [width, height] = ctx.mainWindow.getContentSize();
  if (width <= 2 || height <= 2) return;
  const full = ctx.isHtmlFullscreen || ctx.isWinFullscreen;
  const barH = full ? 0 : TOOLBAR_HEIGHT;
  const panelW = (ctx.sidePanelOpen && !full) ? SIDEPANEL_WIDTH : 0;
  const contentW = Math.max(2, width - panelW);
  const contentH = Math.max(2, height - barH);

  if (ctx._repaintTimer) {
    clearTimeout(ctx._repaintTimer);
    ctx._repaintTimer = null;
  }
  try {
    showView(active.webView, { x: 0, y: barH, width: contentW - 1, height: contentH });
  } catch {}
  ctx._repaintTimer = setTimeout(() => {
    ctx._repaintTimer = null;
    if (!ctx.mainWindow || ctx.mainWindow.isDestroyed()) return;
    const cur = getActiveTab(ctx);
    if (!cur || !isViewAlive(cur.webView)) return;
    layoutWindow(ctx);
    try {
      if (typeof cur.webView.webContents.invalidate === "function") {
        cur.webView.webContents.invalidate();
      }
    } catch {}
  }, WIN_REPAINT_SETTLE_MS);
}

function stopWinIdleRepaint(ctx) {
  if (ctx && ctx._idleRepaintTimer) {
    clearInterval(ctx._idleRepaintTimer);
    ctx._idleRepaintTimer = null;
  }
}

function startWinIdleRepaint(ctx) {
  if (process.platform !== "win32" || !ctx) return;
  stopWinIdleRepaint(ctx);
  ctx._idleRepaintTimer = setInterval(() => {
    if (!ctx.mainWindow || ctx.mainWindow.isDestroyed()) return;
    if (ctx.mainWindow.isMinimized() || !ctx.mainWindow.isVisible() || !ctx.mainWindow.isFocused()) return;
    scheduleRelayout(ctx);
  }, WIN_IDLE_REPAINT_MS);
}

function scheduleRelayout(ctx) {
  layoutWindow(ctx);
  setTimeout(() => {
    layoutWindow(ctx);
    forceRepaintActiveWebView(ctx);
  }, 80);
}

function relayoutAllWindows() {
  for (const ctx of windows) {
    scheduleRelayout(ctx);
  }
}

function getActiveTab(ctx) {
  if (!ctx || !Array.isArray(ctx.tabs)) return null;
  return ctx.tabs.find((t) => t.id === ctx.activeTabId) || ctx.tabs[0] || null;
}

function deriveTabTitle(url, rawTitle) {
  if (rawTitle && rawTitle !== "welcome.html" && !/^https?:\/\//i.test(rawTitle) && rawTitle !== "about:blank") {
    return rawTitle;
  }
  if (!url) return "Tab mới";
  if (url.startsWith("file://")) return "Trang chủ";
  if (/qa-task-start/i.test(url)) return "QA Task";
  if (/\/appen\/mashup\//i.test(url)) return "Làm bài";
  if (/worker-jobs\/tasks/i.test(url)) return "Danh sách bài";
  if (/\/user\/login/i.test(url)) return "Đăng nhập";
  return "Appen";
}

function broadcastTabs(ctx) {
  if (!ctx || !isViewAlive(ctx.toolbarView)) return;
  ctx.toolbarView.webContents.send(CH.APP_TAB_LIST, {
    activeTabId: ctx.activeTabId,
    tabs: ctx.tabs.map((t) => ({
      id: t.id,
      title: deriveTabTitle(t.url, t.title),
      url: t.url || "",
      loading: !!t.loading
    }))
  });
}

function syncNavStateForCtx(ctx, extra) {
  const active = getActiveTab(ctx);
  if (!active || !isViewAlive(active.webView) || !isViewAlive(ctx.toolbarView)) return;
  const wc = active.webView.webContents;
  const currentUrl = wc.getURL();
  active.url = currentUrl;
  if (isTasksListUrl(currentUrl)) {
    ctx.lastAppenListUrl = currentUrl;
  }
  const nativeCanGoBack = wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
  ctx.toolbarView.webContents.send(CH.APP_NAV_STATE, Object.assign({
    url: currentUrl,
    canGoBack: nativeCanGoBack || isTaskStartUrl(currentUrl),
    canGoForward: wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward(),
    loading: wc.isLoading()
  }, extra || {}));
}

function setCameraActiveForView(wv, active) {
  if (!isViewAlive(wv)) return;
  const val = active ? "true" : "false";
  const js = "window.__LH_CAMERA_ACTIVE__=" + val + ";window.postMessage({__lhCameraActive:" + val + "},'*');";
  const frames = wv.webContents.mainFrame ? wv.webContents.mainFrame.framesInSubtree : [];
  for (const f of frames) {
    try {
      if (/^https?:\/\/([a-z0-9-]+\.)*xiaomi\.srv\//i.test(f.url || "")) {
        f.executeJavaScript(js, true).catch(() => {});
      }
    } catch {}
  }
}

function broadcastCameraActive(ctx, active) {
  if (!ctx || !Array.isArray(ctx.tabs)) return;
  for (const tab of ctx.tabs) {
    setCameraActiveForView(tab.webView, active);
  }
}

function forceEmitCameraForView(wv) {
  if (!isViewAlive(wv)) return;
  const frames = wv.webContents.mainFrame ? wv.webContents.mainFrame.framesInSubtree : [];
  for (const f of frames) {
    try {
      if (/^https?:\/\/([a-z0-9-]+\.)*xiaomi\.srv\//i.test(f.url || "")) {
        f.executeJavaScript("window.__LH_CAMERA_FORCE_EMIT__&&window.__LH_CAMERA_FORCE_EMIT__()", true).catch(() => {});
      }
    } catch {}
  }
}

function activateTab(ctx, tabId) {
  if (!ctx) return;
  const target = ctx.tabs.find((t) => t.id === tabId);
  if (!target) return;
  ctx.activeTabId = target.id;
  if (isViewAlive(target.webView) && ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
    try {
      ctx.mainWindow.contentView.addChildView(target.webView);
    } catch {}
  }
  // Keep Chromium's default background throttling. Disabling it while a view is hidden
  // can desync the Windows compositor and leave the labeling surface blank.
  layoutWindow(ctx);
  forceRepaintActiveWebView(ctx);
  syncNavStateForCtx(ctx);
  broadcastTabs(ctx);
  if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
    forceEmitCameraForView(target.webView);
  }
}

function removeTabFromCtx(ctx, tabId) {
  if (!ctx) return;
  const idx = ctx.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return;

  if (ctx.tabs.length <= 1) {
    const only = ctx.tabs[0];
    if (only && isViewAlive(only.webView) && isTaskStartUrl(only.webView.webContents.getURL())) {
      only.webView.webContents.loadURL(ctx.lastAppenListUrl || TASKS_LIST_URL);
    }
    return;
  }

  const [removed] = ctx.tabs.splice(idx, 1);
  if (removed && removed.webView) {
    if (isViewAlive(removed.webView)) {
      wcToCtx.delete(removed.webView.webContents.id);
    }
    try {
      ctx.mainWindow.contentView.removeChildView(removed.webView);
    } catch {}
    try {
      if (isViewAlive(removed.webView)) removed.webView.webContents.close();
    } catch {}
  }

  if (ctx.activeTabId === tabId) {
    const opener = removed && removed.openerTabId
      ? ctx.tabs.find((t) => t.id === removed.openerTabId)
      : null;
    const nextTab = opener || ctx.tabs[Math.min(idx, ctx.tabs.length - 1)] || ctx.tabs[0];
    if (nextTab) {
      ctx.activeTabId = nextTab.id;
      if (isViewAlive(nextTab.webView) && ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
        try {
          ctx.mainWindow.contentView.addChildView(nextTab.webView);
        } catch {}
      }
    }
  }

  layoutWindow(ctx);
  forceRepaintActiveWebView(ctx);
  syncNavStateForCtx(ctx);
  broadcastTabs(ctx);
}

function createTab(ctx, opts = {}) {
  if (!ctx || !ctx.mainWindow || ctx.mainWindow.isDestroyed()) return null;
  const wv = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "../preload/xiaomi.js"),
      partition: ctx.partition,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true,
      backgroundThrottling: true
    }
  });

  const tab = {
    id: nextTabId++,
    title: opts.title || "",
    url: opts.url || "",
    loading: false,
    openerTabId: opts.openerTabId || null,
    webView: wv
  };

  ctx.tabs.push(tab);
  ctx.mainWindow.contentView.addChildView(wv);
  wcToCtx.set(wv.webContents.id, ctx);

  wv.webContents.on("before-input-event", (ev, input) => {
    if (!input || input.type !== "keyDown") return;
    const isF12 = input.key === "F12" || input.code === "F12";
    const isDevToolsChord = (input.meta && input.alt && input.code === "KeyI") ||
      (input.control && input.shift && input.code === "KeyI");
    if (isF12 || isDevToolsChord) {
      ev.preventDefault();
      if (wv.webContents.isDevToolsOpened()) {
        wv.webContents.closeDevTools();
      } else {
        wv.webContents.openDevTools({ mode: "detach" });
      }
    }
  });

  wv.webContents.on("enter-html-full-screen", () => {
    ctx.isHtmlFullscreen = true;
    scheduleRelayout(ctx);
  });
  wv.webContents.on("leave-html-full-screen", () => {
    ctx.isHtmlFullscreen = false;
    scheduleRelayout(ctx);
  });

  wv.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url)) {
      const cur = wv.webContents.getURL();
      if (isTasksListUrl(cur)) ctx.lastAppenListUrl = cur;
      createTab(ctx, { url, openerTabId: tab.id, activate: true });
    }
    return { action: "deny" };
  });

  wv.webContents.on("close", (ev) => {
    if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    removeTabFromCtx(ctx, tab.id);
  });

  wv.webContents.on("did-start-loading", () => {
    tab.loading = true;
    tab.url = wv.webContents.getURL() || tab.url;
    if (tab.id === ctx.activeTabId) syncNavStateForCtx(ctx, { loading: true });
    broadcastTabs(ctx);
  });
  wv.webContents.on("did-stop-loading", () => {
    tab.loading = false;
    tab.url = wv.webContents.getURL() || tab.url;
    if (tab.id === ctx.activeTabId) syncNavStateForCtx(ctx, { loading: false });
    broadcastTabs(ctx);
  });
  wv.webContents.on("page-title-updated", (_ev, title) => {
    tab.title = title || "";
    broadcastTabs(ctx);
  });
  wv.webContents.on("dom-ready", () => {
    injectIntoXiaomiWebView(wv.webContents);
  });
  wv.webContents.on("did-frame-finish-load", () => {
    injectIntoXiaomiWebView(wv.webContents);
  });
  wv.webContents.on("did-finish-load", () => {
    tab.loading = false;
    tab.url = wv.webContents.getURL() || tab.url;
    tab.title = wv.webContents.getTitle() || tab.title;
    if (tab.id === ctx.activeTabId) {
      syncNavStateForCtx(ctx, { loading: false });
      forceRepaintActiveWebView(ctx);
    }
    broadcastTabs(ctx);
    injectIntoXiaomiWebView(wv.webContents).then(() => {
      if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
        setCameraActiveForView(wv, true);
      }
    }).catch(() => {});
  });
  wv.webContents.on("did-navigate-in-page", () => {
    tab.url = wv.webContents.getURL() || tab.url;
    if (tab.id === ctx.activeTabId) syncNavStateForCtx(ctx);
    broadcastTabs(ctx);
  });
  wv.webContents.on("did-fail-load", (_ev, code, desc, url, isMainFrame) => {
    tab.loading = false;
    if (tab.id === ctx.activeTabId) {
      syncNavStateForCtx(ctx, { loading: false });
      if (code !== -3 && isViewAlive(ctx.toolbarView)) {
        ctx.toolbarView.webContents.send(CH.APP_LOAD_ERROR, { code, desc, url, isMainFrame });
      }
    }
    broadcastTabs(ctx);
  });
  wv.webContents.on("render-process-gone", (_ev, details) => {
    console.error("[WebView] render-process-gone:", details && details.reason);
    if (!isViewAlive(wv)) return;
    const currentUrl = wv.webContents.getURL();
    if (/^https?:\/\//i.test(currentUrl)) {
      setTimeout(() => {
        if (isViewAlive(wv)) wv.webContents.reload();
      }, 400);
    }
  });

  if (opts.file) {
    wv.webContents.loadFile(opts.file);
  } else {
    wv.webContents.loadURL(opts.url || TASKS_LIST_URL);
  }

  if (opts.activate !== false) {
    activateTab(ctx, tab.id);
  } else {
    layoutWindow(ctx);
    broadcastTabs(ctx);
  }
  return tab;
}

function createMainWindow(opts = {}) {
  const incognito = !!opts.incognito;
  const partition = incognito ? `incognito-xiaomi-${Date.now()}` : "persist:xiaomi";

  const mainWindow = new BaseWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#14161a",
    autoHideMenuBar: true,
    title: incognito ? "Labeling Helper — Cửa sổ Ẩn danh" : "Labeling Helper Desktop"
  });
  if (process.platform === "win32") {
    try {
      mainWindow.setMenuBarVisibility(false);
    } catch {}
  }

  const toolbarView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "../preload/toolbar.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true
    }
  });
  toolbarView.webContents.loadFile(path.join(__dirname, "../renderer/toolbar.html"), {
    query: incognito ? { incognito: "1" } : {}
  });

  const sidePanelView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "../preload/sidepanel.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true
    }
  });
  sidePanelView.webContents.loadFile(path.join(__dirname, "../extension/sidepanel.html"));

  mainWindow.contentView.addChildView(toolbarView);
  mainWindow.contentView.addChildView(sidePanelView);

  const storedLicense = store.get("frameCounterLicenseState") || {};
  const licenseSt = storedLicense.frameCounterLicenseState;
  const hasValidLicense = Boolean(licenseSt && licenseSt.valid === true);

  const ctx = {
    incognito,
    partition,
    mainWindow,
    toolbarView,
    tabs: [],
    activeTabId: null,
    get webView() {
      const active = getActiveTab(this);
      return active ? active.webView : null;
    },
    sidePanelView,
    cameraWindow: null,
    cameraState: null,
    cameraCalibs: null,
    cameraFramesImages: null,
    sidePanelOpen: !hasValidLicense,
    lastAppenListUrl: TASKS_LIST_URL,
    isHtmlFullscreen: false,
    isWinFullscreen: false,
    unsubscribeStore: null
  };

  windows.add(ctx);
  wcToCtx.set(toolbarView.webContents.id, ctx);
  wcToCtx.set(sidePanelView.webContents.id, ctx);

  mainWindow.on("resize", () => layoutWindow(ctx));
  mainWindow.on("maximize", () => scheduleRelayout(ctx));
  mainWindow.on("unmaximize", () => scheduleRelayout(ctx));
  mainWindow.on("restore", () => scheduleRelayout(ctx));
  mainWindow.on("show", () => scheduleRelayout(ctx));
  mainWindow.on("focus", () => scheduleRelayout(ctx));
  mainWindow.on("enter-full-screen", () => {
    ctx.isWinFullscreen = true;
    scheduleRelayout(ctx);
  });
  mainWindow.on("leave-full-screen", () => {
    ctx.isWinFullscreen = false;
    scheduleRelayout(ctx);
  });
  startWinIdleRepaint(ctx);

  toolbarView.webContents.on("did-finish-load", () => {
    if (lastUpdaterStatus && isViewAlive(toolbarView)) {
      toolbarView.webContents.send(CH.UPDATER_STATUS, lastUpdaterStatus);
    }
    const langRes = store.get("frameCounterUiLanguage");
    const uiLang = langRes && langRes.frameCounterUiLanguage === "zh-CN" ? "zh-CN" : "vi";
    if (isViewAlive(toolbarView)) {
      toolbarView.webContents.send(CH.UI_LANGUAGE_CHANGED, uiLang);
    }
    broadcastTabs(ctx);
    syncNavStateForCtx(ctx);
  });

  if (incognito) {
    createTab(ctx, { url: TARGET_URL, activate: true });
  } else {
    createTab(ctx, { file: path.join(__dirname, "../renderer/welcome.html"), title: "Trang chủ", activate: true });
  }

  ctx.unsubscribeStore = store.onStoreChanged((changes) => {
    // Skip noisy status/bounds keys that Appen web frames never listen to
    const pageChanges = {};
    if (changes && typeof changes === "object") {
      for (const k of Object.keys(changes)) {
        if (k === "frameCounterInjectStatus" || k === "cameraWindowBounds") continue;
        pageChanges[k] = changes[k];
      }
    }
    if (Object.keys(pageChanges).length > 0) {
      const js = "window.__LH_APPLY_STORE_CHANGES__&&window.__LH_APPLY_STORE_CHANGES__(" + JSON.stringify(pageChanges) + ")";
      for (const tab of ctx.tabs) {
        if (!isViewAlive(tab.webView)) continue;
        for (const frame of tab.webView.webContents.mainFrame.framesInSubtree) {
          try {
            if (/^https?:\/\/([a-z0-9-]+\.)*xiaomi\.srv\//i.test(frame.url || "")) {
              frame.executeJavaScript(js, true).catch(() => {});
            }
          } catch {}
        }
      }
    }
    if (!sidePanelView.webContents.isDestroyed()) {
      sidePanelView.webContents.send(CH.STORE_CHANGED, changes);
    }
    if (changes && Object.prototype.hasOwnProperty.call(changes, "frameCounterUiLanguage")) {
      const nextLang = changes.frameCounterUiLanguage && changes.frameCounterUiLanguage.newValue === "zh-CN" ? "zh-CN" : "vi";
      if (isViewAlive(toolbarView)) toolbarView.webContents.send(CH.UI_LANGUAGE_CHANGED, nextLang);
      if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
        ctx.cameraWindow.webContents.send(CH.UI_LANGUAGE_CHANGED, nextLang);
      }
    }
  });

  mainWindow.on("closed", () => {
    stopWinIdleRepaint(ctx);
    if (ctx._repaintTimer) {
      clearTimeout(ctx._repaintTimer);
      ctx._repaintTimer = null;
    }
    if (ctx.unsubscribeStore) ctx.unsubscribeStore();
    if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
      ctx.cameraWindow.close();
    }
    wcToCtx.delete(toolbarView.webContents.id);
    for (const tab of ctx.tabs) {
      if (tab.webView && isViewAlive(tab.webView)) {
        wcToCtx.delete(tab.webView.webContents.id);
        try { tab.webView.webContents.close(); } catch {}
      }
    }
    wcToCtx.delete(sidePanelView.webContents.id);
    windows.delete(ctx);
  });

  return mainWindow;
}

function getWindowByWebContents(wc) {
  if (!wc) return windows.values().next().value || null;
  return wcToCtx.get(wc.id) || windows.values().next().value || null;
}

function sendUpdaterStatus(payload) {
  lastUpdaterStatus = payload;
  for (const ctx of windows) {
    if (ctx.toolbarView && !ctx.toolbarView.webContents.isDestroyed()) {
      ctx.toolbarView.webContents.send(CH.UPDATER_STATUS, payload);
    }
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send(CH.UPDATER_STATUS, payload);
    }
  }
}

function isViewAlive(view) {
  return Boolean(view && view.webContents && !view.webContents.isDestroyed());
}

function openXiaomi(wc) {
  const ctx = getWindowByWebContents(wc);
  if (ctx && isViewAlive(ctx.webView)) {
    ctx.webView.webContents.loadURL(TARGET_URL);
  }
}

function goBack(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx || !isViewAlive(ctx.webView)) return;
  const w = ctx.webView.webContents;
  if (w.navigationHistory ? w.navigationHistory.canGoBack() : w.canGoBack()) {
    w.navigationHistory ? w.navigationHistory.goBack() : w.goBack();
  } else if (isTaskStartUrl(w.getURL())) {
    w.loadURL(ctx.lastAppenListUrl || TASKS_LIST_URL);
  }
}

function goForward(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx || !isViewAlive(ctx.webView)) return;
  const w = ctx.webView.webContents;
  if (w.navigationHistory ? w.navigationHistory.canGoForward() : w.canGoForward()) {
    w.navigationHistory ? w.navigationHistory.goForward() : w.goForward();
  }
}

function reloadWeb(wc) {
  const ctx = getWindowByWebContents(wc);
  if (ctx && isViewAlive(ctx.webView)) {
    ctx.webView.webContents.reload();
  }
}

function toggleSidePanel(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx) return;
  ctx.sidePanelOpen = !ctx.sidePanelOpen;
  scheduleRelayout(ctx);
}

function newTab(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx) return;
  const active = getActiveTab(ctx);
  const curUrl = active && isViewAlive(active.webView) ? active.webView.webContents.getURL() : "";
  const isLoggedInPage = isTasksListUrl(curUrl) || isTaskStartUrl(curUrl);
  const nextUrl = isLoggedInPage ? (ctx.lastAppenListUrl || TASKS_LIST_URL) : TARGET_URL;
  createTab(ctx, { url: nextUrl, activate: true });
}

function switchTab(wc, tabId) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx) return;
  activateTab(ctx, Number(tabId));
}

function closeTab(wc, tabId) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx) return;
  removeTabFromCtx(ctx, Number(tabId));
}

function closeSelfTab(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx || !wc) return;
  const senderTab = ctx.tabs.find((t) => t.webView && isViewAlive(t.webView) && t.webView.webContents.id === wc.id);
  if (senderTab) removeTabFromCtx(ctx, senderTab.id);
}

function openCameraViewer(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx) return;
  if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
    if (ctx.cameraWindow.isMinimized()) ctx.cameraWindow.restore();
    ctx.cameraWindow.show();
    ctx.cameraWindow.focus();
    return;
  }

  const saved = store.get("cameraWindowBounds") || {};
  const bounds = (saved && typeof saved.cameraWindowBounds === "object") ? saved.cameraWindowBounds : {};
  const winOpts = {
    width: Number(bounds.width) >= 640 ? Number(bounds.width) : 1140,
    height: Number(bounds.height) >= 480 ? Number(bounds.height) : 780,
    minWidth: 640,
    minHeight: 480,
    title: ctx.incognito ? "Camera Realtime (Ẩn danh)" : "Camera Realtime — Labeling Helper",
    webPreferences: {
      preload: path.join(__dirname, "../preload/camera-viewer.js"),
      partition: ctx.partition,
      contextIsolation: true,
      nodeIntegration: false
    }
  };
  if (Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) {
    winOpts.x = bounds.x;
    winOpts.y = bounds.y;
  }

  const camWin = new BrowserWindow(winOpts);
  camWin.setMenuBarVisibility(false);
  const camWcId = camWin.webContents.id;
  ctx.cameraWindow = camWin;
  wcToCtx.set(camWcId, ctx);

  let saveBoundsTimer = null;
  const persistBounds = () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => {
      if (camWin.isDestroyed() || camWin.isMinimized() || camWin.isMaximized()) return;
      try {
        store.set({ cameraWindowBounds: camWin.getBounds() });
      } catch {}
    }, 300);
  };
  camWin.on("moved", persistBounds);
  camWin.on("resized", persistBounds);
  camWin.on("closed", () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    wcToCtx.delete(camWcId);
    if (ctx.cameraWindow === camWin) {
      ctx.cameraWindow = null;
      broadcastCameraActive(ctx, false);
    }
  });

  camWin.loadFile(path.join(__dirname, "../renderer/camera-viewer.html"));
  broadcastCameraActive(ctx, true);

  const activeTab = getActiveTab(ctx);
  const activeWv = activeTab && activeTab.webView;
  if (activeWv && isViewAlive(activeWv)) {
    injectIntoXiaomiWebView(activeWv.webContents).then(() => {
      setCameraActiveForView(activeWv, true);
      forceEmitCameraForView(activeWv);
    }).catch(() => {});
  }
}

function pushCameraState(wc, payload) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx || !payload || typeof payload !== "object") return;
  const active = getActiveTab(ctx);
  if (active && isViewAlive(active.webView) && wc && active.webView.webContents.id !== wc.id) {
    return;
  }

  if (Array.isArray(payload.calibs) && payload.calibs.length) {
    ctx.cameraCalibs = payload.calibs;
  }
  if (Array.isArray(payload.framesImages) && payload.framesImages.length) {
    ctx.cameraFramesImages = payload.framesImages;
  }

  const prev = ctx.cameraState || {};
  const usePayloadLidar = Boolean(payload.hasLidar) || !prev.hasLidar;
  const frame = usePayloadLidar ? (Number(payload.frame) || 0) : (Number(prev.frame) || 0);
  const framesList = ctx.cameraFramesImages;

  const merged = {
    hasLidar: Boolean(prev.hasLidar || payload.hasLidar),
    metaVersion: Math.max(Number(prev.metaVersion) || 0, Number(payload.metaVersion) || 0),
    frame,
    totalFrames: framesList ? framesList.length : (payload.totalFrames || prev.totalFrames || 0),
    selectedId: usePayloadLidar ? payload.selectedId : prev.selectedId,
    displayId: usePayloadLidar ? payload.displayId : prev.displayId,
    category: usePayloadLidar ? payload.category : prev.category,
    labels: usePayloadLidar ? payload.labels : prev.labels,
    cube: usePayloadLidar ? payload.cube : prev.cube,
    sourceKind: usePayloadLidar ? payload.sourceKind : prev.sourceKind,
    nearFrame: usePayloadLidar ? payload.nearFrame : prev.nearFrame,
    objectList: usePayloadLidar ? payload.objectList : prev.objectList,
    record: payload.record || prev.record || null,
    calibs: ctx.cameraCalibs || null,
    frameImages: (framesList && framesList[frame]) || payload.frameImages || prev.frameImages || null,
    adjacentImages: framesList
      ? { prev: framesList[frame - 1] || null, next: framesList[frame + 1] || null }
      : (payload.adjacentImages || prev.adjacentImages || null),
    at: payload.at || Date.now()
  };

  ctx.cameraState = merged;
  if (ctx.cameraWindow && !ctx.cameraWindow.isDestroyed()) {
    ctx.cameraWindow.webContents.send(CH.CAMERA_STATE_UPDATE, merged);
  }
}

function getCameraSnapshot(wc) {
  const ctx = getWindowByWebContents(wc);
  if (!ctx || !ctx.cameraState) return null;
  return Object.assign({}, ctx.cameraState, {
    calibs: ctx.cameraState.calibs || ctx.cameraCalibs || null
  });
}

module.exports = {
  createMainWindow,
  getWindowByWebContents,
  sendUpdaterStatus,
  openXiaomi,
  goBack,
  goForward,
  reloadWeb,
  toggleSidePanel,
  openCameraViewer,
  newTab,
  switchTab,
  closeTab,
  closeSelfTab,
  pushCameraState,
  getCameraSnapshot,
  relayoutAllWindows
};
