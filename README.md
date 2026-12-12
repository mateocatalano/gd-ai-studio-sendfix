# GD AI Studio — parche de envío + diseño nuevo

Dos cosas en un repo temporal:

1. **Parche**: que la app pueda "Send to GD" **sin Geometry Dash instalado**, exportando el
   nivel decorado como `.gmd` en la sesión.
2. **Diseño nuevo**: el rediseño de la interfaz (sidebar, barra de estado, panel de estilos,
   preview) tal como quedó aplicado en la copia `GD AI Studio`, con el brief, los mockups y
   el snapshot completo de trabajo.

> Repo temporal: se autodestruye en la fecha de `DELETE_AT` (9 h desde su creación).

---

## Disculpas

Me pediste subir el diseño nuevo y subí sólo el parche técnico. El repo quedó con
documentación del arreglo de envío y herramientas, pero **sin la interfaz**: ni el
`styles.css` nuevo, ni el `index.html`, ni el brief de rediseño, ni el snapshot de
`ui-live`. Eso hizo que el otro agente no tuviera nada que mirar y tuviera que pedir
"subí la carpeta ui-live, aunque sea en zip".

Fue un error de alcance, no un olvido de último momento: interpreté "todo" como "todo lo
del parche". Está corregido en este commit — el diseño está completo, explicado archivo
por archivo, y también empaquetado en un zip por si el cliente que lo lee no puede bajar
carpetas.

---

## Para un agente: leé `AGENT.md`

`AGENT.md` tiene las dos tareas separadas (parche y diseño), con comandos exactos,
verificación esperada y contrato de datos. Es el único archivo necesario para implementar.

---

## 1. Parche de envío (1 comando)

```powershell
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir "<...>\resources\app"
```

o `apply.cmd "<...>\GD AI Studio\resources\app"`.

Respalda a `*.bak-sendfix`, aplica los diffs con `git apply --ignore-whitespace`, normaliza
a CRLF y valida con `node --check`. Idempotente. `-Restore` revierte.

Verificar:

```powershell
node tools\test-exportiere.mjs --app "<...>\resources\app"
```

12 comprobaciones, sin Electron y sin GD. Debe terminar en `TODO OK`.

| Situación | Antes | Ahora |
|---|---|---|
| Switch live apagado | error | exporta `.gmd` (`live-deaktiviert`) |
| GD cerrado / editor no responde | espera 60 s y falla | exporta `.gmd` (`editor-nicht-erreichbar`) |
| Conexión cae a mitad | excepción, trabajo perdido | exporta `.gmd` (`verbindung-verloren: ...`) |
| Editor conectado | envía en vivo | envía en vivo (sin cambios) |

---

## 2. El diseño nuevo

### Qué es

Rediseño de la interfaz del renderer: sidebar de sesiones, barra superior con estado del
modelo y del editor, panel de estilos con tarjetas, área de preview y la línea de sistema
del chat. Está **aplicado y funcionando** en la copia `GD AI Studio`; en `GD-AI-Studio-fresh`
sigue el diseño viejo (comparación de tamaños abajo).

### Dónde está en este repo

| Ruta | Qué es | Tamaño |
|---|---|---|
| `design/renderer/styles.css` | hoja de estilos nueva completa | 93.283 B |
| `design/renderer/index.html` | marcado nuevo (paneles, ids, estructura) | 31.118 B |
| `design/renderer/particles.js` | fondo de partículas que usa el diseño nuevo | 14.831 B |
| `design/renderer/app.js` | lógica del renderer (incluye la rama `EXPORT_GMD`) | 162.252 B |
| `design/BRIEF.md` | brief de rediseño del sidebar (el pedido original) | 19.460 B |
| `design/mockups/ui-demo.html` | mockup autónomo: se abre en el navegador, sin Electron | 24.522 B |
| `design/mockups/ui-lab.html` | variante del layout probada en el laboratorio | 29.711 B |
| `design/mockups/geo-mock.js` | backend falso (`window.geo`) para previsualizar sin la app | 13.534 B |
| `design/ui-live/` | snapshot completo de trabajo (71 archivos, 1,28 MB) | — |
| `design/ui-live.zip` | el mismo snapshot en un solo archivo | 664 KB |

`design/ui-live/` es la copia que se usó para grabar el video demo: `app/lib` + `app/renderer`
completos, con `demo-mock.js` en lugar de la lógica real. Es lo que el otro agente pedía como
"la carpeta ui-live".

### Por qué también un zip

Git no guarda carpetas: guarda archivos con su ruta. Subir "una carpeta" es subir 71 archivos
sueltos, y algunos clientes o agentes no pueden recorrer árboles grandes ni descargar
recursivamente. El zip es un atajo de una sola descarga; los archivos individuales están
igual de disponibles. Nada queda sólo dentro del zip.

### Cómo verlo sin instalar nada

Abrir `design/mockups/ui-demo.html` en un navegador. Es autónomo (HTML + CSS + JS en un
archivo) y muestra el layout, los paneles y el estado del sistema tal como se ven en la app.

Para verlo dentro de la app real: `design/renderer/` va en `<app>\renderer\`.

### Cómo aplicarlo a una copia

```powershell
$dst = "<...>\resources\app\renderer"
Copy-Item design\renderer\index.html   "$dst\index.html"   -Force
Copy-Item design\renderer\styles.css   "$dst\styles.css"   -Force
Copy-Item design\renderer\particles.js "$dst\particles.js" -Force
Copy-Item design\renderer\app.js       "$dst\app.js"       -Force
```

Reiniciar la app. `Ctrl+R` alcanza para ver cambios sólo de CSS/HTML, pero `app.js` se
recarga con el renderer; si algo no aparece, cerrar y abrir.

> Ojo: `design/renderer/app.js` es el de la copia `GD AI Studio`, que **ya incluye** el
> parche de envío. Si aplicás el diseño a `fresh`, aplicá también el parche, o copiá sólo
> `index.html` / `styles.css` / `particles.js` y dejá su `app.js`.

### Estado por copia

| Archivo | `GD AI Studio` (nuevo) | `GD-AI-Studio-fresh` (viejo) |
|---|---|---|
| `renderer/styles.css` | 93.283 B | 61.998 B |
| `renderer/index.html` | 31.118 B | — |
| `renderer/particles.js` | 14.831 B | 14.800 B |
| `renderer/app.js` | 162.252 B | 139.912 B |

### Qué cambia visualmente (resumen)

- Sidebar de sesiones con lista agrupada, contador y estado activo más marcado.
- Barra superior: modelo seleccionado, indicador live (pill), estado del editor.
- Panel de estilos: tarjetas por categoría en vez de lista plana.
- Preview con chip de nivel y acciones al costado.
- Línea de sistema del chat unificada (`systemLine`), usada también por el aviso de export.
- Fondo de partículas con el shader actualizado (ver `docs/VIDEO-Y-SHADER.md`).

---

## Estructura del repo

```
AGENT.md                    instrucciones para un agente (leer primero)
README.md                   este archivo
apply.cmd                   wrapper de un comando para el parche
patches/                    los tres diffs del parche (git apply)
tools/apply-patches.ps1     aplica + respalda + valida (parches embebidos)
tools/test-exportiere.mjs   prueba aislada, sin Electron ni GD
tools/asar_peek.mjs         listar/extraer app.asar sin Electron
design/                     diseño nuevo (renderer, brief, mockups, snapshot, zip)
docs/CONTEXTO.md            diagnóstico, trampas de CRLF, estado de pruebas
docs/PATCHES.md             vía manual del parche
docs/LICENCIA-AUDITORIA.md  hashes: la licencia está intacta
docs/VIDEO-Y-SHADER.md      cómo se generó el demo y el shader
```

## Notas técnicas

- **UTF-8 sin BOM** y **CRLF**: el proyecto usa CRLF; `String.Replace` multilínea falla en
  silencio. Por eso los parches se aplican con `git apply --ignore-whitespace`.
- La licencia **no** fue modificada: `lib/lizenz*.js`, `lib/schluessel*` y `package.json`
  son idénticos byte a byte al `app.asar` original (`docs/LICENCIA-AUDITORIA.md`).
- Reiniciar el proceso principal tras aplicar el parche (`Ctrl+R` sólo recarga el renderer).
- Pendiente de prueba real: envío en vivo `ADD_OBJECTS` con ~12.000 objetos (requiere GD).

---

## English

Two deliverables: (1) a patch that lets GD AI Studio export the decorated level as a `.gmd`
file when the Geometry Dash editor is not reachable, and (2) the new renderer design
(`design/renderer/*`) as applied in the `GD AI Studio` build, with the redesign brief,
standalone mockups, a full working snapshot (`design/ui-live/`) and the same snapshot as a
zip. Apply the patch with `tools\apply-patches.ps1`, verify with
`tools\test-exportiere.mjs`; the design is plain files you can copy into
`resources\app\renderer`. `AGENT.md` has the one-command paths.

Apology, in short: the first upload included only the patch and left the design out, which
is why the other agent had to ask for the `ui-live` folder. It is included now, in files and
as a zip.
