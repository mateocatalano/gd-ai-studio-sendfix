# Contexto de la sesión

Registro de lo que se hizo, en orden, y por qué. Sirve para que quien implemente
entienda el proyecto sin reconstruirlo desde cero.

Proyecto: **GD AI Studio** (app Electron + OpenCode) — taller de decoración assistida
para Geometry Dash. Copias en el equipo:

```
GD AI Studio\            ← copia principal, app.asar descomprimido a resources\app\
GD-AI-Studio-fresh\      ← copia portable ("fresh"), misma estructura
```

Ambas comparten código y se mantienen sincronizadas.

---

## 1. Preparación portable (anterior a esta sesión)

Documentado por el propio proyecto en `LEEME-MODIFICAR.md`:

- `resources\app.asar` descomprimido a `resources\app\`; el original queda como `resources\app.asar.bak`.
- Fuse Electron `OnlyLoadAppFromAsar` **desactivado**; el exe original queda como `GD AI Studio.exe.bak` (188.784.640 B).
- `GD AI Studio (portable).cmd` arranca con `GEO_USER_DATA=.\data`.
- `--user-data-dir` **no funciona**: `main.js` (líneas ~71-75) fuerza `userData` y sólo respeta `GEO_USER_DATA`.
- Para volver a empaquetar:
  ```powershell
  npx @electron/asar pack "resources\app" "resources\app.asar"
  npx @electron/fuses write --app "GD AI Studio.exe" OnlyLoadAppFromAsar=on
  ```
- `lib\schluessel-kern.jsc` es bytecode V8 (bytenode) atado a Electron 33: no es texto editable y corre con el mismo runtime.
- Dependencia externa única: la carpeta `Resources` de Geometry Dash (`gdResources` en ajustes).
- Servidor OpenCode local escucha en `127.0.0.1` **sin autenticación** (hallazgo V-04 de la auditoría interna).

---

## 2. Video demo (1080p30 con SFX)

Objetivo: un video que se viera como la app real, sin aceleración perceptible.

Se descartó generar el video con la app real en vivo (lento y con ruido) y se montó una
UI espejo en `ui-live\` que respeta shapes y DOM reales. Captura por CDP:

- `Page.startScreencast` (`format: jpeg`, `quality: 82`, `maxWidth/maxHeight`, `everyNthFrame: 1`)
  con `Page.screencastFrameAck` por frame.
- Los frames llegan en **píxeles CSS** (1600×900), `deviceScaleFactor` se ignora →
  upscale a 1920×1080 con `-vf scale=1920:1080:flags=lanczos`.
- `Page.captureScreenshot` en bucle daba 5,3 fps: descartado.

Entrega: `gd-ai-studio-live-1080p30-sfx.mp4` — 1920×1080, 30 fps, 41,6 s, 21,1 MB,
H.264 + AAC 192k, −16,0 LUFS, pico −0,5 dB.

### Errores de ffmpeg que costaron tiempo

| Síntoma | Causa | Arreglo |
|---|---|---|
| WAV de 1 GB, render infinito | `asetpts=N/SR/TB` dentro del filtergraph | quitarlo |
| audio mudo después de 1,85 s | `apad=whole_dur=` dentro del grafo | `-af apad -t DUR` en la salida |
| video truncado a 36,57 s | `-shortest` | quitarlo |
| `moov atom not found` | disco C lleno durante el mux | liberar espacio, evitar `+faststart` |

Disco C estuvo al borde. Se limpiaron `%TEMP%\opencode\{gdai_setup_extract,autobuild,agy_asar_full,agy_hub,gd-ai-v0.2.0-ext,gd-ai-bridge-extract,gd-ai-v0.1.0-ext}`
y perfiles `%TEMP%\gd-live-*`. **No** borrar `%TEMP%\opencode\el33` ni `opencode.db`.

---

## 3. Shader del fondo

Se extrajo el shader exacto de `renderer\particles.js` (`VERT_SRC`, `FIELD_FRAG_SRC`,
`MAIN_FRAG_SRC`) a un HTML autónomo con WebGL + FBO: `bg-shader.html` (15.654 B).

Parámetros por query string: `?blue=6`, `?fade=2`, `?t=`, `?rec=1&dur=12`, `?dark=0`,
`?speed=`, `?reach=`, `?intensity=`, `?stretch=`, `?cell=`, `?dpr=`.
API: `window.__bg.render(seconds)`, `window.__bg.canvas`, `window.__bg.setTime`.

Verificado con capturas headless: t=4 azul plano, t=10 multicolor.

---

## 4. El bug del botón "Send to GD"

Pregunta del usuario: *"y si no tengo el gd no me deja mandar niveles"*.

### Diagnóstico

`geo:live:sende-an-editor` (en `main.js`) ejecutaba `sendeDeko()`, que de inmediato
llamaba `gdLive.holeLevel()` → WebSocket a `127.0.0.1:1313`. Sin GD el socket se rechaza,
`gd-live-senden.js` propaga la excepción y el handler devuelve `{ ok: false }`.
El botón queda muerto y la decoración no se puede sacar de la app.

Complicaciones reales encontradas:

1. `settings.gdLiveEnabled` por defecto en `false`: si nunca se activó el switch, el handler
   ni siquiera intentaba nada y devolvía error.
2. `verbinden()` tiene timeout de 60 s: con firewall que descarta paquetes en silencio,
   la UI se quedaba colgada.
3. `parseLevel("kA13,0;kA15,0;")` devuelve **1 objeto falso** (toma el segundo trozo de
   cabecera como objeto), así que "nivel vacío" pasaba la validación por conteo.
4. `files.writeText()` devuelve una ruta que queda **rancia** después de `files.setFolder()`
   (el archivo se mueve a otra carpeta y la ruta apunta a la vieja).

### Solución implementada

- `exportiereDeko()` en `lib/gd-live-senden.js`: lee el último nivel de la sesión (prioriza
  `ausgabe`), valida objetos reales, escribe `<stem>-gd.gmd` y lo mueve a `ausgabe`,
  re-resuelve la ruta y hace `stat`.
- `gueltigeObjekte()`: filtra objetos que tengan `1`, `2` y `3`.
- `editorErreichbar()` en `main.js`: probe TCP de 1,2 s contra el puerto 1313.
- Handler reescrito: switch off → exporta; editor inalcanzable → exporta; conexión caída a
  mitad → exporta; editor presente → flujo normal.
- `renderer/app.js`: rama `EXPORT_GMD` con mensaje claro y refresco de archivos.
- Guards en `geo:live:verbinden` y `geo:live:hole-level` para fallar al instante y con
  mensaje útil en lugar de esperar 60 s.

Aplicado en **las dos copias**. `node --check` limpio en `main.js`, `renderer/app.js` y
`lib/gd-live-senden.js` de ambas.

### Pruebas

Test aislado (`tools/test-exportiere.mjs`, sin Electron y sin GD):

```
empty rejected ok: Das Level enthält keine GD-Objekte – Export abgebrochen (nichts übersc
direct ok: EXPORT_GMD 2 deko-gd.gmd ausgabe 153 pathExists: true
art: EXPORT_GMD objs: 3 datei: test-gd.gmd size: 167
files: ausgabe/test-gd.gmd, ausgabe/test-deko-1.gdlvl
gmd ok: true
```

`gueltigeObjekte`: sólo cabecera → 0; dos objetos → 2; nivel mixto → 2.

Pendiente de prueba real: envío en vivo con GD abierto (`ADD_OBJECTS` de ~12.000 objetos en
paquetes de 1500). No se pudo ejecutar porque GD no está instalado en el equipo.

---

## 5. Errores de proceso (para no repetirlos)

**`[regex]::Escape()` en el texto de reemplazo.** Al insertar líneas con
`[regex]::Replace`, se pasó el texto por `[regex]::Escape`, que escapó los espacios y metió
barras invertidas literales dentro de `main.js`:

```js
\ \ if\ \(!\(await\ editorErreichbar\(\)\)\)\ return\ \{\ ok:\ false,\ ...
```

Se limpió con `[regex]::Replace($c,'(?m)^\\ .*editorErreichbar.*\r?\n','')` y se reinsertó
usando `MatchEvaluator` (que devuelve texto literal, sin interpretar `$1`).

**Replace multilínea con CRLF.** `String.Replace` con cadenas de varias líneas devolvía
`patched 0` en silencio porque el archivo usa `\r\n`. Solución: `[regex]::Replace` con
`(?m)` y `\r?$`, o construir el patrón concatenando `` `r`n ``.

**Escritura de archivos.** Siempre UTF-8 sin BOM:
`[System.IO.File]::WriteAllText($f,$c,(New-Object System.Text.UTF8Encoding($false)))`
y validar con `node --check` a continuación.

---

## 6. Estado de la verificación de licencia

En un momento se afirmó, de memoria, que se había "reventado el `lizenz.js`".
**Eso era falso.** La comparación por hash contra el `app.asar` original demuestra que
los nueve módulos de licencia son idénticos byte a byte. Ver `LICENCIA-AUDITORIA.md`.

Resumen: lo abierto es el **empaquetado** (asar descomprimido + fuse desactivado), no el
control de licencia. `main.js` sí tiene cambios respecto al original (100.865 B → 106.394 B):
autodescubrimiento de `opencodeProgram`, precarga de la lista de modelos en segundo plano,
y el parche de exportación `.gmd`. Las menciones de `lizenz` son 96 en el original y 96 en
la copia actual.

---

## 7. Orden de trabajo recomendado para implementar

1. Aplicar el parche (`tools\apply-patches.ps1`) sobre la copia que corresponda.
2. `node --check` de los tres archivos.
3. `node tools\test-exportiere.mjs` — los cinco renglones deben coincidir.
4. Reiniciar la app (proceso principal, no sólo `Ctrl+R`).
5. Sin GD: pulsar Send → debe aparecer el `.gmd` en `ausgabe` de la sesión y el mensaje
   `Editor not connected (...)`.
6. Con GD + WSLiveEditor abiertos en un nivel: pulsar Send → debe seguir enviando en vivo
   (paquetes de 1500 objetos, verificación posterior con `pruefeNachSenden`).
