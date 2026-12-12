# Vía manual

El código exacto vive en `patches/`, que es la única fuente de verdad:

```
patches/01-main.patch           main.js
patches/02-renderer-app.patch   renderer/app.js
patches/03-lib-senden.patch     lib/gd-live-senden.js
```

## Aplicar

```bash
cd "<...>/resources/app"
git apply --ignore-whitespace --check /ruta/patches/01-main.patch   # ver primero
git apply --ignore-whitespace /ruta/patches/01-main.patch
git apply --ignore-whitespace /ruta/patches/02-renderer-app.patch
git apply --ignore-whitespace /ruta/patches/03-lib-senden.patch
```

- `--ignore-whitespace` es necesario: los parches son LF y los archivos del proyecto CRLF.
- Los parches están calculados contra el estado **con los mods previos** de este proyecto
  (no contra el `app.asar` original). Si `--check` falla, el archivo base es otro.
- Cada parche se aplica una sola vez. Si el cambio ya está, `--check` falla con
  "patch does not apply": significa que ya estaba.

## Revisar antes de aplicar

```bash
git apply --stat  /ruta/patches/01-main.patch
git apply --numstat /ruta/patches/01-main.patch
```

Total del conjunto: **108 líneas agregadas, 24 borradas** (la mayoría de las borradas son
el handler original de `sende-an-editor`, reescrito).

## Qué toca cada parche

**`01-main.patch`**
- `import net from "node:net";`
- `editorErreichbar(port = 1313, ms = 1200)` — probe TCP corto, reemplaza la espera de 60 s.
- guard en `geo:live:verbinden` y `geo:live:hole-level`.
- handler `geo:live:sende-an-editor` reescrito con fallback a export.

**`02-renderer-app.patch`**
- rama `res.art === "EXPORT_GMD"` al inicio del bloque `if (res.ok)` de `runLiveSend`.

**`03-lib-senden.patch`**
- `import fs from "node:fs";`
- `gueltigeObjekte(levelString)` — filtra objetos con `1`, `2` y `3`.
- `exportiereDeko({ files, sessionId, aktuellerStand })` — escribe el `.gmd`, lo mueve a
  `ausgabe`, re-resuelve la ruta con `resolveSafe` y hace `stat`.
- guard en `sendeDeko`: `const ziel = { objects: gueltigeObjekte(dekoriert) };`.

## Contrato de `geo:live:sende-an-editor`

```js
// export
{ ok: true, art: "EXPORT_GMD", grund, datei: { name, folder, path, size }, objekte, stein, hinweis }
// envío normal, sin cambios
{ ok: true, art: "ADD_OBJECTS" | "REPLACE_LEVEL_STRING" | "NICHTS_NEU", ... }
// error real
{ ok: false, error }
```

`grund`: `live-deaktiviert` · `editor-nicht-erreichbar` · `verbindung-verloren: <msg>`.

## Mensajes nuevos (visibles al usuario)

| Dónde | Texto |
|---|---|
| `verbinden` sin GD | `Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod.` |
| `hole-level` sin GD | `Geometry Dash not detected – open a level in the editor with the WSLiveEditor mod, or use the exported .gmd file.` |
| renderer, export | `Editor not connected (<grund>). Level exported as <archivo> - <n> objects. Import that file in GD (Level > Import).` |

Los dos primeros usan guion largo (`–`, U+2013). El del renderer usa guion normal (`-`).
Si se reescribe a mano, respetar el carácter: la comparación de textos y los diffs lo
distinguen.

## Después de aplicar

```bash
node --check main.js
node --check renderer/app.js
node --check lib/gd-live-senden.js
```

Y reiniciar la app (el proceso principal) para que Electron recargue `main.js`.
