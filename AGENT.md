# AGENT.md — implementación en un comando

Objetivo: que la app **GD AI Studio** pueda "Send to GD" sin Geometry Dash instalado,
exportando el nivel decorado como `.gmd` en la sesión en lugar de fallar.

No leas el resto del repo para implementarlo. Este archivo alcanza.

---

## Ruta rápida (recomendada)

```powershell
# desde la raíz del repo, apuntando a resources\app de la copia destino
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir "C:\ruta\a\GD AI Studio\resources\app"
```

o, con el wrapper:

```cmd
apply.cmd "C:\ruta\a\GD AI Studio\resources\app"
```

Sin `-AppDir` usa `.\GD AI Studio\resources\app`.

El script, por archivo: respalda a `*.bak-sendfix`, aplica el diff con
`git apply --ignore-whitespace`, normaliza a CRLF, valida con `node --check`.
Es **idempotente**: si ya estaba aplicado, no toca nada.

## Verificación (una sola vez)

```powershell
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir "<app>"
node tools\test-exportiere.mjs --app "<app>"
```

Salida esperada del test:

```
ok    nivel solo-cabecera rechazado
ok    art = EXPORT_GMD
ok    la ruta existe
ok    plist tiene k4
ok    gueltige: 2 objetos = 2
TODO OK
```

Luego: reiniciar la app (proceso principal). Con GD cerrado, "Send" debe generar
`<sesión>\ausgabe\<stem>-gd.gmd` y mostrar `Editor not connected (...)`.

## Revertir

```powershell
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir "<app>" -Restore
```

## Ruta manual (sin script)

```bash
cd "<app>"
git apply --ignore-whitespace /ruta/patches/01-main.patch
git apply --ignore-whitespace /ruta/patches/02-renderer-app.patch
git apply --ignore-whitespace /ruta/patches/03-lib-senden.patch
```

Los parches están calculados contra el estado **con mods previos** de este proyecto.
Si `--check` falla, el archivo base es otro: aplicá a mano con `docs/PATCHES.md`
(código literal de los tres bloques).

---

## Tarea 1 — parche de envío: qué cambia (resumen; no hace falta leer más)

| Archivo | Cambio |
|---|---|
| `lib/gd-live-senden.js` | `gueltigeObjekte()` (cuenta objetos reales) + `exportiereDeko()` (escribe `.gmd` y lo mueve a `ausgabe`, re-resuelve la ruta) + import de `fs` + guard en `sendeDeko` |
| `main.js` | `import net`; `editorErreichbar()` (probe TCP 1,2 s a 127.0.0.1:1313); guards en `geo:live:verbinden` y `hole-level`; handler `sende-an-editor` con fallback a export cuando live está apagado, el editor no responde o la conexión cae |
| `renderer/app.js` | rama `res.art === "EXPORT_GMD"` en `runLiveSend`: mensaje al usuario + refresco de archivos |

Contrato nuevo de `geo:live:sende-an-editor`:

```js
{ ok: true, art: "EXPORT_GMD", grund, datei: { name, folder, path, size }, objekte, stein, hinweis }
```

## Tarea 2 — diseño nuevo

`design/renderer/` es la interfaz nueva tal como está aplicada en la copia `GD AI Studio`.
Para llevarla a otra copia (por ejemplo `GD-AI-Studio-fresh`, que sigue con el diseño viejo):

```powershell
$dst = "<...>\resources\app\renderer"
Copy-Item design\renderer\index.html   "$dst\index.html"   -Force
Copy-Item design\renderer\styles.css   "$dst\styles.css"   -Force
Copy-Item design\renderer\particles.js "$dst\particles.js" -Force
Copy-Item design\renderer\app.js       "$dst\app.js"       -Force   # ver nota
```

Nota: `design/renderer/app.js` es el de `GD AI Studio`, que **ya trae** el parche de envío.
Si el destino no lo tiene, copiá sólo `index.html`, `styles.css` y `particles.js`, y después
aplicá el parche de la Tarea 1 sobre el `app.js` que ya exista.

Ver el diseño sin instalar nada: abrir `design/mockups/ui-demo.html` en un navegador.
Snapshot completo de trabajo: `design/ui-live/` (71 archivos) y `design/ui-live.zip`.
Brief original del rediseño: `design/BRIEF.md`.

Comparación por copia (para saber cuál tiene el diseño nuevo):

| Archivo | `GD AI Studio` (nuevo) | `fresh` (viejo) |
|---|---|---|
| `renderer/styles.css` | 93.283 B | 61.998 B |
| `renderer/app.js` | 162.252 B | 139.912 B |
## Reglas del proyecto (respetar)

- Archivos **UTF-8 sin BOM**, finales de línea **CRLF**.
- No tocar `lib/lizenz*.js`, `lib/schluessel*`, `package.json`: la licencia está intacta (ver `docs/LICENCIA-AUDITORIA.md`).
- El proceso principal (Electron) necesita reinicio; `Ctrl+R` sólo recarga el renderer.
- Si el usuario tiene las dos copias (`GD AI Studio` y `GD-AI-Studio-fresh`), aplicar en ambas.

## Contexto (sólo si algo falla)

- `docs/CONTEXTO.md` — diagnóstico, trampas de CRLF, errores de ffmpeg, estado de pruebas.
- `docs/PATCHES.md` — el código literal de cada bloque, para aplicar a mano.
- `docs/LICENCIA-AUDITORIA.md` — hashes que prueban que la licencia no fue modificada.
