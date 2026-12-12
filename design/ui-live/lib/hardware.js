// app/lib/hardware.js – Hardware-Scan für lokale KI (ESM, reines Node-Modul, ohne Electron testbar).
// Liefert { gpu: {name, vramGB} | null, ramGB, cpuKerne, betriebssystem }.

import { execFile } from "node:child_process";
import os from "node:os";

function parseNvidiaSmi(stdout) {
  const lines = stdout.trim().split(/\r?\n/);
  if (!lines.length) return null;
  const first = lines[0].trim();
  if (!first) return null;
  const parts = first.split(",").map((p) => p.trim());
  if (parts.length < 2) return null;
  const name = parts[0];
  const vramMB = Number(parts[1]);
  if (!Number.isFinite(vramMB) || vramMB <= 0) return null;
  return { name, vramGB: Math.round(vramMB / 1024) };
}

function callExec(exec, cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const result = exec(cmd, args, opts, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout, stderr });
    });
    if (result && typeof result.then === "function") {
      result.then(resolve).catch(reject);
    }
  });
}

export function scanne({ exec = execFile } = {}) {
  return callExec(exec, "nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], { windowsHide: true, timeout: 5000 })
    .then(({ stdout }) => {
      const gpu = parseNvidiaSmi(stdout);
      const ramGB = Math.round(os.totalmem() / 1024 / 1024 / 1024);
      const cpuKerne = os.cpus().length;
      const betriebssystem = os.platform() + " " + os.release();
      return { gpu, ramGB, cpuKerne, betriebssystem };
    })
    .catch(() => {
      const ramGB = Math.round(os.totalmem() / 1024 / 1024 / 1024);
      const cpuKerne = os.cpus().length;
      const betriebssystem = os.platform() + " " + os.release();
      return { gpu: null, ramGB, cpuKerne, betriebssystem };
    });
}