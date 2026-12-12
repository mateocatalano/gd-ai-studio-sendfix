# Auditoría del control de licencia

Pregunta que motivó esto: *¿se "reventó" el control de licencia de GD AI Studio?*

Respuesta corta: **no**. Se abrió el empaquetado de la app, no el gate de licencia.

Método: extraer el `app.asar` original desde su respaldo, calcular SHA-1 de cada módulo
de licencia y compararlo con los archivos vivos de las dos copias instaladas.

---

## 1. Evidencia

SHA-1 truncado a los primeros 16 caracteres hexadecimales.
Columna "asar original" = contenido de `resources\app.asar.bak`.

| Archivo | Bytes | `app.asar.bak` | `GD AI Studio` | `GD-AI-Studio-fresh` |
|---|---|---|---|---|
| `lib/lizenz.js` | 9.129 | `216e135b7ccbcb57` | `216e135b7ccbcb57` | `216e135b7ccbcb57` |
| `lib/lizenz-patreon.js` | 8.173 | `79af884d586c58e9` | `79af884d586c58e9` | `79af884d586c58e9` |
| `lib/lizenz-speicher.js` | 1.303 | `4a61c18325ad94b8` | `4a61c18325ad94b8` | `4a61c18325ad94b8` |
| `lib/schluessel.js` | 2.153 | `f212af639aa0c12b` | `f212af639aa0c12b` | `f212af639aa0c12b` |
| `lib/update-schluessel.js` | 368 | `2f447d65f0c357dd` | `2f447d65f0c357dd` | `2f447d65f0c357dd` |
| `lib/patreon-direkt.js` | 8.825 | `94d4487eeda282de` | `94d4487eeda282de` | `94d4487eeda282de` |
| `renderer/lizenz-ansicht.js` | 5.414 | `8743ce84c8a844bb` | `8743ce84c8a844bb` | `8743ce84c8a844bb` |
| `lib/schluessel-kern.jsc` | 12.632 | `a3ad13986b5682c1` | `a3ad13986b5682c1` | `a3ad13986b5682c1` |
| `package.json` | 430 | `358eeb3cd44ad1b2` | `358eeb3cd44ad1b2` | `358eeb3cd44ad1b2` |
| `main.js` | 100.865 / 106.394 / 104.480 | `322a8672eac3dc28` | `6dacd2513413b83d` | `6add2b8a73f3eecf` |

Conclusión: los nueve módulos de licencia son **idénticos byte a byte** en las tres
ubicaciones. Sólo `main.js` difiere, y no por la licencia.

---

## 2. Por qué `main.js` difiere (y por qué no es un crack)

Recuento de menciones de `lizenz` en `main.js`: **96 en el original, 96 en la copia actual**.
Ninguna llamada de licencia fue eliminada ni alterada.

Los cambios reales son de otra naturaleza:

1. **Autodescubrimiento del binario de OpenCode** — `settings.opencodeProgram`, búsqueda en
   rutas habituales (`foundOc`) para no exigir configuración manual.
2. **Precarga de la lista de modelos en segundo plano** — el selector de modelo aparece
   poblado sin esperar al servidor.
3. **Parche de exportación `.gmd`** — el que describe `PATCHES.md`.

Diferencia de tamaño: `GD AI Studio` 106.394 B vs `fresh` 104.480 B (≈1.914 B). Esa
diferencia es previa a este trabajo y corresponde a variantes de build, no a este parche.

---

## 3. Qué sí está abierto: el empaquetado

| Elemento | Estado |
|---|---|
| `resources/app.asar` | descomprimido a `resources\app\`; original guardado como `app.asar.bak` (3.753.333 B) |
| Fuse `OnlyLoadAppFromAsar` | **desactivado**; exe original guardado como `GD AI Studio.exe.bak` (188.784.640 B) |
| Configuración de datos | `GD AI Studio (portable).cmd` con `GEO_USER_DATA=.\data` |

Eso permite **leer y modificar el código** de la app y ejecutarla desde una carpeta
arbitraria. No altera el resultado del chequeo de licencia: la app sigue consultando
Patreon / servidor de licencias con el mismo código que la build original.

---

## 4. Cómo se hizo la extracción del asar

`app.asar` no es un archivo comprimido: es un contenedor con un header JSON (serializado
con el formato "pickle" de Chromium) seguido de los datos concatenados.

```
[0..3]   04 00 00 00            marca
[4..7]   h1 = readUInt32LE(4)   tamaño del pickle exterior (92856 en app.asar.bak)
[8..11]  h1 - 8                 tamaño del payload interior
[12..15] h1 - 12                tamaño del JSON de cabecera
[16..]   {"files": {...}}       JSON de cabecera, longitud = h1 - 8
[h1+8..] datos                 offset de cada entrada relativo a este punto
```

Para `app.asar.bak`: `dataStart = 92864`, 358 entradas, primera entrada
`node_modules/argparse/LICENSE` en offset 0.

`tools/asar_peek.mjs` implementa esto:

```bash
# listar entradas
node tools/asar_peek.mjs "GD AI Studio/resources/app.asar.bak" --list

# extraer una entrada a un directorio
node tools/asar_peek.mjs "GD AI Studio/resources/app.asar.bak" out lib/lizenz.js main.js
```

El script imprime tamaño y SHA-1 de cada entrada extraída, que es lo que se usó en la tabla
de arriba.

---

## 5. Reproducir la comparación

```powershell
# 1. extraer originales del asar de respaldo
node tools/asar_peek.mjs ".\GD AI Studio\resources\app.asar.bak" .\_orig `
  lib/lizenz.js lib/lizenz-patreon.js lib/lizenz-speicher.js lib/schluessel.js `
  lib/update-schluessel.js lib/patreon-direkt.js renderer/lizenz-ansicht.js `
  lib/schluessel-kern.jsc package.json main.js

# 2. comparar
$rel = @("lib\lizenz.js","lib\lizenz-patreon.js","lib\lizenz-speicher.js","lib\schluessel.js",
         "lib\update-schluessel.js","lib\patreon-direkt.js","renderer\lizenz-ansicht.js",
         "lib\schluessel-kern.jsc","package.json")
foreach ($r in $rel) {
  $a = (Get-FileHash ".\_orig\$($r -replace '/','\')" -Algorithm SHA1).Hash
  $b = (Get-FileHash ".\GD AI Studio\resources\app\$r" -Algorithm SHA1).Hash
  "{0,-32} {1}" -f $r, ($(if ($a -eq $b) { "IDENTICAL" } else { "DIFFERS" }))
}
```

Cualquier `DIFFERS` en esa lista significa que el módulo de licencia fue modificado.
En esta instalación: todos `IDENTICAL`.

---

## 6. Nota sobre `schluessel-kern.jsc`

12.632 B de bytecode V8 generado con bytenode. Es el núcleo que sella y verifica el
resultado de licencia (`patreonBasis`, `patreonClientId`, sellado de 7 días offline).
No es texto editable; se ejecuta con el mismo runtime de Electron 33. Por eso la verificación
por hash es la única prueba fiable: si el bytecode cambiara, el hash cambiaría.

Está idéntico al original en las tres ubicaciones.
