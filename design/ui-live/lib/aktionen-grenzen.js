// app/lib/aktionen-grenzen.js – Obergrenzen je Modellantwort (ESM, rein).
//
// Lukas' Wüstenlauf am 30.11.: Nemotron blieb hängen und schrieb in EINER Antwort dieselben drei Abfragen (wissen, wissen,
// untersuchen) rund 54-mal. Die App führte alle aus und schickte 2,6 Millionen Zeichen zurück – 1,1 Millionen Tokens, mehr
// als das Modell fassen kann. Das Brain selbst ist klein; es war die Wiederholung.

export const MAX_AKTIONEN = 12;
export const MAX_ZEICHEN = 200000;

const AENDERND = new Set(["bauen", "technik", "dekorieren"]);

/** Gleiche Aktionen nur einmal, höchstens MAX_AKTIONEN. Nach einer ändernden Aktion darf dieselbe Abfrage (z. B. rendern)
 *  noch einmal kommen – dann zeigt sie einen neuen Stand. */
export function begrenzeAktionen(liste, max = MAX_AKTIONEN) {
  const aenderungen = new Set();
  let abfragen = new Set(), doppelt = 0, zuviel = 0;
  const aktionen = [];
  for (const a of liste) {
    const aendernd = AENDERND.has(a?.werkzeug);
    const gesehen = aendernd ? aenderungen : abfragen;
    const schluessel = JSON.stringify(a);
    if (gesehen.has(schluessel)) { doppelt++; continue; }
    if (aktionen.length >= max) { zuviel++; continue; }
    gesehen.add(schluessel);
    if (aendernd) abfragen = new Set();
    aktionen.push(a);
  }
  return { aktionen, doppelt, zuviel };
}

/** Hinweis an das Modell, wenn etwas weggelassen wurde (sonst null). */
export function grenzHinweis({ doppelt, zuviel }, max = MAX_AKTIONEN) {
  if (!doppelt && !zuviel) return null;
  return [doppelt ? `${doppelt} wortgleiche Wiederholungen ausgelassen – jede Abfrage nur einmal stellen.` : "",
    zuviel ? `${zuviel} weitere Aktionen ausgelassen (höchstens ${max} je Antwort) – bei Bedarf im nächsten Schritt.` : ""]
    .filter(Boolean).join(" ");
}

/** Ergebnisse als JSON, insgesamt höchstens etwa `max` Zeichen: die größten werden gekürzt, kleine bleiben vollständig. */
export function ergebnisText(ergebnisse, max = MAX_ZEICHEN) {
  const texte = ergebnisse.map((e) => JSON.stringify(e));
  const summe = texte.reduce((s, t) => s + t.length + 1, 2);
  if (summe <= max) return JSON.stringify(ergebnisse);
  // Grenze je Ergebnis so wählen, dass kleine Ergebnisse ihren ungenutzten Anteil den großen überlassen.
  let rest = max, offen = texte.length, grenze = 0;
  for (const laenge of texte.map((t) => t.length).sort((a, b) => a - b)) {
    grenze = Math.floor(rest / offen);
    if (laenge > grenze) break;
    rest -= laenge;
    offen--;
  }
  return JSON.stringify(ergebnisse.map((e, i) => texte[i].length <= grenze ? e : {
    werkzeug: e?.werkzeug, gekuerzt: true, auszug: texte[i].slice(0, Math.max(0, Math.floor((grenze - 200) * 0.8))),
    hinweis: "Ergebnis zu lang und gekürzt – gezielter abfragen (Bereich, Seite, Suchwort).",
  }));
}
