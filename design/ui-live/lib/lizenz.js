// app/lib/lizenz.js – Anmeldung mit Patreon über den Lizenz-Server und der Lizenz-Zustand der App.
//
//   start()          beim App-Start: gespeicherte Lizenz offline prüfen; älter als 1 Tag → still erneuern
//   anmelden()       Browser öffnet Patreon-Login, die App holt das Ergebnis beim Server ab
//   erneuern()       ohne Browser (auch "Nochmal prüfen")
//   geraetAbmelden() ein gebundenes Gerät freigeben
//   abmelden()
//
// Die Prüfung selbst (Signatur, Gerät, Ablauf, Uhr) und die Freigabe des Wissens-Schlüssels macht der Kern
// (schluessel-kern, im Paket als Bytecode) – diese Datei ist nur der Ablauf drumherum.
import crypto from "node:crypto";
import { PatreonLizenz } from "./lizenz-patreon.js";

// Welcher Weg prüft die Lizenz?
//   "server"  – über den Cloudflare-Türsteher lizenz-server/: Lifetime zentral beim Patreon-Konto, Geräte-Limit  ← aktuell
//   "patreon" – die App fragt Patreon direkt (kein eigener Server; Lifetime nur auf dem PC gemerkt)
// Umschalten: diese Zeile ändern und neu bauen. (Lukas, 2026-11-24: Lifetime soll "bei uns im System" liegen.)
export const LIZENZ_WEG = "server";

// Patreon-Stufen-IDs für den Weg "patreon". Keine Geheimnisse. Werden beim echten Test ausgelesen und eingetragen.
//   STUDIO_STUFEN:   Zugang, solange die Mitgliedschaft läuft (Monatsabo, später Supporter-Abo)
//   LIFETIME_STUFEN: einmal drin = für immer (die App merkt es sich; Stufe nach 100 Käufern schließen, nie umwidmen)
export const STUDIO_STUFEN = [];
export const LIFETIME_STUFEN = [];

// Adresse des Lizenz-Servers (Cloudflare Worker, nur Weg "server"). Wird nach `wrangler deploy` eingetragen.
export const LIZENZ_SERVER = "https://gdai-lizenz.gdai-lizenz.workers.dev";

/** Lizenz-Ablauf für den gewählten Weg (beide haben dieselbe Oberfläche). */
export function erzeugeLizenz(weg, optionen) {
  return weg === "server" ? new Lizenz(optionen) : new PatreonLizenz(optionen);
}

export const ERNEUERN_NACH_MS = 24 * 3600 * 1000;
const ABHOLEN_ALLE_MS = 2000;
const ANMELDUNG_MAX_MS = 10 * 60 * 1000;
const STOERUNG = new Set(["patreon_fehler", "nicht_eingerichtet", "fehler", "ungueltige_anfrage", "unbekannt"]);

export class Lizenz {
  constructor({ kern, speicher, geraet, geraetName = () => null, server = LIZENZ_SERVER, fetch = globalThis.fetch,
                oeffneBrowser, jetzt = () => Date.now(), warte = (ms) => new Promise((r) => setTimeout(r, ms)),
                zufall = () => crypto.randomBytes(32).toString("base64url"), beiAenderung = () => {} }) {
    Object.assign(this, { kern, speicher, geraet, geraetName, server: server.replace(/\/+$/, ""), fetch, oeffneBrowser,
      jetzt, warte, zufall, beiAenderung });
    this.weg = "server";
    this.zustand = { angemeldet: false, grund: "nicht_angemeldet" };
    this.abbruch = false;
    this.hintergrund = null;
  }

  #setze(z) {
    this.zustand = z;
    try { this.beiAenderung(z); } catch { /* Anzeige darf den Ablauf nie stören */ }
    return z;
  }

  #ausLizenz(n) {
    return this.#setze({ angemeldet: true, art: n.art, nummer: n.sub, name: n.name ?? null, bis: n.exp });
  }

  async #post(pfad, koerper) {
    const r = await this.fetch(this.server + pfad, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(koerper),
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    try { return JSON.parse(text); } catch { throw new Error(`Lizenz-Server antwortet nicht verständlich (HTTP ${r.status})`); }
  }

  async start() {
    const gespeichert = this.speicher.lesen();
    if (!gespeichert) return this.#setze({ angemeldet: false, grund: "nicht_angemeldet" });
    const geraet = await this.geraet();
    if (gespeichert.lizenz) {
      const r = this.kern.aktiviere(gespeichert.lizenz, { geraet, jetzt: this.jetzt(), zuletzt: gespeichert.zuletzt || 0 });
      if (r.ok) {
        this.speicher.schreiben({ ...gespeichert, zuletzt: Math.max(gespeichert.zuletzt || 0, this.jetzt()) });
        const z = this.#ausLizenz(r.nutzlast);
        if (this.jetzt() - r.nutzlast.iat * 1000 > ERNEUERN_NACH_MS && gespeichert.refresh_token) {
          this.hintergrund = this.erneuern().catch(() => this.zustand);
        }
        return z;
      }
    }
    if (gespeichert.refresh_token) return this.erneuern();
    return this.#setze({ angemeldet: false, grund: "nicht_angemeldet" });
  }

  async anmelden() {
    this.abbruch = false;
    const state = this.zufall();
    const geraet = await this.geraet();
    await this.oeffneBrowser(`${this.server}/start?state=${encodeURIComponent(state)}`);
    const ende = this.jetzt() + ANMELDUNG_MAX_MS;
    while (this.jetzt() < ende) {
      await this.warte(ABHOLEN_ALLE_MS);
      if (this.abbruch) return this.#setze({ angemeldet: false, grund: "abgebrochen" });
      let d;
      try { d = await this.#post("/abholen", { state, geraet, name: this.geraetName() }); } catch { continue; } // kurz offline: weiter fragen
      if (d.status === "wartet") continue;
      if (d.status === "unbekannt") return this.#setze({ angemeldet: false, grund: "anmeldung_abgelaufen" });
      if (d.status === "abgebrochen") return this.#setze({ angemeldet: false, grund: "abgebrochen" });
      return this.#antwort(d, geraet);
    }
    return this.#setze({ angemeldet: false, grund: "anmeldung_abgelaufen" });
  }

  abbrechen() {
    this.abbruch = true;
  }

  async erneuern() {
    const gespeichert = this.speicher.lesen();
    if (!gespeichert?.refresh_token) return this.#setze({ angemeldet: false, grund: "nicht_angemeldet" });
    const geraet = await this.geraet();
    let d;
    try {
      d = await this.#post("/erneuern", { refresh_token: gespeichert.refresh_token, geraet, name: this.geraetName() });
    } catch {
      d = { status: "fehler" };
    }
    if (STOERUNG.has(d.status)) {
      // offline oder Server gestört: eine noch gültige Lizenz bleibt gültig
      if (this.kern.lizenzStatus().aktiv) return this.zustand;
      return this.#setze({ angemeldet: false, grund: "offline", nummer: gespeichert.nummer ?? null });
    }
    return this.#antwort(d, geraet);
  }

  async geraetAbmelden(id) {
    const gespeichert = this.speicher.lesen();
    if (!gespeichert?.refresh_token) return this.#setze({ angemeldet: false, grund: "nicht_angemeldet" });
    let d;
    try { d = await this.#post("/geraet-abmelden", { refresh_token: gespeichert.refresh_token, entfernen: id }); } catch { d = { status: "fehler" }; }
    if (d.status === "ok") {
      this.speicher.schreiben({ ...gespeichert, refresh_token: d.refresh_token });
      return this.erneuern();
    }
    if (STOERUNG.has(d.status)) return this.#setze({ ...this.zustand, meldung: "offline" });
    return this.#antwort(d, await this.geraet());
  }

  /** Platz dieses Geräts beim Server freigeben (z. B. vor dem Umzug auf einen neuen PC) und abmelden. */
  async diesesGeraetFreigeben() {
    const gespeichert = this.speicher.lesen();
    if (gespeichert?.refresh_token) {
      let d;
      try { d = await this.#post("/geraet-abmelden", { refresh_token: gespeichert.refresh_token, entfernen: await this.geraet() }); } catch { d = { status: "fehler" }; }
      if (d.status !== "ok" && d.status !== "neu_anmelden") return this.#setze({ ...this.zustand, meldung: "offline" });
    }
    return this.abmelden();
  }

  abmelden() {
    this.speicher.loeschen();
    this.kern.deaktiviere();
    return this.#setze({ angemeldet: false, grund: "abgemeldet" });
  }

  #antwort(d, geraet) {
    const alt = this.speicher.lesen() || {};
    if (d.status === "neu_anmelden") {
      this.speicher.loeschen();
      this.kern.deaktiviere();
      return this.#setze({ angemeldet: false, grund: "neu_anmelden" });
    }
    const refresh = d.refresh_token || alt.refresh_token;
    if (d.status === "ok") {
      const r = this.kern.aktiviere(d.lizenz, { geraet, jetzt: this.jetzt() }); // frische Lizenz: Serverzeit zählt, kein "zuletzt"
      if (!r.ok) {
        this.speicher.schreiben({ refresh_token: refresh, nummer: d.nummer, name: d.name });
        return this.#setze({ angemeldet: false, grund: r.grund === "uhr" ? "uhr" : "lizenz_ungueltig", nummer: d.nummer });
      }
      this.speicher.schreiben({ refresh_token: refresh, lizenz: d.lizenz, zuletzt: this.jetzt(), nummer: d.nummer, name: d.name, art: d.art });
      return this.#ausLizenz(r.nutzlast);
    }
    // kein Zugang / Geräte-Limit: Lizenz weg, Refresh-Token bleibt für "Nochmal prüfen" ohne Browser
    this.kern.deaktiviere();
    this.speicher.schreiben({ refresh_token: refresh, nummer: d.nummer, name: d.name });
    if (d.status === "kein_zugang") {
      return this.#setze({ angemeldet: false, grund: d.grund === "gesperrt" ? "gesperrt" : "kein_zugang", nummer: d.nummer, name: d.name ?? null });
    }
    if (d.status === "geraete_limit") {
      return this.#setze({ angemeldet: false, grund: "geraete_limit", nummer: d.nummer, name: d.name ?? null, geraete: d.geraete ?? [], max: d.max });
    }
    return this.#setze({ angemeldet: false, grund: "server_fehler" });
  }
}
