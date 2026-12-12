// app/lib/gedaechtnis.js – was sich die Deko-KI über Sitzungen hinweg merkt (ESM, ohne Electron testbar).
//
// Im Chat mit Claude hält dessen Gedächtnis fest, was Lukas korrigiert hat („Sägen-Deko nur im Blatt", „End Screen
// nie in den Flugweg"), und jede neue Sitzung beginnt damit. Das Studio hatte nur den Verlauf der einen Sitzung.
// Hier liegen kurze Merksätze in einer Datei des Nutzerprofils: allgemeine (gelten immer) und solche zu einem
// bestimmten Level (gelten, wenn dieses Layout geladen ist). Die Einweisung bekommt beide vor jeder Antwort.
//
// Bewusst klein gehalten: ein Satz Regel plus kurzer Grund, keine Dateien, keine Bilder, nichts Ausführbares.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const MAX_EINTRAEGE = 300;
export const MIN_ZEICHEN = 12;
export const MAX_ZEICHEN = 600;

// Ein Level wird am Dateinamen des Layouts erkannt (ohne Endung, ohne Groß/Klein-Unterschied).
export const levelSchluessel = (pfadOderName) => String(pfadOderName || "").split(/[\\/]/).pop()
  .replace(/\.(gdlvl|gmd)$/i, "").trim().toLowerCase();

export class Gedaechtnis {
  constructor(ordner) {
    this.datei = path.join(ordner, "gedaechtnis.json");
  }

  _lies() {
    try {
      const d = JSON.parse(fs.readFileSync(this.datei, "utf8"));
      return Array.isArray(d.eintraege) ? d.eintraege.filter((e) => e && typeof e.text === "string" && e.id) : [];
    } catch { return []; }
  }

  _schreib(eintraege) {
    fs.mkdirSync(path.dirname(this.datei), { recursive: true });
    const tmp = this.datei + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, eintraege }, null, 1), "utf8");
    fs.renameSync(tmp, this.datei);                       // nie eine halb geschriebene Datei zurücklassen
  }

  // Alle Einträge; mit `level` nur die allgemeinen und die dieses Levels.
  liste(level) {
    const alle = this._lies();
    if (level === undefined) return alle;
    const k = levelSchluessel(level);
    return alle.filter((e) => !e.level || e.level === k);
  }

  // Einen Merksatz ablegen. gilt: "immer" (Standard) oder "level" (nur für das genannte Level).
  merke({ text, gilt = "immer", level } = {}) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length < MIN_ZEICHEN) throw new Error("Zu kurz zum Merken: ein ganzer Satz mit Regel und Grund.");
    if (t.length > MAX_ZEICHEN) throw new Error(`Zu lang zum Merken (höchstens ${MAX_ZEICHEN} Zeichen): auf einen Satz Regel und einen Satz Grund kürzen.`);
    if (gilt !== "immer" && gilt !== "level") throw new Error("gilt muss \"immer\" oder \"level\" sein.");
    const k = gilt === "level" ? levelSchluessel(level) : null;
    if (gilt === "level" && !k) throw new Error("Für einen Merksatz zu diesem Level muss ein Level geladen sein.");
    const alle = this._lies();
    const gleich = alle.find((e) => e.text.toLowerCase() === t.toLowerCase() && (e.level || null) === k);
    if (gleich) return { ...gleich, schon_vorhanden: true };
    if (alle.length >= MAX_EINTRAEGE) throw new Error("Das Gedächtnis ist voll. Zuerst überholte Einträge mit vergessen entfernen.");
    const e = { id: crypto.randomBytes(4).toString("hex"), text: t, ...(k ? { level: k } : {}), zeit: new Date().toISOString() };
    this._schreib([...alle, e]);
    return e;
  }

  vergiss(id) {
    const alle = this._lies();
    const rest = alle.filter((e) => e.id !== String(id));
    if (rest.length === alle.length) throw new Error(`Einen Eintrag ${id} gibt es nicht (Liste mit modus "liste").`);
    this._schreib(rest);
    return { entfernt: String(id), uebrig: rest.length };
  }

  // Text für die Einweisung: neueste zuerst, Level-Einträge vor den allgemeinen, begrenzt.
  kontext(level, maxZeichen = 4000) {
    const k = levelSchluessel(level);
    const alle = this._lies().slice().reverse();
    const zeile = (e) => `- [${e.id}] ${e.text}`;
    const zumLevel = k ? alle.filter((e) => e.level === k).map(zeile) : [];
    const immer = alle.filter((e) => !e.level).map(zeile);
    if (!zumLevel.length && !immer.length) return "";
    let text = "";
    const teile = [];
    if (zumLevel.length) teile.push(["Zu diesem Level:", zumLevel]);
    if (immer.length) teile.push(["Gilt immer:", immer]);
    for (const [kopf, zeilen] of teile) {
      let block = kopf;
      for (const z of zeilen) {
        if (text.length + block.length + z.length + 2 > maxZeichen) { block += "\n- … (weitere mit merken, modus \"liste\")"; break; }
        block += "\n" + z;
      }
      text += (text ? "\n\n" : "") + block;
    }
    return text;
  }
}
