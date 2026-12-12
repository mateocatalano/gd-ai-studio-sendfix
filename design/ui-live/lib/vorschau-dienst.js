// app/lib/vorschau-dienst.js – Hauptprozess: dauerhafter Vorschau-Dienst über JSON-Zeilen (stdin/stdout)
import { spawn } from "node:child_process";
import { motorBefehl } from "./python.js";
import { EventEmitter } from "node:events";

const REQUEST_TIMEOUT_MS = 30000;
const RESTART_DELAY_MS = 500;

export class VorschauDienst extends EventEmitter {
  constructor({ python, repo, resources }) {
    super();
    this.python = python;
    this.repo = repo;
    this.resources = resources;
    this.child = null;
    this.pending = new Map();      // id -> { resolve, reject, timer, request }
    this.nextId = 1;
    this.latestRequest = null;      // neueste noch nicht gesendete Anfrage
    this.shuttingDown = false;
    this.restarting = false;
  }

  start() {
    if (this.child) return;
    this.shuttingDown = false;
    this._spawn();
  }

  _spawn() {
    const m = motorBefehl({ python: this.python, repo: this.repo, gepackt: false });
    const env = { ...process.env, ...m.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
    if (this.resources) env.GD_RESOURCES = this.resources;

    this.child = spawn(m.cmd, [...m.vorArgs, "vorschau-dienst"], {
      cwd: m.cwd,
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });

    let buffer = "";
    this.child.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (line.trim()) this._handleLine(line.trim());
      }
    });

    this.child.stderr.on("data", (chunk) => {
      console.log("[vorschau-dienst stderr]", chunk.toString("utf8"));
    });

    this.child.on("error", (err) => {
      console.log("[vorschau-dienst spawn error]", err.message);
      this._handleCrash();
    });

    this.child.on("close", (code) => {
      console.log("[vorschau-dienst exited]", code);
      this.child = null;
      if (!this.shuttingDown && !this.restarting) this._handleCrash();
    });

    // Puffer leeren beim Ende
    this.child.on("exit", () => {
      if (buffer.trim()) this._handleLine(buffer.trim());
    });
  }

  _handleLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const id = msg.id;
    const pending = this.pending.get(id);
    if (!pending) return; // veraltet oder unbekannt
    clearTimeout(pending.timer);
    this.pending.delete(id);
    if (msg.ok) pending.resolve(msg);
    else pending.reject(new Error(msg.fehler || "Dienst-Fehler"));
  }

  _handleCrash() {
    if (this.shuttingDown || this.restarting) return;
    this.restarting = true;
    // Alle offenen Anfragen ablehnen
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Vorschau-Dienst abgestürzt, wird neu gestartet"));
    }
    this.pending.clear();
    this.latestRequest = null;
    setTimeout(() => {
      this.restarting = false;
      if (!this.shuttingDown) this._spawn();
    }, RESTART_DELAY_MS);
  }

  async request(params) {
    if (this.shuttingDown) throw new Error("Dienst wird heruntergefahren");
    this.start();

    const id = this.nextId++;
    // Neueste Anfrage gewinnt: verwerfe die vorherige noch nicht gesendete
    if (this.latestRequest) {
      // Die alte Anfrage wird nie gesendet – wir überschreiben einfach
    }
    this.latestRequest = { id, params };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        if (this.latestRequest?.id === id) this.latestRequest = null;
        reject(new Error("Zeitlimit für Vorschau-Anfrage"));
      }, REQUEST_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer, request: params });

      // Sofort senden
      this._send(this.latestRequest);
      this.latestRequest = null;
    });
  }

  _send(req) {
    if (!this.child || this.child.killed) return;
    const line = JSON.stringify(req.params) + "\n";
    this.child.stdin.write(line, (err) => {
      if (err) console.log("[vorschau-dienst write error]", err.message);
    });
  }

  async ende() {
    this.shuttingDown = true;
    if (this.child && !this.child.killed) {
      try {
        this.child.stdin.write(JSON.stringify({ befehl: "ende" }) + "\n");
        // Kurz warten auf sauberes Ende
        await new Promise((r) => setTimeout(r, 200));
        this.child.kill();
      } catch { /* egal */ }
    }
    this.child = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Dienst beendet"));
    }
    this.pending.clear();
  }
}

// Singleton-Verwaltung pro Session (Hauptprozess)
const dienste = new Map(); // sessionId -> VorschauDienst

export function getDienst(sessionId, { python, repo, resources }) {
  let d = dienste.get(sessionId);
  if (!d) {
    d = new VorschauDienst({ python, repo, resources });
    dienste.set(sessionId, d);
  }
  return d;
}

export function removeDienst(sessionId) {
  const d = dienste.get(sessionId);
  if (d) {
    d.ende().catch(() => {});
    dienste.delete(sessionId);
  }
}

export function endeAlle() {
  for (const [, d] of dienste) d.ende().catch(() => {});
  dienste.clear();
}