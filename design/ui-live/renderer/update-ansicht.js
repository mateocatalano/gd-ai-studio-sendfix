// app/renderer/update-ansicht.js – was der Update-Hinweis und der Bereich „Updates“ in den Einstellungen zeigen
// (englisch wie die UI). Reine Funktion: Update-Zustand aus dem Hauptprozess → Texte und Knöpfe.
// Getestet in test/update-ansicht.test.js.

const STATUS = {
  leerlauf: "Updates are checked automatically.",
  pruefe: "Checking for updates…",
  aktuell: "You have the latest version.",
  fehler: "The last update attempt failed. It will try again automatically.",
  abgelehnt: "An update was found but did not pass the safety check, so it was not installed.",
};

/**
 * @param {object} z     Zustand von lib/updater.js (status, version, neu, prozent, notizen, grund)
 * @param {object} info  { version, variante }
 */
export function updateAnsicht(z = {}, info = {}) {
  const version = info.version || z.version || "";
  const kopf = version ? `Version ${version}` : "";
  if (info.variante === "host" || z.status === "aus") {
    const text = info.variante === "host"
      ? "Host edition – updated from your project, not automatically."
      : "Automatic updates are not available in this edition.";
    return { kopf, text, pruefen: false, neustart: false, banner: null };
  }
  if (z.status === "neustart") {
    return {
      kopf, text: `Installing version ${z.neu}…`, pruefen: false, neustart: true,
      banner: { titel: `Installing update ${z.neu}`, text: "The studio restarts in a few seconds. Your chats and settings stay.",
        notizen: z.notizen || "", automatisch: true },
    };
  }
  if (z.status === "bereit") {
    const text = `Version ${z.neu} is ready. It installs when you restart or close the studio.`;
    return {
      kopf, text, pruefen: false, neustart: true,
      banner: { titel: `Update ${z.neu} is ready`, text: "Restart to install it. Your chats and settings stay.", notizen: z.notizen || "" },
    };
  }
  if (z.status === "laedt") {
    const p = Number.isFinite(z.prozent) && z.prozent > 0 ? ` (${Math.min(100, z.prozent)} %)` : "";
    return { kopf, text: `Downloading version ${z.neu || "…"}${p} in the background…`, pruefen: false, neustart: false, banner: null };
  }
  let text = STATUS[z.status] || STATUS.leerlauf;
  if (z.status === "leerlauf" && z.grund === "nicht_angemeldet") text = "Sign in to receive updates.";
  if (z.status === "leerlauf" && z.grund === "nicht_erreichbar") text = "Could not reach the update server. It will try again later.";
  return { kopf, text, pruefen: z.status !== "pruefe", neustart: false, banner: null };
}
