# PROMPT PARA GEMINI — Rediseño de la sidebar de "GD AI Studio"

Actuá como **ingeniero front-end senior** especializado en apps de escritorio Electron y en UIs de chat tipo ChatGPT/Claude. Te paso el contexto COMPLETO de una app real. Quiero que **rediseñes por completo la barra lateral de sesiones (sidebar izquierda)**, que hoy es una lista plana y fea, y la conviertas en una sidebar moderna, agrupada, buscable y con acciones por chat, sin romper el resto de la app.

No inventes APIs ni frameworks. Todo es **HTML + CSS + JavaScript vanilla (ES modules)**, sin build step. Devolveme código listo para pegar.

---

## 1) Qué es la app

"GD AI Studio" es una app de escritorio **Electron** (Electron 33) para crear/decorar niveles de Geometry Dash con ayuda de IA. Es un clon/derivado de una app comercial. Tiene:

- **Renderer sandboxeado** (`contextIsolation: true, sandbox: true`): **NO tiene Node, NO puede usar `require`, NO hay acceso a `fs`**. Todo pasa por un puente `window.geo` expuesto desde `preload.cjs` vía `contextBridge` → `ipcRenderer.invoke(...)` → handlers en `main.js`.
- **Layout de 3 columnas tipo IDE**: `Sessions` (izquierda) · `Chat` (centro) · `Preview` (derecha), con rails colapsables y splitters arrastrables.
- **Sin frameworks**: nada de React/Vue/Svelte. HTML directo, CSS con variables, JS con `document.createElement` y `innerHTML` controlado.

### Árbol de archivos relevante
```
resources/app/
├─ preload.cjs                (expone window.geo)
├─ main.js                    (IPC, userData, arranque de motores)
├─ lib/
│  └─ sessions.js             (persistencia de sesiones en disco)
└─ renderer/
   ├─ index.html              (DOM)
   ├─ styles.css              (todo el estilo, 2804 líneas)
   ├─ app.js                  (lógica, 3395 líneas, ES module)
   ├─ markdown.js             (render de respuestas IA)
   ├─ modellwahl.js
   └─ ...
```

---

## 2) Cómo se comunican las sesiones (API real disponible)

En `preload.cjs` se expone `window.geo`. Para sesiones:

```js
geo.sessions.list()                 // -> Promise<Session[]>  (ordenadas por `updated` DESC)
geo.sessions.active()               // -> Promise<Session|null>
geo.sessions.setActive(id)          // cambia la sesión activa
geo.sessions.create()               // crea "New session" y la deja activa -> Session
geo.sessions.update(id, patch)      // merge de campos, actualiza `updated` -> Session
geo.sessions.delete(id)             // borra el .json del disco
geo.sessions.rename(id, title)      // renombra (marca como renombrada por el usuario)
geo.sessions.autoTitle(id, text)    // auto-título con el primer mensaje (corta a 40 chars)
```

### Shape REAL de una sesión (en disco, JSON)
```json
{
  "id": "abc123",
  "title": "New session",
  "created": "2026-12-10T12:00:00.000Z",
  "updated": "2026-12-10T12:34:56.000Z",
  "messages": [ { "role": "user|ai|system|image", "text": "...", "time": 1730000000000, "kind": "..." } ],
  "level": null,
  "version": 1
}
```
Campos que la app agrega en runtime según uso: `model` (objeto `{providerID, modelID}`), `arbeit` (progreso), `opencode`/`claude` (IDs de sesión del motor), `previewViewport`, etc.
**El orden de la lista lo da `updated` DESC** (la última tocada primero). `title` por defecto es `"New session"` (o `"Neue Sitzung"` en alemán) y `autoTitle` lo reemplaza con los primeros 40 chars del primer mensaje.

---

## 3) Código ACTUAL de la sidebar (esto es lo que hay que reemplazar)

### 3.1 HTML actual (`renderer/index.html`, líneas 23-30)
```html
<div class="shell" id="shell">
  <button class="rail rail-left" id="rail-sessions" title="Expand sessions">›<span>Sessions</span></button>
  <aside class="col sessions" id="sessions-col">
    <div class="col-head"><h2>Sessions</h2><button class="col-toggle" id="btn-collapse-sessions" title="Collapse sessions">‹</button></div>
    <button id="btn-new-session">+ New session</button>
    <ul id="session-list" role="list"></ul>
  </aside>
  <div class="splitter v" data-split="sessions" title="Drag to resize width"></div>
  <!-- ... chat y preview ... -->
</div>
```

### 3.2 JS actual (`renderer/app.js`)

Estado global relevante:
```js
let activeSession = null;
let userHasRenamed = false;
let streaming = false;
```

Render de la lista (líneas 168-189):
```js
function renderSessions(list) {
  els.sessionList.innerHTML = "";
  for (const s of list) {
    const li = document.createElement("li");
    li.className = "session-item" + (s.id === activeSession.id ? " active" : "");
    li.innerHTML = `
      <span class="title">${escapeHtml(s.title)}</span>
      <span class="muted">${(s.messages.length || 0)} message${s.messages.length !== 1 ? "s" : ""}</span>
      <span class="del" title="Delete">🗑</span>
    `;
    li.addEventListener("click", (ev) => {
      if (ev.target.closest(".del")) { ev.stopPropagation(); deleteSession(s.id); return; }
      switchSession(s.id);
    });
    li.addEventListener("dblclick", () => renameSession(s.id));
    els.sessionList.appendChild(li);
  }
}
```

Handlers (líneas 604-669):
```js
async function switchSession(id) {
  if (streaming) return;
  stopPlay();
  activeSession = await geo.sessions.active();
  if (activeSession.id !== id) {
    await geo.sessions.setActive(id);
    activeSession = await geo.sessions.active();
  }
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
  userHasRenamed = false;
}

async function newSession() {
  if (streaming) { systemLine("Finish or stop the current task first."); return; }
  stopPlay();
  await geo.sessions.create();
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
  els.input.focus();
}

async function deleteSession(id) {
  if (streaming) return;
  const ok = confirm("Delete this session?");
  if (!ok) return;
  await geo.sessions.delete(id);
  const list = await geo.sessions.list();
  if (!list.length) { await geo.sessions.create(); }
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
}

async function renameSession(id) {
  if (streaming) return;
  const s = await geo.sessions.active();
  const neu = await frageText("Rename chat", s.title);   // window.prompt NO existe en Electron
  if (neu === null) return;
  const trimmed = neu.trim();
  if (!trimmed) return;
  await geo.sessions.rename(id, trimmed);
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
}
```

Notas:
- `els.sessionList`, `els.btnNew`, `els.chat`, `els.input` etc. se resuelven con un mapa `els` al inicio de `app.js` a partir de IDs.
- Existe `escapeHtml(s)` y **hay que usarlo** para cualquier título que se inserte con `innerHTML`.
- Existe un helper `frageText(titulo, valorInicial)` para pedir texto (porque `window.prompt` no funciona). **Para el rediseño, mejor evitarlo** e implementar edición inline.
- `streaming` bloquea cambiar/borrar/renombrar mientras la IA responde.

### 3.3 CSS actual (`renderer/styles.css`, líneas 247-391)
```css
.sessions {
  width: var(--w-sessions);
  min-width: 0;
  background: var(--bg);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  padding: var(--space-3);
}
.col-head { display:flex; align-items:center; justify-content:space-between; margin-bottom: var(--space-3); }
.col-head h2 { font-size:.8rem; font-weight:600; text-transform:uppercase; letter-spacing:.08em; color:var(--text-dim); }
.col-toggle { background:transparent; border:1px solid var(--border); color:var(--text-dim); width:28px; height:28px; border-radius:var(--radius-sm); display:flex; align-items:center; justify-content:center; }
#btn-new-session { width:100%; padding:var(--space-2) var(--space-3); background:var(--panel); border:1px solid var(--border); color:var(--text); border-radius:var(--radius-md); margin-bottom:var(--space-3); font-size:.9rem; font-weight:500; }
#session-list { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:var(--space-2); flex:1; overflow-y:auto; }
.session-item { padding:var(--space-2) var(--space-3); border:1px solid var(--border); border-radius:var(--radius-md); background:var(--panel); cursor:pointer; display:flex; flex-direction:column; gap:var(--space-1); }
.session-item:hover { border-color:var(--border-strong); background:var(--panel-strong); }
.session-item.active { border-color:var(--accent); background:var(--panel-strong); box-shadow:0 0 0 1px var(--accent), 0 0 12px var(--glow-blue); }
.session-item .title { font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:.875rem; }
.session-item .muted { font-size:.72rem; color:var(--text-dim); }
.session-item .del { color:var(--error); opacity:.5; margin-left:var(--space-2); font-size:1rem; background:none; border:none; padding:0; cursor:pointer; }
.session-item .del:hover { opacity:1; }
```

### 3.4 Variables de tema (`:root`, líneas 46-78)
```css
:root{
  --bg:#050508; --bg-2:#0a0a10;
  --panel:rgba(15,15,22,.66); --panel-strong:rgba(15,15,22,.88);
  --border:rgba(255,255,255,.08); --border-strong:rgba(255,255,255,.14);
  --text:#f5f5f7; --text-dim:#86869b;
  --accent:#007aff; --accent-hover:#0a84ff;
  --glow-blue:rgba(0,122,255,.35); --glow-purple:rgba(155,89,255,.25);
  --success:#30d158; --error:#ff453a;
  --radius-sm:8px; --radius-md:12px; --radius-lg:16px; --radius-xl:24px; --radius-pill:999px;
  --space-1:4px; --space-2:8px; --space-3:12px; --space-4:16px; --space-5:20px; --space-6:24px; --space-8:32px; --space-10:40px; --space-12:48px;
  --transition-fast:120ms ease; --transition-base:180ms ease;
  --header-h:46px;
}
/* En otro bloque (líneas 1584-1585): */
:root { --w-sessions: 260px; --w-preview: 420px; }
```

---

## 4) Por qué la sidebar actual es mala (diagnóstico honesto)

1. **Lista plana**: solo tarjetas apiladas por `updated`, sin agrupar por fecha (Hoy / Ayer / 7 días / Anteriores).
2. **Sin búsqueda**: con 30+ chats es imposible encontrar nada.
3. **Acciones escondidas**: renombrar solo con **doble clic** (nadie lo descubre); borrar con un 🗑 diminuto y un `confirm()` nativo feo.
4. **Sin favoritos/pin**: no se puede fijar un chat importante arriba.
5. **Sin menú contextual** ni acciones por hover (renombrar, duplicar, exportar, borrar).
6. **Estado activo chillón**: borde+glow azul completo en la tarjeta; se ve pesado.
7. **No muestra fecha/hora real** ni preview del último mensaje; solo "N messages".
8. **Sin empty state** para búsqueda sin resultados.
9. **Sin navegación por teclado** (↑/↓/Enter/F2/Delete).
10. **Sin dense mode**: cada tarjeta ocupa mucho alto vertical; con muchas sesiones se hace eterno el scroll.
11. **Sin indicador de "en curso"** (streaming) por sesión.
12. **Sin accesibilidad**: no usa `aria-current`, los ítems no son enfocables por teclado.

---

## 5) Objetivo del rediseño

Convertir la sidebar en algo **al nivel de ChatGPT / Claude**:

### 5.1 Estructura visual (de arriba a abajo)
1. **Header**: título "Chats" + botón colapsar (el `#btn-collapse-sessions` actual).
2. **Botón "New chat"** (ancho completo, destacado, con icono `+`). Mantener el ID `#btn-new-session`.
3. **Buscador**: input con icono de lupa, placeholder "Search chats…", botón "×" para limpiar. Filtra por título **y** por texto de mensajes (case-insensitive, sin acentos).
4. **Lista agrupada por fecha** con headers pegajosos (sticky):
   - **Pinned** (si hay favoritos, siempre arriba).
   - **Today / Hoy**
   - **Yesterday / Ayer**
   - **Previous 7 days / Últimos 7 días**
   - **Older / Anteriores**
5. **Cada ítem (fila densa)**:
   - Título (1 línea, ellipsis).
   - Subtítulo sutil: fecha/hora relativa + `N msgs` (ej. "2h · 12 msgs").
   - **Acciones al hover** (esquina derecha): 📌 pin/star, ✏️ rename, 🗑 delete. Nada de doble clic obligatorio.
   - **Menú "⋯"** opcional con: Rename, Pin/Unpin, Duplicate (si es trivial), Delete.
   - Indicador de activo discreto: **barra vertical accent a la izquierda** + fondo `--panel` (sin glow exagerado).
   - Si la sesión está en streaming: puntito pulsante.
6. **Empty state**: cuando el filtro no devuelve nada → "No chats found" + botón "Clear search".
7. **Footer** opcional: contador de chats.

### 5.2 Comportamiento / interacción
- **Click** en fila → `switchSession(id)`.
- **Renombrar inline**: al pulsar ✏️ o F2, el título se vuelve un `<input>`; Enter/blur guarda con `geo.sessions.rename(id, val)`; Escape cancela. No uses `frageText`.
- **Borrar sin modal nativo**: al pulsar 🗑, la fila entra en modo "Delete? [Yes] [Cancel]" inline (o un pequeño popover), y solo si confirma llama a `deleteSession`.
- **Pin/Unpin**: persiste con `geo.sessions.update(id, { pinned: !s.pinned })`. Los pinned se ordenan primero. (El backend hace merge del patch y actualiza `updated`; aceptable.)
- **Búsqueda**: filtra en cliente sobre la lista ya cargada. Para buscar en mensajes, usa `s.messages.some(m => (m.text||"").toLowerCase().includes(q))`. Normaliza acentos con `.normalize("NFD").replace(/\p{Diacritic}/gu,"")`.
- **Agrupado por fecha**: usa `s.updated` (ISO). Compara con el inicio del día local.
- **Teclado**: ↑/↓ mueve foco entre filas, Enter abre, F2 renombra, Delete borra (con confirm inline), `/` enfoca el buscador.
- **Accesibilidad**: `role="list"`, filas con `tabindex="0"`, `aria-current="true"` en la activa.
- **Colapso**: respetar `#btn-collapse-sessions` y `#rail-sessions` existentes (ya hay lógica de `.shell.sessions-collapsed`). No rompas eso.
- **Streaming**: mientras `streaming === true`, deshabilitar acciones destructivas (igual que hoy), pero permitir ver.

### 5.3 Estética
- Fila **densa** (~44-52px), no tarjeta gorda.
- Separadores sutiles, no bordes en cada ítem.
- Hover con `--panel`, activo con barra `--accent` de 2-3px.
- Tipografía: título 0.85rem/600, subtítulo 0.72rem `--text-dim`.
- Sticky group headers con fondo `--bg` y blur.
- Scrollbar fina y oscura (usar `scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;`).
- Animaciones suaves (`--transition-fast`), nada recargado.
- Iconos: **SVG inline** (16px), no emojis. Definí un pequeño set: search, plus, pin, pencil, trash, more, close, chevron.

---

## 6) Restricciones técnicas (IMPORTANTES)

1. **Vanilla JS + ES modules**. Nada de librerías, nada de npm, nada de React.
2. **No tocar** `preload.cjs` ni `main.js` ni `lib/sessions.js`: usá solo la API `window.geo.sessions.*` ya existente.
3. **No romper** los IDs/clases de los que depende `app.js`:
   - `#sessions-col`, `#session-list`, `#btn-new-session`, `#btn-collapse-sessions`, `#rail-sessions`, `[data-split="sessions"]`.
   - La lógica de colapso usa `.shell.sessions-collapsed` y clases/IDs existentes.
4. **Seguridad**: nunca insertes `s.title` sin escapar. Usá `escapeHtml()` o `textContent`. No metas HTML de la sesión sin sanitizar.
5. **Persistencia**: solo con `geo.sessions.*`. No inventes endpoints.
6. **No cambiar** el shape de sesión; campos nuevos como `pinned` se agregan vía `update(id, {pinned})` (merge).
7. **El renderer no tiene Node**: no `require`, no `fs`, no `process`.
8. **Multi-idioma**: la app mezcla inglés/alemán; usá textos en **inglés** para la UI (consistente con "Sessions"/"New session").
9. **Funciones existentes**: podés reemplazar `renderSessions` y `renameSession`; mantené `switchSession`, `newSession`, `deleteSession`, `updateTitle` funcionando (podés ajustarlas si hace falta, pero no rompas su contrato).
10. **No reescribas el resto de la app**. Solo la sidebar y lo mínimo conectado.

---

## 7) Qué quiero que me devuelvas (formato de entrega)

Entrega **tres bloques completos y listos para pegar**:

### (A) `renderer/index.html` — reemplazo del bloque `<aside class="col sessions" ...> ... </aside>` completo
Con la nueva estructura: header, botón new, buscador, contenedor de grupos, empty state. Conservá los IDs obligatorios.

### (B) `renderer/app.js` — reemplazo de las funciones de sidebar
Incluí:
- El nuevo `renderSessions(list)` (con agrupado, búsqueda, render de filas, hover actions, pin, inline rename, confirm inline de borrado, teclado, accesibilidad).
- Funciones auxiliares necesarias (`groupSessionsByDate`, `normalizeText`, `relativeTime`, `buildSessionRow`, `startInlineRename`, `confirmInlineDelete`, `togglePin`, etc.).
- El wiring de eventos del buscador y del teclado.
- Todo autocontenido, sin dependencias nuevas, usando `escapeHtml`, `geo.sessions.*`, `switchSession`, `newSession`, `deleteSession`, `updateTitle`, `els.*`.

### (C) `renderer/styles.css` — bloque CSS nuevo para la sidebar
Reemplazo del bloque `.sessions … .session-item .del:hover` (líneas 247-391) + lo que agregues (search, groups, row, actions, empty state, scrollbar, responsive). Usá **las variables de tema existentes** (`--bg`, `--panel`, `--border`, `--accent`, `--space-*`, `--radius-*`, `--transition-fast`). Nada de colores hardcodeados fuera de la paleta.

Además, agregá al final:
- **Lista de cambios** (qué reemplaza a qué, y dónde insertarlo).
- **Notas de integración** (si algo depende de `els.*` o de IDs).
- **Casos borde** que cubriste (títulos larguísimos, 0 sesiones, búsqueda sin resultados, streaming activo, sesión recién creada sin título, fechas viejas).

---

## 8) Criterios de aceptación

- [ ] La sidebar se ve claramente más moderna y densa que antes (tipo ChatGPT/Claude).
- [ ] Buscador funcional por título y contenido de mensajes, con limpiar y empty state.
- [ ] Agrupación por **Pinned / Today / Yesterday / Previous 7 days / Older**, con headers sticky.
- [ ] Acciones visibles al hover: pin, rename inline, delete con confirm inline (sin `confirm()` nativo).
- [ ] Pin persistente y ordenado arriba.
- [ ] Navegación completa por teclado (↑/↓/Enter/F2/Delete, `/` busca).
- [ ] Item activo con barra accent discreta; `aria-current` correcto.
- [ ] Todo títulos escapados; sin inyección de HTML.
- [ ] No rompe colapsar/expandir, ni cambiar de sesión, ni el streaming.
- [ ] Funciona con 0, 1, 10 y 100 sesiones sin romperse.
- [ ] Solo usa `window.geo.sessions.*`; cero dependencias nuevas.

---

## 9) Contexto extra útil

- La app también tiene un menú de modelos custom (buscador + filtro Free) y un panel Preview a la derecha; **no los toques**.
- El botón "New session" crea una sesión vacía y le pone foco al textarea (`els.input.focus()`).
- `updateTitle(title)` actualiza el `<h1 id="session-title">` y `document.title`.
- `renderChat`, `renderFiles`, `scrollChat`, `showLevelChip`, `updateModelDropdown` ya existen y se llaman después de cambiar de sesión.
- `streaming` es un booleano global; las acciones destructivas ya lo respetan.
- La app persiste la sesión activa en el proceso main (`setActive`), no en localStorage.

Empezá directamente con el código. Si algo del contexto es ambiguo, **asumí la opción más razonable y seguí** (no me hagas preguntas). Priorizá que compile y se vea bien.
