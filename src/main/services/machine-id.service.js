"use strict";

const os = require("os");
const crypto = require("crypto");
const { execSync } = require("child_process");

let cachedMachineId = null;

function readOsHardwareUuid() {
  try {
    if (process.platform === "darwin") {
      const out = execSync("/usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice", { encoding: "utf8", timeout: 2000 });
      const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (m && m[1]) return m[1].trim();
    } else if (process.platform === "win32") {
      const out = execSync(
        'reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
        { encoding: "utf8", timeout: 2000 }
      );
      const m = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (m && m[1]) return m[1].trim();
    }
  } catch {
    /* fallback to os hardware properties */
  }
  return "";
}

function getHardwareDeviceId() {
  if (cachedMachineId) return cachedMachineId;
  const uuid = readOsHardwareUuid();
  const cpus = os.cpus() || [];
  // On macOS, os.hostname() changes dynamically with Wi-Fi/DHCP/router DNS — never include it!
  // On Windows, keep os.hostname() unchanged so existing Windows activations stay 100% compatible.
  const hostPart = process.platform === "darwin" ? "" : os.hostname();
  const raw = [
    uuid,
    os.platform(),
    os.arch(),
    hostPart,
    cpus[0] ? cpus[0].model : "",
    String(cpus.length),
    String(os.totalmem())
  ].join("|");

  const hex = crypto.createHash("sha256").update("fc-desktop-hw-v1|" + raw).digest("hex");
  cachedMachineId = "hw_" + hex.slice(0, 24);
  return cachedMachineId;
}

module.exports = { getHardwareDeviceId };
