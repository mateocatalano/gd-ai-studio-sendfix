// app/lib/gd-live-senden.js – Sichere Sendelogik: Original mit dekoriertem Ergebnis vergleichen.
// Reine Funktionen + Ablauf. Kein Electron, kein WebSocket – testbar.

import { parseLevel } from "./gd-live-parse.js";
import { levelAusDatei } from "./gd-level-format.js";

// ----- Hilfsfunktionen -----

// Extrahiert alle Gruppen-IDs (Schlüssel 57) aus einem Level-String.
export function extrahiereGruppen(levelString) {
  const { objects } = parseLevel(levelString);
  const gruppen = new Set();
  for (const obj of objects) {
    const g = obj["57"];
    if (g) {
      for (const part of g.split(".")) {
        const n = parseInt(part, 10);
        if (!isNaN(n)) gruppen.add(n);
      }
    }
  }
  return gruppen;
}

// Findet eine unbenutzte Gruppen-ID (1..2_147_483_647).
// Markier-Gruppe für die KI-Deko: von oben (9999 abwärts) suchen – GD erlaubt Gruppen 1–9999. Niedrige freie Nummern
// nimmt der Spieler später gern selbst für Trigger; dann würde die KI-Deko mitbewegt.
export function freieGruppe(verwendete) {
  for (let i = 9999; i >= 1; i--) {
    if (!verwendete.has(i)) return i;
  }
  throw new Error("No free group ID left (1–9999 all used).");
}

// Vergleicht zwei Level-Strings: Kopf + alle alten Objekte gleich?
// Gibt { nurNeue: true, neueObjekte: [...] } oder { nurNeue: false, grund: "..." }.
export function vergleiche(original, dekoriert) {
  const { header: h1, objects: o1 } = parseLevel(original);
  const { header: h2, objects: o2 } = parseLevel(dekoriert);

  // 1. Kopf vergleichen (nur relevante Keys: Farbkanäle kS38, etc.)
  const kopfKeys = ["kS38", "kA2", "kA3", "kA4", "kA5", "kA6", "kA7", "kA8", "kA9", "kA10",
    "kA11", "kA12", "kA13", "kA14", "kA15", "kA16", "kA17", "kA18", "kA19", "kA20",
    "kA21", "kA22", "kA23", "kA24", "kA25", "kA26", "kA27", "kA28", "kA29", "kA30"];
  for (const k of kopfKeys) {
    const v1 = h1[k] || "";
    const v2 = h2[k] || "";
    if (v1 !== v2) {
      // Spezialfall: Rundung bei 6/131/132 um 0,01 zulassen
      if (["6", "131", "132"].includes(k)) {
        const n1 = parseFloat(v1);
        const n2 = parseFloat(v2);
        if (isNaN(n1) || isNaN(n2) || Math.abs(n1 - n2) > 0.011) {
          return { nurNeue: false, grund: `Kopf geändert: ${k} (${v1} → ${v2})` };
        }
      } else {
        return { nurNeue: false, grund: `Kopf geändert: ${k} (${v1} → ${v2})` };
      }
    }
  }

  // 2. Objekte vergleichen: alle Original-Objekte müssen im Dekorierten vorkommen (Reihenfolge egal)
  // Schlüssel 1 (Objekt-ID), 2 (x), 3 (y), 6 (Drehung), 24 (Z-Layer), 32/128/129 (Skalierung), 41/42 (HSV), 57 (Gruppe), etc.
  const relevantKeys = ["1", "2", "3", "6", "24", "25", "32", "41", "42", "128", "129", "131", "132", "57", "20", "21", "22", "23", "103", "121"];
  const roundingKeys = new Set(["6", "131", "132"]);

  // Prüft ob zwei Objekte "gleich" sind (mit Toleranz für Rundungs-Keys)
  function objekteGleich(obj1, obj2) {
    for (const k of relevantKeys) {
      const v1 = obj1[k] || "";
      const v2 = obj2[k] || "";
      if (v1 === v2) continue;
      if (roundingKeys.has(k)) {
        const n1 = parseFloat(v1);
        const n2 = parseFloat(v2);
        if (!isNaN(n1) && !isNaN(n2) && Math.abs(n1 - n2) <= 0.011) continue;
      }
      return false;
    }
    return true;
  }

  // Baue Maps: Key ist ein String ohne Rundungs-Keys (für schnellen Lookup), Value ist Liste der Objekte
  function makeBaseKey(obj) {
    return relevantKeys.filter(k => !roundingKeys.has(k)).map(k => obj[k] || "").join("|");
  }

  const origMap = new Map();
  for (const obj of o1) {
    const key = makeBaseKey(obj);
    if (!origMap.has(key)) origMap.set(key, []);
    origMap.get(key).push(obj);
  }

  const decoMap = new Map();
  for (const obj of o2) {
    const key = makeBaseKey(obj);
    if (!decoMap.has(key)) decoMap.set(key, []);
    decoMap.get(key).push(obj);
  }

  // Prüfen: jedes Original-Objekt muss ein passendes im Dekorierten haben
  for (const [baseKey, origObjs] of origMap) {
    const decoObjs = decoMap.get(baseKey) || [];
    for (const origObj of origObjs) {
      // Suche passendes Objekt in decoObjs
      let found = false;
      for (let i = 0; i < decoObjs.length; i++) {
        if (objekteGleich(origObj, decoObjs[i])) {
          decoObjs.splice(i, 1); // Verbrauchen
          found = true;
          break;
        }
      }
      if (!found) {
        return { nurNeue: false, grund: `Original-Objekt fehlt oder verändert` };
      }
    }
  }

  // 3. Neue Objekte = Objekte im Dekorierten, die nicht im Original waren
  const neueObjekte = [];
  for (const [baseKey, decoObjs] of decoMap) {
    const origObjs = origMap.get(baseKey) || [];
    for (const decoObj of decoObjs) {
      // Prüfen ob dieses decoObj schon zu einem origObj passt
      let matched = false;
      for (let i = 0; i < origObjs.length; i++) {
        if (objekteGleich(origObjs[i], decoObj)) {
          origObjs.splice(i, 1);
          matched = true;
          break;
        }
      }
      if (!matched) {
        neueObjekte.push(decoObj);
      }
    }
  }

  return { nurNeue: true, neueObjekte };
}

// Baut Objekt-String für ADD_OBJECTS (Objekte mit ; getrennt, Keys mit ,).
export function bauObjektString(objekte) {
  return objekte.map((obj) => {
    const parts = [];
    for (const [k, v] of Object.entries(obj)) {
      if (v !== "" && v !== undefined && v !== null) parts.push(`${k},${v}`);
    }
    return parts.join(",");
  }).join(";");
}

// Erstellt Sicherungs-Dateinamen.
export function backupName() {
  return `backup-${Date.now()}.txt`;
}

// Prüft nach dem Senden: Level neu holen, Original-Objekte zählen (Rundung zulassen).
export function pruefeNachSenden(original, neu) {
  const { objects: o1 } = parseLevel(original);
  const { objects: o2 } = parseLevel(neu);

  const relevantKeys = ["1", "2", "3", "6", "24", "25", "32", "41", "42", "128", "129", "131", "132", "57", "20", "21", "22", "23", "103", "121"];
  const roundingKeys = new Set(["6", "131", "132"]);

  function objekteGleich(obj1, obj2) {
    for (const k of relevantKeys) {
      const v1 = obj1[k] || "";
      const v2 = obj2[k] || "";
      if (v1 === v2) continue;
      if (roundingKeys.has(k)) {
        const n1 = parseFloat(v1);
        const n2 = parseFloat(v2);
        if (!isNaN(n1) && !isNaN(n2) && Math.abs(n1 - n2) <= 0.011) continue;
      }
      return false;
    }
    return true;
  }

  function makeBaseKey(obj) {
    return relevantKeys.filter(k => !roundingKeys.has(k)).map(k => obj[k] || "").join("|");
  }

  const origMap = new Map();
  for (const obj of o1) {
    const key = makeBaseKey(obj);
    if (!origMap.has(key)) origMap.set(key, []);
    origMap.get(key).push(obj);
  }

  const neuMap = new Map();
  for (const obj of o2) {
    const key = makeBaseKey(obj);
    if (!neuMap.has(key)) neuMap.set(key, []);
    neuMap.get(key).push(obj);
  }

  for (const [baseKey, origObjs] of origMap) {
    const neuObjs = neuMap.get(baseKey) || [];
    for (const origObj of origObjs) {
      let found = false;
      for (let i = 0; i < neuObjs.length; i++) {
        if (objekteGleich(origObj, neuObjs[i])) {
          neuObjs.splice(i, 1);
          found = true;
          break;
        }
      }
      if (!found) {
        return { ok: false, fehlend: baseKey, erwartet: origObjs.length, gefunden: neuObjs.length };
      }
    }
  }
  return { ok: true };
}

// ----- Ablauf-Funktionen (nutzen gd-live.js über Callback) -----

// Parameter:
// - gdLive: Objekt mit { holeLevel, fuegeHinzu, entferneGruppe, ersetze }
// - files: Files-Instanz zum Speichern der Sicherung
// - sessionId: Sitzungs-ID
// - bestaetigung: Callback, der true/false zurückgibt (für REPLACE_LEVEL_STRING)
// - aktuellerStand: der aktuell geladene Level-String (optional, für Vergleich)
export async function sendeDeko({ gdLive, files, sessionId, bestaetigung, aktuellerStand }) {
  // 1. Aktuellen Stand aus Editor holen (als Sicherung und Basis)
  const original = await gdLive.holeLevel();
  const backup = backupName();
  await files.writeText(sessionId, original, backup); // Sicherung als Inhalt ablegen, nicht als Pfad

  // 2. Dekorierten Stand holen (aus der Sitzung: workingLevel oder level)
  let dekoriert;
  if (aktuellerStand !== undefined && aktuellerStand !== null) {   // "" zaehlt als leerer Stand, nicht als "fehlt"
    dekoriert = aktuellerStand;
  } else {
    // Fallback: neueste Ausgabedatei der Sitzung
    const list = files.listFiles(sessionId);
    const ausgabe = list.find((f) => f.folder === "ausgabe" && f.kind === "level");
    if (!ausgabe) throw new Error("Kein dekoriertes Level in der Sitzung.");
    dekoriert = await readFileUtf8(files.resolveSafe(sessionId, ausgabe.name));
  }
  dekoriert = levelAusDatei(dekoriert);

  // 3. Vergleichen
  const cmp = vergleiche(original, dekoriert);

  if (cmp.nurNeue) {
    // Leeres ADD_OBJECTS wuerde den Editor ohne Wirkung neu laden/leeren -> gar nicht erst senden.
    if (!cmp.neueObjekte.length) {
      return { art: "NICHTS_NEU", check: { ok: true } };
    }
    // Nur neue Objekte → ADD_OBJECTS mit freier Gruppe
    const verwendete = extrahiereGruppen(original);
    const gruppe = freieGruppe(verwendete);
    const objekte = cmp.neueObjekte.map((o) => ({ ...o, "57": String(gruppe) }));
    // Grosse Dekoration in Paketen senden: ein String mit >10.000 Objekten blockiert den Editor
    // und laeuft in den Antwort-Timeout.
    const paketGroesse = 1500;
    let gesendet = 0;
    for (let i = 0; i < objekte.length; i += paketGroesse) {
      await gdLive.fuegeHinzu(bauObjektString(objekte.slice(i, i + paketGroesse)));
      gesendet += Math.min(paketGroesse, objekte.length - i);
    }

    // 4. Prüfen
    const neu = await gdLive.holeLevel();
    const check = pruefeNachSenden(original, neu);
    return { art: "ADD_OBJECTS", gruppe, neueObjekte: cmp.neueObjekte.length, gesendet, check };
  } else {
    // Kopf geändert oder alte Objekte verändert → REPLACE_LEVEL_STRING nur nach Bestätigung
    const ziel = parseLevel(dekoriert);
    if (!ziel.objects.length) {
      throw new Error("The decorated level contains no valid GD objects; canceled to avoid clearing the editor.");
    }
    const ok = await bestaetigung(cmp.grund);
    if (!ok) {
      return { art: "ABGEBROCHEN", grund: cmp.grund };
    }
    await gdLive.ersetze(dekoriert, false);

    // 4. Prüfen
    const neu = await gdLive.holeLevel();
    const check = pruefeNachSenden(original, neu);
    return { art: "REPLACE_LEVEL_STRING", grund: cmp.grund, check };
  }
}

// Entfernt KI-Deko (Gruppe) per REMOVE_OBJECTS.
export async function entferneKIDeko({ gdLive, gruppe }) {
  await gdLive.entferneGruppe(gruppe);
  return { ok: true };
}

// Nimmt eine .gmd, eine verpackte .gdlvl oder einen rohen Levelstring und gibt den Levelstring zurueck.
export function levelTextInhalt(text) {
  return levelAusDatei(text);
}
// Hilfsfunktion: Datei als UTF-8 lesen
async function readFileUtf8(path) {
  const fs = await import("node:fs/promises");
  return fs.readFile(path, "utf8");
}