const VERT_SRC = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }
`;

const FIELD_FRAG_SRC = `
precision highp float;
uniform vec2 uRes;
uniform float uDpr, uTime, uFieldCell;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; }
  return v;
}

void main() {
  vec2 px = gl_FragCoord.xy * uFieldCell;
  vec2 res = uRes / uDpr;
  float t = uTime;
  vec2 p = (px - res * .5) / res.y;
  vec2 q = p + .08 * vec2(fbm(p * 2. + vec2(t * .05, 0.)),
                          fbm(p * 2. + vec2(3.1, -t * .04))) - .04;
  gl_FragColor = vec4(
    fbm(vec2(px.x / 240. + t * .05, t * .03)),
    fbm(vec2(px.x / 90. + t * .07, t * .05 + 3.)),
    fbm(q * 1.5),
    fbm(q * 3. + t * .05));
}
`;

const MAIN_FRAG_SRC = `
precision highp float;
uniform vec2 uRes, uFieldRes;
uniform float uDpr, uTime, uDark, uReach, uIntensity, uStretch, uPresence, uFieldCell, uMulticolor, uOrange;
uniform sampler2D uField;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float halftone(vec2 px, vec2 res, float y, float t, float cell, float mask) {
  float persp = 1. / (.55 + y);
  vec2 g = vec2((px.x - res.x * .5) * persp, res.y * log(.55 + y));
  g.y += 10. * sin(g.x * .007 + t * .22) + 3. * sin(g.x * .019 - t * .15);
  vec2 c = fract(g / cell) - .5;
  float r = .08 + .16 * mask;
  return (1. - smoothstep(r - .06, r, length(c))) * mask;
}

const vec3 DEEP_SPACE_BLUE = vec3(.059, .090, .227);
const vec3 ZENITH_BLUE = vec3(.192, .525, 1.000);
const vec3 SKY_BLUE = vec3(.361, .776, .988);
const vec3 HAZE_BLUE = vec3(.733, .886, 1.000);

vec3 blueLoop(float x) {
  x = fract(x) * 4.;
  float f = smoothstep(0., 1., fract(x));
  vec3 indigo = mix(DEEP_SPACE_BLUE, ZENITH_BLUE, .84);
  vec3 ice = mix(SKY_BLUE, HAZE_BLUE, .35);
  return x < 1. ? mix(ZENITH_BLUE, indigo, f)
       : x < 2. ? mix(indigo, SKY_BLUE, f)
       : x < 3. ? mix(SKY_BLUE, ice, f)
       : mix(ice, ZENITH_BLUE, f);
}

vec3 rainbowLoop(float x) {
  x = fract(x) * 5.;
  float f = smoothstep(0., 1., fract(x));
  vec3 c0 = vec3(.220, .800, .740);
  vec3 c1 = vec3(.580, .340, .960);
  vec3 c2 = vec3(.950, .340, .660);
  vec3 c3 = vec3(.990, .580, .280);
  vec3 c4 = vec3(.320, .620, .960);
  return x < 1. ? mix(c0, c1, f)
       : x < 2. ? mix(c1, c2, f)
       : x < 3. ? mix(c2, c3, f)
       : x < 4. ? mix(c3, c4, f)
       : mix(c4, c0, f);
}

vec3 orangeLoop(float x) {
  x = fract(x) * 4.;
  float f = smoothstep(0., 1., fract(x));
  vec3 c0 = vec3(.050, .240, .620); // Deep Cobalt Blue
  vec3 c1 = vec3(.040, .520, 1.000); // Vivid Apple Blue
  vec3 c2 = vec3(.220, .740, .980); // Bright Sky Blue (Celeste)
  vec3 c3 = vec3(.520, .860, 1.000); // Soft Ice Sky Blue
  return x < 1. ? mix(c0, c1, f)
       : x < 2. ? mix(c1, c2, f)
       : x < 3. ? mix(c2, c3, f)
       : mix(c3, c0, f);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float yEdge = uv.y / max(uReach, .01) - .25 * uStretch;
  // Sanft in den Hintergrund auflÃ¶sen statt harter Shader-Kante.
  float dissolve = 1. - smoothstep(0.95, 1.45, yEdge);
  if (dissolve <= 0.001) {
    gl_FragColor = vec4(0.);
    return;
  }
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 res = uRes / uDpr;
  float t = uTime;
  vec4 noise = texture2D(uField, px / (uFieldCell * uFieldRes));

  float y = uv.y / max(uReach, .01);
  float jut = noise.r - .5;
  float h = y + uStretch * (.35 * jut + .1 * (noise.g - .5));
  float glow = exp(-max(h, 0.) * max(h, 0.) * 4.) *
      mix(.35, 1., smoothstep(0., .3, uv.x) * (1. - smoothstep(.7, 1., uv.x)));
  float colorPhase = px.x / res.x * .9 + t * mix(.025, .085, max(uMulticolor, uOrange)) + .2 * noise.b;
  vec3 base = mix(blueLoop(colorPhase), rainbowLoop(colorPhase), uMulticolor);
  base = mix(base, orangeLoop(colorPhase), uOrange);
  float n = noise.a;
  float field = (1. - exp(-1.8 * glow * (.75 + .45 * n))) / (1. - exp(-1.8 * 1.2));
  float hot = .75 * smoothstep(.65, 1., field);

  float band = smoothstep(.2, .45, field) * (1. - smoothstep(.75, .99, field));
  float mask = band * 1.15 * smoothstep(.05, .28, -jut);
  float dA = mask > 0. ? halftone(px, res, uv.y, t, 7., mask) : 0.;
  float grain = hash(px + fract(t * 7.) * 91.) - .5;

  vec3 c, dc;
  float a, da;
  if (uDark > .5) {
    vec3 fill = base * (1. + .25 * hot) * mix(.7, 1.1, uIntensity);
    c = fill + grain * .07;
    dc = min(fill * 1.8, 1.);
    a = field * .68;
    a = clamp(a * mix(1., uIntensity, smoothstep(0., .5, a)) * uPresence, 0., 1.);
    da = clamp(dA * sqrt(a) * 1.15, 0., 1.);
  } else {
    float bl = dot(base, vec3(.299, .587, .114));
    float sky = .5 * smoothstep(.5, .73, bl);
    vec3 tint = mix(base, vec3(.02, .675, .99), sky);
    vec3 fill = mix(
      vec3(1.),
      mix(tint, vec3(1.), (.05 + hot * .3) * (1. - .65 * sky)),
      mix(.7, .94, sky)
    );
    c = mix(vec3(1.), fill, smoothstep(0., .08, field)) + grain * .05;
    dc = clamp(mix(vec3(bl), tint, 1.45) * mix(.65, .7, sky), 0., 1.);
    a = field * mix(.6, .7, sky) * 1.8;
    a = clamp(a * mix(1., uIntensity, smoothstep(0., .5, a)) * uPresence, 0., 1.);
    da = clamp(dA * mix(.86, .95, sky) * 1.8 * uIntensity * uPresence, 0., 1.);
  }
  // Farbe oben in den Seitenhintergrund Ã¼berfÃ¼hren, dann Alpha weich ausblenden.
  float bgMix = smoothstep(0.95, 1.45, yEdge);
  vec3 bgBase = uDark > .5 ? vec3(.043, .047, .063) : vec3(.98, .985, .995);
  c = mix(c, bgBase, bgMix);
  dc = mix(dc, bgBase, bgMix);
  a *= dissolve;
  da *= dissolve;

  vec4 o = vec4(clamp(c, 0., 1.) * a * (1. - da) + dc * da, a + da * (1. - a));
  o = vec4(o.rgb + (hash(px * 1.7 + fract(t * 3.) * 57.) - .5) / 255. * (1. - uDark) * o.a, o.a);
  gl_FragColor = clamp(o, 0., 1.);
}
`;

function createProgram(gl, vsSrc, fsSrc) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    gl.deleteShader(s);
    return null;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  return { prog, vs, fs };
}

export function createParticleBackground(container, opts = {}) {
  if (!container) return { destroy() {} };

  const isOrange = Boolean(opts.orange);
  const cfg = {
    uReach: opts.uReach ?? 0.85,
    uIntensity: opts.uIntensity ?? 1.05,
    uStretch: opts.uStretch ?? 0.65,
    speed: opts.speed ?? 1.0,
    cell: opts.cell ?? (isOrange ? 4.0 : 2.0),
    maxDpr: isOrange ? 1.0 : 1.5,
    multicolor: opts.multicolor ?? !isOrange,
    orange: isOrange
  };

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const isDark = () => !document.body.classList.contains("light");

  const canvas = document.createElement("canvas");
  canvas.className = "gd-particles-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.prepend(canvas);

  const applyFallback = () => {
    canvas.dataset.renderer = "fallback";
    canvas.hidden = true;
    container.style.backgroundImage =
      "radial-gradient(120% 70% at 50% 100%, rgba(49, 134, 255, .55), rgba(92, 198, 252, .25) 45%, transparent 75%)";
  };

  let gl = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      powerPreference: "low-power"
    });
  } catch {
    gl = null;
  }

  if (!gl) {
    applyFallback();
    return {
      destroy() {
        container.style.backgroundImage = "";
        canvas.remove();
      }
    };
  }

  const fieldProg = createProgram(gl, VERT_SRC, FIELD_FRAG_SRC);
  const mainProg = createProgram(gl, VERT_SRC, MAIN_FRAG_SRC);
  if (!fieldProg || !mainProg) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    applyFallback();
    return {
      destroy() {
        container.style.backgroundImage = "";
        canvas.remove();
      }
    };
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const fAttr = gl.getAttribLocation(fieldProg.prog, "p");
  const mAttr = gl.getAttribLocation(mainProg.prog, "p");
  if (fAttr >= 0) {
    gl.enableVertexAttribArray(fAttr);
    gl.vertexAttribPointer(fAttr, 2, gl.FLOAT, false, 0, 0);
  }
  if (mAttr >= 0 && mAttr !== fAttr) {
    gl.enableVertexAttribArray(mAttr);
    gl.vertexAttribPointer(mAttr, 2, gl.FLOAT, false, 0, 0);
  }

  const fieldTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, fieldTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();

  const uF = {
    res: gl.getUniformLocation(fieldProg.prog, "uRes"),
    dpr: gl.getUniformLocation(fieldProg.prog, "uDpr"),
    time: gl.getUniformLocation(fieldProg.prog, "uTime"),
    cell: gl.getUniformLocation(fieldProg.prog, "uFieldCell")
  };

  const uM = {
    res: gl.getUniformLocation(mainProg.prog, "uRes"),
    fieldRes: gl.getUniformLocation(mainProg.prog, "uFieldRes"),
    dpr: gl.getUniformLocation(mainProg.prog, "uDpr"),
    time: gl.getUniformLocation(mainProg.prog, "uTime"),
    dark: gl.getUniformLocation(mainProg.prog, "uDark"),
    reach: gl.getUniformLocation(mainProg.prog, "uReach"),
    intensity: gl.getUniformLocation(mainProg.prog, "uIntensity"),
    stretch: gl.getUniformLocation(mainProg.prog, "uStretch"),
    presence: gl.getUniformLocation(mainProg.prog, "uPresence"),
    cell: gl.getUniformLocation(mainProg.prog, "uFieldCell"),
    multicolor: gl.getUniformLocation(mainProg.prog, "uMulticolor"),
    orange: gl.getUniformLocation(mainProg.prog, "uOrange"),
    field: gl.getUniformLocation(mainProg.prog, "uField")
  };

  let fieldW = 0;
  let fieldH = 0;
  let startTime = performance.now();
  let lastDraw = -Infinity;
  let rafId = 0;
  let disposed = false;

  const presenceAt = (now) =>
    reducedMotion
      ? 1
      : -(Math.cos(Math.PI * Math.min(1, Math.max(0, (now - startTime) / 2800))) - 1) / 2;

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return false;
    const dpr = Math.min(cfg.maxDpr, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const fw = Math.max(1, Math.ceil(w / cfg.cell));
    const fh = Math.max(1, Math.ceil(h / cfg.cell));
    if (fw !== fieldW || fh !== fieldH) {
      fieldW = fw;
      fieldH = fh;
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fieldW, fieldH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return true;
  };

  const draw = (now) => {
    if (disposed || gl.isContextLost() || !resize()) return;

    const dpr = Math.min(cfg.maxDpr, window.devicePixelRatio || 1);
    const t = 12 + (reducedMotion ? 0 : ((now - startTime) / 1000) * cfg.speed);
    const pres = presenceAt(now);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fieldW, fieldH);
    gl.useProgram(fieldProg.prog);
    gl.uniform2f(uF.res, canvas.width, canvas.height);
    gl.uniform1f(uF.dpr, dpr);
    gl.uniform1f(uF.time, t);
    gl.uniform1f(uF.cell, cfg.cell);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(mainProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.uniform1i(uM.field, 0);
    gl.uniform2f(uM.res, canvas.width, canvas.height);
    gl.uniform2f(uM.fieldRes, fieldW, fieldH);
    gl.uniform1f(uM.dpr, dpr);
    gl.uniform1f(uM.time, t);
    gl.uniform1f(uM.dark, isDark() ? 1 : 0);
    gl.uniform1f(uM.reach, cfg.uReach);
    gl.uniform1f(uM.intensity, cfg.uIntensity);
    gl.uniform1f(uM.stretch, cfg.uStretch);
    gl.uniform1f(uM.presence, pres);
    gl.uniform1f(uM.cell, cfg.cell);
    gl.uniform1f(uM.multicolor, cfg.multicolor ? 1 : 0);
    gl.uniform1f(uM.orange, cfg.orange ? 1 : 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    lastDraw = now;
  };

  const loop = (now) => {
    rafId = window.requestAnimationFrame(loop);
    const throttle = cfg.orange
      ? (presenceAt(now) < 1 ? 50 : 80)
      : (presenceAt(now) < 1 ? 33 : 66);
    if (now - lastDraw >= throttle) draw(now);
  };

  const syncVisibility = () => {
    window.cancelAnimationFrame(rafId);
    if (disposed || document.hidden) return;
    if (reducedMotion) {
      draw(performance.now());
    } else {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  const ro = new ResizeObserver(() => {
    if (!document.hidden) draw(performance.now());
  });

  const onLost = () => {
    window.cancelAnimationFrame(rafId);
    applyFallback();
  };

  canvas.dataset.renderer = "webgl";
  canvas.addEventListener("webglcontextlost", onLost);
  document.addEventListener("visibilitychange", syncVisibility);
  ro.observe(container);
  syncVisibility();

  return {
    destroy() {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", syncVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      ro.disconnect();
      gl.deleteTexture(fieldTex);
      gl.deleteFramebuffer(fbo);
      gl.deleteBuffer(buf);
      gl.deleteProgram(fieldProg.prog);
      gl.deleteProgram(mainProg.prog);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      container.style.backgroundImage = "";
      canvas.remove();
    }
  };
}
