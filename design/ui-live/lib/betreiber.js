// app/lib/betreiber.js – Betreiber-Bereich der Host-Ausgabe: neue Version veröffentlichen, freigeben, Host aktualisieren.
//
// Nur in der Host-Ausgabe: auf dem PC, für den sie gebaut wurde (ohne Anmeldung, Kern-Freigabe per Geräte-Hash), sonst
// nur mit Inhaber-Lizenz. In der Entwicklung aus dem Repo ist er immer offen. Der Hauptprozess prüft das bei JEDEM Aufruf selbst, nicht nur die
// Oberfläche. Die eigentliche Arbeit macht build/veroeffentlichen.ps1 im Repo – mit Lukas' `wrangler`-Anmeldung. In der
// App liegt kein Geheimnis.
import fs from "node:fs";
import path from "node:path";

// Host-Ausgabe auf ihrem eigenen PC (Kern-Freigabe per Geräte-Hash, ohne Anmeldung) oder in der Entwicklung; auf einem
// anderen PC nur mit Inhaber-Lizenz (INHABER im Worker) – sonst nie.
export function betreiberErlaubt({ variante, entwicklung, lizenzArt, hostGeraet = false }) {
  if (variante !== "host") return false;
  return entwicklung === true || hostGeraet === true || lizenzArt === "inhaber";
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function vergleiche(a, b) {
  const x = SEMVER.exec(a), y = SEMVER.exec(b);
  if (!x || !y) return NaN;
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  return 0;
}

export function pruefeVersion(neu, aktuell) {
  if (!SEMVER.test(String(neu || ""))) return { ok: false, grund: "Version must look like 1.2.3" };
  if (!(vergleiche(neu, aktuell) > 0)) return { ok: false, grund: `Version must be newer than ${aktuell}` };
  return { ok: true };
}

export function naechsteVersion(aktuell) {
  const m = SEMVER.exec(String(aktuell || ""));
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : "1.0.0";
}

/** Repo-Ordner mit build/veroeffentlichen.ps1 finden (Host läuft installiert, das Repo liegt woanders). */
export function findeRepo(kandidaten, existiert = fs.existsSync) {
  for (const k of kandidaten.filter(Boolean)) {
    if (existiert(path.join(k, "build", "veroeffentlichen.ps1")) && existiert(path.join(k, "app", "package.json"))) return k;
  }
  return null;
}

/** Neuester Host-Installer in app/dist-host. */
export function neuesterHostInstaller(repo, { lese = fs.readdirSync, stat = fs.statSync } = {}) {
  const ordner = path.join(repo, "app", "dist-host");
  let namen = [];
  try { namen = lese(ordner).filter((n) => /^GD-AI-Studio-Host-Setup-\d+\.\d+\.\d+\.exe$/.test(n)); } catch { return null; }
  if (!namen.length) return null;
  namen.sort((a, b) => vergleiche(a.match(/(\d+\.\d+\.\d+)/)[1], b.match(/(\d+\.\d+\.\d+)/)[1]));
  const name = namen.at(-1);
  return { datei: path.join(ordner, name), version: name.match(/(\d+\.\d+\.\d+)/)[1], zeit: stat(path.join(ordner, name)).mtimeMs };
}

export class Betreiber {
  /**
   * @param {object} o
   * @param {() => string|null} o.repo
   * @param {Function} o.spawn       child_process.spawn
   * @param {(zeile: string) => void} o.beiLog
   * @param {(ergebnis: {ok: boolean, code: number|null, aufgabe: string}) => void} o.beiEnde
   */
  constructor({ repo, spawn, beiLog = () => {}, beiEnde = () => {}, tmp }) {
    Object.assign(this, { repo, spawn, beiLog, beiEnde, tmp });
    this.prozess = null;
    this.aufgabe = null;
    this.log = [];
  }

  #zeile(t) {
    for (const z of String(t).split(/\r?\n/)) {
      if (!z.trim()) continue;
      this.log.push(z);
      if (this.log.length > 400) this.log.shift();
      try { this.beiLog(z); } catch { /* egal */ }
    }
  }

  stand() {
    const repo = this.repo();
    let aktuell = null, protokoll = { test: null, stabil: null, verlauf: [] };
    if (repo) {
      try { aktuell = JSON.parse(fs.readFileSync(path.join(repo, "app", "package.json"), "utf8")).version; } catch { /* leer */ }
      try { protokoll = JSON.parse(fs.readFileSync(path.join(repo, "build", "veroeffentlichungen.json"), "utf8")); } catch { /* leer */ }
    }
    return {
      repo, aktuell, vorschlag: naechsteVersion(aktuell), test: protokoll.test, stabil: protokoll.stabil,
      laeuft: !!this.prozess, aufgabe: this.aufgabe, log: this.log.slice(-200),
      hostInstaller: repo ? neuesterHostInstaller(repo) : null,
    };
  }

  #starte(aufgabe, args) {
    if (this.prozess) return { ok: false, grund: "Something is already running." };
    const repo = this.repo();
    if (!repo) return { ok: false, grund: "Project folder not found (needs build\\veroeffentlichen.ps1)." };
    this.log = [];
    this.aufgabe = aufgabe;
    this.#zeile(`> ${aufgabe}`);
    const p = this.spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      path.join(repo, "build", "veroeffentlichen.ps1"), ...args], { cwd: repo, windowsHide: true });
    this.prozess = p;
    p.stdout?.setEncoding?.("utf8");
    p.stderr?.setEncoding?.("utf8");
    p.stdout?.on("data", (d) => this.#zeile(d));
    p.stderr?.on("data", (d) => this.#zeile(d));
    const ende = (code) => {
      if (this.prozess !== p) return;
      this.prozess = null;
      this.#zeile(code === 0 ? "✓ done" : `✗ stopped (exit ${code})`);
      try { this.beiEnde({ ok: code === 0, code, aufgabe }); } catch { /* egal */ }
      this.aufgabe = null;
    };
    p.on("exit", ende);
    p.on("error", (e) => { this.#zeile(`✗ ${e.message}`); ende(null); });
    return { ok: true };
  }

  veroeffentlichen({ version, notizen = "", ohneMotor = false, mitHost = false }) {
    const s = this.stand();
    const v = pruefeVersion(version, s.aktuell);
    if (!v.ok) return v;
    const args = ["-Version", version];
    if (String(notizen).trim()) {
      const datei = path.join(this.tmp, `gdai-notizen-${version}.txt`);
      fs.writeFileSync(datei, String(notizen).slice(0, 4000), "utf8");
      args.push("-NotizenDatei", datei);
    }
    if (ohneMotor) args.push("-OhneMotor");
    if (mitHost) args.push("-MitHost");
    return this.#starte(`Publish ${version} to everyone`, args);
  }

  freigeben(version) {
    const s = this.stand();
    if (!s.test || s.test.version !== version) return { ok: false, grund: "This version is not in the test channel." };
    if (s.stabil && vergleiche(version, s.stabil.version) <= 0) return { ok: false, grund: `Customers already have ${s.stabil.version}.` };
    return this.#starte(`Release ${version} to everyone`, ["-Version", version, "-Freigeben"]);
  }

  abbrechen() {
    if (!this.prozess) return false;
    try { this.prozess.kill(); } catch { /* egal */ }
    return true;
  }
}
