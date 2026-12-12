// app/lib/ablauf.js – führt Aktionen der KI aus und schickt die Ergebnisse versteckt zurück (ESM, ohne Electron testbar).
//
// sende(text, onTeil) schickt eine Nachricht an die KI und liefert deren vollständige Antwort; onTeil(teilText)
// bekommt beim Streaming den bisherigen Rohtext. Der Nutzer sieht über onSichtbar nur gefilterten Text: alle
// fertigen sichtbaren Teile plus der laufende Teil ohne Aktionen (streamSichtbar).
//
// Schritte: Jede Antwort der KI ist ein Schritt. Enthält sie Aktionen, werden sie ausgeführt und die Ergebnisse
// als EINE versteckte Nachricht zurückgeschickt. Im vorletzten Schritt bittet die App ausdrücklich um eine
// abschließende Antwort ohne Aktion; Aktionen im letzten Schritt werden nicht mehr ausgeführt.
// Nur Werkzeuge, die parseAktionen erlaubt UND die hier übergeben sind, laufen; alles andere wird gemeldet.

import { begrenzeAktionen, ergebnisText, grenzHinweis } from "./aktionen-grenzen.js";
import { parseAktionen, streamSichtbar } from "./aktionen.js";
import { englishFeedback, sprachSatz } from "./user-language.js";

export const ERGEBNIS_PREFIX = "Ergebnis der Aktion (nur für dich, der Nutzer sieht das nicht): ";

// Echter Lauf 28.11.: Nemotron schrieb sein Nachdenken als normalen Text („Wait, I can only make one action …“, „Let me
// re-read …“) – nicht im Denk-Kanal, den OpenCode sonst abtrennt. In einer deutschen Unterhaltung fallen Absätze weg,
// die klar englisches Selbstgespräch sind. Englische Unterhaltungen bleiben unberührt.
const EN = /\b(the|and|i|i'm|let|me|so|should|need|wait|actually|okay|ok|this|that|is|it|to|of|my|we|now|can|only|per|response|action|instructions|first|then)\b/gi;
const DE = /\b(der|die|das|und|ich|nicht|ist|ein|eine|zu|mit|den|dem|im|für|auf|du|dir|dein|wie|was|teil|bau|baue)\b/gi;
const DENK_ANFANG = /^\s*(wait|let me|ok(ay)?[, ]|actually|hmm|so i |i need|i should|i'll|i will|i can|first,? i|now i|looking at|the user)/i;
export function ohneSelbstgespraech(text, sprache) {
  if (!text || sprache !== "de") return text || "";               // nur, wenn sicher deutsch gesprochen wird
  return String(text).split(/\n{2,}/).filter((absatz) => {
    const ohneZitat = absatz.replace(/[„"“][^"“”]*[”"“]/g, " ");
    const en = (ohneZitat.match(EN) || []).length, de = (ohneZitat.match(DE) || []).length;
    const englisch = en >= 4 && en > de * 2;
    return !(englisch && (DENK_ANFANG.test(absatz) || en >= 8));
  }).join("\n\n").trim();
}

export async function fuehreAus({ sende, werkzeuge, nachricht, maxSchritte = 40, onSichtbar,
  bilder = [], signal, onCheckpoint, autoPruefen = false, kannBilder = true, ungeprueftStart = null, language = "de",
  antwortSprache = null, sicherheitsnetz = true }) {
  // Jede versteckte Rückmeldung ist in der Sprache des Nutzers geschrieben und nennt sie – sonst kippt das Modell nach
  // Werkzeug-Ergebnissen (echte Läufe 17.11.2026: eine deutsche Anweisung schlug einen angehängten englischen Satz).
  const sprache = antwortSprache ? "\n\n" + sprachSatz(antwortSprache) : "";
  const en = antwortSprache === "en";
  const T = {
    leer: en ? "Your last reply was empty. The task is not done yet: write the next action now (for a whole level, build " +
      "first with the matching baustein) or tell the user what you need."
      : "Deine letzte Antwort war leer. Der Auftrag ist noch nicht erledigt: Schreib jetzt die nächste Aktion " +
        "(für ein ganzes Level zuerst bauen mit dem passenden Baustein) oder sag dem Nutzer, was du brauchst.",
    prefix: en ? "Result of the action (only for you, the user does not see this): " : ERGEBNIS_PREFIX,
    letzter: en ? "Save the intermediate state in your reply. Do not claim completion while work is still open."
      : "Speichere den Zwischenstand in deiner Antwort. Behaupte keine Fertigstellung, wenn noch Arbeit offen ist.",
    weiter: en ? "Now tell the user in plain English what happened, or write the next action."
      : "Sag dem Nutzer jetzt in Alltagssprache, was passiert ist, oder schreib die nächste Aktion.",
    getestet: en ? "You only tested your program – nothing is in the level yet. Go through your element list on the test " +
      "images now: blocks with their pattern visible (not hidden behind the originals)? Slopes? Spikes? Saws? Background " +
      "with motifs across the whole part and its own background color? Atmosphere? Fix what is missing or hidden in the " +
      "program (technik entwickeln, same name) and test again. The preview never shows sw_partikel particles – they are " +
      "there anyway; do not rework for them. When the required parts are visible: technik anwenden with the same werte " +
      "(was an earlier version better? add \"version\": n); polish comes after the user's feedback. Only then answer " +
      "the user, describing only what the images show. If the user explicitly asked for a test only, answer now."
      : "Du hast dein Programm nur getestet – im Level ist noch nichts. Geh jetzt an den Versuchsbildern deine " +
        "Elementliste durch: Blöcke mit Muster sichtbar (nicht von den Originalen verdeckt)? Schrägen? Stacheln? Sägen? " +
        "Hintergrund mit Motiven über den ganzen Teil und eigener Hintergrundfarbe? Atmosphäre? Was fehlt oder verdeckt " +
        "ist, im Programm verbessern (technik entwickeln, gleicher Name) und erneut testen. Partikel aus sw_partikel " +
        "zeigt die Vorschau nie – sie sind trotzdem da; nicht deswegen nachbessern. Sind die Pflichtteile sichtbar: " +
        "technik anwenden mit denselben werte (war eine frühere Version besser? \"version\": n dazu); Feinschliff kommt " +
        "nach der Rückmeldung des Nutzers. Erst danach dem Nutzer antworten und nur beschreiben, was die Bilder " +
        "zeigen. Wollte der Nutzer ausdrücklich nur einen Versuch, antworte ihm jetzt.",
    // Nemotron-Lauf 29.11.: angewendet mit „Muster fehlt“, dann dem Nutzer flache Blöcke als fertig gemeldet.
    angewendetFehlt: en ? "You applied it, but the check of the applied version still reports missing parts (below). " +
      "Fix them now: improve the program (technik entwickeln, same name), test, and apply again with the same werte – " +
      "the app replaces the earlier application. Only then answer the user."
      : "Du hast angewendet, aber die Prüfung der angewendeten Fassung meldet noch Fehlendes (unten). Behebe das jetzt: " +
        "Programm verbessern (technik entwickeln, gleicher Name), testen und mit denselben werte erneut anwenden – die " +
        "App ersetzt die frühere Anwendung. Erst danach dem Nutzer antworten.",
  };
  const fertig = [];
  const neueDateien = [];
  const versuche = [];
  const merkeDatei = name => {if (!neueDateien.includes(name)) neueDateien.push(name);};
  const zeige = (teil) => {
    if (!onSichtbar) return;
    const lauf = ohneSelbstgespraech(streamSichtbar(teil || "").trim(), antwortSprache);
    onSichtbar([...fertig, lauf].filter(Boolean).join("\n\n"));
  };

  let text = nachricht;
  let bildNamen = bilder;
  let ungeprueft = ungeprueftStart;
  const renderVersucht = new Set();
  let leereAntworten = 0;
  // Echter Lauf 28.11. (Wüste): Die KI testete ihr eigenes Programm, behauptete Pyramiden und Tempel und fragte den
  // Nutzer – angewendet war nichts, im Bild fehlten Hintergrund, Schrägen und Stacheln. Bis zu zwei Mal nachfassen.
  let nurGetestet = false, getestetNachgefasst = 0, letztesFehlt;
  let angewendetFehlt = null, angewendetNachgefasst = 0;
  const renderKey = r => `${r.datei}:${r.revision || "legacy"}`;
  let gebaut = !!ungeprueftStart;
  const translate = text => language === "en" ? englishFeedback(text) : text;
  const ohneBildpruefung = translate("Die Ausgabe wurde nicht automatisch visuell geprüft: Das gewählte Modell kann die Vorschaubilder nicht sehen.");
  const dateien = () => [...neueDateien];

  async function besteFassungAnwenden() {
    if (!sicherheitsnetz) return;
    if (signal?.aborted) return;
    if (!nurGetestet) return;
    if (!versuche.length) return;
    if (!werkzeuge.technik) return;
    if (/\b(test|teste|testen|probier\w*|ausprobier\w*|versuch\w*|try|trial)\b/i.test(nachricht)) return;

    let bestIdx = -1;
    let bestFehlt = 100;
    for (let i = 0; i < versuche.length; i++) {
      const v = versuche[i];
      const n = v.fehlt === null ? 99 : v.fehlt.length;
      if (n < bestFehlt || (n === bestFehlt && i > bestIdx)) {
        bestFehlt = n;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return;

    const v = versuche[bestIdx];
    try {
      const r = await werkzeuge.technik({ modus: "anwenden", name: v.name, version: v.version, werte: v.werte });
      if (r?.angewendet) {
        if (r.neueDatei) merkeDatei(r.neueDatei);
        nurGetestet = false;
        const fehltText = (v.fehlt && v.fehlt.length) ? v.fehlt.join("; ") : "";
        const satz = en
          ? `I applied the best tested version (technique "${v.name}", version ${v.version}) so you can see something in the level. ${fehltText ? `Still missing according to the check: ${fehltText}.` : "All required parts are there."}`
          : `Ich habe die beste getestete Fassung übernommen (Technik „${v.name}“, Version ${v.version}), damit du etwas im Level siehst. ${fehltText ? `Laut Prüfung fehlt noch: ${fehltText}.` : "Laut Prüfung sind alle Pflichtteile da."}`;
        fertig.push(satz);
      }
    } catch (e) {
      fertig.push(en ? `The best tested version could not be applied: ${e.message || e}` : `Die beste getestete Fassung ließ sich nicht übernehmen: ${e.message || e}`);
    }
  }
  const checkpoint = async (extra = {}) => onCheckpoint?.({ neueDateien: dateien(), bilder: [...new Set(bildNamen)].slice(-6),
    text: fertig.join("\n\n"), ungeprueft, ...extra });
  for (let schritt = 1; schritt <= maxSchritte; schritt++) {
    if (signal?.aborted) return { text: fertig.join("\n\n"), neueDateien, schritte: schritt-1, aborted: true };
    await checkpoint({ status: "arbeitet", schritt });
    const antwort = await sende(text, zeige, bildNamen);
    const { sichtbar: roh, aktionen } = parseAktionen(antwort || "");
    const sichtbar = ohneSelbstgespraech(roh, antwortSprache);
    // Eine leere Antwort ist kein Ergebnis (echter Lauf am 15.11.2026: nach einem Werkzeug kam nichts, die
    // Runde galt als fertig, ohne dass etwas gebaut war). Bis zu zwei Mal ausdrücklich zum Weiterarbeiten auffordern.
    if (!sichtbar && !aktionen.length && !signal?.aborted && leereAntworten < 2 && schritt < maxSchritte) {
      leereAntworten++;
      text = T.leer + sprache;
      continue;
    }
    if (signal?.aborted) {
      if (sichtbar) fertig.push(sichtbar);
      await checkpoint({ status: "gestoppt", schritt });
      return { text: fertig.join("\n\n"), neueDateien, schritte: schritt, aborted: true };
    }
    if (!aktionen.length && nurGetestet && getestetNachgefasst < 2 && schritt < maxSchritte) {
      getestetNachgefasst++;
      // Die Elementprüfung des letzten Tests sagt, was wirklich fehlt (Fakten aus dem Plan, nicht Bildeindruck).
      const befund = !Array.isArray(letztesFehlt) ? ""
        : letztesFehlt.length ? (en ? "\n\nThe check of your last test found missing: " : "\n\nDie Prüfung deines letzten Tests: Es fehlt ") + letztesFehlt.join("; ") + "."
          : (en ? "\n\nThe check of your last test found all required parts – apply it now (technik anwenden)."
            : "\n\nDie Prüfung deines letzten Tests: Alle Pflichtteile sind da – wende jetzt an (technik anwenden).");
      text = T.getestet + befund + sprache;
      continue;
    }
    if (!aktionen.length && !nurGetestet && angewendetFehlt?.length && angewendetNachgefasst < 1 && schritt < maxSchritte &&
      !/\b(test|teste|testen|probier\w*|ausprobier\w*|versuch\w*|try|trial)\b/i.test(nachricht)) {
      angewendetNachgefasst++;
      text = T.angewendetFehlt + (en ? "\n\nMissing: " : "\n\nEs fehlt: ") + angewendetFehlt.join("; ") + "." + sprache;
      angewendetFehlt = null;
      continue;
    }
    let autoRender=false;
    if (!aktionen.length && ungeprueft && !renderVersucht.has(renderKey(ungeprueft)) && autoPruefen && werkzeuge.rendern) {
      const times = ungeprueft.pruefzeiten?.length ? ungeprueft.pruefzeiten.slice(0, 3) : [0];
      for (const zeit of times) aktionen.push({ werkzeug: "rendern", datei: ungeprueft.datei, zeit });
      renderVersucht.add(renderKey(ungeprueft));
      autoRender=true;
    }
    // A proposed final answer before the required preview is not a completed visual review.
    // Derselbe Text aus einem früheren Schritt erscheint nicht noch einmal (Modell wiederholt sich nach Werkzeugen).
    if (sichtbar && !autoRender && !fertig.includes(sichtbar)) fertig.push(sichtbar);
    zeige("");
    if (!aktionen.length || schritt === maxSchritte) {
      if(gebaut && !kannBilder && !fertig.includes(ohneBildpruefung)){fertig.push(ohneBildpruefung);zeige("");}
      await besteFassungAnwenden();
      const fortsetzbar = aktionen.length > 0 || (autoPruefen && !!ungeprueft);
      await checkpoint({ status: fortsetzbar ? "zwischenstand" : "fertig", schritt,
        offeneAktionen: aktionen, ungeprueft });
      return { text: fertig.join("\n\n"), neueDateien, schritte: schritt,
        ...(fortsetzbar ? { fortsetzbar: true, offeneAktionen: aktionen } : {}) };
    }

    const grenze = begrenzeAktionen(aktionen);
    aktionen.splice(0, aktionen.length, ...grenze.aktionen);
    const ergebnisse = [];
    bildNamen = [];
    for (let index = 0; index < aktionen.length; index++) {
      const a = aktionen[index];
      if (signal?.aborted) break;
      await checkpoint({ status: "arbeitet", schritt, offeneAktionen: aktionen.slice(index) });
      if (a.fehler) { ergebnisse.push({ werkzeug: a.werkzeug, fehler: a.fehler }); continue; }
      const fn = Object.prototype.hasOwnProperty.call(werkzeuge || {}, a.werkzeug) ? werkzeuge[a.werkzeug] : null;
      if (!fn) { ergebnisse.push({ werkzeug: a.werkzeug, fehler: "Dieses Werkzeug gibt es hier nicht." }); continue; }
      const { werkzeug, ...args } = a;
      try {
        const r = await fn(args);
        if (r && r.neueDatei) merkeDatei(r.neueDatei);
        if (r?.bild) bildNamen.push(r.bild);
        if (Array.isArray(r?.bilder)) bildNamen.push(...r.bilder);
        if (Array.isArray(r?.bilder)) r.bilder.forEach(merkeDatei);
        if (r?.hintergrundbild) { bildNamen.push(r.hintergrundbild); merkeDatei(r.hintergrundbild); }
        bildNamen = [...new Set(bildNamen)].slice(-6);
        if ((werkzeug === "bauen" || werkzeug === "dekorieren" || (werkzeug==="technik"&&r?.angewendet)) && r?.datei && !r?.fehler) {ungeprueft = r;gebaut = true;}
        if (werkzeug === "technik" && r?.angewendet === false && r?.bilder?.length) {
          nurGetestet = true;
          letztesFehlt = r.fehlt;
          versuche.push({
            name: args.name,
            version: r.technik?.version,
            werte: args.werte,
            fehlt: Array.isArray(r.fehlt) ? r.fehlt : null
          });
        }
        if ((werkzeug === "bauen" || werkzeug === "dekorieren" || werkzeug === "technik") && r?.datei && !r?.fehler) nurGetestet = false;
        if (werkzeug === "technik" && r?.angewendet) angewendetFehlt = Array.isArray(r.fehlt) && r.fehlt.length ? r.fehlt : null;
        // Wüsten-Lauf 5 (29.11.): derselbe Hinweis stand 13-mal im Chat – einmal reicht.
        if(r?.technik_hinweis&&!fertig.includes(translate(r.technik_hinweis))){fertig.push(translate(r.technik_hinweis));zeige("");}
        if (werkzeug === "rendern" && r?.bild && !r.nur_hintergrund && (!r.datei || r.datei === ungeprueft?.datei) &&
          (!ungeprueft?.revision || r.revision === ungeprueft.revision)) ungeprueft = null;
        ergebnisse.push({ werkzeug, ergebnis: r });
        await checkpoint({ status: "arbeitet", schritt, werkzeug, ergebnis: r, offeneAktionen: aktionen.slice(index+1) });
      } catch (e) {
        ergebnisse.push({ werkzeug, fehler: e.message || String(e) });
        await checkpoint({ status: signal?.aborted ? "gestoppt" : "arbeitet", schritt, werkzeug,
          fehler: e.message || String(e), offeneAktionen: aktionen.slice(signal?.aborted ? index : index+1) });
      }
    }
    const letzter = schritt === maxSchritte - 1;
    const ausgelassen = grenzHinweis(grenze);
    if (ausgelassen) ergebnisse.push({ hinweis: ausgelassen });
    text = T.prefix + ergebnisText(ergebnisse) + "\n\n" + (letzter ? T.letzter : T.weiter) + sprache;
  }
  await besteFassungAnwenden();
  return { text: fertig.join("\n\n"), neueDateien, schritte: maxSchritte };
}
