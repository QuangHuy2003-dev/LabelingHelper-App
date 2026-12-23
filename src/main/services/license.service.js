"use strict";

const crypto = require("crypto");
const { app, net } = require("electron");
const store = require("./store.service");
const { getHardwareDeviceId } = require("./machine-id.service");

function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const fn = net && typeof net.fetch === "function" ? net.fetch : fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fn(url, Object.assign({}, options, { signal: controller.signal })).finally(() => {
    clearTimeout(timer);
  });
}

const LICENSE_STATE_KEY = "frameCounterLicenseState";
const LICENSE_API_BASE_KEY = "frameCounterLicenseApiBase";
const DEVICE_ID_KEY = "frameCounterDeviceId";
const DEFAULT_LICENSE_API_BASE = "https://be-labeling.vercel.app";
const TERMINAL_REASONS = new Set([
  "KEY_REVOKED",
  "KEY_NOT_FOUND",
  "EMAIL_MISMATCH",
  "DEVICE_MISMATCH",
  "KEY_EXPIRED",
  "LOCKED",
  "ACTIVATE_FAILED",
  "NOT_ACTIVATED",
  "LOGGED_OUT"
]);

let heartbeatTimer = null;

function normalizeApiBase(url) {
  return typeof url === "string" ? url.trim().replace(/\/+$/, "") : "";
}

function compareVersions(a, b) {
  const pa = String(a || "0").split(".").map(Number);
  const pb = String(b || "0").split(".").map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function buildAntiReplayHeaders(email, licenseKey, deviceId) {
  const ts = String(Date.now());
  const nonce = crypto.randomUUID();
  const raw = `${email}|${licenseKey}|${deviceId}|${ts}|${nonce}|fc-lh-v2-anti-replay`;
  const hex = crypto.createHash("sha256").update(raw).digest("hex");
  return {
    "Content-Type": "application/json",
    "x-fc-ts": ts,
    "x-fc-nonce": nonce,
    "x-fc-proof": hex
  };
}

function saveLicenseState(state) {
  store.set({ [LICENSE_STATE_KEY]: state });
  return state;
}

async function activateLicense(payload = {}) {
  const apiBase = normalizeApiBase(payload.apiBase) || DEFAULT_LICENSE_API_BASE;
  const userName = typeof payload.userName === "string" ? payload.userName.trim().slice(0, 120) : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const licenseKey = typeof payload.licenseKey === "string" ? payload.licenseKey.trim().toUpperCase() : "";

  if (!userName) return { ok: false, valid: false, message: "Vui lòng nhập Họ & Tên của bạn." };
  if (!email || !licenseKey) return { ok: false, valid: false, message: "Vui lòng nhập đầy đủ Gmail và License Key." };

  const deviceId = getHardwareDeviceId();
  store.set({ [LICENSE_API_BASE_KEY]: apiBase, [DEVICE_ID_KEY]: deviceId });

  try {
    const resp = await fetchWithTimeout(`${apiBase}/api/license/activate`, {
      method: "POST",
      headers: buildAntiReplayHeaders(email, licenseKey, deviceId),
      body: JSON.stringify({ user_name: userName, email, license_key: licenseKey, device_id: deviceId })
    });
    const data = await resp.json();

    if (!resp.ok || !data.ok) {
      const failState = saveLicenseState({
        valid: false,
        userName,
        email,
        licenseKey,
        deviceId,
        reason: data.error || "ACTIVATE_FAILED",
        message: data.message || "Kích hoạt bản quyền thất bại.",
        runtimeConfig: null,
        lastVerifiedAt: Date.now()
      });
      stopHeartbeat();
      return { ok: false, valid: false, message: failState.message, state: failState };
    }

    const curVer = app.getVersion() || "1.0.0";
    const minVer = (data.runtimeConfig && data.runtimeConfig.minVersion) || "1.0";
    const needsMandatoryUpdate = compareVersions(curVer, minVer) < 0;

    const okState = saveLicenseState({
      valid: !needsMandatoryUpdate,
      userName: (data.license && data.license.userName) || userName,
      email: data.license.email,
      licenseKey: data.license.key,
      deviceId,
      plan: data.license.plan,
      expiresAt: data.license.expiresAt,
      runtimeConfig: data.runtimeConfig || null,
      signature: data.signature || "",
      reason: needsMandatoryUpdate ? "UPDATE_REQUIRED" : "OK",
      message: needsMandatoryUpdate ? "Phiên bản quá cũ, vui lòng cập nhật bản mới." : "Kích hoạt thành công!",
      lastVerifiedAt: Date.now()
    });
    if (okState.valid) startHeartbeat();
    return { ok: true, valid: okState.valid, state: okState };
  } catch (err) {
    return {
      ok: false,
      valid: false,
      message: "Không thể kết nối tới Backend API: " + (err && err.message ? err.message : "Network error")
    };
  }
}

async function verifyLicenseWithServer(force = false) {
  const stored = store.get([LICENSE_STATE_KEY, LICENSE_API_BASE_KEY]);
  const apiBase = normalizeApiBase(stored[LICENSE_API_BASE_KEY]) || DEFAULT_LICENSE_API_BASE;
  const current = stored[LICENSE_STATE_KEY] || null;
  const deviceId = getHardwareDeviceId();

  if (!apiBase || !current || !current.email || !current.licenseKey) {
    stopHeartbeat();
    return saveLicenseState({
      valid: false,
      reason: "NOT_ACTIVATED",
      message: "Chưa kích hoạt License Key.",
      runtimeConfig: null,
      lastVerifiedAt: Date.now()
    });
  }

  if (!force && current.valid === false && TERMINAL_REASONS.has(current.reason)) {
    stopHeartbeat();
    return current;
  }

  try {
    const resp = await fetchWithTimeout(`${apiBase}/api/license/verify`, {
      method: "POST",
      headers: buildAntiReplayHeaders(current.email, current.licenseKey, deviceId),
      body: JSON.stringify({ email: current.email, license_key: current.licenseKey, device_id: deviceId })
    });
    const data = await resp.json();

    if (resp.status >= 500 || resp.status === 429) {
      if (current.valid && current.expiresAt && new Date(current.expiresAt).getTime() > Date.now()) {
        return current;
      }
    }

    if (!resp.ok || !data.valid) {
      stopHeartbeat();
      return saveLicenseState({
        valid: false,
        userName: current.userName,
        email: current.email,
        licenseKey: current.licenseKey,
        deviceId,
        reason: data.error || "LOCKED",
        message: data.message || "Key không hợp lệ hoặc đã bị Admin khóa.",
        runtimeConfig: null,
        lastVerifiedAt: Date.now()
      });
    }

    const curVer = app.getVersion() || "1.0.0";
    const minVer = (data.runtimeConfig && data.runtimeConfig.minVersion) || "1.0";
    const needsMandatoryUpdate = compareVersions(curVer, minVer) < 0;

    return saveLicenseState({
      valid: !needsMandatoryUpdate,
      userName: current.userName,
      email: data.license.email,
      licenseKey: data.license.key,
      deviceId,
      plan: data.license.plan,
      expiresAt: data.license.expiresAt,
      runtimeConfig: data.runtimeConfig || current.runtimeConfig || null,
      signature: data.signature || current.signature || "",
      reason: needsMandatoryUpdate ? "UPDATE_REQUIRED" : "OK",
      message: needsMandatoryUpdate ? "Phiên bản quá cũ, vui lòng cập nhật bản mới." : "Đang hoạt động",
      lastVerifiedAt: Date.now()
    });
  } catch {
    if (current.valid && current.expiresAt && new Date(current.expiresAt).getTime() > Date.now()) {
      return current;
    }
    return saveLicenseState({
      valid: false,
      userName: current.userName,
      email: current.email,
      licenseKey: current.licenseKey,
      deviceId,
      reason: "KEY_EXPIRED",
      message: "Key đã hết hạn hoặc không thể xác thực.",
      runtimeConfig: null,
      lastVerifiedAt: Date.now()
    });
  }
}

function getLicenseStatus() {
  const stored = store.get([LICENSE_STATE_KEY, LICENSE_API_BASE_KEY]);
  return {
    state: stored[LICENSE_STATE_KEY] || { valid: false, reason: "NOT_ACTIVATED", message: "Chưa kích hoạt License Key." },
    apiBase: stored[LICENSE_API_BASE_KEY] || DEFAULT_LICENSE_API_BASE,
    hasDefaultApiBase: true,
    deviceId: getHardwareDeviceId()
  };
}

function logoutLicense() {
  stopHeartbeat();
  return saveLicenseState({
    valid: false,
    reason: "LOGGED_OUT",
    message: "Đã đăng xuất key. Nhập lại Gmail và Key để kích hoạt.",
    runtimeConfig: null,
    lastVerifiedAt: Date.now()
  });
}

function startHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  const stored = store.get([LICENSE_STATE_KEY]);
  const current = stored && stored[LICENSE_STATE_KEY];
  // Never start background verify polling if unactivated or already locked/expired/mismatched
  if (!current || !current.email || !current.licenseKey) return;
  if (current.valid === false && TERMINAL_REASONS.has(current.reason)) return;

  heartbeatTimer = setInterval(() => verifyLicenseWithServer(false), 30 * 60 * 1000);
  verifyLicenseWithServer(false);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

module.exports = {
  activateLicense,
  verifyLicenseWithServer,
  getLicenseStatus,
  logoutLicense,
  startHeartbeat,
  stopHeartbeat
};
