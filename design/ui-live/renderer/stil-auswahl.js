// app/renderer/stil-auswahl.js – Reine Funktionen für die Stil-Auswahl (ESM).
"use strict";

export const STIL_ANZEIGE = {
  sw_komplett: {
    titel: "Black & White Tech",
    beschreibung: "Technical black-and-white look: dark blocks with thin outlines, panels, glow and subtle flashes.",
    bild: "stile/sw_komplett.png"
  },
  modern_simpel: {
    titel: "Modern Flat",
    beschreibung: "Clean flat shapes in bold colors with color shifts and soft slopes.",
    bild: "stile/modern_simpel.png"
  },
  natur_gemalt: {
    titel: "Painted Nature",
    beschreibung: "Hand-painted nature: rock masses, grass and a forest background.",
    bild: "stile/natur_gemalt.png"
  },
  hoelle_apokalypse: {
    titel: "Hell / Apocalypse",
    beschreibung: "Lava, cracked rock and glowing embers.",
    bild: "stile/hoelle_apokalypse.png"
  },
  technisches_blockdesign: {
    titel: "Tech Panels",
    beschreibung: "Technical panels, lines and glow on the blocks.",
    bild: "stile/technisches_blockdesign.png"
  }
};

function titelAusName(name) {
  const t = String(name).replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function ersterSatz(text) {
  const s = String(text).split(". ")[0];
  return s.length > 140 ? s.slice(0, 140) : s;
}

// Lukas 29.11.: „Der komische blaue Style und Natur sind noch nicht poliert – rauslassen.“ Erst wieder anbieten,
// wenn sie überarbeitet sind (die KI kann sie weiterhin nutzen, nur der Knopf zeigt sie nicht).
export const NICHT_ANBIETEN = new Set(["natur_gemalt", "technisches_blockdesign"]);

export function stilGruppen({ liste = {}, arten = {}, eigene = [] } = {}) {
  const vorlagen = [];
  for (const [name, beschreibung] of Object.entries(liste || {})) {
    if ((arten || {})[name] === "vorlage" && !NICHT_ANBIETEN.has(name)) {
      const anzeige = STIL_ANZEIGE[name];
      const kurz = ersterSatz(beschreibung);
      const eintrag = { name, beschreibung: kurz };
      if (anzeige) {
        eintrag.titel = anzeige.titel;
        eintrag.beschreibung = anzeige.beschreibung;
        eintrag.bild = anzeige.bild;
      } else {
        eintrag.titel = titelAusName(name);
        eintrag.bild = null;
      }
      vorlagen.push(eintrag);
    }
  }
  vorlagen.sort((a, b) => a.name.localeCompare(b.name));

  const eigeneListe = [];
  for (const s of eigene || []) {
    const anzeige = STIL_ANZEIGE[s?.name];
    const kurz = ersterSatz(s?.beschreibung || "");
    const eintrag = { name: s?.name || "", beschreibung: kurz };
    if (anzeige) {
      eintrag.titel = anzeige.titel;
      eintrag.beschreibung = anzeige.beschreibung;
      eintrag.bild = anzeige.bild;
    } else {
      eintrag.titel = s?.name || "";
      eintrag.bild = s?.bild || null;
    }
    eigeneListe.push(eintrag);
  }

  return { vorlagen, eigene: eigeneListe };
}

export function stilAuftrag(stil, sprache) {
  const hatTitel = stil.titel && stil.titel !== stil.name;
  if (sprache && sprache.startsWith("de")) {
    if (hatTitel) {
      return `Nimm den Stil \u201e${stil.titel}\u201c (${stil.name}) f\u00fcr den n\u00e4chsten Teil.`;
    }
    return `Nimm den Stil "${stil.name}" f\u00fcr den n\u00e4chsten Teil.`;
  }
  if (hatTitel) {
    return `Use the style "${stil.titel}" (${stil.name}) for the next part.`;
  }
  return `Use the style "${stil.name}" for the next part.`;
}

export function neuerStilAuftrag(sprache) {
  if (sprache && sprache.startsWith("de")) {
    return "Erstelle einen neuen Stil: ";
  }
  return "Create a new style: ";
}