// app/lib/wissen.js – Wissens-Index für die Deko-KI (ESM, reines Node-Modul, ohne Pakete).
// Liest alles unter wissen/quelle/ und baut einen durchsuchbaren Index.
// `wissen/quelle/` wird NICHT von Hand geändert (wird mit tools/wissen_holen.py neu geholt).

import fs from "node:fs";
import path from "node:path";
import { indexCorpus } from "./wissen-dateien.js";

// Übersetzung DE → EN für die Suche (die Wissensbasis ist größtenteils Englisch). Schlüssel sind bereits
// normalisiert (klein, ohne Umlaute, Stammform); ein Wort darf auf mehrere englische Begriffe zeigen.
const DE_TO_EN_ROH = {
  "säge sägen kreissäge zahnrad zahnräder": "saw gear blade",
  "stachel stacheln spike spikes": "spike hazard",
  "dorn dornen": "thorn spike",
  "gefahr gefahren hindernis hindernisse": "hazard",
  "hintergrund hintergründe hintergrunds": "background",
  "vordergrund": "foreground",
  "farbe farben farbig bunt": "color colour",
  "kontrast kontraste": "contrast",
  "licht leuchten leuchtet glühen glow": "light glow",
  "schatten": "shadow",
  "tiefe flach räumlich": "depth parallax layer",
  "ebene ebenen schicht schichten layer": "layer layering",
  "block blöcke blockdesign": "block design",
  "boden": "ground floor",
  "decke": "ceiling",
  "plattform plattformen": "platform",
  "puls pulse pulsieren pulsierung": "pulse",
  "übergang übergänge": "transition",
  "drop drops": "drop",
  "takt beat beats rhythmus": "beat rhythm music sync",
  "musik song lied": "music song sync",
  "bewegung bewegen bewegt animation": "motion move animation",
  "wand wände mauer": "wall",
  "ranke ranken": "vine",
  "luft luftdeko": "air decoration",
  "partikel": "particle",
  "effekt effekte": "effect",
  "lesbar lesbarkeit sichtbar sichtbarkeit erkennen": "readability readable visibility",
  "lag laggt laggen ruckelt ruckeln objekte objektlimit leistung performance": "optimization performance lag object count",
  "dichte voll überladen leer": "density clutter empty",
  "verlauf verläufe": "gradient",
  "sparsam": "sparingly",
  "glühend neon": "neon glow emissive",
  "dunkel": "dark",
  "hell": "bright light",
  "stil stile": "style",
  "kante kanten rand ränder umriss": "edge outline rim",
  "objekt objekte id ids": "object objects",
  "linie linien": "line",
  "kreis kreise rund leuchtkreis leuchtkreise": "orb circle round glow",
  "text schrift endscreen abspann outro": "text outro end screen",
  "detail details": "detail",
  "komposition aufbau anordnung": "composition structure",
  "portal portale": "portal",
  "orb orbs": "orb",
  "pad pads": "pad",
  "trigger": "trigger",
  "kamera": "camera",
  "schiff": "ship",
  "welle": "wave",
  "würfel": "cube",
  "kugel ball": "ball",
  "vorzeichnung vorzeichnen skizze": "guide sketch",
  "endscreen abspann outro schriftzug": "end screen outro credits lettering title bevel extrusion shine",
  "glanz spiegelung reflexion": "shine glint reflection highlight",
  "regen regentropfen": "rain raindrop weather storm",
  "wolke wolken nebel nebeltiefe": "cloud fog atmosphere depth parallax",
  "blitz blitze gewitter": "lightning bolt storm flash",
  "blitzen flash flashes shake shakes": "flash exposure shake",
};

// Füllwörter (Deutsch und Englisch), die für die Suche nichts bedeuten.
const STOP = new Set(("der die das den dem des ein eine einen einem einer und oder aber wie was wer wo wann warum "
  + "ich du er sie es wir ihr mir mich dir dich uns mein meine dein deine sein ist sind war bin bist hat haben habe "
  + "mach mache machen macht soll sollte kann kannst könnte bitte mal noch schon auch nur sehr viel viele zu zum "
  + "zur im in an am auf aus bei mit nach von vor für über unter um durch ohne nicht kein keine dass ob wenn dann "
  + "so da hier dort jetzt the a an and or of to in on at for with by is are be it this that as from into").split(" "));

// Wörter klein, Umlaute vereinheitlicht, einfache Stammform (für Deutsch und Englisch).
function normalisiere(wort) {
  let w = wort.toLowerCase()
    .replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
  if (w.length > 5) w = w.replace(/(ungen|ung|en|er|es|em|e|s)$/, "");
  else if (w.length > 3) w = w.replace(/s$/, "");                      // edges -> edge (nicht edg)
  return w;
}

function stammform(wort) {
  return normalisiere(wort);
}

const DE_TO_EN = {};
for (const [de, en] of Object.entries(DE_TO_EN_ROH)) {
  const ziele = en.split(" ").map(normalisiere).filter(Boolean);
  for (const w of de.split(" ")) DE_TO_EN[normalisiere(w)] = ziele;
}

// Text -> Liste normalisierter Wörter ohne Füllwörter.
function woerter(text) {
  return String(text || "").split(/[^0-9A-Za-zÄÖÜäöüß]+/).filter((w) => w && !STOP.has(w.toLowerCase()))
    .map(normalisiere).filter((w) => w.length > 1 && !STOP.has(w));
}

// Alles unter einem Ordner rekursiv lesen (Datei für Datei, nie ganz).
function liesBaum(ordner) {
  const ergebnis = [];
  function geh(o) {
    for (const e of fs.readdirSync(o, { withFileTypes: true })) {
      const p = path.join(o, e.name);
      if (e.isDirectory()) geh(p);
      else if (e.isFile()) ergebnis.push(p);
    }
  }
  geh(ordner);
  return ergebnis;
}

// Eine Regel zu einem lesbaren Eintrag machen.
export function regelZuEintrag(r) {
  const teile = [r.statement || ""];
  if (r.rationale) teile.push("Begründung: " + r.rationale);
  if (r.conditions) teile.push("Bedingung: " + r.conditions);
  if (r.counter_indications) teile.push("Gegenanzeige: " + r.counter_indications);
  if (r.risks) teile.push("Risiko: " + (Array.isArray(r.risks) ? r.risks.join("; ") : r.risks));
  if (r.parameters) teile.push("Parameter: " + (Array.isArray(r.parameters) ? r.parameters.join("; ") : r.parameters));
  if (r.typical_use) teile.push("Typischer Einsatz: " + r.typical_use);
  return {
    id: r.id,
    art: "regel",
    titel: r.title || r.id,
    domaene: r.domain || "",
    status: r.status || "",
    text: teile.filter(Boolean).join(" "),
    original: r,
  };
}

// Eine OP-Vorliebe zu einem Eintrag machen.
export function vorliebeZuEintrag(p) {
  return {
    id: p.id,
    art: "vorliebe",
    titel: p.topic || p.id,
    domaene: "",
    status: "human-approved",
    text: p.preference || "",
    original: p,
  };
}

// Eine Markdown-Datei in Abschnitte zerlegen (an Überschriften ##).
export function mdZuAbschnitten(pfad, inhalt) {
  const zeilen = inhalt.split(/\r?\n/);
  const abs = [];
  let curTitel = path.basename(pfad, ".md");
  let curText = [];
  for (const z of zeilen) {
    if (z.startsWith("## ")) {
      if (curText.length) abs.push({ titel: curTitel, text: curText.join("\n").trim() });
      curTitel = z.slice(3).trim();
      curText = [];
    } else {
      curText.push(z);
    }
  }
  if (curText.length) abs.push({ titel: curTitel, text: curText.join("\n").trim() });
  return abs.map((a, i) => ({
    id: path.basename(pfad, ".md") + "#" + i,
    art: pfad.includes("/playbooks/") ? "rezept" : pfad.includes("/experiments/") ? "erfahrung" : "thema",
    titel: a.titel,
    text: a.text,
  }));
}

// Lädt den gesamten Wissens-Index aus wissen/quelle/.
export function ladeWissen(ordner) {
  return indexCorpus(ordner,{regelZuEintrag,vorliebeZuEintrag,mdZuAbschnitten});
}

const STATISTIK = new WeakMap();
function statistik(index) {
  let st = STATISTIK.get(index);
  if (st) return st;
  const docs = index.map((e) => {
    const titel = woerter(e.titel);
    const alle = [...titel, ...titel, ...woerter(e.text)];            // Titel zählt doppelt
    const tf = new Map();
    for (const w of alle) tf.set(w, (tf.get(w) || 0) + 1);
    return { tf, len: alle.length };
  });
  const df = new Map();
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) || 0) + 1);
  const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
  st = { docs, df, avg, n: docs.length };
  STATISTIK.set(index, st);
  return st;
}

// BM25-Suche ohne Pakete. Deutsche Wörter werden zusätzlich ins Englische übersetzt; Füllwörter zählen nicht.
export function suche(index, frage, { max = 8 } = {}) {
  if (!index || !index.length) return [];
  const begriffe = new Set();
  for (const w of woerter(frage)) {
    begriffe.add(w);
    for (const en of DE_TO_EN[w] || []) begriffe.add(en);
  }
  if (!begriffe.size) return [];
  const { docs, df, avg, n } = statistik(index);
  const k1 = 1.2, bb = 0.75;
  const treffer = [];
  index.forEach((e, i) => {
    const d = docs[i];
    let score = 0;
    for (const w of begriffe) {
      const f = d.tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (n - df.get(w) + 0.5) / (df.get(w) + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - bb + bb * d.len / avg));
    }
    if (e.status === "hypothesis") score *= 0.8;
    score *= ({vorliebe:5,regel:1.4,rezept:1.3,erfahrung:.8,"technik-code":.35,"sprite-daten":.1})[e.art] || 1;
    if (score > 0) treffer.push({ ...e, score });
  });
  treffer.sort((a, b) => b.score - a.score || (a.id || "").localeCompare(b.id || ""));
  return treffer.slice(0, max);
}

// Der immer mitgeschickte Kern: alle OP-Vorlieben + alle human-approved-Regeln,
// kompakt (Titel + statement), höchstens maxZeichen.
export function kern(index, maxZeichen = 3000) {
  const kernEinträge = index.filter((e) => e.art === "vorliebe" || e.status === "human-approved");
  const zeilen = kernEinträge.map((e) => "- " + e.id + " (" + e.titel + "): " + (e.text || "").split(". ")[0]);
  let aus = zeilen.join("\n");
  if (aus.length > maxZeichen) aus = aus.slice(0, maxZeichen - 3) + "...";
  return aus;
}

// Treffer als kompakten Text mit Quellen-IDs in eckigen Klammern.
export function alsKontext(treffer, maxZeichen = 6000) {
  const zeilen = treffer.map((t) => {
    const unsicher = t.unsicher ? " (unsicher)" : "";
    const text = (t.text || "").replace(/\s+/g, " ").trim();
    return "[" + t.id + "] " + (t.datei ? "Quelle: "+t.datei+". " : "") + text + unsicher;
  });
  let aus = zeilen.join("\n");
  if (aus.length > maxZeichen) aus = aus.slice(0, maxZeichen - 3) + "...";
  return aus;
}
