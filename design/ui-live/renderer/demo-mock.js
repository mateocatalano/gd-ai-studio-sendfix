// demo-mock.js - puente falso de window.geo para correr el renderer REAL sin Electron.
// No dibuja nada: solo responde como lo haria el proceso principal. La UI es la de verdad.
(() => {
  const log = (...a) => { (window.__geoLog = window.__geoLog || []).push(a.map(String).join(" ")); };
  const now = () => Date.now();
  const listeners = { delta: [], status: [], confirm: [], filesNeu: [], lizenz: [], update: [], progress: [] };

  // ---------------------------------------------------------------- estado
  const LEVEL_OBJ = "1,1,2,10,3,15;".repeat(516) + "1,1,2,10,3,15;";
  const QS = new URLSearchParams(location.search);
  const PREVIEW_PNG = QS.get("preview") || "";
  const SLOW = Number(QS.get("slow") || 1) || 1;
  const ZOOM_UI = Number(QS.get("zoom") || 1) || 1;
  // el zoom del video se hace con deviceScaleFactor, no con CSS

  const sessions = [{
    id: "s-bwtech", title: "Black & White Tech", created: now() - 60000, updated: now(),
    messages: [], level: null, model: null, version: 1,
  }];
  let activeId = "s-bwtech";

  const settings = {
    gdLiveEnabled: true,
    language: "en",
    qualitaet: false,
    lastModel: JSON.stringify({ providerID: "anthropic", modelID: "claude-opus-5-5" }),
    recentModels: JSON.stringify([{ providerID: "anthropic", modelID: "claude-opus-5-5" }]),
    gdPath: "C:\\Program Files\\Geometry Dash",
    opencodeProgram: "opencode",
    opencodeAutoStart: true,
  };

  const providers = [
    {
      providerID: "anthropic", name: "Anthropic",
      models: [
        { modelID: "claude-opus-5-5", name: "Opus 5.5", images: true, kosten: "abo", context: 400000 },
        { modelID: "claude-sonnet-4", name: "Sonnet 4", images: true, kosten: "abo", context: 200000 },
      ],
    },
    {
      providerID: "openrouter", name: "OpenRouter",
      models: [

        { modelID: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4", images: true, kosten: "abo", context: 200000 },
        { modelID: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro", images: true, kosten: "abo", context: 1000000 },
        { modelID: "qwen/qwen3-coder", name: "Qwen3 Coder", images: false, kosten: "frei", context: 256000 },
      ],
    },
    {
      providerID: "tokenharbor", name: "TokenHarbor",
      models: [
        { modelID: "deepseek-v4.1-flash", name: "DeepSeek v4.1 Flash", images: true, kosten: "frei", context: 128000 },
        { modelID: "deepseek-v4.1", name: "DeepSeek v4.1", images: false, kosten: "frei", context: 128000 },
      ],
    },
    {
      providerID: "ollama", name: "Ollama",
      models: [{ modelID: "qwen2.5-coder:14b", name: "Qwen2.5 Coder 14B", images: false, kosten: "lokal", context: 32000 }],
    },
  ];

  const STILE = {
    sw_komplett: "Technical black-and-white look: black blocks with thin grey outlines, module panels inside, restyled spikes and saws, black background with light streaks and stars.",
    modern_simpel: "Clean flat shapes in bold colors with color shifts and soft slopes.",
    hoelle_apokalypse: "Lava, cracked rock and glowing embers.",
  };
  const ARTEN = { sw_komplett: "vorlage", modern_simpel: "vorlage", hoelle_apokalypse: "vorlage" };

  const session = () => sessions.find((s) => s.id === activeId) || sessions[0];

  // ---------------------------------------------------------------- guion del agente
  // Se emite como lo haria el programa real: lineas de estado en italica y luego el texto.
  const SCRIPT = [
    { s: "Reading the level from the editor...", d: 900 },
    { s: "21.5 s | 517 objects | 11 sections - mapping the layout", d: 1200 },
    { s: "Step 1/4 - base blocks and ground (2,480 objects)", d: 1700 },
    { s: "Step 2/4 - spikes, saws and portals (1,940 objects)", d: 1800 },
    { s: "Step 3/4 - panels, thin outlines and glow (5,610 objects)", d: 1900 },
    { s: "Step 4/4 - background, stars and light streaks (2,243 objects)", d: 1700 },
    { s: "Preparing 9 packets of 1,500 objects...", d: 1500 },
    { t: "\n\n**Done.** 12,273 objects staged in 9 packets. The editor stays untouched until the last packet lands." }
  ];

  let replyIndex = 0;

  function stream(requestID) {
    let acc = "";
    let si = 0;
    return new Promise((resolve) => {
      const emit = (text) => { acc = text; for (const cb of listeners.delta) cb({ requestID, text: acc }); };
      const next = () => {
        if (si >= SCRIPT.length) { window.__demoDone = true; resolve({ ok: true, text: acc, sessionID: "oc-1" }); return; }
        const step = SCRIPT[si++];
        if (step.s) {
          acc += (acc && !acc.endsWith("\n") ? "\n" : "") + "- " + step.s + "\n";
          emit(acc);
          setTimeout(next, (step.d || 800) * SLOW);
          return;
        }
        // texto final, caracter a caracter
        const base = acc;
        const chars = [...step.t];
        let k = 0;
        const tick = setInterval(() => {
          k = Math.min(chars.length, k + 2);
          emit(base + chars.slice(0, k).join(""));
          if (k >= chars.length) { clearInterval(tick); acc = base + step.t; setTimeout(next, 300); }
        }, 28 * SLOW);
      };
      next();
    });
  }
  // ---------------------------------------------------------------- API
  const noop = async () => undefined;
  const geo = {
    app: { info: async () => ({ version: "1.0.3", platform: "win32", edition: "desktop", electron: "33.0.0" }) },
    ready: async () => { window.__appReady = true; },
    ui: noop,
    error: async (...a) => log("error", ...a),
    onShowDialog: (cb) => listeners.dialog?.push(cb),
    onHideDialog: (cb) => listeners.dialogHide?.push(cb),
    onLoadSampleLevel: () => {},

    sessions: {
      list: async () => sessions.map((s) => ({ ...s, messages: s.messages.length })),
      active: async () => JSON.parse(JSON.stringify(session())),
      create: async () => {
        const s = { id: "s-" + Math.random().toString(16).slice(2, 8), title: "New session", created: now(), updated: now(), messages: [], level: null, version: 1 };
        sessions.unshift(s); activeId = s.id; return s;
      },
      setActive: async (id) => { activeId = id; return true; },
      update: async (id, patch) => {
        const s = sessions.find((x) => x.id === id); if (!s) return false;
        Object.assign(s, patch, { updated: now() }); return true;
      },
      rename: async (id, title) => {
        const s = sessions.find((x) => x.id === id); if (!s) return false;
        s.title = title; s.updated = now(); return true;
      },
      autoTitle: async (id, text) => {
        const s = sessions.find((x) => x.id === id); if (!s) return false;
        s.title = String(text || "").slice(0, 48) || s.title; return true;
      },
      delete: async (id) => {
        const i = sessions.findIndex((s) => s.id === id); if (i >= 0) sessions.splice(i, 1);
        if (activeId === id) activeId = sessions[0]?.id; return true;
      },
    },

    opencode: {
      providers: async () => ({ ok: true, providers, unvollstaendig: false }),
      createSession: async () => { window.__ocReady = true; return { ok: true, session: { id: "oc-1" } }; },
      sessionExists: async () => ({ ok: true, exists: Boolean(window.__ocReady) }),
      send: async (requestID) => {
        replyIndex++;
        return stream(requestID);
      },
      abort: async () => true,
      onDelta: (cb) => listeners.delta.push(cb),
    },

    claude: { send: async () => ({ ok: false, error: "not used in demo" }) },

    settings: {
      get: async () => ({ ...settings }),
      set: async (patch) => { Object.assign(settings, patch || {}); return true; },
    },

    stile: {
      liste: async () => ({ ok: true, liste: STILE, arten: ARTEN, eigene: [] }),
    },

    files: {
      list: async (sessionId) => {
        const s = sessions.find((x) => x.id === sessionId);
        return { ok: true, files: (s && s.filesCache) || [] };
      },
      addLevel: async (sid, buf, name) => {
        const f = { name, kind: "level", folder: "eingabe", size: 89176, time: now() };
        const s = sessions.find((x) => x.id === sid); if (s) (s.filesCache = s.filesCache || []).push(f);
        for (const cb of listeners.filesNeu) cb(sid, f);
        return f;
      },
      addImage: async () => ({}), addImageBytes: async () => ({}),
      addAudio: async () => ({}), addSong: async () => ({}), addVideo: async () => ({}),
      openFolder: noop, saveAs: noop, setFolder: noop, show: noop, startDrag: noop,
      onNeu: (cb) => listeners.filesNeu.push(cb),
    },

    level: {
      pick: async () => ({ ok: false }),
      use: async (sid, name, folder) => {
        const s = sessions.find((x) => x.id === sid);
        s.level = { name, path: "sessions/" + sid + "/files/" + (folder || "original") + "/" + name, folder: folder || "original", info: { objects: 517, seconds: 21.5, starts: [0, 9.5, 16.2] } };
        s.filesCache = s.filesCache || [];
        if (!s.filesCache.find((f) => f.name === name)) s.filesCache.push({ name, kind: "level", folder: folder || "eingabe", size: 89176, time: now() });
        return { ok: true, ...s.level };
      },
      pathOf: async () => "",
      analyse: async () => ({ ok: true, objects: 517, dauer: 21.5, seconds: 21.5, starts: [0, 9.5, 16.2] }),
    },

    preview: {
      render: async (sid, seconds) => {
        if (!PREVIEW_PNG) return { ok: false, error: "no preview" };
        const s = sessions.find((x) => x.id === sid);
        const name = "vorschau-" + Math.random().toString(16).slice(2, 10) + "-" + String(seconds ?? 6) + "s.png";
        const file = { name, kind: "render", folder: "ausgabe", path: PREVIEW_PNG, size: 121344, time: now(), seconds };
        if (s) {
          s.filesCache = (s.filesCache || []).filter((f) => f.kind !== "render");
          s.filesCache.push(file);
          s.letzteVorschau = { bild: name, zeit: Number(seconds ?? 6) };
        }
        return { ok: true, file };
      },
      saveFrame: noop,
    },

    live: {
      status: async () => ({ connected: true, port: 1313, level: true }),
      verbinden: async () => ({ ok: true, connected: true }),
      holeLevel: async (sid) => ({
        ok: true,
        level: LEVEL_OBJ,
        file: { name: "editor-level (2).gdlvl", size: 89176, folder: "eingabe", kind: "level" },
      }),
      sendeAnEditor: async () => ({
        ok: true, art: "ADD_OBJECTS", gruppe: 57,
        neueObjekte: 12273, gesendet: 12273, check: { ok: true },
      }),
      entferneDeko: async () => ({ ok: true }),
      bestaetigungAntwort: noop,
      onStatusChange: (cb) => listeners.status.push(cb),
      onBestaetigungFordern: (cb) => listeners.confirm.push(cb),
    },

    local: { catalog: async () => [], scan: async () => [], setup: noop, cancel: noop, onProgress: (cb) => listeners.progress.push(cb) },
    lizenz: {
      zustand: async () => ({ gueltig: true, status: "active", plan: "pro" }),
      pruefen: async () => ({ gueltig: true }),
      anmelden: noop, abmelden: noop, abbrechen: noop, patreonSeite: noop,
      geraetAbmelden: noop, diesesGeraetFreigeben: noop,
      onAenderung: (cb) => listeners.lizenz.push(cb),
    },
    update: {
      zustand: async () => ({ status: "aus", version: "1.0.3" }),
      pruefen: noop, installieren: noop, spaeter: noop, startFertig: noop,
      onZustand: (cb) => listeners.update.push(cb),
    },
    betreiber: {
      stand: async () => ({}), veroeffentlichen: noop, freigeben: noop,
      hostInstallieren: noop, abbrechen: noop, onLog: () => {}, onEnde: () => {},
    },
    wissen: { status: async () => ({ ok: true, count: 42 }) },
    referenzen: { info: async () => ({ count: 4, ordner: "references" }), oeffnen: noop },
    python: { info: async () => ({ ok: true, version: "3.12" }) },
    diktat: { status: async () => ({ ok: true, bereit: false }), text: async () => "" },
  };

  // cualquier metodo que falte devuelve una promesa vacia en vez de romper la UI
  const fallback = new Proxy(function () { return Promise.resolve(undefined); }, {
    get(_t, k) {
      if (k === "then" || k === "catch" || k === "finally") return undefined;
      return fallback;
    },
    apply: () => Promise.resolve(undefined),
  });
  window.geo = new Proxy(geo, {
    get(t, k) { return k in t ? t[k] : fallback; },
  });

  // preview: file:/// bloqueado desde http -> lo mandamos por el servidor del render
  const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) {
      if (typeof v === "string" && v.startsWith("file:///")) {
        try {
          const p = decodeURI(v.replace("file:///", "")).split("?")[0];
          v = "/__file?p=" + encodeURIComponent(p);
        } catch {}
      }
      desc.set.call(this, v);
    },
  });

  // rAF en camara lenta: el compositor corre en tiempo real, la animacion va al ritmo del guion
  if (SLOW > 1) {
    const nativeRAF = window.requestAnimationFrame.bind(window);
    const nativeCAF = window.cancelAnimationFrame.bind(window);
    const timers = new Map(); let seq = 0;
    window.requestAnimationFrame = (cb) => {
      const key = ++seq;
      const t = setTimeout(() => { timers.delete(key); const r = nativeRAF(cb); timers.set(key, -r); }, 16 * SLOW);
      timers.set(key, t); return key;
    };
    window.cancelAnimationFrame = (key) => {
      const v = timers.get(key);
      if (v > 0) clearTimeout(v); else if (v < 0) nativeCAF(-v);
      timers.delete(key);
    };
  }

  // el programa real pinta la vorschau desde syncPreview; aqui la fijamos para el video
  const styleEl = document.createElement("style");
  styleEl.textContent = "#chat .msg.system, #chat .system { display: none !important; }";
  document.head.appendChild(styleEl);

  const paintPreview = () => {
    if (!PREVIEW_PNG) return;
    const s = sessions.find((x) => x.id === activeId);
    const f = (s && s.filesCache || []).find((x) => x.kind === "render");
    if (!f) return;
    const wrap = document.getElementById("preview-image-wrap");
    const ph = document.getElementById("preview-placeholder");
    const img = document.getElementById("preview-image");
    if (!wrap || !ph || !img) return;
    if (!wrap.classList.contains("hidden")) return;
    const srcPath = PREVIEW_PNG.startsWith("file:///") ? PREVIEW_PNG.slice(8) : PREVIEW_PNG;
    img.src = "/__file?p=" + encodeURIComponent(srcPath);
    wrap.classList.remove("hidden");
    ph.classList.add("hidden");
    const sl = document.getElementById("time-slider");
    if (sl) sl.value = String(f.seconds || 6);
  };
  setInterval(paintPreview, 250);

  // helpers de guion
  window.__demo = {
    get sessions() { return sessions; },
    get active() { return session(); },
    replyIndex: () => replyIndex,
    replyDone: () => Boolean(window.__demoDone),
    slow: SLOW,
  };
})();
