<#
.SYNOPSIS
  Aplica el parche "Send to GD sin Geometry Dash" a una copia de GD AI Studio.

.DESCRIPTION
  Idempotente: si el parche ya está aplicado no vuelve a tocar nada.
  Guarda respaldos en <archivo>.bak-sendfix antes de la primera modificación.
  Escribe UTF-8 sin BOM y conserva los finales de línea CRLF.
  Valida cada archivo con `node --check` al terminar.

.PARAMETER AppDir
  Ruta a resources\app de la copia destino.

.PARAMETER Force
  Reaplica los bloques aunque las funciones ya existan (no recomendado;
  para volver a empezar usá los .bak-sendfix).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir ".\GD AI Studio\resources\app"
#>

[CmdletBinding()]
param(
  [string]$AppDir = ".\GD AI Studio\resources\app",
  [switch]$Force
)

$ErrorActionPreference = "Stop"

# ---------------------------------------------------------------- utilidades

function Read-Text([string]$path) {
  [System.IO.File]::ReadAllText($path)
}

function Write-Text([string]$path, [string]$text) {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($path, $text, $utf8NoBom)
}

function Backup-Once([string]$path) {
  $bak = "$path.bak-sendfix"
  if (-not (Test-Path -LiteralPath $bak)) {
    Copy-Item -LiteralPath $path -Destination $bak -Force
    Write-Host "  respaldo -> $(Split-Path -Leaf $bak)" -ForegroundColor DarkGray
  }
}

function Check-Node([string]$path) {
  node --check $path 2>&1 | Out-Null
  return ($LASTEXITCODE -eq 0)
}

# Reemplazo por bloque, con MatchEvaluator: el texto de reemplazo es literal
# (no se interpretan $1 ni secuencias de escape). Nunca usar [regex]::Escape()
# sobre el texto nuevo: escapa los espacios y mete barras invertidas en el archivo.
function Replace-Block {
  param(
    [string]$text,
    [string]$pattern,
    [string]$replacement,
    [System.Text.RegularExpressions.RegexOptions]$options = "Multiline, Singleline"
  )
  $rx = New-Object System.Text.RegularExpressions.Regex($pattern, $options)
  return $rx.Replace($text, [System.Text.RegularExpressions.MatchEvaluator] { param($m) $replacement }, 1)
}

function Insert-After-Line {
  param([string]$text, [string]$linePattern, [string]$newLine)
  $rx = New-Object System.Text.RegularExpressions.Regex("(?m)^($linePattern)[ \t]*\r?$")
  return $rx.Replace($text, [System.Text.RegularExpressions.MatchEvaluator] {
    param($m) $m.Groups[1].Value + "`r`n" + $newLine
  }, 1)
}

# ---------------------------------------------------------------- comprobación

$AppDir = (Resolve-Path -LiteralPath $AppDir).Path
$mainJs = Join-Path $AppDir "main.js"
$appJs = Join-Path $AppDir "renderer\app.js"
$sendJs = Join-Path $AppDir "lib\gd-live-senden.js"

foreach ($f in @($mainJs, $appJs, $sendJs)) {
  if (-not (Test-Path -LiteralPath $f)) { throw "No existe: $f" }
}

Write-Host ""
Write-Host "GD AI Studio - parche Send to GD" -ForegroundColor Cyan
Write-Host "destino: $AppDir" -ForegroundColor DarkGray
Write-Host ""

$cambios = 0

# ================================================================ main.js
Write-Host "main.js" -ForegroundColor Yellow
$m = Read-Text $mainJs
$mOriginal = $m

# 1) import net
if ($m -notmatch 'import net from "node:net"') {
  if ($m -match 'import os from "node:os";') {
    $m = Insert-After-Line $m 'import os from "node:os";' 'import net from "node:net";'
    Write-Host "  + import net" -ForegroundColor Green
  } else {
    throw "No encuentro 'import os from `"node:os`";' en main.js"
  }
} else {
  Write-Host "  = import net ya presente" -ForegroundColor DarkGray
}

# 2) import exportiereDeko
if ($m -notmatch 'exportiereDeko\s*\}?\s*from\s*"\./lib/gd-live-senden\.js"') {
  $old = 'import { sendeDeko, entferneKIDeko } from "./lib/gd-live-senden.js";'
  $new = 'import { sendeDeko, entferneKIDeko, exportiereDeko } from "./lib/gd-live-senden.js";'
  if ($m.Contains($old)) {
    $m = $m.Replace($old, $new)
    Write-Host "  + import exportiereDeko" -ForegroundColor Green
  } else {
    throw "No encuentro el import de gd-live-senden.js en main.js"
  }
} else {
  Write-Host "  = import exportiereDeko ya presente" -ForegroundColor DarkGray
}

# 3) guards de disponibilidad
$guardVerbinden = '  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected - open a level in the editor with the WSLiveEditor mod." };'
$guardHoleLevel = '  if (!(await editorErreichbar())) return { ok: false, error: "Geometry Dash not detected - open a level in the editor with the WSLiveEditor mod, or use the exported .gmd file." };'

if ($m -notmatch 'ipcMain\.handle\("geo:live:verbinden"[\s\S]{0,200}?editorErreichbar') {
  $m = Insert-After-Line $m 'ipcMain\.handle\("geo:live:verbinden", async \(\) => \{' $guardVerbinden
  Write-Host "  + guard en geo:live:verbinden" -ForegroundColor Green
} else {
  Write-Host "  = guard de verbinden ya presente" -ForegroundColor DarkGray
}

if ($m -notmatch 'ipcMain\.handle\("geo:live:hole-level"[\s\S]{0,220}?editorErreichbar') {
  $m = Insert-After-Line $m 'ipcMain\.handle\("geo:live:hole-level", async \(_, sessionId\) => \{' $guardHoleLevel
  Write-Host "  + guard en geo:live:hole-level" -ForegroundColor Green
} else {
  Write-Host "  = guard de hole-level ya presente" -ForegroundColor DarkGray
}

# 4) editorErreichbar + handler reescrito
$bloqueHandler = @'
// Kurzer TCP-Test: laeuft der WSLiveEditor-Mod ueberhaupt? (1,2 s, kein 60-s-Timeout)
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
      // Verbindung mitten im Senden weggebrochen -> trotzdem Datei ausgeben, nichts verlieren.
      if (/verbind|connection|closed|ECONNREFUSED|ECONNRESET|No answer|WSLiveEditor|editor/i.test(String(e.message))) {
        return await exportiere("verbindung-verloren: " + e.message);
      }
      throw e;
    }
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
'@

$tieneEditorErreichbar = $m -match 'function editorErreichbar\s*\('
$tieneHandlerParcheado = $m -match 'const exportiere = async \(grund\) =>'

if ($tieneEditorErreichbar -and $tieneHandlerParcheado -and -not $Force) {
  Write-Host "  = editorErreichbar + handler ya parcheados" -ForegroundColor DarkGray
} else {
  $patron = 'ipcMain\.handle\("geo:live:sende-an-editor"[\s\S]*?^\}\);'
  if ($m -notmatch $patron) { throw "No encuentro el handler geo:live:sende-an-editor en main.js" }
  $m = Replace-Block $m $patron $bloqueHandler
  Write-Host "  + editorErreichbar + handler reescrito" -ForegroundColor Green
}

if ($m -ne $mOriginal) {
  Backup-Once $mainJs
  Write-Text $mainJs $m
  $cambios++
}

# ============================================================ renderer/app.js
Write-Host "renderer/app.js" -ForegroundColor Yellow
$a = Read-Text $appJs
$aOriginal = $a

if ($a -match 'res\.art === "EXPORT_GMD"') {
  Write-Host "  = rama EXPORT_GMD ya presente" -ForegroundColor DarkGray
} else {
  $bloqueRenderer = @'
      if (res.art === "EXPORT_GMD") {
        systemLine(`Editor not connected (${res.grund}). Level exported as ${res.datei?.name} - ${res.objekte} objects. Import that file in GD (Level > Import).`);
        activeSession = await geo.sessions.active().catch(() => activeSession);
        renderFiles(activeSession);
        showLevelChip(activeSession);
        return;
      }
'@
  $patronR = 'const res = await geo\.live\.sendeAnEditor\(activeSession\.id\);[ \t]*\r?\n[ \t]*if \(res\.ok\) \{'
  if ($a -notmatch $patronR) { throw "No encuentro 'sendeAnEditor(activeSession.id)' seguido de 'if (res.ok) {' en renderer/app.js" }

  $reemplazoR = "const res = await geo.live.sendeAnEditor(activeSession.id);`r`n    if (res.ok) {`r`n" + $bloqueRenderer.TrimEnd()
  $a = Replace-Block $a $patronR $reemplazoR
  Write-Host "  + rama EXPORT_GMD en runLiveSend" -ForegroundColor Green
}

if ($a -ne $aOriginal) {
  Backup-Once $appJs
  Write-Text $appJs $a
  $cambios++
}

# ========================================================= lib/gd-live-senden.js
Write-Host "lib/gd-live-senden.js" -ForegroundColor Yellow
$s = Read-Text $sendJs
$sOriginal = $s

# 1) import fs
if ($s -notmatch 'import fs from "node:fs"') {
  $viejo = 'import { parseLevel } from "./gd-live-parse.js";'
  if ($s.Contains($viejo)) {
    $s = $s.Replace($viejo, 'import fs from "node:fs";' + "`r`n" + $viejo)
    Write-Host "  + import fs" -ForegroundColor Green
  } else {
    throw "No encuentro el import de gd-live-parse.js en lib/gd-live-senden.js"
  }
} else {
  Write-Host "  = import fs ya presente" -ForegroundColor DarkGray
}

# 2) gueltigeObjekte + exportiereDeko
$bloqueSend = @'

// Nur echte Objekte zaehlen: Kopfzeilen (kA13,...) haben kein 1/2/3 und sind keine Objekte.
export function gueltigeObjekte(levelString) {
  const { objects } = parseLevel(levelString);
  return objects.filter((o) => o["1"] && o["2"] !== undefined && o["3"] !== undefined);
}

// Ohne laufenden GD-Editor: dekoriertes Level als .gmd in die Sitzung legen.
// Der Editor wird nie gebraucht, es wird nichts im Spiel ueberschrieben - reine Dateiausgabe.
export async function exportiereDeko({ files, sessionId, aktuellerStand }) {
  let dekoriert = aktuellerStand;
  let quelle = null;

  if (dekoriert === undefined || dekoriert === null) {
    const list = files.listFiles(sessionId);
    const kandidaten = list.filter((f) => f.kind === "level" && /\.(gdlvl|gmd)$/i.test(f.name));
    quelle = kandidaten.find((f) => f.folder === "ausgabe") || kandidaten[0] || null;
    if (!quelle) {
      throw new Error("Kein Level in der Sitzung - erst importieren oder dekorieren, dann senden.");
    }
    dekoriert = await readFileUtf8(files.resolveSafe(sessionId, quelle.name));
  }

  dekoriert = levelAusDatei(dekoriert);
  const objects = gueltigeObjekte(dekoriert);
  if (!objects.length) {
    throw new Error("Das Level enthaelt keine GD-Objekte - Export abgebrochen (nichts ueberschrieben).");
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
    hinweis: "Editor nicht verbunden - Level als .gmd exportiert (in GD ueber Level-Import laden).",
  };
}
'@

if ($s -match 'export function gueltigeObjekte') {
  Write-Host "  = gueltigeObjekte ya presente" -ForegroundColor DarkGray
} else {
  $ancla = 'export async function entferneKIDeko({ gdLive, gruppe }) {'
  if ($s -notmatch [regex]::Escape($ancla)) { throw "No encuentro entferneKIDeko en lib/gd-live-senden.js" }
  # insertar después del bloque completo de entferneKIDeko
  $rx = New-Object System.Text.RegularExpressions.Regex('(export async function entferneKIDeko\(\{ gdLive, gruppe \}\) \{[\s\S]*?\r?\n\})')
  $s = $rx.Replace($s, [System.Text.RegularExpressions.MatchEvaluator] { param($m) $m.Groups[1].Value + $bloqueSend }, 1)
  Write-Host "  + gueltigeObjekte + exportiereDeko" -ForegroundColor Green
}

# 3) guard de objetos reales en sendeDeko
if ($s -match 'const ziel = \{ objects: gueltigeObjekte') {
  Write-Host "  = guard de sendeDeko ya presente" -ForegroundColor DarkGray
} else {
  $viejoGuard = "    const ziel = parseLevel(dekoriert);`r`n    if (!ziel.objects.length) {"
  $nuevoGuard = "    const ziel = { objects: gueltigeObjekte(dekoriert) };`r`n    if (!ziel.objects.length) {"
  if ($s.Contains($viejoGuard)) {
    $s = $s.Replace($viejoGuard, $nuevoGuard)
    Write-Host "  + guard de objetos reales en sendeDeko" -ForegroundColor Green
  } else {
    Write-Host "  ! no se encontró el guard de sendeDeko (revisar a mano)" -ForegroundColor Yellow
  }
}

if ($s -ne $sOriginal) {
  Backup-Once $sendJs
  Write-Text $sendJs $s
  $cambios++
}

# ================================================================ validación

Write-Host ""
Write-Host "node --check" -ForegroundColor Yellow
$fallos = 0
foreach ($f in @($mainJs, $appJs, $sendJs)) {
  if (Check-Node $f) {
    Write-Host "  ok    $(Split-Path -Leaf $f)" -ForegroundColor Green
  } else {
    Write-Host "  FALLO $(Split-Path -Leaf $f)" -ForegroundColor Red
    node --check $f
    $fallos++
  }
}

Write-Host ""
if ($fallos -gt 0) {
  Write-Host "Hay errores de sintaxis. Restaurá desde *.bak-sendfix:" -ForegroundColor Red
  Write-Host "  Copy-Item `"$mainJs.bak-sendfix`" `"$mainJs`" -Force"
  exit 1
}

if ($cambios -eq 0) {
  Write-Host "Sin cambios: el parche ya estaba aplicado." -ForegroundColor DarkGray
} else {
  Write-Host "Parche aplicado en $cambios archivo(s)." -ForegroundColor Green
  Write-Host "Reiniciá GD AI Studio (proceso principal) para que Electron cargue main.js." -ForegroundColor Cyan
}
Write-Host ""
exit 0
