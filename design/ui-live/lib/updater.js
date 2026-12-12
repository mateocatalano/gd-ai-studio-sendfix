// app/lib/updater.js – Selbst-Update der öffentlichen Ausgabe.
//
// Ablauf:
//   1. Manifest latest.yml + Signatur latest.yml.sig vom Lizenz-Server holen. Mitgeschickt wird die gültige Lizenz,
//      ohne Lizenz liefert der Server nichts.
//   2. Die Signatur prüfen (Ed25519, eigener Update-Schlüssel). Der private Teil liegt nur auf Lukas' PC, nicht im
//      Worker; die App kennt nur den öffentlichen (lib/update-schluessel.js). Selbst wer den Server übernimmt, kann also
//      kein Update unterschieben.
//   3. Erst dann lädt electron-updater im Hintergrund. Er braucht nur die geänderten Blöcke (Blockmap).
//   4. Nach dem Download wird die SHA-512 der heruntergeladenen Datei gegen die SIGNIERTEN Werte geprüft. Erst nach
//      dieser Prüfung darf installiert werden, beim Beenden oder per „Neu starten“.
//
// Bei einem Fehler bleibt alles beim Alten: kein Installieren, still erneut beim nächsten Durchgang.
import crypto from "node:crypto";
import fs from "node:fs";

/** Die Felder des Manifests, die wir brauchen. Bewusst kein YAML-Parser: nur Zeilen, die electron-builder schreibt. */
export function leseManifest(text) {
  const version = /^version:\s*['"]?([0-9A-Za-z.+-]+)['"]?\s*$/m.exec(text)?.[1] ?? null;
  const sha512 = [...text.matchAll(/^\s*(?:-\s+)?sha512:\s*['"]?([A-Za-z0-9+/=]{80,})['"]?\s*$/gm)].map((m) => m[1]);
  let notizen = null;
  const n = /^releaseNotes:\s*(".*")\s*$/m.exec(text);
  if (n) { try { notizen = JSON.parse(n[1]); } catch { notizen = null; } }
  return { version, sha512: [...new Set(sha512)], notizen };
}

/**
 * Prüft Signatur und Inhalt eines Manifests.
 * @param {Buffer|string} manifest  Rohbytes von latest.yml – genau die signierten Bytes
 * @param {string} signatur         base64 (oder base64url) der Ed25519-Signatur
 * @param {{kty:"OKP",crv:"Ed25519",x:string}} schluessel  öffentlicher Update-Schlüssel (JWK)
 */
export function pruefeManifest(manifest, signatur, schluessel) {
  const bytes = Buffer.isBuffer(manifest) ? manifest : Buffer.from(String(manifest), "utf8");
  if (!schluessel?.x) return { ok: false, grund: "kein_schluessel" };
  let sig;
  try { sig = Buffer.from(String(signatur || "").trim(), "base64"); } catch { sig = Buffer.alloc(0); }
  if (sig.length !== 64) return { ok: false, grund: "signatur_form" };
  let gueltig = false;
  try {
    const key = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: schluessel.x }, format: "jwk" });
    gueltig = crypto.verify(null, bytes, key, sig);
  } catch { gueltig = false; }
  if (!gueltig) return { ok: false, grund: "signatur_falsch" };
  const m = leseManifest(bytes.toString("utf8"));
  if (!m.version || !m.sha512.length) return { ok: false, grund: "manifest_unvollstaendig" };
  return { ok: true, ...m };
}

/** SHA-512 einer Datei als base64 (so steht sie im Manifest). */
export function hashDatei(pfad) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha512");
    fs.createReadStream(pfad).on("error", reject).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("base64")));
  });
}

/** Signierte Datei für das Manifest erzeugen (nur build/veroeffentlichen.ps1 – braucht den privaten Schlüssel). */
export function signiereManifest(manifest, privatJwk) {
  const key = crypto.createPrivateKey({ key: privatJwk, format: "jwk" });
  return crypto.sign(null, Buffer.isBuffer(manifest) ? manifest : Buffer.from(manifest, "utf8"), key).toString("base64");
}

const ALLE_MS = 4 * 3600 * 1000;

export class Aktualisierer {
  /**
   * @param {object} o
   * @param {object} o.autoUpdater   electron-updater (oder ein Ersatz im Test)
   * @param {string} o.feed          Basisadresse, z. B. https://…workers.dev/update
   * @param {() => (string|null)} o.holeLizenz  aktuelles Lizenz-Token (null = nicht angemeldet)
   * @param {boolean} [o.ohneLizenz] nur Test-Ausgabe gegen den lokalen Prüfserver
   * @param {object} o.schluessel    öffentlicher Update-Schlüssel
   * @param {(z: object) => void} [o.beiZustand]
   * @param {() => boolean} [o.sofortInstallieren]  true = geprüftes Update gleich installieren und neu starten (Lukas
   *        25.11.: „Updates einfach automatisch installieren“ – z. B. direkt nach dem Start, solange nichts läuft)
   */
  constructor({ autoUpdater, feed, holeLizenz, ohneLizenz = false, schluessel, version, fetch = globalThis.fetch,
                hash = hashDatei, beiZustand = () => {}, log = () => {}, wiederholNachMs = 5000, beiCacheFehler = null,
                sofortInstallieren = () => false, neustartNachMs = 8000 }) {
    Object.assign(this, { autoUpdater, feed: feed.replace(/\/+$/, ""), holeLizenz, ohneLizenz, schluessel, version, fetch,
      hash, beiZustand, log, wiederholNachMs, beiCacheFehler, sofortInstallieren, neustartNachMs });
    this.neustartTimer = null;
    this.cacheUmgeleitet = false;
    this.signiert = null;        // { version, sha512[], notizen } – zuletzt geprüftes Manifest
    this.zustand = { status: "leerlauf", version };
    this.laeuft = null;
    this.timer = null;
    this.beimStartAktiv = false;   // beimStart prüft auch ohne Anmeldung (öffentliche Ausgabe)

    const u = autoUpdater;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = false;   // erst nach unserer Prüfung (unten) eingeschaltet
    u.allowDowngrade = false;
    u.on("download-progress", (p) => this.#setze({ status: "laedt", neu: this.signiert?.version, prozent: Math.round(p?.percent ?? 0) }));
    u.on("update-downloaded", (info) => { this.#nachDownload(info).catch((e) => this.#fehler(e)); });
    u.on("error", (e) => this.#fehler(e));
  }

  #setze(z) {
    this.zustand = { version: this.version, ...z };
    try { this.beiZustand(this.zustand); } catch { /* Anzeige stört den Ablauf nie */ }
    return this.zustand;
  }

  #fehler(e) {
    const text = String(e?.message || e);
    this.log(`[update] ${text}`);
    // EFS-verschlüsseltes AppData\Local (so auf Lukas' PC): electron-updater kann seine fertige Datei dort nicht
    // umbenennen („EXDEV: cross-device link“, obwohl alles auf C: liegt). Einmal auf einen offenen Ordner ausweichen
    // und sofort neu versuchen. (Gefunden im echten Update-Durchlauf am 2026-11-25.)
    if (/EXDEV|cross-device/i.test(text) && !this.cacheUmgeleitet && this.beiCacheFehler) {
      this.cacheUmgeleitet = true;
      try { this.beiCacheFehler(); } catch { /* egal */ }
      this.#setze({ status: "leerlauf", grund: "neuer_versuch" });
      setTimeout(() => this.pruefen(), 1000).unref?.();
      return;
    }
    if (this.zustand.status !== "bereit") this.#setze({ status: "fehler", grund: text.slice(0, 200) });
  }

  #kopf() {
    const t = this.holeLizenz?.();
    return t ? { Authorization: `Bearer ${t}` } : {};
  }

  async #hole(pfad) {
    const r = await this.fetch(`${this.feed}/${pfad}`, { headers: this.#kopf(), signal: AbortSignal.timeout(20000), cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Update-Server antwortet mit HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }

  /** Einmal prüfen (und bei neuer Version laden). Gibt den Zustand zurück. */
  pruefen() {
    if (this.laeuft) return this.laeuft;
    this.laeuft = this.#pruefen().finally(() => { this.laeuft = null; });
    return this.laeuft;
  }

  async #pruefen() {
    if (["bereit", "laedt", "neustart"].includes(this.zustand.status)) return this.zustand;
    if (!this.ohneLizenz && !this.beimStartAktiv && !this.holeLizenz?.()) return this.#setze({ status: "leerlauf", grund: "nicht_angemeldet" });
    this.#setze({ status: "pruefe" });
    try {
      let [manifest, sig] = await Promise.all([this.#hole("latest.yml"), this.#hole("latest.yml.sig")]);
      if (!manifest) return this.#setze({ status: "aktuell" });          // noch nichts veröffentlicht
      let p = pruefeManifest(manifest, sig?.toString("utf8"), this.schluessel);
      if (!p.ok && p.grund === "signatur_falsch" && this.wiederholNachMs > 0) {
        // genau während einer Veröffentlichung können Manifest und Signatur kurz verschiedene Stände haben: einmal nachfassen
        await new Promise((r) => setTimeout(r, this.wiederholNachMs));
        [manifest, sig] = await Promise.all([this.#hole("latest.yml"), this.#hole("latest.yml.sig")]);
        if (!manifest) return this.#setze({ status: "aktuell" });
        p = pruefeManifest(manifest, sig?.toString("utf8"), this.schluessel);
      }
      if (!p.ok) {
        this.log(`[update] Manifest abgelehnt: ${p.grund}`);
        return this.#setze({ status: "abgelehnt", grund: p.grund });
      }
      this.signiert = p;
      this.autoUpdater.requestHeaders = this.#kopf();
      const r = await this.autoUpdater.checkForUpdates();
      if (!r?.isUpdateAvailable) return this.#setze({ status: "aktuell" });
      if (r.updateInfo?.version !== p.version) {           // der Server zeigt electron-updater etwas anderes als signiert
        this.log(`[update] Version passt nicht zum signierten Manifest (${r.updateInfo?.version} ≠ ${p.version})`);
        return this.#setze({ status: "abgelehnt", grund: "version_abweichend" });
      }
      return this.#setze({ status: "laedt", neu: p.version, prozent: 0 });
    } catch (e) {
      // offline / Server weg: still, beim nächsten Durchgang erneut
      this.log(`[update] Prüfung: ${e?.message || e}`);
      return this.#setze({ status: "leerlauf", grund: "nicht_erreichbar" });
    }
  }

  async #nachDownload(info) {
    const p = this.signiert;
    if (!p || info?.version !== p.version || !info?.downloadedFile) {
      return this.#setze({ status: "abgelehnt", grund: "download_ohne_signatur" });
    }
    const h = await this.hash(info.downloadedFile);
    if (!p.sha512.includes(h)) {
      this.log(`[update] heruntergeladene Datei passt nicht zur Signatur – wird nicht installiert (${info.downloadedFile})`);
      try { fs.rmSync(info.downloadedFile, { force: true }); } catch { /* egal */ }
      return this.#setze({ status: "abgelehnt", grund: "hash_falsch" });
    }
    // geprüft: beim nächsten Beenden installieren. electron-updater meldet seinen Beenden-Haken nur EINMAL an, direkt nach
    // dem Download – damals war die Installation noch gesperrt (unsere Prüfung lief noch), also jetzt nachholen.
    // (Gefunden im echten Update-Durchlauf am 2026-11-25: ohne diesen Aufruf wurde beim Beenden nie installiert.)
    this.autoUpdater.autoInstallOnAppQuit = true;
    if (typeof this.autoUpdater.addQuitHandler === "function") this.autoUpdater.addQuitHandler();
    this.log(`[update] ${p.version} geprüft (Signatur + SHA-512) – wird beim Beenden installiert`);
    let sofort = false;
    try { sofort = this.sofortInstallieren() === true; } catch { sofort = false; }
    if (sofort) {
      // gerade gestartet und nichts läuft: gleich installieren, mit kurzem Hinweis und „Später“ als Ausweg
      this.neustartTimer = setTimeout(() => { if (this.zustand.status === "neustart") this.installieren(); }, this.neustartNachMs);
      this.neustartTimer.unref?.();
      return this.#setze({ status: "neustart", neu: p.version, notizen: p.notizen, sekunden: Math.round(this.neustartNachMs / 1000) });
    }
    return this.#setze({ status: "bereit", neu: p.version, notizen: p.notizen });
  }

  /** „Neu starten“: still installieren und das Studio wieder öffnen. Nur nach bestandener Prüfung. */
  installieren() {
    if (this.zustand.status !== "bereit" && this.zustand.status !== "neustart") return false;
    clearTimeout(this.neustartTimer);
    this.autoUpdater.quitAndInstall(true, true);
    return true;
  }

  /** „Später“ beim automatischen Neustart: nicht jetzt – installiert wird dann beim nächsten Beenden. */
  spaeter() {
    if (this.zustand.status !== "neustart") return false;
    clearTimeout(this.neustartTimer);
    const { neu, notizen } = this.zustand;
    this.#setze({ status: "bereit", neu, notizen });
    return true;
  }

  /**
   * Beim Start: sofort prüfen (auch ohne Anmeldung), auf Download und Prüfung warten und ein geprüftes Update direkt
   * installieren (Neustart) – kein 8-s-Hinweis, kein „Later“. Gibt nie eine Ausnahme zurück.
   * @param {{wartenMs?: number}} [o]
   * @returns {Promise<"installiert"|"aktuell"|"weiter"|"zeit">}
   */
  async beimStart({ wartenMs = 12000 } = {}) {
    return new Promise((resolve) => {
      let fertig = false;
      const vorher = this.beiZustand;
      const beende = (ergebnis) => {
        if (fertig) return;
        fertig = true;
        clearTimeout(uhr);
        this.beiZustand = vorher;
        resolve(ergebnis);
      };
      const uhr = setTimeout(() => beende("zeit"), wartenMs);
      this.beiZustand = (z) => {
        try { vorher(z); } catch { /* Anzeige stört den Ablauf nie */ }
        if (fertig) return;
        if (z.status === "bereit" || z.status === "neustart") {
          // geprüftes Update: gleich installieren, ohne Hinweis und ohne Ausweg
          let ok = false;
          try { ok = this.installieren() === true; } catch { ok = false; }
          beende(ok ? "installiert" : "weiter");
        } else if (z.status === "aktuell") {
          beende("aktuell");
        } else if (z.status === "abgelehnt" || z.status === "fehler") {
          beende("weiter");
        }
        // leerlauf/pruefe/laedt: weiter warten (bis zum Zeitlimit)
      };
      this.beimStartAktiv = true;
      // schon vor dem Prüfen einen fertigen Zustand abfangen (z. B. wenn die Prüfung bereits lief)
      this.beiZustand(this.zustand);
      if (fertig) { this.beimStartAktiv = false; return; }
      Promise.resolve()
        .then(() => this.pruefen())
        .then(() => {
          if (fertig) return;
          const s = this.zustand.status;
          if (s === "laedt") return;                                      // Download läuft: auf das Ereignis warten
          if (s === "leerlauf" && this.zustand.grund === "neuer_versuch") return;   // EXDEV: gleich neuer Versuch
          if (s === "aktuell") return beende("aktuell");
          if (s === "bereit" || s === "neustart") {
            let ok = false;
            try { ok = this.installieren() === true; } catch { ok = false; }
            return beende(ok ? "installiert" : "weiter");
          }
          beende("weiter");                                               // offline / Fehler / abgelehnt
        })
        .catch(() => { if (!fertig) beende("weiter"); })
        .finally(() => { this.beimStartAktiv = false; });
    });
  }

  /** Regelmäßig prüfen: erstmals nach `erstNachMs`, dann alle 4 Stunden. */
  starte({ erstNachMs = 20000, alleMs = ALLE_MS } = {}) {
    setTimeout(() => this.pruefen(), erstNachMs).unref?.();
    this.timer = setInterval(() => this.pruefen(), alleMs);
    this.timer.unref?.();
  }
}
