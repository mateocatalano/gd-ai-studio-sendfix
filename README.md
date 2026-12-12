# GD AI Studio — Send to GD sin Geometry Dash

Parche que permite sacar el nivel decorado de la app **sin tener Geometry Dash abierto**:
en lugar de fallar contra el editor, el nivel se exporta como `.gmd` en la sesión, listo
para importar en GD.

Repo temporal: se autodestruye en la fecha de `DELETE_AT` (9 h desde su creación).

---

## Implementar (1 comando)

```powershell
powershell -ExecutionPolicy Bypass -File tools\apply-patches.ps1 -AppDir "<...>\resources\app"
```

o:

```cmd
apply.cmd "<...>\GD AI Studio\resources\app"
```

Respalda a `*.bak-sendfix`, aplica, normaliza CRLF y valida con `node --check`.
Idempotente. Revertir con `-Restore`.

**Para un agente:** leer sólo [`AGENT.md`](AGENT.md) — tiene el comando, la verificación
esperada y el contrato de datos en ~60 líneas.

## Verificar

```powershell
node tools\test-exportiere.mjs --app "<...>\resources\app"
```

12 comprobaciones, sin Electron y sin GD. Debe terminar en `TODO OK`.

## Comportamiento después del parche

| Situación | Antes | Ahora |
|---|---|---|
| Switch live apagado | error | exporta `.gmd` (`live-deaktiviert`) |
| GD cerrado / editor no responde | espera 60 s y falla | exporta `.gmd` (`editor-nicht-erreichbar`) |
| Conexión cae a mitad del envío | excepción, trabajo perdido | exporta `.gmd` (`verbindung-verloren: ...`) |
| Editor conectado | envía en vivo | envía en vivo (sin cambios) |
| Nivel vacío / sólo cabecera | podía "pasar" | rechazado, no sobrescribe nada |

El archivo queda en `sessions\<id>\files\ausgabe\<stem>-gd.gmd`. En el renderer aparece:

```
Editor not connected (<grund>). Level exported as <archivo> - <n> objects.
Import that file in GD (Level > Import).
```

## Estructura

```
AGENT.md                 instrucciones para un agente (leer esto primero)
apply.cmd                wrapper de un comando
patches/                 los tres diffs (git apply)
tools/apply-patches.ps1  aplica + respalda + valida (parches embebidos)
tools/test-exportiere.mjs prueba aislada, sin Electron ni GD
tools/asar_peek.mjs      listar/extraer app.asar sin Electron
docs/CONTEXTO.md         diagnóstico, trampas de CRLF, estado de pruebas
docs/PATCHES.md          código literal de cada bloque (vía manual)
docs/LICENCIA-AUDITORIA.md  hashes: la licencia está intacta
docs/VIDEO-Y-SHADER.md   cómo se generó el demo y el shader
```

## Notas

- **UTF-8 sin BOM** y **CRLF**: el proyecto usa CRLF y `String.Replace` multilínea
  falla en silencio; por eso los parches se aplican con `git apply --ignore-whitespace`.
- La licencia **no** fue modificada: `lib/lizenz*.js`, `lib/schluessel*` y `package.json`
  son idénticos byte a byte al `app.asar` original (ver `docs/LICENCIA-AUDITORIA.md`).
- Reiniciar el proceso principal tras aplicar (`Ctrl+R` sólo recarga el renderer).
- Pendiente de prueba real: envío en vivo `ADD_OBJECTS` con ~12.000 objetos (requiere GD).

---

## English

Patch that lets GD AI Studio hand the decorated level to Geometry Dash **without the
editor running**, by exporting a `.gmd` file into the session instead of failing on the
WebSocket send. Apply with `tools\apply-patches.ps1`, verify with
`tools\test-exportiere.mjs`, revert with `-Restore`. See `AGENT.md` for the
one-command path and the data contract.
