// app/lib/variante.js – welche Ausgabe des Studios läuft gerade?
//
//   oeffentlich  Kundenversion (Patreon). Eigener, frischer Datenordner „GD AI Studio“, holt Updates vom Lizenz-Server.
//   host         Lukas' private Ausgabe „GD AI Studio Host“: behält den alten Datenordner (seine Chats, Einstellungen,
//                Werkstatt), hat den Betreiber-Bereich, aktualisiert sich NICHT selbst (er baut sie aus dem Repo).
//   test         nur für den Update-Durchlauf vor einer Veröffentlichung: eigener Name, eigener Datenordner, eigener
//                Update-Server (lokal). Wird nie verteilt.
//
// Die Variante steht im gepackten package.json (electron-builder `extraMetadata`, siehe build/varianten.cjs). Das asar ist
// per Fuse integritätsgeschützt, ein Kunde kann sie also nicht umstellen. Ein Paket OHNE Markierung gilt als öffentlich –
// eine fehlende Angabe macht nie eine Host-Ausgabe. Ungepackt (Entwicklung aus dem Repo) ist es immer Host.

export const DATENORDNER = Object.freeze({
  host: "Geometry AI Studio",          // alter Name: hier liegen seit Wochen Lukas' Chats – nie umbenennen
  oeffentlich: "GD AI Studio",
  test: "GD AI Studio Test",
});

export const TITEL = Object.freeze({
  host: "GD AI Studio Host",
  oeffentlich: "GD AI Studio",
  test: "GD AI Studio Test",
});

/**
 * @param {{ paketJson?: object|null, isPackaged: boolean }} o
 * @returns {{ variante: "host"|"oeffentlich"|"test", datenOrdner: string, titel: string, entwicklung: boolean,
 *             updateServer: string|null, selbstAktualisieren: boolean }}
 */
export function leseVariante({ paketJson = null, isPackaged }) {
  const markierung = paketJson && typeof paketJson.variante === "string" ? paketJson.variante : null;
  let variante;
  if (!isPackaged) variante = "host";
  else if (markierung === "host" || markierung === "test") variante = markierung;
  else variante = "oeffentlich";

  // nur die Test-Ausgabe darf einen eigenen Update-Server mitbringen (lokaler Prüfserver); öffentlich gilt der Lizenz-Server
  const updateServer = variante === "test" && typeof paketJson?.updateServer === "string"
    && /^http:\/\/127\.0\.0\.1:\d{2,5}(\/[\w/-]*)?$/.test(paketJson.updateServer)
    ? paketJson.updateServer.replace(/\/+$/, "")
    : null;

  return {
    variante,
    datenOrdner: DATENORDNER[variante],
    titel: TITEL[variante],
    entwicklung: !isPackaged,
    updateServer,
    // Host wird aus dem Repo gebaut und vom Betreiber-Bereich installiert; die Entwicklung aktualisiert sich nie
    selbstAktualisieren: isPackaged && variante !== "host",
  };
}
