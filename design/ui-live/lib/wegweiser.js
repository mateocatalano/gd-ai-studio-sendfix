// app/lib/wegweiser.js – welche Bauanleitungen die KI zu einer Nachricht vollständig mitbekommt.
//
// Lukas 25.11.: „Hast du da sozusagen Quick Points … wenn er diesen Stil will, kann ich dieses Referenzlevel nehmen,
// zack, zack“. Die Anleitungen (knowledge/playbooks, aus Creator-School-Auswertungen, zerlegten Profi-Leveln und
// eigenen Experimenten) lagen im Wissen, die KI sah aber nur 8 Suchtreffer je Nachricht und automatisch einzig die
// End-Screen-Anleitung. Jetzt:
//   1. Der Wegweiser („Find it by task“ aus knowledge/playbooks/README.md) ist bei JEDER Nachricht dabei.
//   2. Passend zur Nachricht (und zum Auftrag) hängen bis zu zwei Anleitungen vollständig an.

/** Stichwörter (deutsch + englisch) → Anleitung. Reihenfolge = Vorrang bei Gleichstand. */
export const ROUTEN = [
  { datei: "brain/2026-11-25 Hölle-Deko - Regeln und Bauweise aus Ach 3 (v1 bis v15).md", titel: "Hölle/Lava (Ach 3)",
    woerter: /\b(h[öo]ll\w*|hell\w*|lava\w*|blut\w*|blood\w*|inferno\w*|apokalyp\w*|magma\w*|feuer\w*|fire\w*)/gi },
  { datei: "knowledge/playbooks/level-styles.md", titel: "Level-Stile und Material-Rezepte",
    woerter: /\b(stil\w*|style\w*|look\w*|kristall\w*|crystal\w*|h[öo]hle\w*|cave\w*|minimal\w*|outline\w*|fels\w*|rock\w*|scherbe\w*|shard\w*|lebendig\w*|alive|material\w*)/gi },
  { datei: "knowledge/playbooks/technical-block-design.md", titel: "Technisches Blockdesign",
    woerter: /\b(technisch\w*|technical|schwarz.?wei\w*|black.?and.?white|acheron|kocmoc|dunkler|darker|schatten\w*|shadow\w*)/gi },
  { datei: "knowledge/playbooks/block-kit.md", titel: "Blockdesign-Baukasten",
    woerter: /\b(block.?design\w*|bl[öo]cke?\w*|blocks?|plattform\w*|platforms?|kit)\b/gi },
  { datei: "knowledge/playbooks/hazard-design.md", titel: "Sägen, Spikes, Orbs",
    woerter: /\b(s[äa]ge\w*|saws?|spikes?|stachel\w*|dorn\w*|thorns?|orbs?|hazards?)\b/gi },
  { datei: "knowledge/playbooks/background-depth.md", titel: "Hintergrund und Tiefe",
    woerter: /\b(hintergr\w*|background\w*|parallax\w*|tiefe|depth|weltraum\w*|space|nebel\w*|nebula\w*|galax\w*|planet\w*|sterne?|stars?)\b/gi },
  { datei: "knowledge/playbooks/effects-and-music-sync.md", titel: "Effekte und Musik (Flashes, Pulse, Kamera, Partikel)",
    woerter: /\b(flash\w*|blitz\w*|puls\w*|takt\w*|beats?|musik\w*|music|songs?|shader\w*|kamera\w*|camera\w*|partikel\w*|particles?|regen|rain|schnee|snow|glut|embers?|beweg\w*|move\w*|rotat\w*|[üu]berg[äa]ng\w*|transitions?|shakes?|flacker\w*)\b/gi },
  { datei: "knowledge/playbooks/realistic-nature.md", titel: "Realistische Natur",
    woerter: /\b(natur\w*|nature|wald|w[äa]lder|forest\w*|b[äa]ume?|trees?|moos|moss|gras\w*|grass|realist\w*|gemalt\w*|painted|dschungel\w*|jungle)\b/gi },
  { datei: "knowledge/playbooks/air-deco.md", titel: "Luft-Deko (freier Raum)",
    woerter: /\b(luft\w*|freie[nm]? raum|free space|air.?deco\w*|f[üu]ller?)\b/gi },
  { datei: "knowledge/playbooks/endscreen.md", titel: "End Screen",
    woerter: /\b(end.?screen\w*|outro\w*|abspann\w*|credits?|schriftzug\w*)\b/gi },
];

/** Bis zu `max` passende Anleitungen, nach Trefferzahl; nur vorhandene Dateien. */
export function waehleRouten(text, vorhanden = () => true, max = 2) {
  const t = String(text || "");
  const bewertet = ROUTEN.map((r, i) => ({ ...r, treffer: (t.match(r.woerter) || []).length, rang: i }))
    .filter((r) => r.treffer > 0 && vorhanden(r.datei))
    .sort((a, b) => b.treffer - a.treffer || a.rang - b.rang);
  return bewertet.slice(0, max).map(({ datei, titel }) => ({ datei, titel }));
}

/** Aus knowledge/playbooks/README.md: „How this knowledge is meant to be used“ + „Find it by task“. */
export function wegweiserText(readme) {
  const text = String(readme || "");
  const abschnitt = (kopf) => {
    const i = text.indexOf(kopf);
    if (i < 0) return "";
    const rest = text.slice(i);
    const ende = rest.slice(kopf.length).search(/\n## /);
    return (ende < 0 ? rest : rest.slice(0, kopf.length + ende)).trim();
  };
  const teile = [abschnitt("## How this knowledge is meant to be used"), abschnitt("## Find it by task")].filter(Boolean);
  if (!teile.length) return "";
  // Ergänzungen des Studios (noch nicht im GeometryDashAI-Index)
  const zusatz = [
    "| hell, lava, blood, inferno | the Ach 3 hell note (brain: Hölle-Deko – Regeln und Bauweise) | lake in front of everything below its surface; style change on the real drop; standard objects only reshaped |",
    "| free shapes (walls, thorns, vines) or zones (lava, water, basins) | ask first: the user draws points in the editor, or you show your proposal as a rendered image | the user's line wins; report conflicts with gameplay |",
  ];
  return teile.join("\n\n") + "\n" + zusatz.join("\n");
}
