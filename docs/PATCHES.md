# Parches exactos — copiar y pegar

Tres archivos. Todos los bloques son el **código final** ya probado, no un boceto.
Las versiones de referencia son las de `GD AI Studio\resources\app\` (2007 líneas
`main.js`, 353 líneas `lib/gd-live-senden.js`).

---

## 1. `resources/app/lib/gd-live-senden.js`

### 1.1 Import de `fs`

Al principio del archivo, antes del import de `parseLevel`:

```js
// app/lib/gd-live-senden.js – Sichere Sendelogik: Original mit dekoriertem Ergebnis vergleichen.
// Reine Funktionen + Ablauf. Kein Electron, kein WebSocket – testbar.

import fs from "node:fs";
import { parseLevel } from "./gd-live-parse.js";
import { levelAusDatei } from "./gd-level-format.js";
```

### 1.2 `gueltigeObjekte()` + `exportiereDeko()`

Insertar **después** de la función `entferneKIDeko` (que termina con `return { ok: true };\n}`):

```js
// Nur echte Objekte zählen: Kopfzeilen (kA13,...) haben kein 1/2/3 und sind keine Objekte.
export function gueltigeObjekte(levelString) {
  const { objects } = parseLevel(levelString);
  return objects.filter((o) => o["1"] && o["2"] !== undefined && o["3"] !== undefined);
}

// Ohne laufenden GD-Editor: dekoriertes Level als .gmd (und .gdlvl) in die Sitzung legen.
// Der Editor wird nie gebraucht, es wird nichts im Spiel überschrieben – reine Dateiausgabe.
export async function exportiereDeko({ files, sessionId, aktuellerStand }) {
  let dekoriert = aktuellerStand;
  let quelle = null;

  if (dekoriert === undefined || dekoriert === null) {
    const list = files.listFiles(sessionId);
    const kandidaten = list.filter((f) => f.kind === "level" && /\.(gdlvl|gmd)$/i.test(f.name));
    quelle = kandidaten.find((f) => f.folder === "ausgabe") || kandidaten[0] || null;
    if (!quelle) {
      throw new Error("Kein Level in der Sitzung – erst importieren oder dekorieren, dann senden.");
    }
    dekoriert = await readFileUtf8(files.resolveSafe(sessionId, quelle.name));
  }

  dekoriert = levelAusDatei(dekoriert);
  const objects = gueltigeObjekte(dekoriert);
  if (!objects.length) {
    throw new Error("Das Level enthält keine GD-Objekte – Export abgebrochen (nichts überschrieben).");
  }

  const rohName = (quelle?.name || "deko").replace(/\.(gdlvl|gmd)$/i, "");
  const stem = rohName.replace(/-deko-\d+$/i, "") || "deko";
  const gmdName = stem + "-gd.gmd";
  const gmd = files.gmdAusLevel(dekoriert, stem);
  const datei = files.writeText(sessionId, gmd, gmdName);
  let ziel = "eingabe";
  try { files.setFolder(sessionId, gmdName, "ausgabe"); ziel = "ausgabe"; } catch (e) { /* bleibt sonst im Eingangsordner */ }
  const pfad = files.resolveSafe(sessionId, gmdName);
  const st = fs.statSync(pfad);

  return {
    art: "EXPORT_GMD",
    datei: { ...datei, path: pfad, folder: ziel, size: st.size },
    objekte: objects.length,
    stein: dekoriert.length,
    hinweis: "Editor nicht verbunden – Level als .gmd exportiert (in GD über Level-Import laden).",
  };
}
```

### 1.3 Guard en `sendeDeko()` (misma debilidad de conteo)

Dentro de `sendeDeko`, en la rama `REPLACE_LEVEL_STRING`, reemplazar:

```js
    const ziel = parseLevel(dekoriert);
    if (!ziel.objects.length) {
```

por:

```js
    const ziel = { objects: gueltigeObjekte(dekoriert) };
    if (!ziel.objects.length) {
```

---

## 2. `resources/app/main.js`

### 2.1 Imports

Después de `import os from "node:os";`:

```js
import net from "node:net";
```

Y reemplazar el import del módulo de envío:

```js
import { sendeDeko, entferneKIDeko, exportiereDeko } from "./lib/gd-live-senden.js";
```

### 2.2 Guards de disponibilidad (respuesta inmediata, sin 60 s)

En `ipcMain.handle("geo:live:verbinden", ...)`, como **primera línea del cuerpo**:

```js
ipcMain.handle("geo:live:verbinden", async () => {
  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod." };
  if (!settings.gdLiveEnabled) return { ok: false, error: "Live-Verbindung in den Einstellungen nicht aktiviert." };
```

En `ipcMain.handle("geo:live:hole-level", ...)`, como **primera línea del cuerpo**:

```js
ipcMain.handle("geo:live:hole-level", async (_, sessionId) => {
  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod, or use the exported .gmd file." };
  if (!settings.gdLiveEnabled) return { ok: false, error: "Live-Verbindung in den Einstellungen nicht aktiviert." };
```

> Nota: `editorErreichbar` se declara más abajo (`function`, no `const`), así que el
> hoisting la deja disponible arriba sin problema.

### 2.3 `editorErreichbar()` + handler reescrito

Reemplazar el handler completo `geo:live:sende-an-editor` por este bloque
(la función va antes del handler):

```js
// Kurzer TCP-Test: läuft der WSLiveEditor-Mod überhaupt? (1,2 s, kein 60-s-Timeout)
function editorErreichbar(port = 1313, ms = 1200) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    const fertig = (ok) => { try { s.destroy(); } catch {} resolve(ok); };
    const t = setTimeout(() => fertig(false), ms);
    s.once("connect", () => { clearTimeout(t); fertig(true); });
    s.once("error", () => { clearTimeout(t); fertig(false); });
  });
}

ipcMain.handle("geo:live:sende-an-editor", async (_, sessionId) => {
  // Kein Editor erreichbar (GD geschlossen / Mod aus): Level als .gmd exportieren statt abzubrechen.
  const exportiere = async (grund) => {
    const res = await exportiereDeko({ files, sessionId });
    return { ok: true, ...res, grund };
  };
  try {
    if (!settings.gdLiveEnabled) return await exportiere("live-deaktiviert");
    if (!(await editorErreichbar())) return await exportiere("editor-nicht-erreichbar");

    try {
      const res = await sendeDeko({
        gdLive: { holeLevel, fuegeHinzu, entferneGruppe, ersetze },
        files,
        sessionId,
        bestaetigung: async (grund) => {
          // Dialog im Renderer anzeigen und auf Antwort warten
          return new Promise((resolve) => {
            win.webContents.send("geo:live:bestaetigung-fordern", { sessionId, grund });
            const handler = (_e, { sessionId: sid, ok }) => {
              if (sid === sessionId) {
                ipcMain.removeListener("geo:live:bestaetigung-antwort", handler);
                resolve(ok);
              }
            };
            ipcMain.on("geo:live:bestaetigung-antwort", handler);
          });
        },
      });
      return { ok: true, ...res };
    } catch (e) {
      // Verbindung mitten im Senden weggebrochen → trotzdem Datei ausgeben, nichts verlieren.
      if (/verbind|connection|closed|ECONNREFUSED|ECONNRESET|No answer|WSLiveEditor|editor/i.test(String(e.message))) {
        return await exportiere("verbindung-verloren: " + e.message);
      }
      throw e;
    }
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
```

---

## 3. `resources/app/renderer/app.js`

Dentro de `runLiveSend`, justo después de `if (res.ok) {`:

```js
    const res = await geo.live.sendeAnEditor(activeSession.id);
    if (res.ok) {
      if (res.art === "EXPORT_GMD") {
        systemLine(`Editor not connected (${res.grund}). Level exported as ${res.datei?.name} - ${res.objekte} objects. Import that file in GD (Level > Import).`);
        activeSession = await geo.sessions.active().catch(() => activeSession);
        renderFiles(activeSession);
        showLevelChip(activeSession);
        return;
      }
      let msg = res.art === "NICHTS_NEU" ? "Nichts Neues zu senden (Level schon aktuell)." : "Gesendet: " + res.art;
```

`renderFiles(session)` es `async` y vuelve a pedir la lista con `geo.files.list(session.id)`,
así que la llamada sin `await` refresca la vista igual. El `return` temprano pasa por el
`finally` que reactiva el botón.

---

## 4. Contrato de datos resultante

### `geo.live.sendeAnEditor(sessionId)` → objeto

Rama de export:

```json
{
  "ok": true,
  "art": "EXPORT_GMD",
  "grund": "live-deaktiviert | editor-nicht-erreichbar | verbindung-verloren: <msg>",
  "datei": { "name": "deko-gd.gmd", "path": "<abs>", "folder": "ausgabe", "size": 153, "kind": "level", "time": 0 },
  "objekte": 2,
  "stein": 214,
  "hinweis": "Editor nicht verbunden – Level als .gmd exportiert (in GD über Level-Import laden)."
}
```

Rama normal: `{ ok: true, art: "ADD_OBJECTS" | "REPLACE_LEVEL_STRING" | "NICHTS_NEU" | "ABGEBROCHEN", gruppe?, neueObjekte?, gesendet?, grund?, check? }`

Error real (no de conexión): `{ ok: false, error: "<mensaje>" }`

### Mensajes de error nuevos

| Dónde | Texto |
|---|---|
| `exportiereDeko` sin nivel | `Kein Level in der Sitzung – erst importieren oder dekorieren, dann senden.` |
| `exportiereDeko` sin objetos válidos | `Das Level enthält keine GD-Objekte – Export abgebrochen (nichts überschrieben).` |
| `verbinden` sin GD | `Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod.` |
| `hole-level` sin GD | `Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod, or use the exported .gmd file.` |

---

## 5. Comprobaciones posteriores al parche

```powershell
$d = ".\GD AI Studio\resources\app"
node --check "$d\main.js"
node --check "$d\renderer\app.js"
node --check "$d\lib\gd-live-senden.js"

$c = [System.IO.File]::ReadAllText("$d\main.js")
"handler export fallback: " + $c.Contains("exportiere(") + " | net import: " + $c.Contains('import net from "node:net"')
$s = [System.IO.File]::ReadAllText("$d\lib\gd-live-senden.js")
"exportiereDeko: " + $s.Contains("export async function exportiereDeko") + " | gueltige: " + $s.Contains("export function gueltigeObjekte")
```

Esperado: `True | True` y `True | True`.
