// app/lib/anbieter-fehler.js – Freundliche Fehlermeldungen für Anbieter-Fehler (ES-Modul).

const ANBIETER_NAMEN = {
  nvidia: "NVIDIA",
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  groq: "Groq",
  together: "Together AI",
  perplexity: "Perplexity",
  deepinfra: "DeepInfra",
  fireworks: "Fireworks AI",
  openai_compatible: "OpenAI-compatible",
};

function anbieterLabel(id) {
  return ANBIETER_NAMEN[id] || id;
}

export function freundlicherAnbieterFehler(text, anbieterId) {
  if (!text) return text;
  const t = String(text);
  const name = anbieterLabel(anbieterId);
  if (/\b40[13]\b|Forbidden|Authorization failed|Unauthorized|invalid.*key|expired.*key|key.*invalid|key.*expired/i.test(t)) {
    return `Your ${name} key is not valid any more (it may have expired). Get a new key and add it under Connect AI.`;
  }
  return t;
}