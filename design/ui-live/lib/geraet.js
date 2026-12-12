// app/lib/geraet.js – Geräte-Kennung für die Lizenz (höchstens 2 Geräte je Patreon-Konto).
// Es verlässt nur ein gesalzener SHA-256-Hash den Rechner, nie die Rohwerte.
// Quellen: Windows-MachineGuid (Registry) + SMBIOS-UUID des Mainboards. Platzhalter-UUIDs mancher Boards werden ignoriert.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";

const PLATZHALTER = new Set([
  "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
  "00000000-0000-0000-0000-000000000000",
  "03000200-0400-0500-0006-000700080009",
]);

export function geraeteHash({ machineGuid, smbiosUuid } = {}) {
  const g = String(machineGuid ?? "").trim().toLowerCase();
  let u = String(smbiosUuid ?? "").trim().toUpperCase();
  if (PLATZHALTER.has(u) || !/^[0-9A-F-]{32,36}$/.test(u)) u = "";
  if (!g && !u) return null;
  return crypto.createHash("sha256").update(`gdai-geraet-v1|${g}|${u}`).digest("hex");
}

function ausfuehren(exec, datei, args) {
  return new Promise((resolve) => {
    exec(datei, args, { windowsHide: true, timeout: 15000, encoding: "utf8" }, (err, stdout) => resolve(err ? "" : String(stdout || "")));
  });
}

export function leseMachineGuid(text) {
  const m = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/.exec(text || "");
  return m ? m[1] : null;
}

export async function leseGeraet({ exec = execFile } = {}) {
  const [reg, ps] = await Promise.all([
    ausfuehren(exec, "reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"]),
    ausfuehren(exec, "powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_ComputerSystemProduct).UUID"]),
  ]);
  return { machineGuid: leseMachineGuid(reg), smbiosUuid: ps.trim() || null };
}

let zwischen = null;
/** Kennung dieses Geräts (64 Hex-Zeichen). Ohne Windows-Quellen: Rückfall auf Rechner- und Benutzername. */
export async function geraetKennung({ exec } = {}) {
  if (zwischen && !exec) return zwischen;
  const quellen = await leseGeraet({ exec });
  const hash = geraeteHash(quellen)
    ?? crypto.createHash("sha256").update(`gdai-geraet-rueckfall-v1|${os.hostname()}|${os.userInfo().username}`).digest("hex");
  if (!exec) zwischen = hash;
  return hash;
}

/** Anzeigename für die Geräteliste („Gerät abmelden“). */
export function geraetName() {
  return os.hostname().slice(0, 60);
}
