# GD AI Studio — "Send to GD" sin Geometry Dash instalado

Parche de implementación + contexto completo de la sesión donde se desarrolló.

Repositorio **temporal y público**: se autodestruye a las **9 horas** de su creación.
Fecha de expiración (epoch): ver archivo `DELETE_AT`.

---

## 1. Qué resuelve

En GD AI Studio el botón **Send to GD** (`geo:live:sende-an-editor`) fallaba cuando
Geometry Dash no estaba instalado o el mod **WSLiveEditor** no estaba activo:

1. El handler llamaba primero a `holeLevel()` → abría un WebSocket a `127.0.0.1:1313`.
2. Sin GD el puerto está cerrado → `ECONNREFUSED` → excepción → `{ ok: false }`.
3. El usuario veía un error y perdía el trabajo decorado.
4. Además, si el switch `gdLiveEnabled` estaba apagado, ni siquiera lo intentaba.
5. Peor caso: firewall con DROP silencioso → 60 s de espera antes de fallar.

### Comportamiento nuevo

| Situación | Resultado |
|---|---|
| `gdLiveEnabled` apagado | exporta `*.gmd` a la carpeta `ausgabe` de la sesión |
| GD cerrado / mod inactivo | exporta `*.gmd` (probe TCP de 1,2 s, respuesta inmediata) |
| La conexión se cae a mitad del envío | exporta `*.gmd` igual — no se pierde la decoración |
| GD presente y conectado | flujo normal: `ADD_OBJECTS` en paquetes de 1500, o `REPLACE_LEVEL_STRING` con confirmación |
| Nivel sin objetos reales | aborta sin sobrescribir nada |
| Import GD / Conectar sin GD | error claro al instante en vez de colgarse 60 s |

La exportación **no toca el juego ni el editor**: escribe un archivo en la sesión.
Ese `.gmd` se importa desde Geometry Dash con *Level → Import*.

---

## 2. Archivos del parche

| Archivo | Qué cambia |
|---|---|
| `resources/app/lib/gd-live-senden.js` | `gueltigeObjekte()` nueva; `exportiereDeko()` nueva; guard de objetos válidos en `sendeDeko()`; `import fs from "node:fs"` |
| `resources/app/main.js` | `import net from "node:net"`; `editorErreichbar()`; reescritura del handler `sende-an-editor`; guards en `geo:live:verbinden` y `geo:live:hole-level` |
| `resources/app/renderer/app.js` | rama `res.art === "EXPORT_GMD"` en `runLiveSend()`: mensaje al usuario + refresco de archivos y chip de nivel |

El código exacto, listo para copiar, está en **[`docs/PATCHES.md`](docs/PATCHES.md)**.

---

## 3. Cómo aplicar

### Opción A — automático (recomendado)

```powershell
# desde la raíz del proyecto, con la app cerrada
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir ".\GD AI Studio\resources\app"
# o la copia portable
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir ".\GD-AI-Studio-fresh\resources\app"
```

El script:

- es **idempotente** (si detecta `gueltigeObjekte`, `editorErreichbar` o `EXPORT_GMD`, no vuelve a tocar nada);
- guarda copia de seguridad en `<archivo>.bak-sendfix`;
- escribe **UTF-8 sin BOM** y preserva CRLF;
- valida con `node --check` cada archivo modificado al terminar.

### Opción B — manual

Ver `docs/PATCHES.md`. Cada bloque indica el ancla exacta y el código final.

### Después de aplicar

Cerrar y volver a abrir la app. Electron carga `main.js` al arrancar, así que el
renderer no basta con `Ctrl+R`: hace falta reiniciar el proceso principal.

---

## 4. Verificación

```powershell
node --check resources\app\main.js
node --check resources\app\renderer\app.js
node --check resources\app\lib\gd-live-senden.js
```

Prueba funcional aislada (sin Electron, sin GD):

```powershell
node tools\test-exportiere.mjs
```

Salida esperada:

```
empty rejected ok: Das Level enthält keine GD-Objekte – Export abgebrochen (nichts übersc
direct ok: EXPORT_GMD 2 deko-gd.gmd ausgabe 153 pathExists: true
art: EXPORT_GMD objs: 3 datei: test-gd.gmd size: 167
gmd ok: true
gueltige header only: 0 / 2 objects: 2 / mixed: 2
```

Esas cuatro líneas cubren: rechazo de nivel vacío, export correcto con ruta válida,
contenido `k4` del plist correcto, y el filtro de objetos reales.

---

## 5. Detalles de implementación que importan

**`gueltigeObjekte()` — por qué existe.**
`parseLevel()` parte el string por `;` y trata el primer trozo como cabecera. Un nivel
que sólo tiene cabecera (`kA13,0;kA15,0;`) produce un objeto **falso** (`{kA15:"0"}`).
Contar `objects.length` daba 1 y el export escribía un `.gmd` vacío. Ahora sólo cuentan
objetos con las claves `1`, `2` y `3` (ID y coordenadas), que todo objeto GD real tiene.

**`editorErreichbar()` — por qué un probe TCP.**
`verbinden()` de `lib/gd-live.js` tiene un timeout de 60 s. Con `ECONNREFUSED` falla
rápido, pero con un firewall que descarta paquetes en silencio se queda 60 s colgado.
Un `net.connect` a `127.0.0.1:1313` con 1,2 s de límite responde siempre en ese margen.

**Ruta obsoleta tras mover el archivo.**
`files.writeText()` devuelve la ruta en `eingabe`; después `files.setFolder()` mueve el
archivo a `ausgabe` y la ruta devuelta queda rancia (`ENOENT` al leerla). `exportiereDeko()`
vuelve a resolver con `files.resolveSafe()` y hace `statSync` después del movimiento.

**`writeText` vs `setFolder`.**
`defaultFolder()` sólo manda a `ausgabe` los nombres que matchean `-deko-\d+` o
`dekoriert`. El `.gmd` exportado se llama `<stem>-gd.gmd`, así que nace en `eingabe`
y se mueve explícitamente a `ausgabe`.

**CRLF.** Los archivos del proyecto están en CRLF. Cualquier parche con `String.Replace`
de varias líneas falla en silencio (`patched 0`). Hay que usar `[regex]::Replace` con
`(?m)` y `\r?$`, y **nunca** `[regex]::Escape()` sobre el texto de reemplazo: escapa los
espacios y mete barras invertidas dentro del archivo (nos pasó, está documentado en
`docs/CONTEXTO.md`).

---

## 6. Revertir

```powershell
Copy-Item resources\app\main.js.bak-sendfix resources\app\main.js -Force
Copy-Item resources\app\renderer\app.js.bak-sendfix resources\app\renderer\app.js -Force
Copy-Item resources\app\lib\gd-live-senden.js.bak-sendfix resources\app\lib\gd-live-senden.js -Force
```

---

## 7. Sobre la licencia (importante)

Este parche **no toca la licencia ni el gate de Patreon**. La auditoría completa está en
[`docs/LICENCIA-AUDITORIA.md`](docs/LICENCIA-AUDITORIA.md), con hashes SHA-1 de los nueve
módulos de licencia comparados contra el `app.asar` original: son **idénticos byte a byte**.

Lo que el proyecto sí tiene abierto es el **empaquetado**: `app.asar` descomprimido a
`resources\app\`, fuse `OnlyLoadAppFromAsar` desactivado, y un `.cmd` portable con
`GEO_USER_DATA`. Eso permite modificar el código; no modifica el control de licencia.

---

## 8. Estructura del repo

```
README.md
DELETE_AT                        epoch de expiración (9 h)
docs/PATCHES.md                  código exacto de los tres archivos
docs/CONTEXTO.md                 contexto completo de la sesión (qué se hizo y en qué orden)
docs/LICENCIA-AUDITORIA.md       auditoría de licencia con hashes
docs/VIDEO-Y-SHADER.md           pipeline del video demo y el shader del fondo
tools/apply-patches.ps1          aplicador idempotente, CRLF-safe
tools/asar_peek.mjs              parser/extractor de app.asar (formato + extracción de entradas)
tools/test-exportiere.mjs        test aislado de exportiereDeko() + gueltigeObjekte()
.github/workflows/self-destruct.yml  borrado automático al expirar
```

---

## English summary

Patch for GD AI Studio so **Send to GD** no longer fails when Geometry Dash is not
installed. When the WSLiveEditor WebSocket (`127.0.0.1:1313`) is unreachable, the
decorated level is exported as a `.gmd` file into the session's `ausgabe` folder
instead of erroring out. Adds a 1.2 s TCP reachability probe, a real-object filter
(`gueltigeObjekte`) so header-only level strings are rejected, and a renderer branch
that reports the export and refreshes the file list.

Apply with `tools/apply-patches.ps1`, verify with `node --check` + `tools/test-exportiere.mjs`.
The license gate is untouched — see `docs/LICENCIA-AUDITORIA.md`.
