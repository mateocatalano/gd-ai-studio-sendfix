// app/lib/aktionen.js – erkennt <aktion>…</aktion>-Blöcke im KI-Text.
// Reines Node-Modul (ESM), ohne Electron testbar.

// Erlaubte Werkzeuge und deren Felder. Alles andere wird nie ausgeführt.
const ERLAUBTE_WERKZEUGE = {
  rendern: ["zeit", "datei", "ausschnitt"],
  rendern_hintergrund: ["zeit", "datei"],
  auswerten: ["datei"],
  dekorieren: ["stil", "seed"],
  pruefen: ["datei"],
  wissen: ["frage", "modus", "datei", "id", "seite", "zeichen", "ab", "anzahl", "bereich", "name"],
  bauen: ["plan", "basis", "pruefzeiten"],
  untersuchen: ["datei", "von", "bis", "ebene", "gruppe", "limit"],
  ansehen: ["datei", "zeit", "anzahl"],
  referenz: ["datei"],
  referenz_studieren: ["datei", "zeiten"],
  technik: ["modus", "name", "version", "beschreibung", "code", "parameter", "werte", "basis", "pruefzeiten", "ab", "anzahl", "ersetzen"],
  merken: ["text", "gilt", "modus", "id"],
  stil_speichern: ["name", "beschreibung", "technik", "version"],
};

// Kleine Tippfehler im JSON eines Aktion-Blocks beheben, statt die KI einen ganzen Schritt wiederholen zu lassen
// (echter Lauf 16.11.2026: in jeder Runde „eine geschweifte Klammer zu viel"). Nur Klammern und Kommas:
// überzählige schließende Klammern am Ende fallen weg, fehlende werden ergänzt, ein Komma vor } oder ] verschwindet.
// Inhalte werden nie erraten; Werkzeug und Felder prüft danach dieselbe Liste wie immer.
function repariereJson(inhalt) {
  const start = inhalt.indexOf("{");
  if (start < 0) return null;
  const offen = [];
  let inText = false, maske = false, ende = -1, textStart = -1;
  for (let i = start; i < inhalt.length; i++) {
    const c = inhalt[i];
    if (inText) {
      if (maske) maske = false;
      else if (c === "\\") maske = true;
      else if (c === '"') inText = false;
      continue;
    }
    if (c === '"') { inText = true; textStart = i; }
    else if (c === "{" || c === "[") offen.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      if (offen[offen.length - 1] !== c) return null;          // falsch verschachtelt: nicht raten
      offen.pop();
      if (!offen.length) { ende = i; break; }
    }
  }
  // Wüsten-Lauf 28.11.: Bei langem technik-Code vergaß das Modell fünfmal das schließende "} nach dem Code – jedes
  // Mal ging der ganze Schritt verloren. Nur genau dieser Fall wird repariert: offen ist allein der Wert von "code".
  if (inText) {
    if (maske || !/"code"\s*:\s*$/.test(inhalt.slice(start, textStart))) return null;
    try { return JSON.parse(inhalt.slice(start).trimEnd() + '"' + offen.reverse().join("")); } catch { return null; }
  }
  let kandidat = ende >= 0 ? inhalt.slice(start, ende + 1) : inhalt.slice(start).trimEnd() + offen.reverse().join("");
  if (ende >= 0 && /[^\s}\]]/.test(inhalt.slice(ende + 1))) return null;   // nach dem Objekt steht noch anderer Text
  kandidat = kandidat.replace(/,(\s*[}\]])/g, "$1");
  try { return JSON.parse(kandidat); } catch { return null; }
}

function parseAktionen(text) {
  const aktionen = [];
  const teile = [];
  let letzterEnde = 0;
  // Some providers omit the closing tag. A complete JSON object is still validated normally;
  // incomplete JSON becomes a repairable tool error instead of a fake completed answer.
  const regex = /<aktion>([\s\S]*?)(?:<\/aktion>|(?=<aktion>)|$)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    // Text vor diesem Block bleibt sichtbar.
    teile.push(text.slice(letzterEnde, match.index));
    letzterEnde = match.index + match[0].length;

    let inhalt = match[1].trim();
    // Wüsten-Lauf 6 (29.11.): Python-Code in einem JSON-String zerbrach zehnmal an Anführungszeichen und \n.
    // Deshalb darf der Code roh in einem <code>…</code>-Block stehen – in der Aktion oder direkt danach.
    let rohCode = null;
    const ci = inhalt.indexOf("<code>");
    if (ci !== -1) {
      const ce = inhalt.lastIndexOf("</code>");
      if (ce < ci) { aktionen.push({ werkzeug: null, fehler: "Unvollständiger <code>-Block: mit </code> schließen." }); continue; }
      rohCode = inhalt.slice(ci + 6, ce);
      inhalt = inhalt.slice(0, ci).trim();
    } else {
      const danach = text.slice(letzterEnde).match(/^\s*<code>([\s\S]*?)(<\/code>|$)/);
      if (danach) {
        if (!danach[2]) { aktionen.push({ werkzeug: null, fehler: "Unvollständiger <code>-Block: mit </code> schließen." }); letzterEnde = text.length; regex.lastIndex = text.length; continue; }
        rohCode = danach[1];
        letzterEnde += danach[0].length;
        regex.lastIndex = letzterEnde;
      }
    }
    let parsed;
    try {
      parsed = JSON.parse(inhalt);
    } catch (e) {
      // Nur ein fertig geschriebener Block wird repariert; ein abgeschnittener (ohne Schluss-Tag) bleibt ein Fehler.
      parsed = match[0].endsWith("</aktion>") ? repariereJson(inhalt) : null;
      if (parsed === null) {
        aktionen.push({ werkzeug: null, fehler: "Kaputtes JSON im Aktion-Block" });
        continue;
      }
    }
    const werkzeug = parsed && typeof parsed === "object" ? parsed.werkzeug : undefined;
    if (!werkzeug || !ERLAUBTE_WERKZEUGE[werkzeug]) {
      aktionen.push({ werkzeug, fehler: werkzeug ? "Unbekanntes Werkzeug" : "Kein Werkzeug angegeben" });
    } else {
      const args = { werkzeug };
      for (const feld of ERLAUBTE_WERKZEUGE[werkzeug]) {
        if (parsed[feld] !== undefined) args[feld] = parsed[feld];
      }
      if (rohCode !== null && ERLAUBTE_WERKZEUGE[werkzeug].includes("code")) args.code = rohCode.replace(/^\r?\n/, "").replace(/\s+$/, "") + "\n";
      aktionen.push(args);
    }
  }
  const rest=text.slice(letzterEnde);
  const offen=rest.match(/<akt(?:i(?:o(?:n)?)?)?$/);
  if(offen){teile.push(rest.slice(0,offen.index));aktionen.push({werkzeug:null,fehler:"Unvollständiger Aktion-Block. Vollständiges <aktion>{JSON}</aktion> senden."});}
  else teile.push(rest);
  // Nur Leerzeichen-Reste der entfernten Blöcke zusammenfassen; Zeilenumbrüche (Absätze, Listen) bleiben.
  let sichtbar = teile.join("").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  // Bereinigung: unverbundene </aktion>- oder <aktion>-Reste und Zeilen, die nur aus }, ], { bestehen, entfernen
  sichtbar = sichtbar
    .replace(/<\/?aktion>\s*[}\]]?/g, "")
    .replace(/<code>[\s\S]*?(<\/code>|$)/g, "")
    // Modell-eigene Werkzeug-Marker (Nemotron schreibt leere <tool_call>-Zeilen, echter Lauf 28.11.) nie zeigen
    .replace(/<\/?tool_call>/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .split("\n")
    .filter(line => !/^\s*[\}\]{}]\s*$/.test(line))
    // Wiederholte Sätze nur einmal (echter Lauf 28.11.: Nemotron schrieb denselben Satz 158-mal hintereinander)
    .filter((line, i, alle) => line.trim().length < 20 || alle.findIndex((l) => l.trim() === line.trim()) === i)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { sichtbar, aktionen };
}

// Für das Streaming: schneidet alles ab einem offenen <aktion ab (auch halb
// geschrieben, z. B. "<akt"), damit der Nutzer nie eine Aktion aufblitzen sieht.
function streamSichtbar(teilText) {
  teilText = teilText.replace(/<\/?tool_call>\s*/g, "").replace(/<(t(o(o(l(_(c(a(l(l)?)?)?)?)?)?)?)?)?$/, "");
  // Roher Programmcode (<code>…</code> zu einer technik-Aktion) blitzt nie im Chat auf.
  teilText = teilText.replace(/<code>[\s\S]*?<\/code>\s*/g, "");
  const offenerCode = teilText.indexOf("<code");
  if (offenerCode !== -1) teilText = teilText.slice(0, offenerCode);
  teilText = teilText.replace(/<(c(o(d(e)?)?)?)$/, "");
  const idxVol = teilText.indexOf("<aktion");
  const idxAb = teilText.indexOf("<akt");
  let cutIdx = -1;
  if (idxVol !== -1 && idxAb !== -1) cutIdx = Math.min(idxVol, idxAb);
  else if (idxVol !== -1) cutIdx = idxVol;
  else if (idxAb !== -1) cutIdx = idxAb;
  if (cutIdx === -1) {
    // Endet der Text mit einem Anfang von "<aktion" ("<", "<a", "<ak"), kurz zurückhalten statt aufblitzen lassen.
    const m = /<(a(k)?)?$/.exec(teilText);
    return m ? teilText.slice(0, m.index) : teilText;
  }

  const rest = teilText.slice(cutIdx);
  const blockMatch = rest.match(/^<aktion>([\s\S]*?)<\/aktion>/);
  if (blockMatch) {
    const vor = teilText.slice(0, cutIdx).trimEnd();
    const nach = teilText.slice(cutIdx + blockMatch[0].length).trimStart();
    const restText = streamSichtbar(nach);
    return restText ? vor + " " + restText : vor;
  }
  return teilText.slice(0, cutIdx);
}

export { parseAktionen, streamSichtbar, ERLAUBTE_WERKZEUGE };
