"use strict";

const { ipcMain } = require("electron");
const CH = require("../../shared/ipc-channels");
const store = require("../services/store.service");
const licenseService = require("../services/license.service");
const updaterService = require("../services/updater.service");
const credentialsService = require("../services/credentials.service");

function registerIpc({
  getWindowByWebContents,
  createMainWindow,
  openXiaomi,
  goBack,
  goForward,
  reloadWeb,
  toggleSidePanel,
  openChangelogModal,
  openCameraViewer,
  newTab,
  switchTab,
  closeTab,
  closeSelfTab,
  pushCameraState,
  getCameraSnapshot
}) {
  ipcMain.on(CH.APP_OPEN_XIAOMI, (e) => openXiaomi(e.sender));
  ipcMain.on(CH.APP_GO_BACK, (e) => goBack(e.sender));
  ipcMain.on(CH.APP_GO_FORWARD, (e) => goForward(e.sender));
  ipcMain.on(CH.APP_RELOAD_WEB, (e) => reloadWeb(e.sender));
  ipcMain.on(CH.APP_TOGGLE_SIDEPANEL, (e) => toggleSidePanel(e.sender));
  ipcMain.on(CH.APP_OPEN_INCOGNITO, () => createMainWindow({ incognito: true }));
  ipcMain.on(CH.APP_OPEN_CAMERA_VIEWER, (e) => openCameraViewer(e.sender));
  ipcMain.on(CH.APP_TAB_NEW, (e) => newTab(e.sender));
  ipcMain.on(CH.APP_TAB_SWITCH, (e, tabId) => switchTab(e.sender, tabId));
  ipcMain.on(CH.APP_TAB_CLOSE, (e, tabId) => closeTab(e.sender, tabId));
  ipcMain.on(CH.APP_TAB_CLOSE_SELF, (e) => closeSelfTab(e.sender));
  ipcMain.on(CH.CAMERA_STATE_PUSH, (e, payload) => pushCameraState(e.sender, payload));
  ipcMain.handle(CH.CAMERA_GET_SNAPSHOT, (e) => getCameraSnapshot(e.sender));

  ipcMain.handle(CH.AUTH_LIST_ACCOUNTS, () => credentialsService.listAccounts());
  ipcMain.handle(CH.AUTH_SAVE_ACCOUNT, (_e, payload) => credentialsService.saveAccount(payload));
  ipcMain.handle(CH.AUTH_DELETE_ACCOUNT, (_e, username) => credentialsService.deleteAccount(username));

  ipcMain.handle(CH.UI_LANGUAGE_GET, () => {
    const res = store.get("frameCounterUiLanguage");
    return res && res.frameCounterUiLanguage === "zh-CN" ? "zh-CN" : "vi";
  });

  ipcMain.handle(CH.STORE_GET, (_e, keys) => store.get(keys));
  ipcMain.handle(CH.STORE_SET, (_e, items) => {
    store.set(items);
    return true;
  });
  ipcMain.handle(CH.STORE_REMOVE, (_e, keys) => {
    store.remove(keys);
    return true;
  });

  ipcMain.handle(CH.LICENSE_ACTIVATE, (_e, payload) => licenseService.activateLicense(payload));
  ipcMain.handle(CH.LICENSE_VERIFY, () => licenseService.verifyLicenseWithServer(true));
  ipcMain.handle(CH.LICENSE_STATUS, () => licenseService.getLicenseStatus());
  ipcMain.handle(CH.LICENSE_LOGOUT, () => licenseService.logoutLicense());

  ipcMain.handle(CH.WEBVIEW_EXEC, async (e, req) => {
    const ctx = getWindowByWebContents(e.sender);
    const wv = ctx && ctx.webView;
    if (!wv || !wv.webContents || wv.webContents.isDestroyed()) return [];
    const code = typeof req === "string" ? req : (req && req.code);
    if (!code) return [];
    const frames = wv.webContents.mainFrame ? wv.webContents.mainFrame.framesInSubtree : [];
    const targetFrameIds = req && Array.isArray(req.frameIds) ? new Set(req.frameIds) : null;
    const allFrames = !!(req && req.allFrames);

    const targets = targetFrameIds
      ? frames.filter((f) => targetFrameIds.has(f.frameTreeNodeId))
      : (allFrames ? frames : [wv.webContents.mainFrame].filter(Boolean));

    const results = [];
    for (const frame of targets) {
      try {
        const result = await frame.executeJavaScript(code, true);
        results.push({ frameId: frame.frameTreeNodeId, result });
      } catch {
        results.push({ frameId: frame.frameTreeNodeId, result: null });
      }
    }
    return results;
  });

  ipcMain.handle(CH.WEBVIEW_GET_INFO, (e) => {
    const ctx = getWindowByWebContents(e.sender);
    const wv = ctx && ctx.webView;
    if (!wv || !wv.webContents || wv.webContents.isDestroyed()) return null;
    return {
      id: ctx.webView.webContents.id,
      url: wv.webContents.getURL(),
      title: wv.webContents.getTitle()
    };
  });

  ipcMain.handle(CH.UPDATER_CHECK, () => updaterService.checkForUpdates());
  ipcMain.handle(CH.UPDATER_GET_INFO, () => updaterService.getUpdaterInfo());
  ipcMain.on(CH.UPDATER_INSTALL, () => updaterService.quitAndInstall());
  ipcMain.on("app:open-changelog", (e) => openChangelogModal(e.sender));

  const zhViCache = new Map();
  ipcMain.handle("app:translate-zh-vi", async (_e, text) => {
    const raw = String(text || "").trim();
    if (!raw) return { ok: false, translated: "" };
    if (zhViCache.has(raw)) return { ok: true, translated: zhViCache.get(raw) };
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    try {
      const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=vi&dt=t&q=" + encodeURIComponent(raw);
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) return { ok: false, translated: "" };
      const data = await resp.json();
      const out = Array.isArray(data && data[0])
        ? data[0].map((seg) => (Array.isArray(seg) && seg[0] ? String(seg[0]) : "")).join("").trim()
        : "";
      if (out) {
        if (zhViCache.size > 300) zhViCache.clear();
        zhViCache.set(raw, out);
        return { ok: true, translated: out };
      }
      return { ok: false, translated: "" };
    } catch {
      return { ok: false, translated: "" };
    } finally {
      clearTimeout(tid);
    }
  });
}

module.exports = { registerIpc };
