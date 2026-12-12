// app/lib/python.js – ruft geo_core auf (ESM). Reines Node-Modul, ohne Electron testbar.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const execFileP = promisify(execFile);

export class PythonError extends Error {
  constructor(message, code, stderr) {
    super(message);
    this.name = "PythonError";
    this.code = code;
    this.stderr = stderr || "";
  }
}

// B20: Entwicklung → venv-Python mit -m geo_core; gepackte App → kompilierter Motor resources/motor/geo-core.exe
// (Nuitka) mit Objektdaten aus resources/third_party. Kein stiller Rückfall auf ein System-Python.
let motorStand = { gepackt: false, resourcesPath: null, gdResources: null };
export function setzeMotor(werte) { motorStand = { ...motorStand, ...werte }; }

export function motorBefehl({ python, repo, gepackt = motorStand.gepackt, resourcesPath = motorStand.resourcesPath,
                              gdResources = motorStand.gdResources } = {}) {
  const env = { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", ...(gdResources ? { GD_RESOURCES: gdResources } : {}) };
  if (!gepackt) return { cmd: python, vorArgs: ["-m", "geo_core"], cwd: repo, env: { ...env, PYTHONPATH: repo + "/src" } };
  const exe = path.join(resourcesPath || "", "motor", "geo-core.exe");
  if (!resourcesPath || !fs.existsSync(exe)) {
    throw new PythonError("Engine missing (motor/geo-core.exe). Please reinstall GD AI Studio.", "ENOENT", "");
  }
  return { cmd: exe, vorArgs: [], cwd: path.dirname(exe), env: { ...env, GEO_CORE_DATA: path.join(resourcesPath, "third_party") } };
}

async function callPythonRaw({ python, repo, args, timeoutMs = 30000, envExtra = {} }) {
  const m = motorBefehl({ python, repo });
  const cwd = m.cwd;
  const env = { ...process.env, ...m.env, ...envExtra };
  try {
    const { stdout, stderr } = await execFileP(
      m.cmd,
      [...m.vorArgs, ...args],
      { cwd, env, timeout: timeoutMs, encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new PythonError("python -m geo_core " + args.join(" ") + " lieferte keine Ausgabe", 1, stderr);
    }
    return { stdout: trimmed, stderr };
  } catch (e) {
    if (e instanceof PythonError) throw e;
    if (e.code === "ETIMEDOUT") {
      throw new PythonError("python -m geo_core " + args.join(" ") + " Zeitlimit (" + timeoutMs + " ms)", "ETIMEDOUT", e.stderr || "");
    }
    if (e.code === "ENOENT") {
      throw new PythonError("Python-Interpreter nicht gefunden: " + python, "ENOENT", "");
    }
    throw new PythonError(e.message || "python -m geo_core " + args.join(" ") + " fehlgeschlagen", e.code || 1, e.stderr || "");
  }
}

export async function callPython({ python, repo, file }) {
  const { stdout } = await callPythonRaw({ python, repo, args: ["info", file, "--json"], timeoutMs: 30000 });
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (e) {
    throw new PythonError("python -m geo_core info lieferte kein gültiges JSON", 1, "");
  }
  if (
    typeof parsed.objects !== "number" ||
    typeof parsed.seconds !== "number" ||
    !Array.isArray(parsed.starts)
  ) {
    throw new PythonError("python -m geo_core info lieferte unvollständiges JSON", 1, "");
  }
  return parsed;
}

export async function callPreview({ python, repo, file, time, out, width = 600, resources, timeoutMs = 60000 }) {
  const args = ["preview", file, "--time", String(time), "-o", out, "--width", String(width), "--json"];
  if (resources) args.push("--resources", resources);
  const { stdout } = await callPythonRaw({ python, repo, args, timeoutMs });
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (e) {
    throw new PythonError("python -m geo_core preview lieferte kein gültiges JSON", 1, "");
  }
  return parsed;
}

export async function callAnalyze({ python, repo, file, timeoutMs = 30000 }) {
  const { stdout } = await callPythonRaw({ python, repo, args: ["analyze", file, "--json"], timeoutMs });
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (e) {
    throw new PythonError("python -m geo_core analyze lieferte kein gültiges JSON", 1, "");
  }
  return parsed;
}

// Ein Satz für den Nutzer statt eines Tracebacks (die Einzelheiten gehen nur ins Protokoll).
export function friendlyPythonError(e) {
  const msg = (e && e.message) || "";
  const all = `${msg}\n${(e && e.stderr) || ""}`;
  if (/ENOENT|nicht gefunden|not recognized/i.test(msg) && !/Traceback/.test(all)) {
    return "Python wurde nicht gefunden – den Python-Pfad in den Einstellungen prüfen.";
  }
  if (/FileNotFoundError|No such file/i.test(all)) return "Die Datei wurde nicht gefunden.";
  if (/UnicodeDecodeError|zlib|binascii|base64|ParseError|ValueError|keine Ausgabe/i.test(all)) {
    return "Die Datei ist keine lesbare Level-Datei.";
  }
  if ((e && (e.killed || e.signal)) || /timed out|ETIMEDOUT|SIGTERM/i.test(all)) return "Das Lesen hat zu lange gedauert.";
  return "Unbekannter Fehler beim Lesen der Datei.";
}

// Beliebiger geo_core-Befehl; liefert { code, stdout, stderr } und wirft NICHT bei Exit-Code ≠ 0
// (z. B. `check` endet mit 1, wenn das Gameplay verändert ist). Wirft nur, wenn Python nicht startet oder zu lange braucht.
export function runGeo({ python, repo, args, timeoutMs = 120000, signal }) {
  return new Promise((resolve, reject) => {
    let m;
    try { m = motorBefehl({ python, repo }); } catch (e) { return reject(e); }
    execFile(m.cmd, [...m.vorArgs, ...args], {
      cwd: m.cwd, env: { ...process.env, ...m.env }, timeout: timeoutMs, encoding: "utf8", windowsHide: true,
      maxBuffer: 8 * 1024 * 1024, ...(signal ? { signal } : {}),
    }, (err, stdout, stderr) => {
      if (signal?.aborted) return reject(new Error("Arbeit gestoppt; der letzte gespeicherte Stand bleibt erhalten."));
      if (err && (err.code === "ENOENT" || err.killed)) return reject(new PythonError(err.message, err.code || "ETIMEDOUT", stderr));
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}
