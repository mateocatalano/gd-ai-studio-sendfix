// app/lib/opencode-server.js – findet oder startet einen lokalen `opencode serve` (ESM).
// Reihenfolge: erst die eingestellte Adresse prüfen (läuft dort schon ein Server, wird er benutzt und kein
// zweiter gestartet), erst danach das Programm suchen und selbst starten.
// Arbeitsordner ist ein eigener leerer Ordner unter userData, nie das Repo. Beendet wird nur der eigene
// Prozess über seine PID, nie per taskkill /IM.

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_OPENCODE_EXE = process.env.APPDATA
  ? path.join(process.env.APPDATA, "npm", "node_modules", "opencode-ai", "bin", "opencode.exe")
  : "";

// Eigener Agent für den Chat des Studios: kein Werkzeug, kurzer Grundtext (der eigentliche Systemtext kommt je
// Nachricht aus der App). Nachgemessen 2026-11-07: Mit Lukas' globaler OpenCode-Konfiguration (AGENTS.md,
// Plugin "superpowers", MCP-Server) antwortete das Modell mit "<skill>gd-design</skill>" statt mit Text, bei
// ~3000 Token fremdem Kontext; abgeschottet (eigener XDG_CONFIG_HOME) waren es 250 Token und eine Antwort zum Thema.
export const AGENT = "geo";
export const AGENT_CONFIG = {
  agent: {
    [AGENT]: {
      mode: "primary",
      description: "GD AI Studio chat",
      prompt: "You are the GD AI Studio assistant. Help users decorate Geometry Dash levels. Respond in English by default unless the user explicitly requests another language.",
      tools: { "*": false },
    },
  },
};

// Umgebung des selbst gestarteten Servers: eigene, leere Konfiguration (Anbieter-Schlüssel liegen getrennt im
// Datenordner und bleiben nutzbar), keine Claude-Code-Skills/CLAUDE.md, dazu der Agent oben.
export function serverEnv(userData, base = process.env) {
  const cfg = path.join(userData, "opencode-config");
  fs.mkdirSync(cfg, { recursive: true });
  return {
    ...base,
    XDG_CONFIG_HOME: cfg,
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_CONFIG_CONTENT: JSON.stringify(AGENT_CONFIG),
  };
}

const NOT_FOUND = "OpenCode nicht gefunden – Pfad in den Einstellungen prüfen (OpenCode-Programm).";

export class OpencodeServer {
  // bundled: das mit dem Installer gelieferte opencode.exe (nur im Paket), standard: Ort einer npm-Installation
  constructor(userData, settings, { where = whereOpencode, imageName = imageNameOf, bundled = null, standard = DEFAULT_OPENCODE_EXE } = {}) {
    this.bundled = bundled;
    this.standard = standard;
    this.userData = userData;
    this.settings = settings;
    this.where = where;
    this.imageName = imageName;
    this.pidFile = path.join(userData, "opencode-server.pid");
    this.proc = null;
    this.baseUrl = null;
    this.ownProcess = false;
  }

  // Eingestellter Pfad gilt ausschließlich (falsch = Fehler); sonst Standardpfad, sonst `where opencode.exe`, sonst das
  // mitgelieferte. Eine vorhandene Installation geht vor: Sie kann neuer sein und teilt sich mit uns die Datenbank.
  resolveExe() {
    const cfg = (this.settings.opencodeProgram || "").trim();
    if (cfg) return fs.existsSync(cfg) ? cfg : null;
    if (this.standard && fs.existsSync(this.standard)) return this.standard;
    const found = this.where();
    if (found && fs.existsSync(found)) return found;
    return this.bundled && fs.existsSync(this.bundled) ? this.bundled : null;
  }

  // Das mitgelieferte OpenCode läuft aus einer Kopie im Datenordner: Aus dem Programmordner gestartet würde Windows die
  // Datei sperren, und ein Update könnte sie nicht ersetzen (auch nach einem Absturz mit übrig gebliebenem Server).
  startbar(exe) {
    if (!this.bundled || exe !== this.bundled) return exe;
    let version = "0";
    try { version = fs.readFileSync(path.join(path.dirname(exe), "VERSION"), "utf8").trim().replace(/[^0-9A-Za-z.-]/g, "") || "0"; } catch { /* ohne Angabe */ }
    const wurzel = path.join(this.userData, "opencode-bin"), ziel = path.join(wurzel, version, "opencode.exe");
    try {
      if (!fs.existsSync(ziel) || fs.statSync(ziel).size !== fs.statSync(exe).size) {
        fs.mkdirSync(path.dirname(ziel), { recursive: true });
        const teil = ziel + ".teil";
        fs.copyFileSync(exe, teil);
        fs.rmSync(ziel, { force: true });
        fs.renameSync(teil, ziel);
      }
      for (const alt of fs.readdirSync(wurzel)) {
        if (alt !== version) try { fs.rmSync(path.join(wurzel, alt), { recursive: true, force: true }); } catch { /* läuft noch */ }
      }
      return ziel;
    } catch {
      return exe;                                          // Platte voll o. ä.: lieber direkt starten als gar nicht
    }
  }

  async probe(address) {
    if (!address) return false;
    try {
      const res = await fetch(address.replace(/\/$/, "") + "/global/health", { signal: AbortSignal.timeout(3000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Liefert die Adresse eines lebenden Servers oder wirft eine verständliche Meldung.
  async start() {
    if (this.baseUrl && (await this.probe(this.baseUrl))) return this.baseUrl;
    const address = (this.settings.opencode || "").trim();
    if (address && (await this.probe(address))) {
      this.baseUrl = address.replace(/\/$/, "");
      this.ownProcess = false;
      return this.baseUrl;
    }
    if (this.settings.opencodeAutoStart === false) {
      throw new Error(`Kein OpenCode-Server unter ${address || "(keine Adresse)"} – Server starten oder „Server selbst starten“ einschalten.`);
    }
    const gefunden = this.resolveExe();
    if (!gefunden) throw new Error(NOT_FOUND);
    this.cleanupLeftover();
    const exe = this.startbar(gefunden);

    const workspace = path.join(this.userData, "opencode-workspace");
    fs.mkdirSync(workspace, { recursive: true });
    const proc = spawn(exe, ["serve", "--port", "0", "--hostname", "127.0.0.1"], {
      cwd: workspace,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: serverEnv(this.userData),
    });
    this.proc = proc;
    this.ownProcess = true;
    try { fs.writeFileSync(this.pidFile, String(proc.pid)); } catch { /* nur Komfort */ }
    try {
      this.baseUrl = await readAddress(proc);
    } catch (e) {
      this.stop();
      throw e;
    }
    return this.baseUrl;
  }

  // Wurde die App hart beendet (Taskmanager), läuft ihr alter Server noch. Seine PID steht in der PID-Datei;
  // beendet wird er nur, wenn unter dieser PID wirklich ein opencode.exe läuft (eine PID kann neu vergeben sein).
  cleanupLeftover() {
    let pid;
    try { pid = Number(fs.readFileSync(this.pidFile, "utf8").trim()); } catch { return false; }
    try { fs.unlinkSync(this.pidFile); } catch { /* egal */ }
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
    if (this.imageName(pid) !== "opencode.exe") return false;
    try { process.kill(pid); return true; } catch { return false; }
  }

  // Nur der selbst gestartete Prozess, über seine eigene PID.
  stop() {
    if (this.ownProcess && this.proc && this.proc.exitCode === null && !this.proc.killed) {
      try { process.kill(this.proc.pid); } catch { /* schon weg */ }
    }
    if (this.ownProcess) { try { fs.unlinkSync(this.pidFile); } catch { /* egal */ } }
    this.proc = null;
    this.ownProcess = false;
  }
}

// Ausgabe von 1.19.5: "opencode server listening on http://127.0.0.1:4096" (stdout).
export function parseListening(text) {
  const m = /listening on (https?:\/\/[^\s]+)/.exec(text);
  return m ? m[1].replace(/\/$/, "") : null;
}

// 60 s: Beim allerersten Start legt OpenCode seine Datenbank an und der Virenscanner liest 200 MB.
function readAddress(proc, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error("OpenCode-Server startet nicht (keine Adresse in der Ausgabe nach 60 s).")), timeoutMs);
    const onData = (d) => {
      out += d.toString();
      const url = parseListening(out);
      if (url) { clearTimeout(timer); resolve(url); }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("error", (e) => { clearTimeout(timer); reject(new Error(`OpenCode startet nicht: ${e.message}`)); });
    proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`OpenCode-Server sofort beendet (Code ${code}): ${out.slice(-300)}`)); });
  });
}

// Name des Programms hinter einer PID (Windows: tasklist), klein geschrieben; null wenn keiner läuft.
function imageNameOf(pid) {
  try {
    const out = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true });
    const m = /^"([^"]+)","(\d+)"/m.exec(out);
    return m && Number(m[2]) === pid ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function whereOpencode() {
  try {
    return execFileSync("where", ["opencode.exe"], { encoding: "utf8", windowsHide: true }).split(/\r?\n/)[0].trim() || null;
  } catch {
    return null;
  }
}
