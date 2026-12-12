// app/lib/qualitaet.js – Qualitätsschleife B31 (ESM, ohne Electron testbar).
//
// Lukas, 2026-11-22: Die KI darf schlechte Arbeit gar nicht erst abgeben. Arbeitsbilder bleiben privat; erst wenn ein
// unabhängiger Prüfer und die harten Motor-Prüfungen sagen „einigermaßen gut“, sieht der Nutzer etwas – und die KI
// arbeitet trotzdem weiter, bis es „sehr gut“ ist (oder die Runden aufgebraucht sind). Dazu eine Zielkarte je Auftrag
// (feste, prüfbare Ziele, an die sie sich hält) und Referenzbilder aus echten Leveln zum Vergleich.
//
// Dieses Modul baut nur Texte, liest Antworten und entscheidet. Die Modellaufrufe und der Motor kommen von außen.

import fs from "node:fs";
import path from "node:path";
import { bildTyp, MAX_BILD_BYTES } from "./bilder.js";

// Geeicht am 23.11. mit Sonnet als Prüfer (Handwerk gegen Lukas' And-Ever-Screenshots): And Ever selbst 8,
// natur_gemalt v3 5, Claudes misslungener erster Natur-Lauf 3. Haiku drückte alles auf 4–7 und ist zu ungenau.
export const SCHWELLEN = { zeigen: 6, fertig: 7.5 };
export const MAX_RUNDEN = 3;

// Referenzbilder des Nutzers (Spiel-Screenshots von Leveln, die er schön findet). Bis zu `anzahl`, gleichmäßig verteilt.
export function waehleReferenzen(ordner, anzahl = 2) {
  let namen = [];
  try { namen = fs.readdirSync(ordner).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).sort(); } catch { return []; }
  if (!namen.length) return [];
  const schritt = namen.length / Math.min(anzahl, namen.length);
  return Array.from({ length: Math.min(anzahl, namen.length) }, (_, i) => path.join(ordner, namen[Math.floor(i * schritt)]));
}

// Bilder von beliebigen Pfaden (Prüfbilder des Motors, Referenzen) im Format der Modellaufrufe.
export function ladePfade(pfade) {
  return pfade.filter((p) => fs.existsSync(p)).map((p) => {
    const bytes = fs.readFileSync(p);
    if (bytes.length > MAX_BILD_BYTES) throw new Error(`Bild zu groß: ${path.basename(p)}`);
    return { name: path.basename(p), mime: bildTyp(bytes), data: bytes.toString("base64") };
  });
}

export const PRUEFER_SYSTEM = "Du bist ein strenger, unabhängiger Juror für Geometry-Dash-Dekorationen. Du siehst nur Bilder und " +
  "die Ziele des Auftrags, nicht die Selbstbeschreibung des Erbauers. Du lobst nichts, was die Bilder nicht zeigen. " +
  "Antworte ausschließlich mit einem JSON-Objekt, ohne Text davor oder danach.";

export function zielkartePrompt(auftrag) {
  return "Auftrag des Nutzers an die Deko-KI:\n\"\"\"\n" + String(auftrag || "").slice(0, 3000) + "\n\"\"\"\n\n" +
    "Leite daraus 6 bis 8 prüfbare Ziele ab, an denen man auf Vorschaubildern erkennt, ob der Auftrag erfüllt ist " +
    "(z. B. „keine weißen Original-Blöcke mehr sichtbar“, „Stacheln im Stil gestaltet“, „Hintergrund mit mehreren " +
    "Tiefenebenen“, „Gameplay klar lesbar“). Nennt der Auftrag ein Referenzlevel, beschreiben die Ziele dessen Stil " +
    "(„sieht aus wie die Referenz“), nicht möglichst viel Deko. Immer dabei: Gameplay lesbar; kein sichtbares Raster; " +
    "der bearbeitete Teil ist durchgehend gestaltet (die KI dekoriert Teil für Teil – ein noch undekorierter Rest des " +
    "Levels ist kein Mangel). Keine Ziele zu den Farben von Orbs, Pads und Portalen (Spielinformation, bleiben). Keine Ziele zu 3D (Seitenflächen, Fasen, Tiefenkanten) – das Studio baut 3D noch nicht. " +
    "Antwort: {\"ziele\": [\"…\", …]}";
}

export function bewertungsPrompt({ zielkarte, nKandidat, nReferenz, hart, auftrag, referenzLevel = false, bereich }) {
  // Plan Design-Fix D (28.11.): Mit Referenzlevel wird gegen dessen Renders und den Auftrag bewertet, nicht nach Fülle.
  // Läufe 26.11.: 6/10 für Quadrate-Spam und 7–8/10 für Tech, obwohl Acu 2 (flach, simpel) als Vorbild anhing.
  if (referenzLevel && nReferenz) return bewertungsPromptReferenz({ zielkarte, nKandidat, nReferenz, hart, auftrag, bereich });
  const ziele = (zielkarte || []).map((z, i) => `${i + 1}. ${z}`).join("\n");
  const harte = (hart?.checks || []).map((c) => `- ${c.bestanden ? "bestanden" : "NICHT bestanden"}: ${c.text}`).join("\n");
  // Eichung 23.11.: Mit einer gemischten Gesamtnote bekam das Referenzlevel selbst nur 5/10 (Stil passte nicht zum
  // Auftrag) und ein misslungener Versuch 3/10. Darum Handwerk und Auftrag getrennt, Handwerk mit festen Ankern.
  return `Die ersten ${nKandidat} Bilder zeigen die zu bewertende Deko an verschiedenen Stellen des Levels.` +
    (nReferenz ? ` Die letzten ${nReferenz} Bilder sind Referenzen aus einem sehr schön dekorierten echten Level.` : "") +
    `\n\nSchritt 1 – HANDWERK (nur die ersten Bilder, unabhängig vom gewünschten Stil), ${nReferenz ? "im Vergleich zu den Vergleichsbildern" : "gemessen an sehr gut dekorierten Leveln"}:\n` +
    `10 = ${nReferenz ? "gleichwertig zu den Vergleichsbildern" : "auf dem Niveau der besten Level"}: dichte, präzise Details, echte Tiefe, gestaltetes Licht, nichts wirkt unfertig\n` +
    "7 = sauber und vollständig gestaltet, aber deutlich einfacher als die besten Level\n" +
    "5 = durchgehend gestaltet, aber flach, grob oder mit großen leeren Flächen\n" +
    "3 = nur teilweise gestaltet, viele unveränderte Original-Blöcke oder leere Flächen\n" +
    "1 = Platzhalter: unveränderte Blöcke mit ein paar Krümeln Deko\n" +
    `\nSchritt 2 – AUFTRAG: Bewerte jedes Ziel 0–10, nur auf die ersten Bilder bezogen${nReferenz ? " (die Vergleichsbilder müssen die Ziele nicht erfüllen)" : ""}:\n${ziele}\n` +
    `\nMessungen des Motors:\n${harte || "- keine"}\n\n` +
    "Orbs, Pads, Portale und Sägen sind Gameplay: ihre Farben sind Spielinformation und nie ein Mangel; 3D ist kein " +
    "Ziel (das Studio baut es noch nicht).\n" +
    "Nenne die drei größten sichtbaren Mängel der ersten Bilder konkret (welches Bild, wo, was) und je eine Verbesserung. Antwort:\n" +
    "{\"handwerk\": 0, \"ziele\": [{\"ziel\": \"…\", \"punkte\": 0}], \"maengel\": [\"…\"], \"verbesserungen\": [\"…\"]}";
}

function bewertungsPromptReferenz({ zielkarte, nKandidat, nReferenz, hart, auftrag, bereich }) {
  const ziele = (zielkarte || []).map((z, i) => `${i + 1}. ${z}`).join("\n");
  const harte = (hart?.checks || []).map((c) => `- ${c.bestanden ? "bestanden" : "NICHT bestanden"}: ${c.text}`).join("\n");
  return `Die ersten ${nKandidat} Bilder zeigen die zu bewertende Deko` +
    (bereich ? ` im bearbeiteten Teil des Levels (${bereich[0]}–${bereich[1]} s; der Rest ist noch nicht dran)` : "") +
    `. Die letzten ${nReferenz} Bilder sind Referenzen: Renders des Referenzlevels, das der Nutzer als Vorbild angehängt hat.` +
    (auftrag ? `\n\nAuftrag des Nutzers:\n"""\n${String(auftrag).slice(0, 1500)}\n"""` : "") +
    "\n\nSchritt 1 – HANDWERK UND STIL: Wie nah kommen die ersten Bilder dem Vorbild in Bauweise, Formensprache, " +
    "Farbaufbau, Stacheln und Hintergrund – so, wie der Auftrag es will (eigene Farben sind erlaubt, wenn der Nutzer sie " +
    "erlaubt)? Ein simpler Stil darf flache Flächen haben; mehr Deko als im Vorbild ist kein Plus, fremde Elemente " +
    "(Panels, Umrisse, Tech-Teile, Muster, die das Vorbild nicht hat) sind ein Minus – außer der Auftrag verlangt sie. " +
    "Orbs, Pads, Portale, Sägen und Stacheln sind Gameplay und bleiben, wie sie sind: an ihnen nur die Lesbarkeit und " +
    "die Farbe der Stacheln bewerten, nie ihre Form oder ihr Dasein. Die Farben von Orbs, Pads und Portalen sind " +
    "Spielinformation und nie ein Stilbruch. 3D (Seitenflächen, Fasen, Tiefenkanten) ist kein " +
    "Ziel und sein Fehlen kein Mangel – das Studio baut 3D noch nicht.\n" +
    "10 = gleiche Bauweise und Qualität wie das Vorbild, sauber umgesetzt\n" +
    "7 = klar dieselbe Bauweise, aber gröber oder mit kleinen Abweichungen\n" +
    "5 = teilweise ähnlich, deutliche Abweichungen in Bauweise oder Farbaufbau\n" +
    "3 = anderer Stil als das Vorbild (z. B. Tech statt flach) oder unordentlich verteilte Einzelteile\n" +
    "1 = Platzhalter: unveränderte Blöcke mit ein paar Krümeln Deko\n" +
    `\nSchritt 2 – AUFTRAG: Bewerte jedes Ziel 0–10, nur auf die ersten Bilder bezogen (die Vergleichsbilder müssen die Ziele nicht erfüllen):\n${ziele}\n` +
    `\nMessungen des Motors:\n${harte || "- keine"}\n\n` +
    "Nenne die drei größten sichtbaren Abweichungen der ersten Bilder vom Vorbild und Auftrag konkret (welches Bild, wo, " +
    "was) und je eine Verbesserung. Antwort:\n" +
    "{\"handwerk\": 0, \"ziele\": [{\"ziel\": \"…\", \"punkte\": 0}], \"maengel\": [\"…\"], \"verbesserungen\": [\"…\"]}";
}

// Erstes JSON-Objekt aus einer Modellantwort lesen (Code-Zäune und Text drumherum werden toleriert).
export function parseJsonAntwort(text) {
  const t = String(text || "");
  const start = t.indexOf("{");
  if (start < 0) return null;
  let tiefe = 0, inText = false, maske = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inText) { if (maske) maske = false; else if (c === "\\") maske = true; else if (c === '"') inText = false; continue; }
    if (c === '"') inText = true;
    else if (c === "{") tiefe++;
    else if (c === "}" && --tiefe === 0) {
      try { return JSON.parse(t.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

export function zahl(v, lo = 0, hi = 10) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}

// Stufe: "zurueck" (nicht zeigen, weiterarbeiten), "gut" (zeigen dürfen, aber weiter verbessern), "sehr_gut" (fertig).
// Fällt eine harte Prüfung durch, ist es nie mehr als "zurueck". Ein Ziel unter 4 hält ebenfalls auf.
export function entscheide({ hart, bewertung }, schwellen = SCHWELLEN) {
  const gesamt = zahl(bewertung?.handwerk ?? bewertung?.gesamt);
  const ziele = (bewertung?.ziele || []).map((z) => zahl(z?.punkte));
  const schwach = ziele.filter((p) => p < 4).length;
  const hartOk = !!hart?.bestanden;
  if (!hartOk) return { stufe: "zurueck", gesamt, grund: "harte Prüfung nicht bestanden" };
  if (!bewertung) return { stufe: "zurueck", gesamt: 0, grund: "keine Bewertung" };
  if (gesamt >= schwellen.fertig && !schwach) return { stufe: "sehr_gut", gesamt, grund: "sehr gut" };
  if (gesamt >= schwellen.zeigen && !schwach) return { stufe: "gut", gesamt, grund: "einigermaßen gut" };
  return { stufe: "zurueck", gesamt, grund: schwach ? `${schwach} Ziel(e) unter 4 Punkten` : "Gesamtqualität zu niedrig" };
}

// Welche Fassung bleibt am Ende? Zuerst die harten Fakten des Motors, erst bei Gleichstand die Note des Modells.
// Nemotron-Läufe 6 und 7 (29.11.): nach der Note allein (5 gegen 5, die ältere bleibt) warf die App die reparierte
// Fassung weg und lieferte die mit sichtbaren Standardblöcken aus – mal gut, mal schlecht, je nach Würfelnote.
export function istBesser(neu, alt) {
  const durchgefallen = (f) => Array.isArray(f?.hart?.checks) ? f.hart.checks.filter((c) => !c.bestanden).length : 99;
  const original = (f) => Number(f?.hart?.checks?.find((c) => c.name === "originale_sichtbar")?.wert ?? 1);
  if (Math.abs(original(neu) - original(alt)) > 0.05) return original(neu) < original(alt);
  // Abschlussläufe 30.11.: vollständige Fassung gegen eine ohne Hintergrund getauscht. Reihenfolge: nichts Unspielbares,
  // dann möglichst viele Pflichtteile (Muster, Himmel, Motive, Vordergrund), dann wenige Mängel – zuletzt die Note.
  const fakt = (f, name, ersatz) => Number(f?.hart?.fakten?.[name] ?? ersatz);
  if (fakt(neu, "kritisch", 0) !== fakt(alt, "kritisch", 0)) return fakt(neu, "kritisch", 0) < fakt(alt, "kritisch", 0);
  if (fakt(neu, "vollstaendig", 0) !== fakt(alt, "vollstaendig", 0)) return fakt(neu, "vollstaendig", 0) > fakt(alt, "vollstaendig", 0);
  const fehlt = (f) => f?.hart?.fakten?.fehlt?.length ?? 0;
  if (fehlt(neu) !== fehlt(alt)) return fehlt(neu) < fehlt(alt);
  if (durchgefallen(neu) !== durchgefallen(alt)) return durchgefallen(neu) < durchgefallen(alt);
  return (neu?.entscheidung?.gesamt ?? 0) > (alt?.entscheidung?.gesamt ?? 0);
}

// Versteckte Rückmeldung an die bauende KI: was fehlt, an die Zielkarte gebunden. Kein Lob, keine Abgabe erlaubt.
export function feedbackFuerErbauer({ hart, bewertung, zielkarte, runde, maxRunden, stufe }) {
  const nichtOk = (hart?.checks || []).filter((c) => !c.bestanden).map((c) => `- ${c.text}`);
  const ziele = (bewertung?.ziele || []).map((z) => `- ${z.ziel}: ${zahl(z.punkte)}/10`);
  const maengel = (bewertung?.maengel || []).slice(0, 3).map((m) => `- ${m}`);
  const verb = (bewertung?.verbesserungen || []).slice(0, 3).map((m) => `- ${m}`);
  return `Qualitätsprüfung, Runde ${runde} von ${maxRunden} (nur für dich, der Nutzer sieht das nicht). ` +
    (stufe === "gut" ? "Die Arbeit ist einigermaßen gut, aber noch nicht sehr gut. Verbessere sie weiter. "
      : "Die Arbeit ist NICHT gut genug, um sie zu zeigen. ") +
    `Handwerk ${zahl(bewertung?.handwerk ?? bewertung?.gesamt)}/10 im Vergleich zur Referenz.\n\n` +
    (nichtOk.length ? `Harte Prüfungen nicht bestanden:\n${nichtOk.join("\n")}\n\n` : "") +
    `Zielkarte (feste Ziele dieses Auftrags):\n${(zielkarte || []).map((z) => "- " + z).join("\n")}\n\n` +
    (ziele.length ? `Punkte je Ziel:\n${ziele.join("\n")}\n\n` : "") +
    (maengel.length ? `Größte Mängel:\n${maengel.join("\n")}\n\n` : "") +
    (verb.length ? `Verbesserungen:\n${verb.join("\n")}\n\n` : "") +
    "Behebe genau diese Punkte jetzt mit Werkzeugen (bauen/technik) und rendere danach. Beschreibe am Ende nur, was du " +
    "geändert hast – bewerte deine Arbeit nicht selbst, das macht die Prüfung.";
}

// Ehrlicher Bericht für den Nutzer am Ende der Schleife.
export function berichtFuerNutzer({ entscheidung, bewertung, runden, en = false }) {
  const g = zahl(bewertung?.handwerk ?? bewertung?.gesamt);
  const maengel = (bewertung?.maengel || []).slice(0, 3);
  if (en) {
    const kopf = entscheidung.stufe === "sehr_gut" ? `Quality check passed: ${g}/10 compared to the reference level.`
      : entscheidung.stufe === "gut" ? `Quality check: ${g}/10 – good, but not yet very good.`
        : `Not good enough yet (${g}/10). I am not handing this in as finished.`;
    return `${kopf} (${runden} check round${runden === 1 ? "" : "s"})` +
      (maengel.length && entscheidung.stufe !== "sehr_gut" ? `\nStill missing:\n${maengel.map((m) => "- " + m).join("\n")}` : "");
  }
  const kopf = entscheidung.stufe === "sehr_gut" ? `Qualitätsprüfung bestanden: ${g}/10 im Vergleich zum Referenzlevel.`
    : entscheidung.stufe === "gut" ? `Qualitätsprüfung: ${g}/10 – gut, aber noch nicht sehr gut.`
      : `Noch nicht gut genug (${g}/10). Ich gebe das nicht als fertig ab.`;
  return `${kopf} (${runden} Prüfrunde${runden === 1 ? "" : "n"})` +
    (maengel.length && entscheidung.stufe !== "sehr_gut" ? `\nDas fehlt noch:\n${maengel.map((m) => "- " + m).join("\n")}` : "");
}
