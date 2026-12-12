// Browser mock for window.geo so the copied Electron renderer runs standalone in ui-lab.
(() => {
  const now = Date.now();
  const iso = (offsetMs) => new Date(now - offsetMs).toISOString();

  let sessions = [
    {
      id: "s-welcome",
      title: "New session",
      created: iso(120000),
      updated: iso(60000),
      messages: [],
      level: null,
      version: 1
    },
    {
      id: "s-neon",
      title: "Cyberpunk Neon Bossfight",
      pinned: true,
      created: iso(7200000),
      updated: iso(900000),
      level: { name: "Neon Horizon v3", path: "levels/neon.gmd", objects: 14820, lengthSec: 94.5 },
      messages: [
        { role: "user", text: "Decorate the drop (32s - 58s) with clean cyberpunk neon blocks and pulsing background lasers.", time: now - 1800000 },
        {
          role: "ai",
          text: "I structured the drop decoration on **layer 10** with high-contrast foreground silhouettes and cyan/magenta pulse triggers.\n\n```json\n{\n  \"palette\": [\"#0A84FF\", \"#FF375F\", \"#0B0D14\"],\n  \"pulseGroups\": [104, 108, 112],\n  \"glowOpacity\": 0.42\n}\n```\n\nPlaytest the preview scrubber around `34.0s` to check spike readability.",
          time: now - 1500000
        }
      ],
      version: 1
    },
    {
      id: "s-desert",
      title: "Ancient Sandstone Temple",
      created: iso(86400000),
      updated: iso(86400000),
      level: null,
      messages: [
        { role: "user", text: "Give me sandstone pillar motifs with subtle hieroglyph glow.", time: now - 86400000 },
        { role: "ai", text: "Added layered sandstone slopes, warm amber rim-lights, and parallax pyramid silhouettes.", time: now - 86350000 }
      ],
      version: 1
    },
    {
      id: "s-beats",
      title: "Beat Sync · Creo - Sphere",
      created: iso(3 * 86400000),
      updated: iso(3 * 86400000),
      level: null,
      messages: [
        { role: "user", text: "Analyze song beats for 0:00 to 1:15.", time: now - 3 * 86400000 },
        { role: "ai", text: "Detected **140 BPM** with major energy drops at `14.2s`, `41.6s`, and `68.9s`.", time: now - 3 * 86300000 }
      ],
      version: 1
    }
  ];

  let activeId = "s-neon";
  const listeners = { delta: [], showDialog: [], hideDialog: [], filesNeu: [], lizenz: [], update: [], liveStatus: [], liveConfirm: [] };
  const noop = async () => ({ ok: true });

  window.geo = {
    app: { info: async () => ({ version: "1.0.3-ui-lab", platform: "win32", edition: "lab" }) },
    ready: async () => ({ ok: true }),
    ui: async () => {},
    error: async () => {},
    onShowDialog: (cb) => listeners.showDialog.push(cb),
    onHideDialog: (cb) => listeners.hideDialog.push(cb),
    onLoadSampleLevel: () => {},
    sessions: {
      list: async () => [...sessions].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)),
      active: async () => sessions.find((s) => s.id === activeId) || sessions[0] || null,
      setActive: async (id) => {
        if (sessions.some((s) => s.id === id)) activeId = id;
        return sessions.find((s) => s.id === activeId);
      },
      create: async () => {
        const s = {
          id: "s-" + Math.random().toString(36).slice(2, 8),
          title: "New session",
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          messages: [],
          level: null,
          version: 1
        };
        sessions.unshift(s);
        activeId = s.id;
        return s;
      },
      update: async (id, patch) => {
        const s = sessions.find((x) => x.id === id);
        if (!s) return null;
        Object.assign(s, patch, { updated: new Date().toISOString() });
        return s;
      },
      delete: async (id) => {
        sessions = sessions.filter((x) => x.id !== id);
        if (activeId === id) activeId = sessions[0]?.id || null;
        return true;
      },
      rename: async (id, title) => {
        const s = sessions.find((x) => x.id === id);
        if (s) {
          s.title = title;
          s.updated = new Date().toISOString();
        }
        return s;
      },
      autoTitle: async (id, text) => {
        const s = sessions.find((x) => x.id === id);
        if (s && (!s.title || s.title === "New session")) {
          s.title = String(text || "").trim().slice(0, 40) || "New session";
          s.updated = new Date().toISOString();
        }
        return s;
      }
    },
    opencode: {
      providers: async () => ({
        providers: [
          {
            id: "anthropic",
            name: "Anthropic",
            models: {
              "claude-sonnet-4-5": { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", capabilities: { input: { image: true } } }
            }
          },
          {
            id: "google",
            name: "Google",
            models: {
              "gemini-2.5-pro": { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", capabilities: { input: { image: true } } },
              "gemini-2.5-flash": { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash (Free)", cost: { input: 0, output: 0 }, capabilities: { input: { image: true } } }
            }
          }
        ],
        connected: ["anthropic", "google"],
        default: { providerID: "anthropic", modelID: "claude-sonnet-4-5" }
      }),
      createSession: async () => ({ id: "oc-lab-1" }),
      sessionExists: async () => true,
      send: async ({ text }) => {
        const s = sessions.find((x) => x.id === activeId);
        if (s) {
          s.messages.push({ role: "user", text, time: Date.now() });
          const reply = `Preview response for **"${text.slice(0, 60)}"** — UI Lab is running in standalone mode.`;
          setTimeout(() => {
            listeners.delta.forEach((cb) => cb({ sessionID: "oc-lab-1", type: "text", text: reply }));
            setTimeout(() => {
              s.messages.push({ role: "ai", text: reply, time: Date.now() });
              s.updated = new Date().toISOString();
              listeners.delta.forEach((cb) => cb({ sessionID: "oc-lab-1", type: "done" }));
            }, 220);
          }, 180);
        }
        return { ok: true };
      },
      abort: noop,
      onDelta: (cb) => listeners.delta.push(cb)
    },
    claude: { send: noop },
    connect: {
      status: async () => ({ claude: { ok: true }, openai: { ok: false }, free: { ok: true }, keys: [] }),
      claudeLogin: noop, oauth: noop, oauthCode: noop, setKey: noop, removeKey: noop, openKeyPage: noop, openExternal: noop
    },
    settings: {
      get: async () => ({
        python: "C:\\Python312\\python.exe",
        gdResources: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Geometry Dash\\Resources",
        opencode: "",
        opencodeProgram: "C:\\Users\\LENOVO\\AppData\\Roaming\\npm\\opencode.cmd",
        opencodeAutoStart: true,
        qualityCheck: true,
        gdLiveEnabled: false
      }),
      set: noop
    },
    files: {
      list: async () => [],
      addImage: noop, addImageBytes: noop, addLevel: noop, addAudio: noop, addSong: noop, addVideo: noop,
      openFolder: noop, setFolder: noop, show: noop, saveAs: noop, startDrag: noop,
      onNeu: (cb) => listeners.filesNeu.push(cb)
    },
    level: { pick: noop, use: noop, analyse: noop, pathOf: async () => "" },
    preview: { render: async () => ({ ok: false }), saveFrame: noop },
    stile: { liste: async () => [] },
    wissen: { status: async () => ({ ok: true, count: 42 }) },
    python: { info: async () => ({ ok: true }) },
    diktat: { status: async () => ({ ok: false }), text: async () => "" },
    referenzen: { info: async () => ({ count: 4, ordner: "references" }), oeffnen: noop },
    live: {
      status: async () => ({ connected: false }),
      verbinden: noop, holeLevel: noop, sendeAnEditor: noop, entferneDeko: noop,
      bestaetigungAntwort: noop, onStatusChange: (cb) => listeners.liveStatus.push(cb),
      onBestaetigungFordern: (cb) => listeners.liveConfirm.push(cb)
    },
    local: { catalog: async () => [], scan: async () => [], setup: noop, cancel: noop, onProgress: () => {} },
    lizenz: {
      zustand: async () => ({ gueltig: true, status: "active" }),
      pruefen: async () => ({ gueltig: true }),
      anmelden: noop, abmelden: noop, abbrechen: noop, patreonSeite: noop,
      geraetAbmelden: noop, diesesGeraetFreigeben: noop, onAenderung: (cb) => listeners.lizenz.push(cb)
    },
    update: {
      zustand: async () => ({ status: "aus", version: "1.0.3" }),
      pruefen: noop, installieren: noop, spaeter: noop, startFertig: noop,
      onZustand: (cb) => listeners.update.push(cb)
    },
    betreiber: {
      stand: async () => ({}), veroeffentlichen: noop, freigeben: noop,
      hostInstallieren: noop, abbrechen: noop, onLog: () => {}, onEnde: () => {}
    }
  };

  // Attach a decorated Copy button to any .msg.error rendered in #chat
  window.addEventListener("DOMContentLoaded", () => {
    const chat = document.getElementById("chat");
    if (!chat) return;
    const attach = (el) => {
      if (!el.classList?.contains("error") || el.querySelector(".msg-error-copy")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "msg-error-copy";
      btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.75" stroke="currentColor" stroke-width="1.4"/><path d="M11 3.25H4.25A1.75 1.75 0 0 0 2.5 5v6.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><span>Copy</span>`;
      btn.addEventListener("click", async () => {
        const text = Array.from(el.childNodes)
          .filter((n) => n !== btn && !n.classList?.contains("time"))
          .map((n) => n.textContent)
          .join("")
          .trim();
        try {
          await navigator.clipboard.writeText(text);
          btn.querySelector("span").textContent = "Copied";
          setTimeout(() => { btn.querySelector("span").textContent = "Copy"; }, 1400);
        } catch {}
      });
      el.appendChild(btn);
    };
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach(attach);
    }).observe(chat, { childList: true });

    // Upgrade #dlg-settings into a macOS System Settings 2-column layout with category tabs
    const form = document.querySelector("#dlg-settings .settings-form");
    if (form && !form.closest(".settings-shell")) {
      const shell = document.createElement("div");
      shell.className = "settings-shell";
      const nav = document.createElement("nav");
      nav.className = "settings-nav";
      nav.innerHTML = `<div class="settings-nav-title">Settings</div>`;
      const body = document.createElement("div");
      body.className = "settings-body";

      const tabs = [
        { id: "general", label: "General", icon: `<svg width="18" height="18" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.4"/><path d="M8 2.2v1.3M8 12.5v1.3M2.2 8h1.3M12.5 8h1.3M3.9 3.9l.9.9M11.2 11.2l.9.9M12.1 3.9l-.9.9M4.8 11.2l-.9.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`, match: (el) => el.tagName === "LABEL" },
        { id: "quality", label: "Quality", icon: `<svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M8 2.2l1.6 3.4 3.7.5-2.7 2.6.6 3.7L8 10.6l-3.2 1.8.6-3.7-2.7-2.6 3.7-.5L8 2.2z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`, match: (el) => el.id === "set-quality-section" },
        { id: "live", label: "Live Editor", icon: `<svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M3 11.5L6.5 8 3 4.5M8 11.5h5" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>`, match: (el) => el.id === "set-live-section" },
        { id: "updates", label: "Updates", icon: `<svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M8 2.5v7.5M5 7l3 3 3-3M3 13h10" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>`, match: (el) => el.id === "set-update-section" }
      ];

      const children = Array.from(form.children);
      const actions = form.querySelector(".settings-actions");
      children.forEach((el) => {
        if (el !== actions && el.tagName !== "H3") body.appendChild(el);
      });

      const showTab = (tabId) => {
        nav.querySelectorAll(".settings-nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
        const activeTab = tabs.find((t) => t.id === tabId);
        Array.from(body.children).forEach((el) => {
          if (el.id === "set-konto-section" || el.id === "set-betreiber-section" || el.classList.contains("nur-entwicklung")) return;
          if (el === actions) { el.style.display = ""; return; }
          el.style.display = activeTab.match(el) ? "" : "none";
        });
      };

      tabs.forEach((t, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "settings-nav-btn" + (i === 0 ? " active" : "");
        btn.dataset.tab = t.id;
        btn.innerHTML = `${t.icon}<span>${t.label}</span>`;
        btn.addEventListener("click", () => showTab(t.id));
        nav.appendChild(btn);
      });

      if (actions) body.appendChild(actions);
      form.innerHTML = "";
      shell.appendChild(nav);
      shell.appendChild(body);
      form.appendChild(shell);
      showTab("general");
    }
  });
})();
