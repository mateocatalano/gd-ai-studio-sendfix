// app/lib/lizenz-speicher.js – speichert Lizenz und Patreon-Refresh-Token verschlüsselt im Profil.
// In der App: Electron safeStorage (unter Windows DPAPI, an den Windows-Benutzer gebunden). Der Refresh-Token ist
// ohne das Client-Secret (liegt nur auf dem Lizenz-Server) wertlos.
import fs from "node:fs";
import path from "node:path";

export class LizenzSpeicher {
  /** verschluesseln(text) → Buffer, entschluesseln(Buffer) → text (z. B. safeStorage.encryptString/decryptString) */
  constructor({ datei, verschluesseln, entschluesseln }) {
    this.datei = datei;
    this.verschluesseln = verschluesseln;
    this.entschluesseln = entschluesseln;
  }

  lesen() {
    try {
      if (!fs.existsSync(this.datei)) return null;
      const daten = JSON.parse(this.entschluesseln(fs.readFileSync(this.datei)));
      return daten && typeof daten === "object" ? daten : null;
    } catch {
      return null; // beschädigt oder von einem anderen Windows-Benutzer → neu anmelden
    }
  }

  schreiben(daten) {
    fs.mkdirSync(path.dirname(this.datei), { recursive: true });
    const tmp = `${this.datei}.neu`;
    fs.writeFileSync(tmp, this.verschluesseln(JSON.stringify(daten)));
    fs.renameSync(tmp, this.datei);
  }

  loeschen() {
    fs.rmSync(this.datei, { force: true });
  }
}
