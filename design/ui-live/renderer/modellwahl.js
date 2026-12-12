// app/renderer/modellwahl.js – Reine Funktionen für die Modell-Auswahl (kein DOM)
"use strict";

/**
 * Baut die Gruppen für die Modell-Auswahl.
 * @param {Object} params
 * @param {Array} params.providers – Liste der Anbieter mit ihren Modellen
 * @param {Object|null} params.want – Gewähltes Modell {providerID, modelID} oder null
 * @param {Array} params.recentModels – Kürzlich benutzte Modelle [{providerID, modelID}]
 * @param {string} params.query – Suchtext (klein geschrieben)
 * @param {boolean} params.nurFrei – Nur freie, Abo- und lokale Modelle anzeigen
 * @returns {Array} Gruppen: [{name, providerID, models:[{modelID,name,images,providerID,kosten}], expanded:boolean}]
 */
export function buildModelGroups({ providers, want, recentModels, query = "", nurFrei = false }) {
  const q = (query || "").trim().toLowerCase();

  const hit = (p, m) => !q || (m.name + " " + m.modelID + " " + p.name).toLowerCase().includes(q);

  const same = (a, b) => a && b && a.providerID === b.providerID && a.modelID === b.modelID;

  const isFreeModel = (m) => m.kosten === "frei" || m.kosten === "abo" || m.kosten === "lokal";

  const groups = [];

  // 1) Recently used (wie bisher)
  const recent = recentModels
    .map((r) => {
      const p = providers.find((x) => x.providerID === r.providerID);
      const m = p && p.models.find((x) => x.modelID === r.modelID);
      return m && hit(p, m) && (!nurFrei || isFreeModel(m))
        ? { ...m, name: m.name + " · " + p.name, providerID: p.providerID, images: m.images }
        : null;
    })
    .filter(Boolean);
  if (recent.length) groups.push({ name: "Recently used", providerID: null, models: recent, expanded: true });

  // 2) Recommended: Vision-Modelle von verbundenen Anbietern, max 6, bestimmtes Modell zuerst
  const visionModels = [];
  for (const p of providers) {
    for (const m of p.models) {
      if (m.images === true && hit(p, m) && (!nurFrei || isFreeModel(m))) {
        visionModels.push({ ...m, name: m.name + " · " + p.name, providerID: p.providerID, images: true });
      }
    }
  }
  // Spezifisches Modell an erste Stelle
  const preferred = "nvidia/nemotron-3.5-super-vl-120b-a12b";
  visionModels.sort((a, b) => {
    const aPref = a.modelID === preferred;
    const bPref = b.modelID === preferred;
    if (aPref && !bPref) return -1;
    if (!aPref && bPref) return 1;
    return 0;
  });
  const recommended = visionModels.slice(0, 6);
  if (recommended.length) groups.push({ name: "Recommended", providerID: null, models: recommended, expanded: true });

  // 3) Je Anbieter eine Gruppe (eingeklappt, außer der Anbieter des gewählten Modells)
  const wantProvider = want?.providerID;
  for (const p of providers) {
    const models = p.models
      .filter((m) => hit(p, m) && (!nurFrei || isFreeModel(m)))
      .map((m) => ({ ...m, name: m.name + " · " + p.name, providerID: p.providerID, images: m.images }));
    if (models.length) {
      groups.push({
        name: p.name,
        providerID: p.providerID,
        models,
        expanded: p.providerID === wantProvider,
      });
    }
  }

  // 4) Gewähltes Modell immer sichtbar, auch wenn Suche es ausblendet
  if (want && !groups.some((g) => g.models.some((m) => same({ providerID: g.providerID || m.providerID, modelID: m.modelID }, want)))) {
    const p = providers.find((x) => x.providerID === want.providerID);
    const m = p && p.models.find((x) => x.modelID === want.modelID);
    if (m) {
      groups.unshift({
        name: "Selected",
        providerID: p.providerID,
        models: [{ ...m, name: m.name + " · " + p.name, providerID: p.providerID, images: m.images }],
        expanded: true,
      });
    }
  }

  // 5) Bei Suche: alle Gruppen mit Treffern ausklappen
  if (q) {
    for (const g of groups) {
      if (g.models.some((m) => hit({ name: g.name, models: [] }, m))) g.expanded = true;
    }
  }

  return groups;
}

/**
 * Filtert Gruppen nach Suchtext (für Live-Filter im Panel).
 * @param {Array} groups – Gruppen von buildModelGroups
 * @param {string} query – Suchtext
 * @returns {Array} gefilterte Gruppen (Kopien, expanded=true bei Treffern)
 */
export function filterGroups(groups, query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return groups.map((g) => ({ ...g, models: [...g.models] }));
  return groups
    .map((g) => {
      const models = g.models.filter((m) => (m.name + " " + m.modelID).toLowerCase().includes(q));
      return models.length ? { ...g, models, expanded: true } : null;
    })
    .filter(Boolean);
}

export function modelSeesImages(model) {
  return model?.images === true;
}

export function isLocalModel(model) {
  return model?.providerID === "ollama";
}

/**
 * Toggles the expanded state of a single group in the state Map.
 * @param {Map<string, boolean>} stateMap - Map storing group expanded states by group name
 * @param {string} groupName - Name of the group to toggle
 * @returns {boolean} The new expanded state of the group
 */
export function gruppeUmschalten(stateMap, groupName) {
  const current = stateMap.get(groupName) ?? false;
  const next = !current;
  stateMap.set(groupName, next);
  return next;
}