// app/lib/claude.js – Claude über das Abo des Nutzers, via Claude Code (`claude -p`), ohne API-Schlüssel (ESM).
// Nachgemessen an Claude Code 2.1.152 (2026-11-07):
// - `claude.cmd` im npm-Ordner ruft nur node_modules\@anthropic-ai\claude-code\bin\claude.exe auf -> die .exe direkt.
// - Abschottung: --tools "" (keine Werkzeuge), --strict-mcp-config + leere --mcp-config (keine MCP-Server),
//   --setting-sources project (keine Nutzer-Einstellungen, Plugins, Hooks), --disable-slash-commands (keine Skills).
//   Die init-Zeile meldete danach tools=[], mcp=[], skills=[], plugins=[].
// - Ausgabe mit --output-format stream-json --verbose --include-partial-messages: eine JSON-Zeile je Ereignis;
//   Text kommt als {type:"stream_event", event:{type:"content_block_delta", delta:{type:"text_delta", text}}},
//   Denken als thinking_delta (wird nicht gezeigt), Ende als {type:"result", is_error, result, session_id}.
// - `claude auth status` meldet loggedIn:true auch bei abgelaufener Anmeldung; erst eine Nachricht scheitert dann mit
//   "401 OAuth access token has expired" (is_error im result). Darum merkt sich ClaudeCode einen solchen Fehler und
//   meldet danach loggedIn:false + abgelaufen:true, bis sich die Anmeldedatei (~/.claude/.credentials.json) ändert
//   oder eine Nachricht wieder durchgeht (Lukas, 2026-11-22: Status zeigte „angemeldet", Claude antwortete 401).

import { spawn as nodeSpawn, execFile as nodeExecFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeBildNachricht } from "./bilder.js";

export const PROVIDER_ID = "claude-abo";
export const PROVIDER_NAME = "Claude (dein Abo)";
export const CLAUDE_MODELS = [
  { modelID: "sonnet", name: "Claude Sonnet (ausgewogen)", images: true },
  { modelID: "opus", name: "Claude Opus (am stärksten)", images: true },
  { modelID: "haiku", name: "Claude Haiku (schnell, sparsam)", images: true },
];
export const DEFAULT_CLAUDE_EXE = process.env.APPDATA
  ? path.join(process.env.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe")
  : "";

export function claudeArgs({ model, systemFile, resume, images = false }) {
  const a = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--setting-sources", "project", "--disable-slash-commands"];
  if (model) a.push("--model", model);
  if (systemFile) a.push("--system-prompt-file", systemFile);
  if (resume) a.push("--resume", resume);
  if (images) a.push("--input-format", "stream-json");
  return a;
}

// Fehlertext von Claude Code -> ein Satz für den Nutzer.
const ANMELDE_FEHLER = /401|expired|authenticat|log ?in|not logged/i;

export function friendlyClaudeError(text) {
  const t = String(text || "");
  if (ANMELDE_FEHLER.test(t)) return "Claude-Anmeldung abgelaufen – oben auf „KI verbinden“ und „Mit Claude anmelden“.";
  if (/rate|limit|usage|quota|429/i.test(t)) {
    // Claude Code nennt die Uhrzeit: "You've hit your session limit · resets 3:40pm (Europe/Berlin)" (2026-11-22)
    const frei = t.match(/resets\s+([^()\r\n]+?)\s*(?:\(|$)/im);
    const wann = frei ? `wieder frei ab ${frei[1].trim()}` : "später erneut versuchen";
    return `Dein Claude-Limit ist gerade erreicht – ${wann} oder ein anderes Modell wählen.`;
  }
  if (/overloaded|529|503/i.test(t)) return "Claude ist gerade überlastet – gleich noch einmal versuchen.";
  return "Claude hat mit einem Fehler geantwortet: " + t.slice(0, 200);
}

export class SessionGone extends Error {}

export class ClaudeCode {
  constructor({ exe = DEFAULT_CLAUDE_EXE, workDir, spawn = nodeSpawn, execFile = nodeExecFile,
    credentials = path.join(os.homedir(), ".claude", ".credentials.json") } = {}) {
    this.exe = exe;
    this.workDir = workDir;
    this.spawn = spawn;
    this.execFile = execFile;
    this.credentials = credentials;
    this.abgelaufen = null;   // null oder Änderungszeit der Anmeldedatei beim letzten Anmeldefehler
  }

  _credZeit() {
    try { return fs.statSync(this.credentials).mtimeMs; } catch { return 0; }
  }

  _anmeldeFehler(text) {
    if (ANMELDE_FEHLER.test(String(text || ""))) this.abgelaufen = this._credZeit();
  }

  installed() { return !!this.exe && fs.existsSync(this.exe); }

  // { installed, loggedIn, email, plan, abgelaufen } – nach einem Anmeldefehler loggedIn:false + abgelaufen:true,
  // bis die Anmeldedatei neu geschrieben wurde (neue Anmeldung) oder eine Nachricht wieder durchging.
  status() {
    if (!this.installed()) return Promise.resolve({ installed: false, loggedIn: false });
    if (this.abgelaufen !== null && this._credZeit() > this.abgelaufen) this.abgelaufen = null;
    return new Promise((resolve) => {
      this.execFile(this.exe, ["auth", "status"], { timeout: 15000, windowsHide: true }, (err, stdout) => {
        try {
          const s = JSON.parse(stdout);
          const abgelaufen = this.abgelaufen !== null;
          resolve({ installed: true, loggedIn: !!s.loggedIn && !abgelaufen, email: s.email || "",
            plan: s.subscriptionType || "", ...(abgelaufen ? { abgelaufen: true } : {}) });
        } catch {
          resolve({ installed: true, loggedIn: false });
        }
      });
    });
  }

  // Anmeldung läuft in einem eigenen, sichtbaren Konsolenfenster (Browser-Login von Claude Code selbst).
  login() {
    if (!this.installed()) throw new Error("Claude Code ist nicht installiert.");
    const p = this.spawn("cmd.exe", ["/c", "start", "Claude anmelden", this.exe, "auth", "login"],
      { detached: true, stdio: "ignore", windowsHide: false });
    if (p && p.unref) p.unref();
  }

  // Antwort streamen. onDelta(gesamtText). Ergebnis { text, sessionID } oder { text, aborted: true }.
  send(text, { model, system, resume, onDelta, signal, images = [], idleMs = 120000 } = {}) {
    if (signal?.aborted) return Promise.resolve({ text: "", aborted: true });
    const input = images.length ? JSON.stringify(claudeBildNachricht(text, images)) + "\n" : text;
    if (!this.installed()) return Promise.reject(new Error("Claude Code ist nicht installiert – unter „KI verbinden“ steht, wie."));
    fs.mkdirSync(this.workDir, { recursive: true });
    const systemFile = path.join(this.workDir, `system-${process.pid}-${Date.now()}.md`);
    fs.writeFileSync(systemFile, system || "", "utf8");
    const child = this.spawn(this.exe, claudeArgs({ model, systemFile, resume, images: images.length > 0 }),
      { cwd: this.workDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });

    return new Promise((resolve, reject) => {
      let acc = "", buf = "", errOut = "", done = false, timer = null;
      const finish = (fn, val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onAbort);
        try { if (child.exitCode === null) child.kill(); } catch { /* schon weg */ }
        try { fs.unlinkSync(systemFile); } catch { /* egal */ }
        fn(val);
      };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish(reject, new Error(`Keine Antwort von Claude seit ${Math.round(idleMs / 1000)} s – abgebrochen.`)), idleMs);
      };
      const onAbort = () => finish(resolve, { text: acc, aborted: true });
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
      }
      const handle = (e) => {
        if (e.type === "stream_event" && e.event && e.event.type === "content_block_delta"
            && e.event.delta && e.event.delta.type === "text_delta") {
          acc += e.event.delta.text;
          if (onDelta) onDelta(acc);
        } else if (e.type === "result") {
          if (e.is_error) {
            const msg = String(e.result || (e.errors || []).join(" ") || "");
            if (/no conversation found/i.test(msg)) finish(reject, new SessionGone(msg));
            else { this._anmeldeFehler(msg); finish(reject, new Error(friendlyClaudeError(msg))); }
          } else {
            this.abgelaufen = null;
            finish(resolve, { text: e.result || acc, sessionID: e.session_id || null });
          }
        }
      };
      child.stdout.on("data", (d) => {
        arm();
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          try { handle(JSON.parse(line)); } catch { /* keine JSON-Zeile */ }
        }
      });
      child.stderr.on("data", (d) => { errOut += d.toString("utf8"); });
      child.on("error", (e) => finish(reject, new Error("Claude Code startet nicht: " + e.message)));
      child.on("exit", (code) => {
        if (/no conversation found/i.test(errOut)) return finish(reject, new SessionGone(errOut));
        if (code !== 0 && !done) this._anmeldeFehler(errOut);
        finish(reject, new Error(code === 0 ? "Claude hat keine Antwort geliefert." : friendlyClaudeError(errOut || `Code ${code}`)));
      });
      arm();
      child.stdin.end(input, "utf8");
    });
  }
}
