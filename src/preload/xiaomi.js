"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronBridge", {
  storageGet: (keys) => ipcRenderer.invoke("store:get", keys),
  storageSet: (items) => ipcRenderer.invoke("store:set", items),
  storageRemove: (keys) => ipcRenderer.invoke("store:remove", keys),
  onStorageChanged: (cb) => ipcRenderer.on("store:changed", (_e, changes) => cb(changes)),
  getLicenseStatus: () => ipcRenderer.invoke("license:status"),
  openXiaomi: () => ipcRenderer.send("app:open-xiaomi"),
  closeSelfTab: () => ipcRenderer.send("app:tab-close-self"),
  sendCameraState: (payload) => ipcRenderer.send("camera:state-push", payload),
  listSavedAccounts: () => ipcRenderer.invoke("auth:list-accounts"),
  saveAccount: (payload) => ipcRenderer.invoke("auth:save-account", payload),
  deleteSavedAccount: (username) => ipcRenderer.invoke("auth:delete-account", username),
  translateZhToVi: (text) => ipcRenderer.invoke("app:translate-zh-vi", text)
});
