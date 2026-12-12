<#
.SYNOPSIS
  Aplica el parche "Send to GD sin Geometry Dash" a una copia de GD AI Studio.

.DESCRIPTION
  Un solo comando. Aplica tres diffs con git apply, respalda antes, normaliza los
  finales de linea y valida con node --check. Idempotente: si el parche ya esta
  aplicado no toca nada.

.PARAMETER AppDir
  Ruta a resources\app de la copia destino.

.PARAMETER Restore
  Devuelve los tres archivos desde sus respaldos .bak-sendfix.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir ".\GD AI Studio\resources\app"

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir ".\GD-AI-Studio-fresh\resources\app"
#>

[CmdletBinding()]
param(
  [string]$AppDir = ".\GD AI Studio\resources\app",
  [switch]$Restore
)

$ErrorActionPreference = "Stop"
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Log([string]$msg, [string]$color = "Gray") {
  Write-Host $msg -ForegroundColor $color
}

function ReadAll([string]$p) { [System.IO.File]::ReadAllText($p) }
function WriteAll([string]$p, [string]$c) { [System.IO.File]::WriteAllText($p, $c, $utf8) }

function Normalize-Crlf([string]$p) {
  $c = ReadAll $p
  $c = $c.Replace("`r`n", "`n").Replace("`n", "`r`n")
  WriteAll $p $c
}

# ------------------------------------------------------------------ destino

if (-not (Test-Path -LiteralPath $AppDir)) { throw "No existe la ruta: $AppDir" }
$AppDir = (Resolve-Path -LiteralPath $AppDir).Path

$targets = @(
  @{ rel = "main.js";              marker = 'function editorErreichbar' },
  @{ rel = "renderer\app.js";      marker = 'res.art === "EXPORT_GMD"' },
  @{ rel = "lib\gd-live-senden.js"; marker = 'export function gueltigeObjekte' }
)

foreach ($t in $targets) {
  $t.file = Join-Path $AppDir $t.rel
  $t.bak = "$($t.file).bak-sendfix"
  if (-not (Test-Path -LiteralPath $t.file)) { throw "No existe: $($t.file)" }
}

Log ""
Log "GD AI Studio - parche Send to GD" Cyan
Log "destino: $AppDir" DarkGray
Log ""

# ------------------------------------------------------------------ restore

if ($Restore) {
  $n = 0
  foreach ($t in $targets) {
    if (Test-Path -LiteralPath $t.bak) {
      Copy-Item -LiteralPath $t.bak -Destination $t.file -Force
      Log "  restaurado $($t.rel)" Green
      $n++
    } else {
      Log "  sin respaldo $($t.rel)" DarkYellow
    }
  }
  Log ""
  Log "Listo. Reinicia la app." Cyan
  exit 0
}

# ------------------------------------------------------------------ git

$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) {
  Log "git no esta en PATH." Red
  Log "Instala Git for Windows, o aplica los cambios a mano siguiendo docs/PATCHES.md." Yellow
  exit 1
}

# ------------------------------------------------------------------ parches

$patches = @(
  @'
diff --git a/main.js b/main.js
index e100508..c66efcc 100644
--- a/main.js
+++ b/main.js
@@ -4,6 +4,7 @@ import { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, session, safeS
 import fs from "node:fs";
 import path from "node:path";
 import os from "node:os";
+import net from "node:net";
 import { Sessions } from "./lib/sessions.js";
 import {
   callPython, PythonError, friendlyPythonError, callPreview, callAnalyze, runGeo, setzeMotor,
@@ -27,7 +28,7 @@ import { arbeitsKontext, kontextBilder, istFortsetzung, anbieterLehntAb, kurzVer
 import { Gedaechtnis } from "./lib/gedaechtnis.js";
 import { RESPONSE_LANGUAGE, englishFeedback, antwortSprache, sprachSatz } from "./lib/user-language.js";
 import { verbinden, trennen as gdLiveTrennen, status as gdLiveStatus, onStatusChange, holeLevel, fuegeHinzu, entferneGruppe, ersetze } from "./lib/gd-live.js";
-import { sendeDeko, entferneKIDeko } from "./lib/gd-live-senden.js";
+import { sendeDeko, entferneKIDeko, exportiereDeko } from "./lib/gd-live-senden.js";
 import { scanne } from "./lib/hardware.js";
 import {
   empfehle,
@@ -749,7 +750,8 @@ let gdLiveStatusCallback = null;
 
 ipcMain.handle("geo:live:status", () => ({ connected: gdLiveStatus() === "connected", status: gdLiveStatus() }));
 
-ipcMain.handle("geo:live:verbinden", async () => {;
+ipcMain.handle("geo:live:verbinden", async () => {
+  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod." };
   if (!settings.gdLiveEnabled) return { ok: false, error: "Live-Verbindung in den Einstellungen nicht aktiviert." };
   try {
     const res = await verbinden();
@@ -769,7 +771,8 @@ ipcMain.handle("geo:live:trennen", async () => {
   return { ok: true };
 });
 
-ipcMain.handle("geo:live:hole-level", async (_, sessionId) => {;
+ipcMain.handle("geo:live:hole-level", async (_, sessionId) => {
+  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod, or use the exported .gmd file." };
   if (!settings.gdLiveEnabled) return { ok: false, error: "Live-Verbindung in den Einstellungen nicht aktiviert." };
   try {
     const level = await holeLevel();
@@ -784,28 +787,54 @@ ipcMain.handle("geo:live:hole-level", async (_, sessionId) => {;
   }
 });
 
+// Kurzer TCP-Test: läuft der WSLiveEditor-Mod überhaupt? (1,2 s, kein 60-s-Timeout)
+function editorErreichbar(port = 1313, ms = 1200) {
+  return new Promise((resolve) => {
+    const s = net.connect({ host: "127.0.0.1", port });
+    const fertig = (ok) => { try { s.destroy(); } catch {} resolve(ok); };
+    const t = setTimeout(() => fertig(false), ms);
+    s.once("connect", () => { clearTimeout(t); fertig(true); });
+    s.once("error", () => { clearTimeout(t); fertig(false); });
+  });
+}
+
 ipcMain.handle("geo:live:sende-an-editor", async (_, sessionId) => {
-  if (!settings.gdLiveEnabled) return { ok: false, error: "Live-Verbindung in den Einstellungen nicht aktiviert." };
+  // Kein Editor erreichbar (GD geschlossen / Mod aus): Level als .gmd exportieren statt abzubrechen.
+  const exportiere = async (grund) => {
+    const res = await exportiereDeko({ files, sessionId });
+    return { ok: true, ...res, grund };
+  };
   try {
-    const res = await sendeDeko({
-      gdLive: { holeLevel, fuegeHinzu, entferneGruppe, ersetze },
-      files,
-      sessionId,
-      bestaetigung: async (grund) => {
-        // Dialog im Renderer anzeigen und auf Antwort warten
-        return new Promise((resolve) => {
-          win.webContents.send("geo:live:bestaetigung-fordern", { sessionId, grund });
-          const handler = (_e, { sessionId: sid, ok }) => {
-            if (sid === sessionId) {
-              ipcMain.removeListener("geo:live:bestaetigung-antwort", handler);
-              resolve(ok);
-            }
-          };
-          ipcMain.on("geo:live:bestaetigung-antwort", handler);
-        });
-      },
-    });
-    return { ok: true, ...res };
+    if (!settings.gdLiveEnabled) return await exportiere("live-deaktiviert");
+    if (!(await editorErreichbar())) return await exportiere("editor-nicht-erreichbar");
+
+    try {
+      const res = await sendeDeko({
+        gdLive: { holeLevel, fuegeHinzu, entferneGruppe, ersetze },
+        files,
+        sessionId,
+        bestaetigung: async (grund) => {
+          // Dialog im Renderer anzeigen und auf Antwort warten
+          return new Promise((resolve) => {
+            win.webContents.send("geo:live:bestaetigung-fordern", { sessionId, grund });
+            const handler = (_e, { sessionId: sid, ok }) => {
+              if (sid === sessionId) {
+                ipcMain.removeListener("geo:live:bestaetigung-antwort", handler);
+                resolve(ok);
+              }
+            };
+            ipcMain.on("geo:live:bestaetigung-antwort", handler);
+          });
+        },
+      });
+      return { ok: true, ...res };
+    } catch (e) {
+      // Verbindung mitten im Senden weggebrochen → trotzdem Datei ausgeben, nichts verlieren.
+      if (/verbind|connection|closed|ECONNREFUSED|ECONNRESET|No answer|WSLiveEditor|editor/i.test(String(e.message))) {
+        return await exportiere("verbindung-verloren: " + e.message);
+      }
+      throw e;
+    }
   } catch (e) {
     return { ok: false, error: e.message };
   }
'@,
  @'
diff --git a/renderer/app.js b/renderer/app.js
index 8447763..aeb2ffb 100644
--- a/renderer/app.js
+++ b/renderer/app.js
@@ -1982,6 +1982,13 @@ const runLiveSend = async (btn) => {
   try {
     const res = await geo.live.sendeAnEditor(activeSession.id);
     if (res.ok) {
+      if (res.art === "EXPORT_GMD") {
+        systemLine(`Editor not connected (${res.grund}). Level exported as ${res.datei?.name} – ${res.objekte} objects. Import that file in GD (Level > Import).`);
+        activeSession = await geo.sessions.active().catch(() => activeSession);
+        renderFiles(activeSession);
+        showLevelChip(activeSession);
+        return;
+      }
       let msg = res.art === "NICHTS_NEU" ? "Nichts Neues zu senden (Level schon aktuell)." : "Gesendet: " + res.art;
       if (res.gruppe) msg += " (Gruppe " + res.gruppe + ")";
       if (res.neueObjekte) msg += ", " + res.neueObjekte + " neue Objekte";
'@,
  @'
diff --git a/lib/gd-live-senden.js b/lib/gd-live-senden.js
index cb99cbc..d370d93 100644
--- a/lib/gd-live-senden.js
+++ b/lib/gd-live-senden.js
@@ -1,6 +1,7 @@
 // app/lib/gd-live-senden.js – Sichere Sendelogik: Original mit dekoriertem Ergebnis vergleichen.
 // Reine Funktionen + Ablauf. Kein Electron, kein WebSocket – testbar.
 
+import fs from "node:fs";
 import { parseLevel } from "./gd-live-parse.js";
 import { levelAusDatei } from "./gd-level-format.js";
 
@@ -271,7 +272,7 @@ export async function sendeDeko({ gdLive, files, sessionId, bestaetigung, aktuel
     return { art: "ADD_OBJECTS", gruppe, neueObjekte: cmp.neueObjekte.length, gesendet, check };
   } else {
     // Kopf geändert oder alte Objekte verändert → REPLACE_LEVEL_STRING nur nach Bestätigung
-    const ziel = parseLevel(dekoriert);
+    const ziel = { objects: gueltigeObjekte(dekoriert) };
     if (!ziel.objects.length) {
       throw new Error("The decorated level contains no valid GD objects; canceled to avoid clearing the editor.");
     }
@@ -294,6 +295,53 @@ export async function entferneKIDeko({ gdLive, gruppe }) {
   return { ok: true };
 }
 
+// Nur echte Objekte zählen: Kopfzeilen (kA13,...) haben kein 1/2/3 und sind keine Objekte.
+export function gueltigeObjekte(levelString) {
+  const { objects } = parseLevel(levelString);
+  return objects.filter((o) => o["1"] && o["2"] !== undefined && o["3"] !== undefined);
+}
+
+// Ohne laufenden GD-Editor: dekoriertes Level als .gmd (und .gdlvl) in die Sitzung legen.
+// Der Editor wird nie gebraucht, es wird nichts im Spiel überschrieben – reine Dateiausgabe.
+export async function exportiereDeko({ files, sessionId, aktuellerStand }) {
+  let dekoriert = aktuellerStand;
+  let quelle = null;
+
+  if (dekoriert === undefined || dekoriert === null) {
+    const list = files.listFiles(sessionId);
+    const kandidaten = list.filter((f) => f.kind === "level" && /\.(gdlvl|gmd)$/i.test(f.name));
+    quelle = kandidaten.find((f) => f.folder === "ausgabe") || kandidaten[0] || null;
+    if (!quelle) {
+      throw new Error("Kein Level in der Sitzung – erst importieren oder dekorieren, dann senden.");
+    }
+    dekoriert = await readFileUtf8(files.resolveSafe(sessionId, quelle.name));
+  }
+
+  dekoriert = levelAusDatei(dekoriert);
+  const objects = gueltigeObjekte(dekoriert);
+  if (!objects.length) {
+    throw new Error("Das Level enthält keine GD-Objekte – Export abgebrochen (nichts überschrieben).");
+  }
+
+  const rohName = (quelle?.name || "deko").replace(/\.(gdlvl|gmd)$/i, "");
+  const stem = rohName.replace(/-deko-\d+$/i, "") || "deko";
+  const gmdName = stem + "-gd.gmd";
+  const gmd = files.gmdAusLevel(dekoriert, stem);
+  const datei = files.writeText(sessionId, gmd, gmdName);
+  let ziel = "eingabe";
+  try { files.setFolder(sessionId, gmdName, "ausgabe"); ziel = "ausgabe"; } catch (e) { /* bleibt sonst im Eingangsordner */ }
+  const pfad = files.resolveSafe(sessionId, gmdName);
+  const st = fs.statSync(pfad);
+
+  return {
+    art: "EXPORT_GMD",
+    datei: { ...datei, path: pfad, folder: ziel, size: st.size },
+    objekte: objects.length,
+    stein: dekoriert.length,
+    hinweis: "Editor nicht verbunden – Level als .gmd exportiert (in GD über Level-Import laden).",
+  };
+}
+
 // Nimmt eine .gmd, eine verpackte .gdlvl oder einen rohen Levelstring und gibt den Levelstring zurueck.
 export function levelTextInhalt(text) {
   return levelAusDatei(text);
'@
)

$tmp = Join-Path $env:TEMP ("sendfix-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null

$cambios = 0
$fallos = 0

try {
  for ($i = 0; $i -lt $targets.Count; $i++) {
    $t = $targets[$i]
    $pf = Join-Path $tmp ("{0}.patch" -f $i)
    WriteAll $pf ($patches[$i] + "`n")

    Log $t.rel Yellow

    if ((ReadAll $t.file).Contains($t.marker)) {
      Log "  = ya aplicado" DarkGray
      continue
    }

    if (-not (Test-Path -LiteralPath $t.bak)) {
      Copy-Item -LiteralPath $t.file -Destination $t.bak -Force
      Log "  respaldo -> $(Split-Path -Leaf $t.bak)" DarkGray
    }

    $salida = & git -C $AppDir apply --ignore-whitespace --check $pf 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
      if ($salida.Trim()) { Log $salida.Trim() Red }
      Log "  ! el parche no aplica (el archivo no es la version esperada). Restaurado." Red
      Copy-Item -LiteralPath $t.bak -Destination $t.file -Force
      $fallos++
      continue
    }

    $salida = & git -C $AppDir apply --ignore-whitespace $pf 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
      if ($salida.Trim()) { Log $salida.Trim() Red }
      Log "  ! git apply fallo. Restaurado." Red
      Copy-Item -LiteralPath $t.bak -Destination $t.file -Force
      $fallos++
      continue
    }

    Normalize-Crlf $t.file
    Log "  + aplicado" Green
    $cambios++
  }
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# ------------------------------------------------------------------ validacion

Log ""
Log "node --check" Yellow
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  foreach ($t in $targets) {
    & node --check $t.file 2>&1 | ForEach-Object { Log "  $_" Red }
    if ($LASTEXITCODE -eq 0) { Log "  ok    $($t.rel)" Green }
    else { Log "  FALLO $($t.rel)" Red; $fallos++ }
  }
} else {
  Log "  node no esta en PATH; se omite la validacion." DarkYellow
}

Log ""
if ($fallos -gt 0) {
  Log "Termino con $fallos problema(s). Revisa los respaldos *.bak-sendfix." Red
  exit 1
}
if ($cambios -eq 0) {
  Log "Sin cambios: el parche ya estaba aplicado." DarkGray
} else {
  Log "Parche aplicado en $cambios archivo(s)." Green
  Log "Reinicia GD AI Studio (el proceso principal) para que Electron cargue main.js." Cyan
}
Log ""
exit 0
