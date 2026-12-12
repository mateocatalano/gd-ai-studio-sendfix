// app/lib/schluessel.js – ESM-Zugang zum Kern (Schlüssel des Wissens-Pakets + Lizenzprüfung).
// Gepackte App (app.isPackaged): NUR der V8-Bytecode lib/schluessel-kern.jsc (über bytenode) – fehlt oder passt er
// nicht, gibt es eine klare Meldung und keinen stillen Rückfall. Entwicklung und Tests: lib/schluessel-kern.cjs.
// (Bytecode ist an Electrons V8 gebunden und läuft in normalem Node nicht – deshalb nie nach „Datei existiert“ wählen.)
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import electron from "electron";

const require = createRequire(import.meta.url);
const HIER = path.dirname(fileURLToPath(import.meta.url));
const istGepackt = () => electron?.app?.isPackaged === true;   // in normalem Node liefert "electron" nur einen Pfad

/** Lädt den ganzen Kern: { wissenSchluessel, pruefeLizenz, aktiviere, deaktiviere, lizenzStatus } */
export function ladeKern({ gepackt = istGepackt(), jscPfad = path.join(HIER, "schluessel-kern.jsc"),
                           cjsPfad = path.join(HIER, "schluessel-kern.cjs") } = {}) {
  if (!gepackt) return require(cjsPfad);
  if (!fs.existsSync(jscPfad)) {
    throw new Error("GD AI Studio: Schlüsselmodul fehlt (schluessel-kern.jsc). Bitte die App neu installieren.");
  }
  try {
    require("bytenode");
    const kern = require(jscPfad);
    for (const name of ["wissenSchluessel", "aktiviere", "lizenzStatus"]) {
      if (typeof kern[name] !== "function") throw new Error(`keine Funktion ${name}`);
    }
    return kern;
  } catch (e) {
    throw new Error(`GD AI Studio: Schlüsselmodul (.jsc) passt nicht zu dieser App-Version oder ist beschädigt – bitte neu installieren. (${e.message})`);
  }
}

/** Alte Schnittstelle (nur der Schlüssel) – bleibt für bestehende Aufrufer und Tests. */
export function ladeSchluesselModul(optionen) {
  return ladeKern(optionen).wissenSchluessel;
}

let kern = null;
export function lizenzKern() {
  if (!kern) kern = ladeKern();
  return kern;
}

export function wissenSchluessel() {
  return lizenzKern().wissenSchluessel();
}
