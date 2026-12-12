// app/lib/lizenz-patreon.js – Weg "patreon": Lizenz ohne eigenen Server.
// Die App fragt Patreon direkt, ob jemand in der Studio-Stufe ist (monatlich, jährlich oder per Geschenk),
// und der Kern versiegelt das Ergebnis für 7 Tage offline. Gleiche Oberfläche wie Lizenz (Weg "server").
//
// Lifetime: Wer in der Lifetime-Stufe ist (oder sie laut Zahlungshistorie bezahlt hat), bekommt ein Siegel ohne
// praktischen Ablauf. Es liegt zusätzlich im Lifetime-Speicher (je Patreon-Nummer, an dieses Gerät gebunden) und
// bleibt dort auch nach Kündigung und Abmelden – meldet er sich wieder an, ist Lifetime sofort zurück.
import crypto from "node:crypto";
import { starteEmpfaenger, anmeldeUrl, holeIdentitaet, entscheideDirekt, diagnose } from "./patreon-direkt.js";

export const ERNEUERN_NACH_MS = 24 * 3600 * 1000;
const LIZENZ_TAGE = 7;
const LIFETIME_TAGE = 100 * 365;
const ANMELDUNG_MAX_MS = 10 * 60 * 1000;

export class PatreonLizenz {
  constructor({ kern, speicher, lifetimeSpeicher = null, geraet, stufen = [], lifetimeStufen = [], fetch = globalThis.fetch,
                oeffneBrowser, ports, jetzt = () => Date.now(), zufall = () => crypto.randomBytes(32).toString("base64url"),
                beiAenderung = () => {}, empfaenger = starteEmpfaenger, anmeldungMaxMs = ANMELDUNG_MAX_MS, beiDiagnose = null }) {
    Object.assign(this, { kern, speicher, lifetimeSpeicher, geraet, stufen, lifetimeStufen, fetch, oeffneBrowser, ports, jetzt, zufall,
      beiAenderung, empfaenger, anmeldungMaxMs, beiDiagnose });
    this.weg = "patreon";
    this.zustand = { angemeldet: false, grund: "nicht_angemeldet" };
    this.hintergrund = null;
    this.abbruchAufloesen = null;
  }

  setze(z) {
    this.zustand = z;
    try { this.beiAenderung(z); } catch { /* Anzeige darf den Ablauf nie stören */ }
    return z;
  }

  ausLizenz(n) {
    return this.setze({ angemeldet: true, art: n.art, nummer: n.sub, name: n.name ?? null, bis: n.exp });
  }

  async start() {
    const gespeichert = this.speicher.lesen();
    if (!gespeichert) return this.setze({ angemeldet: false, grund: "nicht_angemeldet" });
    const geraet = await this.geraet();
    if (gespeichert.lizenz) {
      const r = this.kern.aktiviere(gespeichert.lizenz, { geraet, jetzt: this.jetzt(), zuletzt: gespeichert.zuletzt || 0 });
      if (r.ok) {
        this.speicher.schreiben({ ...gespeichert, zuletzt: Math.max(gespeichert.zuletzt || 0, this.jetzt()) });
        const z = this.ausLizenz(r.nutzlast);
        // Lifetime braucht kein Erneuern; alles andere nach einem Tag still bei Patreon nachfragen
        if (r.nutzlast.art !== "lifetime" && this.jetzt() - r.nutzlast.iat * 1000 > ERNEUERN_NACH_MS && gespeichert.refresh_token) {
          this.hintergrund = this.erneuern().catch(() => this.zustand);
        }
        return z;
      }
    }
    if (gespeichert.refresh_token) return this.erneuern();
    return this.setze({ angemeldet: false, grund: "nicht_angemeldet" });
  }

  async anmelden() {
    const state = this.zufall();
    let e;
    try {
      e = await this.empfaenger({ state, ports: this.ports });
    } catch {
      return this.setze({ angemeldet: false, grund: "server_fehler" }); // kein freier Port
    }
    try {
      await this.oeffneBrowser(anmeldeUrl({ basis: this.kern.patreonBasis(), clientId: this.kern.patreonClientId(), redirectUri: e.redirectUri, state }));
      let uhr;
      const abbruch = new Promise((ok) => { this.abbruchAufloesen = () => ok({ abgebrochen: true }); });
      const zeitUm = new Promise((ok) => { uhr = setTimeout(() => ok({ zeitUm: true }), this.anmeldungMaxMs); });
      const r = await Promise.race([e.ergebnis, abbruch, zeitUm]);
      clearTimeout(uhr);
      if (r.zeitUm) return this.setze({ angemeldet: false, grund: "anmeldung_abgelaufen" });
      if (r.abgebrochen) return this.setze({ angemeldet: false, grund: "abgebrochen" });
      let tokens;
      try { tokens = await this.kern.tauscheCode(r.code, e.redirectUri); } catch (err) { return this.fehler(err); }
      return await this.mitTokens(tokens);
    } finally {
      this.abbruchAufloesen = null;
      e.schliessen();
    }
  }

  abbrechen() {
    this.abbruchAufloesen?.();
  }

  async erneuern() {
    const gespeichert = this.speicher.lesen();
    if (!gespeichert?.refresh_token) return this.setze({ angemeldet: false, grund: "nicht_angemeldet" });
    let tokens;
    try { tokens = await this.kern.erneuereToken(gespeichert.refresh_token); } catch (err) { return this.fehler(err, gespeichert); }
    return this.mitTokens(tokens);
  }

  fehler(err, gespeichert = this.speicher.lesen()) {
    if (err?.code === "PATREON_UNGUELTIG" && this.kern.lizenzStatus().art === "lifetime") {
      // Patreon-Anmeldung ungültig (z. B. App-Zugriff entzogen), aber Lifetime liegt versiegelt auf diesem PC: bleibt
      this.speicher.schreiben({ ...gespeichert, refresh_token: undefined });
      return this.zustand;
    }
    if (err?.code === "PATREON_UNGUELTIG") {
      this.speicher.loeschen();
      this.kern.deaktiviere();
      return this.setze({ angemeldet: false, grund: "neu_anmelden" });
    }
    if (err?.code === "PATREON_NICHT_EINGERICHTET") return this.setze({ angemeldet: false, grund: "server_fehler" });
    // offline oder Patreon gestört: eine noch gültige Lizenz bleibt gültig
    if (this.kern.lizenzStatus().aktiv) return this.zustand;
    return this.setze({ angemeldet: false, grund: "offline", nummer: gespeichert?.nummer ?? null });
  }

  async mitTokens(tokens) {
    const alt = this.speicher.lesen() || {};
    const geraet = await this.geraet();
    let ich;
    try {
      ich = await holeIdentitaet(this.fetch, this.kern.patreonBasis(), tokens.access_token);
    } catch (err) {
      this.speicher.schreiben({ ...alt, refresh_token: tokens.refresh_token }); // neuer Refresh-Token nie verlieren
      return this.fehler(err);
    }
    try { this.beiDiagnose?.(diagnose(ich)); } catch { /* Prüfmodus darf nie stören */ }
    const e = entscheideDirekt(ich.mitgliedschaft, this.stufen, this.lifetimeStufen);
    if (!e.zugang) {
      // gekündigter Lifetime-Käufer: auf diesem PC gemerkt → bleibt drin
      const gemerkt = this.lifetimeSpeicher?.lesen()?.[ich.nummer];
      if (gemerkt) {
        const r = this.kern.aktiviere(gemerkt, { geraet, jetzt: this.jetzt() });
        if (r.ok && r.nutzlast.sub === ich.nummer && r.nutzlast.art === "lifetime") {
          this.speicher.schreiben({ refresh_token: tokens.refresh_token, lizenz: gemerkt, zuletzt: this.jetzt(), nummer: ich.nummer, name: ich.name, art: "lifetime" });
          return this.ausLizenz(r.nutzlast);
        }
      }
      this.kern.deaktiviere();
      this.speicher.schreiben({ refresh_token: tokens.refresh_token, nummer: ich.nummer, name: ich.name });
      return this.setze({ angemeldet: false, grund: "kein_zugang", nummer: ich.nummer, name: ich.name ?? null });
    }
    const iat = Math.floor(this.jetzt() / 1000);
    const tage = e.art === "lifetime" ? LIFETIME_TAGE : LIZENZ_TAGE;
    const siegel = this.kern.versiegele({ v: 1, sub: ich.nummer, geraet, art: e.art, name: ich.name, iat, exp: iat + tage * 86400 });
    const r = this.kern.aktiviere(siegel, { geraet, jetzt: this.jetzt() });
    if (r.ok && e.art === "lifetime" && this.lifetimeSpeicher) {
      this.lifetimeSpeicher.schreiben({ ...(this.lifetimeSpeicher.lesen() || {}), [ich.nummer]: siegel });
    }
    if (!r.ok) {
      this.speicher.schreiben({ refresh_token: tokens.refresh_token, nummer: ich.nummer, name: ich.name });
      return this.setze({ angemeldet: false, grund: "lizenz_ungueltig", nummer: ich.nummer });
    }
    this.speicher.schreiben({ refresh_token: tokens.refresh_token, lizenz: siegel, zuletzt: this.jetzt(), nummer: ich.nummer, name: ich.name, art: e.art });
    return this.ausLizenz(r.nutzlast);
  }

  // kein Geräte-Limit auf diesem Weg
  async geraetAbmelden() {
    return this.zustand;
  }

  async diesesGeraetFreigeben() {
    return this.abmelden();
  }

  abmelden() {
    this.speicher.loeschen();
    this.kern.deaktiviere();
    return this.setze({ angemeldet: false, grund: "abgemeldet" });
  }
}
