// app/lib/modell-kosten.js – Reine Funktion zur Bestimmung der Kostenart eines Modells.
"use strict";

/**
 * Bestimmt die Kostenart eines Modells.
 * @param {string} providerID – Anbieter-ID (z. B. "google", "nvidia", "openrouter")
 * @param {string} modelID – Modell-ID (z. B. "gemini-2.5-flash", "x/y:free")
 * @param {Object} m – Modell-Objekt aus OpenCode (kann cost enthalten)
 * @returns {"abo" | "lokal" | "frei" | "bezahlt"}
 */
export function kostenArt(providerID, modelID, m) {
  // "abo": claude-abo, openai (ChatGPT-Anmeldung), github-copilot
  if (providerID === "claude-abo" || providerID === "openai" || providerID === "github-copilot") {
    return "abo";
  }

  // "lokal": ollama
  if (providerID === "ollama") {
    return "lokal";
  }

  // "frei":
  // - modelID endet auf ":free"
  // - providerID === "nvidia"
  // - m.cost vorhanden mit input === 0 und output === 0
  // - providerID === "google" und modelID enthält "flash" oder "gemma" (kostenloses Kontingent von Google AI Studio;
  //   Stand Nov 2026 nach bestem Wissen – bei Google prüfen, die Liste ändert sich)
  if (
    modelID.endsWith(":free") ||
    providerID === "nvidia" ||
    (m && m.cost && m.cost.input === 0 && m.cost.output === 0) ||
    (providerID === "google" && (modelID.includes("flash") || modelID.includes("gemma")))
  ) {
    return "frei";
  }

  // sonst "bezahlt"
  return "bezahlt";
}