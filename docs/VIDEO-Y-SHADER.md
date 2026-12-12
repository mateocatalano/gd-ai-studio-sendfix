# Video demo y shader del fondo

No forma parte del parche de envío, pero se incluye porque es parte de lo que se produjo
en la misma sesión y explica cómo se generó el material de presentación.

---

## 1. Video demo 1080p30 con SFX

Archivo final: `gd-ai-studio-live-1080p30-sfx.mp4`

| Propiedad | Valor |
|---|---|
| Resolución | 1920×1080 |
| FPS | 30 |
| Duración | 41,6 s |
| Tamaño | 21.103.606 B (≈21,1 MB) |
| Video | H.264, crf 24 |
| Audio | AAC 192 kbps estéreo |
| Loudness | −16,0 LUFS integrado |
| Pico | −0,5 dB |

Pipeline en tres pasos:

1. **Render sin audio** (`render-live.mjs`) → 45,6 s de video mudo.
2. **Mux del audio** (`mix-audio.mjs`) → `-af apad -t 45.6 -c:v copy`.
3. **Normalización** → pase `loudnorm=I=-16:TP=-1.5:LRA=11` y recorte final `-t 41.6 -c copy`.

### Captura

`Page.startScreencast` sobre Chrome con CDP crudo (sin Playwright ni Puppeteer):

```js
Page.startScreencast({ format: "jpeg", quality: 82, maxWidth: 1600, maxHeight: 900, everyNthFrame: 1 })
// por cada frame:
Page.screencastFrameAck({ sessionId })
```

Los frames llegan en **píxeles CSS** (1600×900) sin importar `deviceScaleFactor`.
El escalado a 1080p se hace en ffmpeg con Lanczos:

```
-vf scale=1920:1080:flags=lanczos
```

### Errores que hay que evitar

| Síntoma | Causa | Solución |
|---|---|---|
| WAV que crece sin límite | `asetpts=N/SR/TB` en el filtergraph | quitar ese filtro |
| audio mudo después de 1,85 s | `apad=whole_dur=DUR` **dentro** del grafo | `-af apad -t DUR` en la salida |
| video de 36,57 s en vez de 41,6 | `-shortest` | quitar `-shortest` |
| `moov atom not found` | disco lleno al escribir el mux | liberar espacio; evitar `+faststart` |
| captura a 5,3 fps | `Page.captureScreenshot` en bucle | usar screencast |

### Estructura de la escena

La UI que se muestra es una réplica (`ui-live/renderer/demo-mock.js`) que respeta los
mismos `id` que la app real — `#input`, `#btn-send`, `#styles-panel`, `#time-slider`,
`#preview-area`, `#chat`, `#session-list`, `#model-toggle`, `#live-pill` — para que los
eventos y el layout sean idénticos.

Secuencia: chat → panel de estilos → prompt → respuesta → Import GD → preview
(«Black & White Tech» 1200×720) → Send to GD → OUTPUT png.

Efectos de sonido con onsets verificados por `silencedetect`:
0,30 · 5,01 · 5,76–14,6 (cama de tecleo, −20 dB) · 15,14 · 27,40 · 29,55 · 31,79 · 34,95 s.

---

## 2. Shader del fondo

Archivo: `bg-shader.html` (15.654 B), autónomo, sin dependencias.

Las tres fuentes de shader se copiaron **verbatim** de `renderer/particles.js`:

- `VERT_SRC` — quad de pantalla completa.
- `FIELD_FRAG_SRC` — campo de ruido con celdas y halftone.
- `MAIN_FRAG_SRC` — composición, rampas de color y presencia.

Se montaron en un HTML con WebGL 2 + un FBO para el campo, más un loop de render propio.

### Parámetros (query string)

| Parámetro | Efecto |
|---|---|
| `?blue=6` | segundos de fase azul al inicio |
| `?fade=2` | duración del cruce a multicolor |
| `?t=12.5` | congelar en un instante (sin animación) |
| `?rec=1&dur=12` | grabar un webm (vp9, 12 Mbps) de `dur` segundos |
| `?dark=0` | fondo claro en vez de oscuro |
| `?speed=` | multiplicador de velocidad |
| `?reach=` | alcance del campo |
| `?intensity=` | intensidad del brillo |
| `?stretch=` | estiramiento horizontal del patrón |
| `?cell=` | tamaño de celda del halftone |
| `?dpr=` | device pixel ratio forzado |

### API

```js
window.__bg.render(segundos)  // renderiza un instante exacto (determinista)
window.__bg.canvas            // el <canvas>
window.__bg.setTime(segundos) // igual que render, sin repintar de inmediato
```

Verificado con Chrome headless: `t=4` → azul plano; `t=10` → multicolor.

```bash
chrome --headless=new --virtual-time-budget=3000 \
  --screenshot=shot.png "file:///.../bg-shader.html?t=10"
```
