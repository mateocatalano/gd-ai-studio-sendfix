// Kleine dauerhafte Arbeitszusammenfassung; keine Bildbytes im gespeicherten Chattext.
export const istFortsetzung = text => /^\s*(weiter\b|mach weiter\b|arbeite am gespeicherten|continue\b|resume\b)/i.test(String(text || ""));

export function arbeitsKontext(s) {
  if (!s) return "";
  const w = s.workingLevel;
  const a = s.arbeit;
  const zeilen = [
    w?.name ? `Aktuelle Arbeitsdatei: ${w.name}. Auf diesem Stand weiterarbeiten; das Original bleibt Vergleichsbasis.` : "",
    "Bauschritte aktualisieren dieselbe Arbeitsdatei im Ausgabeordner. Vorherige Stände werden im Verlauf gesichert; keine zusätzlichen Exportversionen pro Abschnitt anfordern.",
    w?.info ? `Aktueller Stand: ${w.info.objects} Objekte, ${w.info.seconds} Sekunden.` : "",
    w?.analyse?.gestaltung ? `Tatsächliche Gestaltung der Arbeitsdatei (maßgeblich gegenüber Originalfarben): ${JSON.stringify(w.analyse.gestaltung)}` : "",
    "Aktuelle Werkzeuganleitung hat Vorrang vor älteren Aussagen im Chat über angeblich fehlende Fähigkeiten. Freies Bauen und eigene Techniken sind verfügbar; alte Nur-Neon-Dark-Beschränkungen gelten nicht.",
    s.letzteVorschau ? `Letzte Vorschau: ${s.letzteVorschau.bild}, Datei ${s.letzteVorschau.datei}, ${s.letzteVorschau.zeit}s.` : "",
    a?.auftrag ? `Laufender Auftrag: ${a.auftrag.slice(-3000)}` : "",
    a?.ergebnis ? `Letztes Werkzeug-Ergebnis: ${JSON.stringify(a.ergebnis).slice(0,2500)}` : "",
    a?.text && a.status !== "fertig" ? `Gespeicherte Rückmeldung vor der Unterbrechung: ${a.text.slice(-2500)}` : "",
    a?.offeneAktionen?.length ? `Noch NICHT ausgeführte Aktionen: ${JSON.stringify(a.offeneAktionen).slice(0,3000)}` : "",
    a?.status && a.status !== "fertig" ? `Arbeitsstatus ${a.status}: vorhandene Ergebnisse erhalten und beim Fortsetzen prüfen.` : "",
  ];
  return zeilen.filter(Boolean).join("\n");
}

export function kontextBilder(s, anhaenge = []) {
  const referenzen = (s?.messages || []).filter((m) => m.role === "user").flatMap((m) => m.attachments || []).slice(-2);
  const vorschau = s?.letzteVorschau?.bild ? [s.letzteVorschau.bild] : [];
  const zwischenstand = s?.arbeit?.status !== "fertig" ? s?.arbeit?.bilder || [] : [];
  return [...new Set([...referenzen, ...zwischenstand, ...vorschau, ...anhaenge])].slice(-6);
}

// Der Anbieter lehnt die Eingabe ab (Inhaltsfilter, zu langer Verlauf): Dann hilft nur eine frische Modell-Sitzung.
// Echter Lauf 16.11.2026 (NVIDIA): ab der fünften Nachricht „input rejected by content safety screening" – jede
// weitere Nachricht derselben Sitzung scheiterte, obwohl jeder Teil einzeln durchging.
export const anbieterLehntAb = (fehler) => /content safety|safety screening|input rejected|context length|maximum context|context window|too many tokens|request too large|prompt is too long|too large to compact|context limit|context exceeds/i
  .test(String(fehler?.message || fehler || ""));

// NVIDIA lehnt eine Modell-Sitzung ab, sobald ihr Verlauf 14 oder mehr Bilder enthält – mit der irreführenden Meldung
// „input rejected by content safety screening“. Gemessen an allen NVIDIA-Sitzungen vom 29.11.: 32 von 32 Ablehnungen
// ab 14 Bildern, keine einzige bis 13; die Textlänge spielte keine Rolle (angenommen bis 459.000 Zeichen), und dieselbe
// abgelehnte Anfrage ging in einer frischen Sitzung durch. Das Studio schickt je Testrunde 4 Bilder – nach 3–4 Runden
// war Schluss, nach drei Neustarts brach die Arbeit ab. Darum vor dem Überschreiten frisch beginnen.
export const BILDER_JE_SITZUNG = { nvidia: 12 };
export function brauchtFrischeSitzung(providerID, bilderBisher, neueBilder) {
  const grenze = BILDER_JE_SITZUNG[providerID];
  if (!grenze || !neueBilder) return false;
  return (Number(bilderBisher) || 0) + neueBilder > grenze;
}

// Kurzer Verlauf für eine frische Modell-Sitzung: die letzten Wortwechsel, gekürzt; der Arbeitsstand selbst steht
// ohnehin in der Einweisung (arbeitsKontext).
export function kurzVerlauf(s, text, { anzahl = 8, zeichen = 1200 } = {}) {
  const verlauf = (s?.messages || []).filter((m) => (m.role === "user" || m.role === "ai") && m.text).slice(-anzahl)
    .map((m) => (m.role === "user" ? "User: " : "Assistant: ") + (m.text.length > zeichen ? m.text.slice(0, zeichen) + " …" : m.text));
  if (!verlauf.length) return text;
  return "Previous conversation in this session (shortened; the model session was restarted):\n" + verlauf.join("\n") +
    "\n\nCurrent message:\n" + text;
}

// Plan Design-Fix A (Lukas 28.11.): Der erste Teil reicht bis zum ersten Abschnittswechsel im Layout (Spielmodus- oder
// Tempowechsel), höchstens etwa 15 % des Levels. Ein Wechsel in den ersten Sekunden (Ach 3: Ball bei 2,5 s) ist zu
// kurz zum Beurteilen; dann zählt der nächste Wechsel. Kein Wechsel bis 15 %: dann 15 %.
export function ersterTeil(analyse, { anteil = 0.15, mindestens = 4 } = {}) {
  const laenge = Number(analyse?.seconds) || 0;
  if (!laenge) return null;
  const grenze = laenge * anteil;
  const ab = analyse.abschnitte || [];
  for (let i = 1; i < ab.length; i++) {
    const t = Number(ab[i].von);
    if (t < Math.min(mindestens, grenze)) continue;
    if (t > grenze) break;
    return { bis: Math.round(t * 100) / 100, grund: `${ab[i - 1].modus} ${ab[i - 1].speed} → ${ab[i].modus} ${ab[i].speed}` };
  }
  return { bis: Math.round(grenze * 10) / 10, grund: "kein Abschnittswechsel in den ersten 15 %" };
}

export function gespeicherteStile(liste) {
  if (!liste || !liste.length) return "";
  const zeilen = liste.map(s => `- ${s.name}: ${s.beschreibung} (anwenden: technik modus anwenden, name "${s.technik}", version ${s.version}, werte von/bis)`);
  return "## Gespeicherte Stile dieses Nutzers (eigene Vorlagen)\n" + zeilen.join("\n");
}

// Bausteine nach Art (Lukas 28.11.): Werkzeuge = Techniken für jeden Stil; Vorlagen = fertige, erprobte Stile;
// Teile der Schwarz-Weiß-Vorlage nur zusammen mit ihr. Je Baustein nur der erste Satz (Parameter: wissen modus baustein).
export function bausteinUebersicht(liste = {}, arten = {}) {
  const eintraege = Object.entries(liste || {});
  if (!eintraege.length) return "## Bausteine\n\nNoch keine Bausteine in der Bibliothek – baue frei mit objekte, texte, farben und trigger.";
  const zeile = ([k, v]) => `- ${k}: ${String(v).split(/(?<=[.:])\s/)[0].slice(0, 140)}`;
  const gruppe = (art) => eintraege.filter(([k]) => (arten?.[k] || "werkzeug") === art).map(zeile);
  return [
    "## Bausteine (alle Parameter: wissen, modus baustein, name)",
    "### Werkzeuge – allgemein, ohne festen Look (eigene Formen baust du mit technik und dem Baukasten form.*)\n" +
      gruppe("werkzeug").join("\n"),
    "### Vorlagen – fertige, erprobte Stile (nur wenn sie zu Auftrag und Referenz passen; dann abwandeln, sonst keine " +
      "Teile daraus in einen neuen Stil übernehmen)\n" + gruppe("vorlage").join("\n"),
    // Lukas 28.11.: Die KI nahm für die Wüste die Acu-Facetten, weil sie unter „Werkzeuge“ standen.
    "### Fertige Elemente aus Vorlagen – nur, wenn genau dieses Element oder dieser Stil gewünscht ist; nie als Ersatz " +
      "für eigenes Bauen bei einem neuen Stil (dann Notiz „Neuen Stil entwerfen“)\n" + gruppe("vorlage_teil").join("\n"),
  ].filter((t) => !t.endsWith("\n")).join("\n\n");
}
