"use strict";

const { app, BaseWindow, BrowserWindow } = require("electron");
const path = require("path");
const {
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
} = require("./window");
const { registerIpc } = require("./ipc/register-ipc");
const store = require("./services/store.service");
const licenseService = require("./services/license.service");
const updaterService = require("./services/updater.service");

// Prevent Windows DWM occlusion from falsely hiding WebContentsView surfaces.
// Keep renderer processes from being backgrounded so LiDAR pages keep painting while focused.
// Leave Chromium's GPU blocklist & rasterization defaults intact so Windows machines with older GPU drivers stay stable.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-renderer-backgrounding");

app.on("child-process-gone", (_ev, details) => {
  if (details && details.type === "GPU") {
    console.error("[GPU] child-process-gone:", details.reason, "exitCode:", details.exitCode);
    setTimeout(() => relayoutAllWindows(), 120);
    setTimeout(() => relayoutAllWindows(), 420);
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const wins = BaseWindow.getAllWindows();
    if (wins.length > 0) {
      const w = wins[0];
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    }
  });
}

app.on("certificate-error", (event, _webContents, url, _error, _cert, callback) => {
  if (url.includes("xiaomi.srv")) {
    event.preventDefault();
    callback(true);
    return;
  }
  callback(false);
});

let changelogWin = null;

function openChangelogModal(senderWc) {
  if (changelogWin && !changelogWin.isDestroyed()) {
    changelogWin.focus();
    return;
  }
  const ctx = getWindowByWebContents(senderWc);
  changelogWin = new BrowserWindow({
    width: 520,
    height: 480,
    resizable: false,
    minimizable: false,
    maximizable: false,
    closable: true,
    parent: ctx ? ctx.mainWindow : undefined,
    modal: false,
    title: "Cập nhật & Có gì mới",
    webPreferences: {
      preload: path.join(__dirname, "../preload/changelog.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  changelogWin.setMenuBarVisibility(false);
  changelogWin.loadFile(path.join(__dirname, "../renderer/changelog.html"));
  changelogWin.on("closed", () => {
    changelogWin = null;
  });
}

app.whenReady().then(() => {
  registerIpc({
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
  });
  createMainWindow();
  licenseService.startHeartbeat();
  updaterService.initUpdater((payload) => sendUpdaterStatus(payload));

  app.on("activate", () => {
    if (BaseWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("before-quit", () => {
  licenseService.stopHeartbeat();
  updaterService.stopUpdater();
  store.flushStore();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
