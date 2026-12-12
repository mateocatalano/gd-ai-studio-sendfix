// app/renderer/app.js – UI-Logik Baustein 1+2. Sprecht nur über window.geo.
"use strict";

import { renderMarkdown } from "./markdown.js";
import { createParticleBackground } from "./particles.js";
import { englishFeedback } from "../lib/user-language.js";
import { freundlicherAnbieterFehler } from "../lib/anbieter-fehler.js";
import {
  SETUP_ASSISTANT,
  TUTORIAL_CHAPTERS,
  HELP_MENU,
  KEYBOARD_HINTS
} from "./tutorial-texte.js";
import { kartenPosition } from "./tutorial-position.js";
import { lizenzAnsicht, kontoAnsicht } from "./lizenz-ansicht.js";
import { updateAnsicht } from "./update-ansicht.js";
import { buildModelGroups, filterGroups, modelSeesImages, isLocalModel } from "./modellwahl.js";
import { stilGruppen, stilAuftrag, neuerStilAuftrag } from "./stil-auswahl.js";

const geo = window.geo;

const els = {
  sessionList: document.getElementById("session-list"),
  sessionTitle: document.getElementById("session-title"),
  modelToggle: document.getElementById("model-toggle"),
  modelPanel: document.getElementById("model-panel"),
  modelPanelFilter: document.getElementById("model-panel-filter"),
  modelPanelGroups: document.getElementById("model-panel-groups"),
  modelFreeOnly: document.getElementById("model-free-only"),
  modelToggleLabel: document.querySelector(".model-toggle-label"),
  modelToggleChevron: document.querySelector(".model-toggle-chevron"),
  chat: document.getElementById("chat"),
  welcome: document.getElementById("welcome"),
  input: document.getElementById("input"),
  btnSend: document.getElementById("btn-send"),
  btnInsert: document.getElementById("btn-insert-level"),
  btnMic: document.getElementById("btn-mic"),
  btnStyles: document.getElementById("btn-styles"),
  stylesPanel: document.getElementById("styles-panel"),
  btnNew: document.getElementById("btn-new-session"),
  btnSettings: document.getElementById("btn-settings"),
  btnCollapse: document.getElementById("btn-collapse-preview"),
  levelChip: document.getElementById("level-chip"),
  chipName: document.querySelector(".chip-name"),
  chipInfo: document.querySelector(".chip-info"),
  dlgSettings: document.getElementById("dlg-settings"),
  setPython: document.getElementById("set-python"),
  setGd: document.getElementById("set-gd"),
  setOpencode: document.getElementById("set-opencode"),
  setOpencodeProgram: document.getElementById("set-opencode-program"),
  setOpencodeAutoStart: document.getElementById("set-opencode-autostart"),
  setDiktatAdresse: document.getElementById("set-diktat-adresse"),
  timeSlider: document.getElementById("time-slider"),
  timeDisplay: document.getElementById("time-display"),
  btnPlay: document.getElementById("btn-play"),
  btnSaveFrame: document.getElementById("btn-save-frame"),
  previewArea: document.getElementById("preview-area"),
  previewPlaceholder: document.getElementById("preview-placeholder"),
  previewImageWrap: document.getElementById("preview-image-wrap"),
  previewImage: document.getElementById("preview-image"),
  previewRendering: document.getElementById("preview-rendering"),
  previewLoading: document.getElementById("preview-loading"),
  filesList: document.getElementById("files-list"),
  filesEmpty: document.getElementById("files-empty"),
  attachments: document.getElementById("attachments"),
  workStatus: document.getElementById("work-status"),
  modelImages: document.getElementById("model-images"),
  btnBrain: document.getElementById("btn-brain"),
  dlgBrain: document.getElementById("dlg-brain"),
  brainDetail: document.getElementById("brain-detail"),
  setGdKnowledge: document.getElementById("set-gd-knowledge"),
  setGdBrain: document.getElementById("set-gd-brain"),
  setGdPrior: document.getElementById("set-gd-prior"),
  // Scrub buttons
  btnScrub5b: document.getElementById("btn-scrub-5b"),
  btnScrub1b: document.getElementById("btn-scrub-1b"),
  btnScrub1f: document.getElementById("btn-scrub-1f"),
  btnScrub5f: document.getElementById("btn-scrub-5f"),
  // Live-Verbindung
  setLiveEnabled: document.getElementById("set-live-enabled"),
  liveStatus: document.getElementById("live-status"),
  liveStatusDot: document.querySelector("#live-status .status-dot"),
  liveStatusText: document.querySelector("#live-status .status-text"),
  liveActions: document.getElementById("live-actions"),
  liveHint: document.getElementById("live-hint"),
  linkWsliveeditor: document.getElementById("link-wsliveeditor"),
  btnLiveGet: document.getElementById("btn-live-get"),
  btnLiveSend: document.getElementById("btn-live-send"),
  btnLiveRemove: document.getElementById("btn-live-remove"),
};

let activeSession = null;
let userHasRenamed = false;
let streaming = false;
let currentAiDiv = null;
let accumulatedText = "";
let cursorTimer = null;
let providers = [];
let recentModels = [];
let lastModel = null;
let currentRequest = null;
let previewSeconds = 0;
let previewLevelLength = 0;
let previewRenderingNow = false;
const pendingImages = new Map();

// Model dropdown state
let modelDropdownOpen = false;
let modelGroups = [];
let modelHighlightIndex = -1;
let modelFlatList = [];
let modelFreeOnly = false;
// Map to store group expanded state by group name (persists across filter/free toggle)
const groupExpandedState = new Map();

// Viewport state for preview (drag/zoom) - relativ zur Spielkamera
let previewViewport = { dx: 0, dy: 0, zoom: 1 }; // dx,dy in Level-Einheiten, zoom Faktor
let previewDragState = null; // { startX, startY, startViewportDx, startViewportDy }
let previewPlayState = { playing: false, rafId: null, lastFrameTime: 0, targetFps: 8 };
let previewLoadingTimer = null; // timer for loading indicator (300ms)
let previewPendingRequest = null; // current render request promise for cancellation
let previewLastRenderTime = 0; // for frame skipping

function modelSeesImagesLocal(model) {
  if (!model) return false;
  const p = providers.find((x) => x.providerID === model.providerID);
  const m = p && p.models.find((x) => x.modelID === model.modelID);
  return m?.images === true;
}

function renderAttachments() {
  els.attachments.replaceChildren();
  for (const f of pendingImages.get(activeSession?.id) || []) {
    const b = document.createElement("button");
    b.className = "attachment";
    b.title = f.name + " remove";
    const img = document.createElement("img"); img.src = fileUrl(f); img.alt = f.name;
    b.append(img, document.createTextNode(" ×"));
    b.addEventListener("click", () => {
      pendingImages.set(activeSession.id, (pendingImages.get(activeSession.id) || []).filter((x) => x.name !== f.name));
      renderAttachments();
    });
    els.attachments.append(b);
  }
}

function queueImage(sid, file) {
  const images = pendingImages.get(sid) || [];
  if (images.length >= 6) { systemLine("Attach up to six images per message.", "error"); return; }
  if (images.reduce((n,f)=>n+(f.size||0),0)+(file.size||0) > 24*1024*1024) {
    systemLine("Attachments must not exceed 24 MB in total.", "error"); return;
  }
  if (!images.some((f) => f.name === file.name)) pendingImages.set(sid, [...images, file]);
  if (sid === activeSession?.id) renderAttachments();
}

function renderWorkStatus(session) {
  const a = session.arbeit;
  els.workStatus.hidden = !a || a.status === "fertig" || streaming;
  els.workStatus.querySelector("span").textContent = a ? "Progress saved" + (session.workingLevel?.name ? ": " + session.workingLevel.name : "") : "";
}

document.getElementById("btn-continue").addEventListener("click", () => {
  if (!streaming) { els.input.value = "Continue from the saved progress and complete the remaining work."; sendMessage(); }
});

// ----- Rendering -----

// ----- Sidebar Rendering & Helpers -----

let cachedSessions = [];
let sessionSearchQuery = "";
let pendingDeleteId = null;
let editingSessionId = null;

const SIDEBAR_ICONS = {
  pin: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.75 2.5L13.5 6.25L12 7.75L10.75 7.25L8 10L8.5 12.25L7.25 13.5L4.75 11L2.25 13.5M5.75 8L8.5 5.25L8 4L9.5 2.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  pinFilled: `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.75 2.25a.75.75 0 0 0-1.06 0L7.19 3.75a.75.75 0 0 0-.14.87l.37.73-2.47 2.47a.75.75 0 0 0 0 1.06l1.97 1.97-3.44 3.44a.75.75 0 1 0 1.06 1.06l3.44-3.44 1.97 1.97a.75.75 0 0 0 1.06 0l.97-.97a.75.75 0 0 0 .2-.72l-.44-1.76 2.38-2.38.73.37a.75.75 0 0 0 .87-.14l1.5-1.5a.75.75 0 0 0 0-1.06L9.75 2.25Z"/></svg>`,
  pencil: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.5 2.5L13.5 4.5L5.25 12.75L2.5 13.5L3.25 10.75L11.5 2.5Z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  trash: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4.5H13M6 4.5V3.25C6 2.84 6.34 2.5 6.75 2.5H9.25C9.66 2.5 10 2.84 10 3.25V4.5M11.5 4.5V12.5C11.5 13.05 11.05 13.5 10.5 13.5H5.5C4.95 13.5 4.5 13.05 4.5 12.5V4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
};

function normalizeText(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function relativeTime(isoStr) {
  const ts = Date.parse(isoStr || "");
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "1d";
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function groupSessionsByDate(list) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOf7Days = startOfToday - 7 * 86400000;

  const groups = [
    { key: "pinned", label: "Pinned", items: [] },
    { key: "today", label: "Today", items: [] },
    { key: "yesterday", label: "Yesterday", items: [] },
    { key: "week", label: "Previous 7 days", items: [] },
    { key: "older", label: "Older", items: [] }
  ];

  for (const s of list) {
    if (s.pinned) {
      groups[0].items.push(s);
      continue;
    }
    const ts = Date.parse(s.updated || s.created || "");
    if (!Number.isFinite(ts) || ts < startOf7Days) {
      groups[4].items.push(s);
    } else if (ts >= startOfToday) {
      groups[1].items.push(s);
    } else if (ts >= startOfYesterday) {
      groups[2].items.push(s);
    } else {
      groups[3].items.push(s);
    }
  }

  return groups.filter((g) => g.items.length > 0);
}

function filterSessions(list, query) {
  const q = normalizeText(query).trim();
  if (!q) return list;
  return list.filter((s) => {
    if (normalizeText(s.title).includes(q)) return true;
    const msgs = Array.isArray(s.messages) ? s.messages : [];
    return msgs.some((m) => normalizeText(m.text).includes(q));
  });
}

async function togglePin(id) {
  if (streaming) return;
  const target = cachedSessions.find((s) => s.id === id);
  if (!target) return;
  await geo.sessions.update(id, { pinned: !target.pinned });
  renderSessions(await geo.sessions.list());
}

function startInlineRename(id) {
  if (streaming) return;
  pendingDeleteId = null;
  editingSessionId = id;
  renderSessions(cachedSessions);
}

function confirmInlineDelete(id) {
  if (streaming) return;
  editingSessionId = null;
  pendingDeleteId = id;
  renderSessions(cachedSessions);
}

function buildSessionRow(s) {
  const isActive = Boolean(activeSession && s.id === activeSession.id);
  const isConfirming = pendingDeleteId === s.id;
  const isEditing = editingSessionId === s.id;
  const msgCount = Array.isArray(s.messages) ? s.messages.length : 0;
  const rel = relativeTime(s.updated || s.created);
  const metaText = `${rel ? rel + " · " : ""}${msgCount} msg${msgCount !== 1 ? "s" : ""}`;

  const li = document.createElement("li");
  li.className = "session-item"
    + (isActive ? " active" : "")
    + (s.pinned ? " is-pinned" : "")
    + (isConfirming ? " is-confirming" : "");
  li.dataset.sessionId = s.id;
  li.tabIndex = 0;
  if (isActive) li.setAttribute("aria-current", "true");

  const main = document.createElement("div");
  main.className = "session-row-main";

  if (isEditing) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "session-rename-input";
    input.value = s.title || "New session";
    input.setAttribute("aria-label", "Rename chat");

    let finished = false;
    const commit = async (save) => {
      if (finished) return;
      finished = true;
      editingSessionId = null;
      const trimmed = input.value.trim();
      if (save && trimmed && trimmed !== s.title) {
        await renameSession(s.id, trimmed);
      } else {
        renderSessions(cachedSessions);
      }
    };

    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") { ev.preventDefault(); commit(true); }
      else if (ev.key === "Escape") { ev.preventDefault(); commit(false); }
    });
    input.addEventListener("blur", () => commit(true));
    input.addEventListener("click", (ev) => ev.stopPropagation());

    main.appendChild(input);
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  } else {
    const titleRow = document.createElement("div");
    titleRow.className = "session-title-row";

    if (isActive && streaming) {
      const dot = document.createElement("span");
      dot.className = "session-streaming-dot";
      dot.title = "Generating response…";
      titleRow.appendChild(dot);
    }

    const titleSpan = document.createElement("span");
    titleSpan.className = "title";
    titleSpan.textContent = s.title || "New session";
    titleRow.appendChild(titleSpan);

    const mutedSpan = document.createElement("span");
    mutedSpan.className = "muted";
    mutedSpan.textContent = metaText;

    main.appendChild(titleRow);
    main.appendChild(mutedSpan);
  }

  li.appendChild(main);

  if (isConfirming) {
    const confirmBox = document.createElement("div");
    confirmBox.className = "session-confirm";
    confirmBox.innerHTML = `
      <span class="session-confirm-label">Delete?</span>
      <button type="button" class="session-confirm-btn yes">Yes</button>
      <button type="button" class="session-confirm-btn no">No</button>
    `;
    confirmBox.querySelector(".yes").addEventListener("click", (ev) => {
      ev.stopPropagation();
      pendingDeleteId = null;
      deleteSession(s.id, true);
    });
    confirmBox.querySelector(".no").addEventListener("click", (ev) => {
      ev.stopPropagation();
      pendingDeleteId = null;
      renderSessions(cachedSessions);
    });
    li.appendChild(confirmBox);
  } else if (!isEditing) {
    const actions = document.createElement("div");
    actions.className = "session-actions";
    actions.innerHTML = `
      <button type="button" class="session-act-btn pin${s.pinned ? " is-pinned" : ""}" title="${s.pinned ? "Unpin chat" : "Pin chat"}" aria-label="${s.pinned ? "Unpin chat" : "Pin chat"}">${s.pinned ? SIDEBAR_ICONS.pinFilled : SIDEBAR_ICONS.pin}</button>
      <button type="button" class="session-act-btn rename" title="Rename (F2)" aria-label="Rename chat">${SIDEBAR_ICONS.pencil}</button>
      <button type="button" class="session-act-btn del" title="Delete (Del)" aria-label="Delete chat">${SIDEBAR_ICONS.trash}</button>
    `;

    const pinBtn = actions.querySelector(".pin");
    const renBtn = actions.querySelector(".rename");
    const delBtn = actions.querySelector(".del");
    if (streaming) {
      pinBtn.disabled = true;
      renBtn.disabled = true;
      delBtn.disabled = true;
    }

    pinBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      togglePin(s.id);
    });
    renBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      startInlineRename(s.id);
    });
    delBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      confirmInlineDelete(s.id);
    });

    li.appendChild(actions);
  }

  li.addEventListener("click", () => {
    if (editingSessionId === s.id || pendingDeleteId === s.id) return;
    switchSession(s.id);
  });

  li.addEventListener("keydown", (ev) => {
    if (editingSessionId === s.id) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      switchSession(s.id);
    } else if (ev.key === "F2") {
      ev.preventDefault();
      startInlineRename(s.id);
    } else if (ev.key === "Delete") {
      ev.preventDefault();
      confirmInlineDelete(s.id);
    } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const rows = Array.from(els.sessionList.querySelectorAll(".session-item"));
      const idx = rows.indexOf(li);
      const next = ev.key === "ArrowDown" ? rows[idx + 1] : rows[idx - 1];
      if (next) next.focus();
    }
  });

  return li;
}

function renderSessions(list) {
  cachedSessions = (Array.isArray(list) ? list : []).filter((s) => {
    const hasMsgs = Array.isArray(s.messages) && s.messages.length > 0;
    const hasLevel = Boolean(s.level && s.level.path);
    const customTitle = s.title && s.title !== "New session" && s.title !== "Neue Sitzung";
    return hasMsgs || hasLevel || s.pinned || customTitle;
  });
  const countEl = document.getElementById("session-count");
  if (countEl) countEl.textContent = String(cachedSessions.length);

  const filtered = filterSessions(cachedSessions, sessionSearchQuery);
  const groups = groupSessionsByDate(filtered);

  els.sessionList.innerHTML = "";

  const emptyEl = document.getElementById("session-empty");
  if (emptyEl) emptyEl.hidden = filtered.length > 0;

  for (const group of groups) {
    const header = document.createElement("li");
    header.className = "session-group-header";
    header.setAttribute("role", "presentation");
    header.textContent = group.label;
    els.sessionList.appendChild(header);

    for (const s of group.items) {
      els.sessionList.appendChild(buildSessionRow(s));
    }
  }
}

(function wireSidebarControls() {
  const searchInput = document.getElementById("session-search");
  const clearBtn = document.getElementById("session-search-clear");
  const emptyClearBtn = document.getElementById("session-empty-clear");

  const updateSearch = (val) => {
    sessionSearchQuery = val;
    if (clearBtn) clearBtn.hidden = !val;
    renderSessions(cachedSessions);
  };

  if (searchInput) {
    searchInput.addEventListener("input", () => updateSearch(searchInput.value));
    searchInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && searchInput.value) {
        ev.preventDefault();
        searchInput.value = "";
        updateSearch("");
      } else if (ev.key === "ArrowDown") {
        const firstRow = els.sessionList.querySelector(".session-item");
        if (firstRow) {
          ev.preventDefault();
          firstRow.focus();
        }
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      updateSearch("");
    });
  }

  if (emptyClearBtn) {
    emptyClearBtn.addEventListener("click", () => {
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      updateSearch("");
    });
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "/" || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || (document.activeElement && document.activeElement.isContentEditable)) return;
    if (searchInput) {
      ev.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });
  if (els.chat) {
    const attachCopyBtn = (el) => {
      if (!el.classList?.contains("msg")) return;
      if (el.classList.contains("system") || el.classList.contains("image")) return;
      if (el.querySelector(".msg-copy-btn, .msg-error-copy")) return;
      const isErr = el.classList.contains("error");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isErr ? "msg-error-copy" : "msg-copy-btn";
      btn.title = "Copy message";
      btn.setAttribute("aria-label", "Copy message");
      btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.75" stroke="currentColor" stroke-width="1.4"/><path d="M11 3.25H4.25A1.75 1.75 0 0 0 2.5 5v6.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><span>Copy</span>`;
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const text = Array.from(el.childNodes)
          .filter((n) => n !== btn && !n.classList?.contains("time") && !n.classList?.contains("cursor"))
          .map((n) => n.textContent || "")
          .join("")
          .trim();
        try {
          await navigator.clipboard.writeText(text);
          const span = btn.querySelector("span");
          if (span) span.textContent = "Copied";
          btn.classList.add("copied");
          setTimeout(() => {
            if (span) span.textContent = "Copy";
            btn.classList.remove("copied");
          }, 1400);
        } catch {}
      });
      el.appendChild(btn);
    };
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach(attachCopyBtn);
    }).observe(els.chat, { childList: true });
    els.chat.querySelectorAll(".msg").forEach(attachCopyBtn);
  }
  // Show Apple Motion Graphics splash on startup, then fade out smoothly
  const startupOverlay = document.getElementById("startup-overlay");
  if (startupOverlay) {
    startupOverlay.dataset.splashLock = "1";
    startupOverlay.hidden = false;
    startupOverlay.style.opacity = "1";
    startupOverlay.style.transform = "scale(1)";
    const spinnerEl = document.getElementById("startup-spinner-sm");
    const statusEl = document.getElementById("startup-status");
    const closeSplash = () => {
      startupOverlay.style.opacity = "0";
      startupOverlay.style.transform = "scale(1.02)";
      setTimeout(() => {
        delete startupOverlay.dataset.splashLock;
        startupOverlay.hidden = true;
      }, 440);
    };
    setTimeout(() => {
      const dlg = document.getElementById("dlg-lizenz");
      const laeuft = document.getElementById("lizenz-laeuft");
      const knoepfe = document.getElementById("lizenz-knoepfe");
      const isChecking = () =>
        dlg && dlg.open && ((laeuft && !laeuft.hidden) || !(knoepfe && knoepfe.children.length > 0));
      if (isChecking()) {
        if (spinnerEl) spinnerEl.hidden = false;
        if (statusEl) statusEl.textContent = "Checking license…";
        const poll = setInterval(() => {
          if (!isChecking()) {
            clearInterval(poll);
            closeSplash();
          }
        }, 120);
        setTimeout(() => { clearInterval(poll); closeSplash(); }, 12000);
      } else {
        closeSplash();
      }
    }, 3700);
  }
})();

let chatParticles = null;
let chatParticlesMode = null;
function syncWelcomeParticles(isWelcome) {
  const mode = isWelcome ? "orange" : "multicolor";
  if (chatParticles && chatParticlesMode === mode) return;
  if (chatParticles) {
    chatParticles.destroy();
    chatParticles = null;
  }
  const hostEl = document.getElementById("shell") || document.querySelector(".col.chat");
  if (hostEl) {
    chatParticlesMode = mode;
    chatParticles = createParticleBackground(
      hostEl,
      isWelcome ? { orange: true } : { multicolor: true }
    );
  }
}

function renderChat(session) {
  els.chat.innerHTML = "";
  const hasLevel = session.level && session.level.path;
  const empty = session.messages.length === 0 && !hasLevel;
  els.welcome.classList.toggle("hidden", !empty);
  els.chat.classList.toggle("hidden", empty);
  syncWelcomeParticles(empty);
  for (const m of session.messages) {
    appendMessage(m.role, m.text, m.time, m.kind);
    for (const name of m.attachments || []) appendMessage("image", name);
  }
  if (session.arbeit?.status !== "fertig" && session.arbeit?.text && !session.messages.some((m) => m.text === session.arbeit.text)) {
    appendMessage("ai", session.arbeit.text);
  }
  renderAttachments();
  renderWorkStatus(session);
  showLevelChip(session);
  updateModelDropdown(session);
  scrollChat();
}

function appendMessage(role, text, time, kind) {
  const div = document.createElement("div");
  div.className = "msg " + role + (kind ? " " + kind : "");
  if (role === "image") fillImage(div, text);
  else setBody(div, role, text);
  if (time) {
    const t = document.createElement("span");
    t.className = "time";
    t.textContent = new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    div.appendChild(t);
  }
  els.chat.appendChild(div);
  return div;
}

// KI-Antworten formatiert (sicher, siehe markdown.js), alles andere als reiner Text.
function setBody(div, role, text, cursor = false) {
  if (role === "ai") {
    div.innerHTML = renderMarkdown(text) + (cursor ? '<span class="cursor">▋</span>' : "");
  } else {
    div.textContent = role === "system" ? englishFeedback(text) : text;
  }
}

// Bild-Nachricht: kleines Vorschaubild einer Sitzungsdatei; Klick zeigt es rechts in der Vorschau.
async function fillImage(div, name) {
  div.textContent = name;
  const sid = activeSession && activeSession.id;
  const res = sid ? await geo.files.list(sid) : null;
  const f = res && res.ok && res.files.find((x) => x.name === name);
  if (!f) { div.textContent = name + " (file no longer available)"; return; }
  div.textContent = "";
  const img = document.createElement("img");
  img.src = fileUrl(f);
  img.alt = name;
  img.title = "Show in preview";
  img.addEventListener("click", () => {
    els.previewImage.src = fileUrl(f);
    els.previewImageWrap.classList.remove("hidden");
    els.previewPlaceholder.classList.add("hidden");
  });
  div.prepend(img);
}

function systemLine(text, kind) {
  appendMessage("system", englishFeedback(text), Date.now(), kind);
  scrollChat();
}

function scrollChat() {
  els.chat.scrollTop = els.chat.scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);
}

// ----- Model Dropdown (custom) -----

function updateModelDropdown(session) {
  const want = session.model || lastModel;
  modelGroups = buildModelGroups({ providers, want, recentModels, query: "", nurFrei: modelFreeOnly });
  renderModelPanel();
  updateModelToggleLabel(want);
  updateImageCapability(want);
}

function updateImageCapability(model) {
  els.modelImages.textContent = modelSeesImagesLocal(model) ? "Can view images" : "No image checks – pick a “Vision” model";
}

function updateModelToggleLabel(model) {
  if (!model) {
    els.modelToggleLabel.textContent = "Select model";
    return;
  }
  const p = providers.find((x) => x.providerID === model.providerID);
  const m = p && p.models.find((x) => x.modelID === model.modelID);
  if (!m) { els.modelToggleLabel.textContent = "Select model"; return; }
  let label = m.name + " · " + p.name;
  if (m.images === true) label += " · Vision";
  els.modelToggleLabel.textContent = label;
}

function rememberModel(model) {
  lastModel = model;
  recentModels = [model, ...recentModels.filter((r) => r.providerID !== model.providerID || r.modelID !== model.modelID)].slice(0, 5);
  geo.settings.set("lastModel", JSON.stringify(model));
  geo.settings.set("recentModels", JSON.stringify(recentModels));
}

function setModel(session, model) {
  session.model = model;
  geo.sessions.update(session.id, { model });
}

function renderModelPanel() {
  if (!els.modelPanelGroups) return;
  const scrollTop = els.modelPanelGroups.scrollTop;
  els.modelPanelGroups.innerHTML = "";
  modelFlatList = [];
  let highlightIndex = 0;

  for (const g of modelGroups) {
    // Use group name as the key for expanded state (unique and stable)
    const groupKey = g.name;
    const isExpanded = groupExpandedState.has(groupKey) ? groupExpandedState.get(groupKey) : g.expanded;

    const groupEl = document.createElement("div");
    groupEl.className = "model-group" + (isExpanded ? " expanded" : "");
    groupEl.dataset.groupKey = groupKey;

    const header = document.createElement("div");
    header.className = "model-group-header";
    header.innerHTML = `
      <span class="model-group-arrow">${isExpanded ? "▼" : "▶"}</span>
      <span class="model-group-name">${escapeHtml(g.name)}</span>
      <span class="model-group-count">${g.models.length}</span>
    `;
    header.addEventListener("click", () => toggleGroup(groupKey));
    groupEl.appendChild(header);

    const list = document.createElement("div");
    list.className = "model-group-list";
    list.hidden = !isExpanded;
    for (const m of g.models) {
      const item = document.createElement("div");
      item.className = "model-item";
      item.dataset.provider = m.providerID;
      item.dataset.model = m.modelID;
      item.setAttribute("role", "option");
      item.tabIndex = -1;
      let badges = "";
      if (m.images === true) badges += '<span class="model-badge vision">Vision</span>';
      if (m.providerID === "ollama") badges += '<span class="model-badge local">Local</span>';
      if (m.kosten === "frei") badges += '<span class="model-badge free">Free</span>';
      if (m.kosten === "abo") badges += '<span class="model-badge abo">Abo</span>';
      item.innerHTML = `<span class="model-item-name">${escapeHtml(m.name)}</span><span class="model-item-badges">${badges}</span>`;
      item.addEventListener("click", () => selectModel({ providerID: m.providerID, modelID: m.modelID }));
      list.appendChild(item);
      modelFlatList.push({ element: item, model: { providerID: m.providerID, modelID: m.modelID } });
    }
    groupEl.appendChild(list);
    els.modelPanelGroups.appendChild(groupEl);
  }

  // Restore scroll position
  els.modelPanelGroups.scrollTop = scrollTop;

  // Gewähltes Modell in Flat-Liste finden für Highlight
  const want = activeSession?.model || lastModel;
  if (want) {
    highlightIndex = modelFlatList.findIndex((x) => x.model.providerID === want.providerID && x.model.modelID === want.modelID);
    if (highlightIndex === -1) highlightIndex = 0;
  }
  modelHighlightIndex = highlightIndex;
  updateHighlight();
}

function toggleGroup(groupKey) {
  const groupEl = els.modelPanelGroups.querySelector(`[data-group-key="${escapeHtml(groupKey)}"]`);
  if (!groupEl) return;
  const scrollTop = els.modelPanelGroups.scrollTop;
  const expanded = groupEl.classList.toggle("expanded");
  const list = groupEl.querySelector(".model-group-list");
  const arrow = groupEl.querySelector(".model-group-arrow");
  if (list) list.hidden = !expanded;
  if (arrow) arrow.textContent = expanded ? "▼" : "▶";
  // Save expanded state to Map
  groupExpandedState.set(groupKey, expanded);
  // Update modelGroups for consistency
  for (const g of modelGroups) {
    if (g.name === groupKey) { g.expanded = expanded; break; }
  }
  rebuildFlatList();
  // Restore scroll position
  els.modelPanelGroups.scrollTop = scrollTop;
}

function rebuildFlatList() {
  modelFlatList = [];
  const items = els.modelPanelGroups.querySelectorAll(".model-item");
  for (const item of items) {
    modelFlatList.push({
      element: item,
      model: { providerID: item.dataset.provider, modelID: item.dataset.model }
    });
  }
  const want = activeSession?.model || lastModel;
  if (want) {
    modelHighlightIndex = modelFlatList.findIndex((x) => x.model.providerID === want.providerID && x.model.modelID === want.modelID);
    if (modelHighlightIndex === -1) modelHighlightIndex = 0;
  } else {
    modelHighlightIndex = 0;
  }
  updateHighlight();
}

function updateHighlight() {
  for (let i = 0; i < modelFlatList.length; i++) {
    modelFlatList[i].element.classList.toggle("highlighted", i === modelHighlightIndex);
    if (i === modelHighlightIndex) modelFlatList[i].element.scrollIntoView({ block: "nearest" });
  }
}

// Lukas 29.11.: Ohne Vision kann eine KI ihr Design nicht prüfen – Warnung bei jeder Wahl eines solchen Modells,
// einmal je Sitzung und Modell (nicht nur beim Wechsel von einem Vision-Modell).
const visionGewarnt = new Set();
function selectModel(model) {
  if (!activeSession) return;
  const hasVision = modelSeesImagesLocal(model);
  setModel(activeSession, model);
  rememberModel(model);
  closeModelDropdown();
  updateModelDropdown(activeSession);
  updateImageCapability(model);
  const schluessel = `${activeSession.id}:${model?.providerID}/${model?.modelID}`;
  if (!hasVision && !visionGewarnt.has(schluessel)) {
    visionGewarnt.add(schluessel);
    systemLine("This model can't see images, so it can't check its own design. For new styles pick a model marked Vision – without vision, stick to templates.");
  }
}

function openModelDropdown() {
  if (modelDropdownOpen || providers.length === 0) return;
  modelDropdownOpen = true;
  els.modelPanel.hidden = false;
  els.modelToggle.setAttribute("aria-expanded", "true");
  els.modelToggleChevron.textContent = "▲";
  els.modelPanelFilter.value = "";
  els.modelPanelFilter.focus();
  // Re-render with current groups (no filter)
  renderModelPanel();
  document.addEventListener("click", onOutsideClick);
  document.addEventListener("keydown", onDropdownKeydown);
}

function closeModelDropdown() {
  if (!modelDropdownOpen) return;
  modelDropdownOpen = false;
  els.modelPanel.hidden = true;
  els.modelToggle.setAttribute("aria-expanded", "false");
  els.modelToggleChevron.textContent = "▼";
  document.removeEventListener("click", onOutsideClick);
  document.removeEventListener("keydown", onDropdownKeydown);
}

function onOutsideClick(e) {
  if (!els.modelToggle.contains(e.target) && !els.modelPanel.contains(e.target)) closeModelDropdown();
}

function onDropdownKeydown(e) {
  if (!modelDropdownOpen) return;
  if (e.key === "Escape") { closeModelDropdown(); e.preventDefault(); return; }
  if (e.key === "ArrowDown") { moveHighlight(1); e.preventDefault(); return; }
  if (e.key === "ArrowUp") { moveHighlight(-1); e.preventDefault(); return; }
  if (e.key === "Enter" && modelHighlightIndex >= 0) {
    const item = modelFlatList[modelHighlightIndex];
    if (item) selectModel(item.model);
    e.preventDefault();
  }
}

function moveHighlight(delta) {
  if (modelFlatList.length === 0) return;
  modelHighlightIndex = (modelHighlightIndex + delta + modelFlatList.length) % modelFlatList.length;
  updateHighlight();
}

function filterModelPanel(query) {
  const q = (query || "").trim().toLowerCase();
  const scrollTop = els.modelPanelGroups.scrollTop;
  if (!q) {
    // Kein Filter: ursprüngliche Gruppen anzeigen, stored expanded state beibehalten
    for (const g of modelGroups) {
      const groupEl = els.modelPanelGroups.querySelector(`[data-group-key="${escapeHtml(g.name)}"]`);
      if (!groupEl) continue;
      const list = groupEl.querySelector(".model-group-list");
      const items = list?.querySelectorAll(".model-item");
      if (items) for (const item of items) item.hidden = false;
      groupEl.hidden = false;
      // Restore stored expanded state
      const isExpanded = groupExpandedState.has(g.name) ? groupExpandedState.get(g.name) : g.expanded;
      groupEl.classList.toggle("expanded", isExpanded);
      if (list) list.hidden = !isExpanded;
      const arrow = groupEl.querySelector(".model-group-arrow");
      if (arrow) arrow.textContent = isExpanded ? "▼" : "▶";
    }
  } else {
    // Filter anwenden: Gruppen mit Treffern ausklappen, ohne Treffer ausblenden
    for (const g of modelGroups) {
      const groupEl = els.modelPanelGroups.querySelector(`[data-group-key="${escapeHtml(g.name)}"]`);
      if (!groupEl) continue;
      const list = groupEl.querySelector(".model-group-list");
      const items = list?.querySelectorAll(".model-item");
      let hasMatch = false;
      if (items) {
        for (const item of items) {
          const name = item.querySelector(".model-item-name").textContent.toLowerCase();
          const match = name.includes(q);
          item.hidden = !match;
          if (match) hasMatch = true;
        }
      }
      groupEl.hidden = !hasMatch;
      if (hasMatch) {
        groupEl.classList.add("expanded");
        if (list) list.hidden = false;
        const arrow = groupEl.querySelector(".model-group-arrow");
        if (arrow) arrow.textContent = "▼";
      }
    }
  }
  // Restore scroll position
  els.modelPanelGroups.scrollTop = scrollTop;
  rebuildFlatList();
}

// Event-Listener für das Dropdown
els.modelToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  if (modelDropdownOpen) closeModelDropdown(); else openModelDropdown();
});

els.modelPanelFilter.addEventListener("input", (e) => {
  filterModelPanel(e.target.value);
});

els.modelFreeOnly.addEventListener("change", (e) => {
  modelFreeOnly = e.target.checked;
  updateModelDropdown(activeSession);
});

els.modelPanelFilter.addEventListener("click", (e) => e.stopPropagation());
els.modelPanelFilter.addEventListener("keydown", (e) => e.stopPropagation());
els.modelPanelGroups.addEventListener("click", (e) => e.stopPropagation());

// ----- Sessions -----

async function loadApp() {
  try {
    const list = await geo.sessions.list();
    if (!list.length) {
      await geo.sessions.create();
    }
    let active = await geo.sessions.active();
    if (!active) {
      if (list.length > 0) {
        await geo.sessions.setActive(list[0].id);
      } else {
        await geo.sessions.create();
      }
      active = await geo.sessions.active();
    }
    if (!active) {
      throw new Error("No active session after creation");
    }
    activeSession = active;
    renderSessions(await geo.sessions.list());
    renderChat(activeSession);
    renderFiles(activeSession);
    updateTitle(activeSession.title);
    initPreviewEvents();
    geo.ready();
    loadProviders().catch((e) => geo.error("loadProviders failed:", e));
    loadBrainStatus();
    // Prüfen, ob Diktat-Dienst erreichbar ist (Mikrofon-Knopf nur anzeigen, wenn ja)
    diktatStatusSchnell().then((st) => updateMicVisibility(st.bereit)).catch(() => updateMicVisibility(false));
  } catch (e) {
    geo.error("loadApp failed:", e);
  }
}

async function loadProviders(attempt = 0) {
  if (attempt === 0) {
    const st = await geo.settings.get();
    try { lastModel = JSON.parse(st.lastModel || "null"); } catch { lastModel = null; }
    try { recentModels = JSON.parse(st.recentModels || "[]"); } catch { recentModels = []; }
  }
  // Der selbst gestartete Server braucht ein paar Sekunden; bis zu 30 s lang alle 2 s erneut fragen.
  const res = await geo.opencode.providers();
  if (res.ok) {
    providers = res.providers;
    // Liste noch unvollständig (OpenCode antwortete nicht): anzeigen, was da ist, und weiter nachfragen.
    if (res.unvollstaendig && attempt < 15) setTimeout(() => loadProviders(attempt + 1), 2000);
  } else if (attempt < 15) {
    setTimeout(() => loadProviders(attempt + 1), 2000);
  } else {
    systemLine("OpenCode not connected: " + res.error, "error");
  }
  if (activeSession) updateModelDropdown(activeSession);
}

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

async function tryAutoImportFromLive() {
  if (!activeSession) return;
  try {
    const s = await geo.settings.get();
    if (!s?.gdLiveEnabled) return;
    let st = await geo.live.status();
    if (!st.connected) {
      await geo.live.verbinden().catch(() => {});
      st = await geo.live.status();
    }
    const pill = document.getElementById("live-pill");
    if (pill) pill.classList.toggle("connected", Boolean(st.connected));
    if (!st.connected) return;

    const res = await geo.live.holeLevel(activeSession.id);
    if (res?.ok) {
      await geo.level.use(activeSession.id, res.file.name, "original").catch(() => {});
      activeSession = await geo.sessions.active();
      showLevelChip(activeSession);
      renderFiles(activeSession);
      const objCount = Math.max(0, String(res.level || "").split(";").filter(Boolean).length - 1);
      if (!userHasRenamed && (!activeSession.title || activeSession.title === "New session")) {
        await geo.sessions.rename(activeSession.id, objCount ? `Live Level (${objCount} objs)` : "Live Editor Level");
        activeSession = await geo.sessions.active();
        renderSessions(await geo.sessions.list());
        updateTitle(activeSession.title);
      }
      systemLine(`Auto-imported level from Geometry Dash editor (${objCount} objects).`);
    }
  } catch { /* silent on auto-import */ }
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
  tryAutoImportFromLive();
}

els.btnNew.addEventListener("click", () => {
  newSession().catch((e) => systemLine("Could not create a new session: " + (e.message || String(e)), "error"));
});

async function deleteSession(id, skipConfirm = false) {
  if (streaming) return;
  if (!skipConfirm) {
    confirmInlineDelete(id);
    return;
  }
  await geo.sessions.delete(id);
  const list = await geo.sessions.list();
  if (!list.length) {
    await geo.sessions.create();
  }
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
}

async function renameSession(id, newTitle) {
  if (streaming) return;
  if (typeof newTitle !== "string") {
    startInlineRename(id);
    return;
  }
  const trimmed = newTitle.trim();
  if (!trimmed) return;
  await geo.sessions.rename(id, trimmed);
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  updateTitle(activeSession.title);
}

function updateTitle(title) {
  els.sessionTitle.textContent = title;
  document.title = title + " – GD AI Studio";
}

// ----- Level-Chip -----

function showLevelChip(session) {
  if (!session.level) {
    els.levelChip.hidden = true;
    return;
  }
  const li = session.workingLevel?.info || session.level.info || {};
  els.chipName.textContent = session.workingLevel?.name || session.level.path.split(/[/\\]/).pop();
  const starts = Array.isArray(li.starts) ? li.starts.length : (session.level.info?.starts?.length || 0);
  const seconds = Number.isFinite(li.seconds) ? li.seconds.toFixed(1) : "?";
  els.chipInfo.textContent = `${li.objects ?? "?"} objects · ${seconds} s · ${starts} start positions`;
  els.levelChip.hidden = false;
}

// ----- Level laden -----

async function loadLevelFile(file) {
  if (!file) { systemLine("Could not open this file.", "error"); return; }
  if (streaming) { systemLine("Finish or stop the current task first."); return; }
  if (/\.(png|jpe?g|webp)$/i.test(file)) {
    const sid = activeSession.id;
    const r = await geo.files.addImage(sid, file);
    if (r.ok) { queueImage(sid, r.file); renderFiles(activeSession); }
    else systemLine(r.error, "error");
    return;
  }
  if (/\.(mp4|webm|mov|mkv|gif)$/i.test(file)) {
    const r = await geo.files.addVideo(activeSession.id, file);
    systemLine(r.ok ? "Video reference added. Describe which section the AI should review." : r.error, r.ok ? undefined : "error");
    renderFiles(activeSession); return;
  }
  if (/\.song\.json$/i.test(file)) {                        // Song-Datei: nur in die Sitzungsdateien
    const r = await geo.files.addSong(activeSession.id, file);
    systemLine(r.ok ? "Song analysis added. The AI can now use the beat information." : "Could not add the song analysis.", r.ok ? undefined : "error");
    renderFiles(activeSession);
    return;
  }
  if (/\.(mp3|ogg|wav|m4a|flac)$/i.test(file)) {            // Audio-Datei: kopieren und automatisch auswerten
    systemLine("Audio file added. Analyzing the song (about half a minute)…");
    const r = await geo.files.addAudio(activeSession.id, file);
    if (r.ok) {
      const m = Math.floor((r.dauer || 0) / 60), s = Math.round((r.dauer || 0) % 60);
      systemLine(`Song analyzed: ${r.bpm} BPM, ${m}:${String(s).padStart(2, "0")} min — the AI can now sync decoration to the beat.`);
      renderFiles(activeSession);
    } else {
      systemLine("Could not add the audio file: " + r.error, "error");
    }
    return;
  }
  const res = await geo.python.info(file);
  if (!res.ok) {
    systemLine("Could not load the level: " + res.error, "error");
    return;
  }
  const data = res.data;
  // Level in den Sitzungsordner kopieren
  const copy = await geo.files.addLevel(activeSession.id, file);
  if (!copy.ok) { systemLine("Could not copy the level into the session files.", "error"); return; }
  if (activeSession.level?.path) {
    systemLine("Reference level added: " + copy.file.name + ". Select it as the working level in the file list.");
    renderFiles(activeSession); return;
  }
  const selected = await geo.level.use(activeSession.id, copy.file.name);
  if (!selected.ok) { systemLine(selected.error, "error"); return; }
  activeSession = await geo.sessions.active();
  showLevelChip(activeSession);
  systemLine(
    "Level loaded: " + data.name + " · " + data.objects + " objects · " +
    data.seconds.toFixed(1) + " s · " + data.starts.length + " start positions"
  );
  await geo.sessions.autoTitle(activeSession.id, els.input.value.trim() || file.split(/[/\\]/).pop());
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
  previewLevelLength = data.seconds;
  // Viewport auf Standard zurücksetzen (Spielkamera)
  previewViewport = { dx: 0, dy: 0, zoom: 1 };
  saveViewportToSession();
  if (els.timeSlider) {
    els.timeSlider.max = Math.max(1, data.seconds).toFixed(1);
    els.timeSlider.value = 0;
  }
  updateTimeDisplay();
  // Automatische Vorschau bei 0 s, danach die Auswertung für die KI (läuft im Hintergrund)
  previewSeconds = 0;
  await renderPreview(0);
  geo.level.analyse(activeSession.id).then(async (r) => {
    if (!r.ok) systemLine("Level analysis failed. The AI only has basic level information.", "error");
    activeSession = await geo.sessions.active();
  });
}

// Electron 33 gibt im Sandbox-Modus keinen file.path mehr heraus: Der Knopf nutzt den Windows-Dateidialog des
// Hauptprozesses, Hineinziehen holt den Pfad über webUtils (preload).
async function openFileDialog() {
  const file = await geo.level.pick();
  if (file) loadLevelFile(file);
}

els.btnInsert.addEventListener("click", openFileDialog);

let stylesPanelOpen = false;
let stylesData = null;

async function toggleStylesPanel() {
  if (stylesPanelOpen) {
    closeStylesPanel();
    return;
  }
  try {
    const res = await geo.stile.liste();
    if (!res.ok) {
      systemLine("Could not load styles: " + res.error, "error");
      return;
    }
    stylesData = res;
    renderStylesPanel(res);
    els.stylesPanel.hidden = false;
    stylesPanelOpen = true;
    document.addEventListener("click", onStylesPanelOutsideClick);
    document.addEventListener("keydown", onStylesPanelKeydown);
  } catch (e) {
    systemLine("Could not load styles: " + (e.message || String(e)), "error");
  }
}

function closeStylesPanel() {
  els.stylesPanel.hidden = true;
  stylesPanelOpen = false;
  stylesData = null;
  document.removeEventListener("click", onStylesPanelOutsideClick);
  document.removeEventListener("keydown", onStylesPanelKeydown);
}

function onStylesPanelOutsideClick(e) {
  if (!els.btnStyles.contains(e.target) && !els.stylesPanel.contains(e.target)) {
    closeStylesPanel();
  }
}

function onStylesPanelKeydown(e) {
  if (e.key === "Escape") {
    closeStylesPanel();
    e.preventDefault();
  }
}

function renderStylesPanel(data) {
  const { vorlagen, eigene } = stilGruppen({
    liste: data.liste,
    arten: data.arten,
    eigene: data.eigene
  });
  
  let html = "";
  
  // "+ New style" entry at the top
  html += `<div class="section"><div class="section-title">Templates</div>`;
  html += `<div class="style-item style-item-new" data-new="true">
    <div class="style-preview-new"><span>+</span></div>
    <div class="style-info">
      <div class="style-name">New style</div>
      <div class="style-desc">Create a custom style from scratch</div>
    </div>
  </div>`;
  
  if (vorlagen.length > 0) {
    for (const s of vorlagen) {
      const bildHtml = s.bild
        ? `<img class="style-preview" src="${escapeHtml(s.bild)}" alt="" loading="lazy">`
        : `<div class="style-preview style-preview-placeholder">${escapeHtml(s.titel?.charAt(0) || s.name.charAt(0))}</div>`;
      html += `<div class="style-item" data-name="${escapeHtml(s.name)}" data-titel="${escapeHtml(s.titel || "")}" data-desc="${escapeHtml(s.beschreibung)}">
        <div class="style-preview-wrap">${bildHtml}</div>
        <div class="style-info">
          <div class="style-name">${escapeHtml(s.titel || s.name)}</div>
          <div class="style-desc">${escapeHtml(s.beschreibung)}</div>
        </div>
      </div>`;
    }
  }
  html += `</div>`;
  
  if (eigene.length > 0) {
    html += `<div class="section"><div class="section-title">Your styles</div>`;
    for (const s of eigene) {
      const bildHtml = s.bild
        ? `<img class="style-preview" src="${escapeHtml(s.bild)}" alt="" loading="lazy">`
        : `<div class="style-preview style-preview-placeholder">${escapeHtml(s.titel?.charAt(0) || s.name.charAt(0))}</div>`;
      html += `<div class="style-item" data-name="${escapeHtml(s.name)}" data-titel="${escapeHtml(s.titel || "")}" data-desc="${escapeHtml(s.beschreibung)}">
        <div class="style-preview-wrap">${bildHtml}</div>
        <div class="style-info">
          <div class="style-name">${escapeHtml(s.titel || s.name)}</div>
          <div class="style-desc">${escapeHtml(s.beschreibung)}</div>
        </div>
      </div>`;
    }
    html += `</div>`;
  } else {
    html += `<div class="section"><div class="section-title">Your styles</div>
      <div class="empty-hint">No saved styles yet – finish a style you like and the AI will offer to save it.</div>
    </div>`;
  }
  
  els.stylesPanel.innerHTML = html;
  
  for (const item of els.stylesPanel.querySelectorAll(".style-item")) {
    item.addEventListener("click", () => {
      if (item.dataset.new === "true") {
        const text = neuerStilAuftrag(navigator.language);
        einfuegen(els.input, text);
        els.input.focus();
        closeStylesPanel();
        return;
      }
      const name = item.dataset.name;
      const titel = item.dataset.titel || "";
      const desc = item.dataset.desc;
      const stil = { name, beschreibung: desc };
      if (titel && titel !== name) stil.titel = titel;
      const text = stilAuftrag(stil, navigator.language);
      einfuegen(els.input, text);
      els.input.focus();
      closeStylesPanel();
    });
  }
}

els.btnStyles.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleStylesPanel();
});

["dragenter", "dragover"].forEach((ev) => {
  document.addEventListener(ev, (e) => e.preventDefault(), false);
});
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  if (draggingName) { draggingName = null; return; }      // eigene Datei aus der Liste, nicht neu laden
  for (const f of e.dataTransfer.files) {
    if (/\.(gdlvl|gmd|png|jpe?g|webp|mp4|webm|mov|mkv|gif|mp3|ogg|wav|m4a|flac)$/i.test(f.name) || /\.song\.json$/i.test(f.name)) {
      await loadLevelFile(geo.level.pathOf(f));
    } else systemLine("Unsupported file format: " + f.name, "error");
  }
});

els.input.addEventListener("paste", async (e) => {
  const images = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith("image/"));
  if (!images.length || streaming) return;
  e.preventDefault();
  const sid = activeSession.id;
  for (const item of images) {
    const file = item.getAsFile();
    if (!file) continue;
    const r = await geo.files.addImageBytes(sid, await file.arrayBuffer(), file.name || "Clipboard.png");
    if (r.ok) queueImage(sid, r.file); else systemLine(r.error, "error");
  }
  renderFiles(activeSession);
});

// ----- Chat senden -----

// Die Einweisung der KI (app/agent/geo-agent.md) setzt der Hauptprozess davor; hier nur der Sitzungskontext.
function systemPrompt(session) {
  let prompt = "";
  if (session.level && session.level.info) {
    const li = session.level.info;
    prompt += "Loaded level: " + session.level.path.split(/[/\\]/).pop() +
      " · " + li.objects + " objects · " + li.seconds.toFixed(1) + " s · " +
      li.starts.length + " start positions.";
  }
  return prompt;
}

els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !streaming) {
    e.preventDefault();
    sendMessage();
  }
});

els.btnSend.addEventListener("click", () => {
  if (streaming) {
    stopStream();
  } else {
    sendMessage();
  }
});

async function stopStream() {
  if (currentRequest) await geo.opencode.abort(currentRequest);
}

geo.opencode.onDelta(({ requestID, text }) => {
  if (requestID !== currentRequest || !currentAiDiv) return;
  accumulatedText = text;
  setBody(currentAiDiv, "ai", text, true);
  scrollChat();
});

async function chooseModel() {
  let model = activeSession.model;
  const exists = (m) => m && providers.some((p) => p.providerID === m.providerID && p.models.some((x) => x.modelID === m.modelID));
  if (!exists(model)) {
    try { model = JSON.parse((await geo.settings.get()).lastModel || "null"); } catch { model = null; }
  }
  if (!exists(model) && providers[0] && providers[0].models[0]) {
    model = { providerID: providers[0].providerID, modelID: providers[0].models[0].modelID };
  }
  return exists(model) ? model : null;
}

const CLAUDE_ID = "claude-abo";

// Bisheriger Verlauf als ein Kontext-Block vor der neuen Nachricht (für eine neu angelegte KI-Sitzung).
function withHistory(text, session = activeSession) {
  const history = session.messages.filter((m) => m.role === "user" || m.role === "ai");
  if (!history.length) return text;
  const lines = history.map((m) => (m.role === "user" ? "User: " : "Assistant: ") + m.text + (m.attachments?.length ? " [Images: " + m.attachments.join(", ") + "]" : "")).join("\n");
  return "Previous conversation in this session:\n" + lines + "\n\nNew message:\n" + text;
}

// Liefert die OpenCode-Sitzung; ist sie weg (Server neu gestartet), wird still eine neue angelegt und der
// bisherige Verlauf als ein Kontext-Block vorangestellt.
async function ensureOpencodeSession(text, session = activeSession) {
  const old = session.opencode && session.opencode.sessionID;
  if (old) {
    const ex = await geo.opencode.sessionExists(old);
    if (ex.ok && ex.exists) return { sessionID: old, text };
  }
  const res = await geo.opencode.createSession(session.title);
  if (!res.ok) throw new Error("Could not create an OpenCode session: " + res.error);
  await geo.sessions.update(session.id, { opencode: { sessionID: res.session.id } });
  return { sessionID: res.session.id, text: withHistory(text, session) };
}

function setStreaming(on) {
  streaming = on;
  els.btnSend.innerHTML = on
    ? `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="2" fill="currentColor"/></svg>`
    : `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 12.5V3.5M4 7.5L8 3.5L12 7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  els.btnSend.title = on ? "Stop" : "Send message";
  els.btnSend.setAttribute("aria-label", on ? "Stop" : "Send message");
  els.btnSend.classList.toggle("stop", on);
  els.btnSend.disabled = !on && providers.length === 0;
  if (!on) { clearInterval(cursorTimer); cursorTimer = null; }
  renderWorkStatus(activeSession);
}

async function sendMessage() {
  const attachments = (pendingImages.get(activeSession?.id) || []).map((f) => f.name);
  const text = els.input.value.trim() || (attachments.length ? "Review these reference images." : "");
  if (!text || streaming || !activeSession) return;
  if (providers.length === 0) {
    systemLine("OpenCode not connected — check the path and address in Settings.", "error");
    return;
  }
  const model = await chooseModel();
  if (!model) { systemLine("No models available.", "error"); return; }
  if (attachments.length && !modelSeesImagesLocal(model)) {
    systemLine("Select a model marked “Vision” to send images.", "error"); return;
  }
  setModel(activeSession, model);
  rememberModel(model);
  const session = structuredClone(activeSession);
  const sid = session.id;
  stopPlay();
  const requestID = "req-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  currentRequest = requestID;
  setStreaming(true);

  els.input.value = "";
  if (els.modelFilter && els.modelFilter.value) { els.modelFilter.value = ""; }
  els.welcome.classList.add("hidden");
  syncWelcomeParticles(false);
  els.chat.classList.remove("hidden");
  appendMessage("user", text, Date.now());
  const userMsg = { role: "user", text, time: Date.now(), attachments };
  await geo.sessions.update(sid, { messages: [...session.messages, userMsg] });
  pendingImages.delete(sid);
  renderAttachments();
  for (const name of attachments) appendMessage("image", name);
  if (!userHasRenamed && activeSession.title === "New session") {
    await geo.sessions.autoTitle(activeSession.id, text);
    activeSession = await geo.sessions.active();
    renderSessions(await geo.sessions.list());
    updateTitle(activeSession.title);
  }
  scrollChat();

  accumulatedText = "";
  currentAiDiv = appendMessage("ai", "", Date.now());
  currentAiDiv.classList.add("streaming");
  setBody(currentAiDiv, "ai", "", true);
  cursorTimer = null;          // der Cursor blinkt per CSS
  setStreaming(true);

  let res;
  try {
    if (model.providerID === CLAUDE_ID) {
      // Claude über das Abo: Sitzung fortsetzen; ist sie weg, schickt der Hauptprozess den Verlauf mit.
      const resume = session.claude && session.claude.sessionID;
      res = await geo.claude.send(requestID, sid, resume || null, resume ? text : withHistory(text, session), withHistory(text, session), model, systemPrompt(session), attachments);
      if (res.ok && res.sessionID) await geo.sessions.update(sid, { claude: { sessionID: res.sessionID } });
    } else {
      const oc = await ensureOpencodeSession(text, session);
      res = await geo.opencode.send(requestID, sid, oc.sessionID, oc.text, model, systemPrompt(session), attachments);
      // Der Hauptprozess kann die Modell-Sitzung erneuert haben (Anbieter lehnte den Verlauf ab).
      if (res.sessionID && res.sessionID !== oc.sessionID) session.opencode = { sessionID: res.sessionID };
    }
  } catch (e) {
    res = { ok: false, error: e.message || String(e) };
  }
  currentRequest = null;
  setStreaming(false);

  const saved = (await geo.sessions.list()).find((s) => s.id === sid);
  const messages = [...(saved?.messages || [...session.messages, userMsg])];
  if (res.ok) {
    const answer = res.text || accumulatedText;
    if (answer) messages.push({ role: "ai", text: answer, time: Date.now() });
    for (const name of res.neueDateien || []) {
      if (/\.(png|jpe?g|webp)$/i.test(name)) messages.push({ role: "image", text: name, time: Date.now() });
      else messages.push({ role: "system", text: "Updated file: " + name + (hinweise[name] ? " – " + hinweise[name] : ""), time: Date.now() });
    }
    if (res.aborted) messages.push({ role: "system", text: "Stoped.", time: Date.now() });
  } else {
    if (accumulatedText) messages.push({ role: "ai", text: accumulatedText, time: Date.now() });
    const friendlyError = freundlicherAnbieterFehler(res.error, model?.providerID);
    messages.push({ role: "system", kind: "error", text: "Error: " + friendlyError, time: Date.now() });
  }
  currentAiDiv = null;
  await geo.sessions.update(sid, { messages });
  activeSession = await geo.sessions.active();
  renderSessions(await geo.sessions.list());
  renderChat(activeSession);
  renderFiles(activeSession);
}

async function loadBrainStatus(force=false) {
  const button=document.getElementById("btn-brain-refresh");
  button.disabled=true;
  try {
    const s=await geo.wissen.status(force);
    els.btnBrain.textContent="Knowledge · "+s.dateien;
    const origins=Object.entries(s.quellen||{}).map(([key,n])=>n+" "+({"gd-repo":"Repository","gd-brain":"notes","gd-legacy":"additional references","studio-technik":"native technical references"}[key]||key)).join(", ");
    els.brainDetail.textContent=(s.aktuell?"Up to date. ":"Saved knowledge. ")+origins+". "+s.eintraege+
      " searchable sections. Plus "+(s.referenzlevel||0)+" local reference levels. Updated: "+(s.stand?new Date(s.stand).toLocaleString("en-GB"):"unknown")+
      (s.fehler?". Sync failed: "+englishFeedback(s.fehler.slice(0,300)):"");
    els.btnBrain.title="GD knowledge sources and local reference levels";
  } catch(e) { els.btnBrain.textContent="Check GD Brain"; els.brainDetail.textContent=englishFeedback(e.message||String(e)); }
  finally { button.disabled=false; }
}
els.btnBrain.addEventListener("click",()=>{els.dlgBrain.showModal();loadBrainStatus();});
document.getElementById("btn-brain-refresh").addEventListener("click",()=>loadBrainStatus(true));
document.getElementById("btn-brain-close").addEventListener("click",()=>els.dlgBrain.close());

// ----- Screenshot helpers (for app/build/screenshots.cjs) -----
geo.onShowDialog((dialogId) => {
  const dlg = document.getElementById(dialogId);
  if (dlg) dlg.showModal();
});

geo.onHideDialog((dialogId) => {
  const dlg = document.getElementById(dialogId);
  if (dlg) dlg.close();
});

geo.onLoadSampleLevel(async () => {
  // Try to load a sample level for screenshot
  const samplePath = "samples/eden_layout.gdlvl";
  try {
    const res = await geo.python.info(samplePath);
    if (res.ok) {
      const copy = await geo.files.addLevel(activeSession.id, samplePath);
      if (copy.ok) {
        const selected = await geo.level.use(activeSession.id, copy.file.name);
        if (selected.ok) {
          activeSession = await geo.sessions.active();
          showLevelChip(activeSession);
          systemLine("Sample level loaded for screenshot.");
          await renderPreview(0);
        }
      }
    }
  } catch (e) {
    console.log("[screenshot] load-sample-level failed:", e.message);
  }
});

// ----- Mikrofon (SVG-Symbol, Platzhalter) -----

// ----- Mikrofon (Diktat) -----

let diktatAktiv = null;
let diktatAdresse = "http://127.0.0.1:8730";

function diktatKnopfSetzen(text, laufend) {
  // Das Mikrofon-Symbol bleibt stehen; der Zustand zeigt sich an Farbe, Puls und Tooltip.
  els.btnMic.classList.toggle("diktat-laeuft", !!laufend);
  els.btnMic.title = laufend ? "Recording — click again to stop" : "Dictation: click, speak, click again";
}

function diktatFehler(text) {
  systemLine(text, "error");
  diktatKnopfSetzen("", false);
  diktatAktiv = null;
}

// Text an der Cursor-Stelle einfügen (wie in der Vorlage diktat_quant_terminal.js).
function einfuegen(feld, text) {
  const a = feld.selectionStart;
  const b = feld.selectionEnd;
  const vor = feld.value.slice(0, a);
  const nach = feld.value.slice(b);
  const luecke = (vor && !/\s$/.test(vor)) ? " " : "";
  feld.value = vor + luecke + text + nach;
  const pos = (vor + luecke + text).length;
  try { feld.setSelectionRange(pos, pos); } catch { /* input[type=number] */ }
  feld.dispatchEvent(new Event("input", { bubbles: true }));
  feld.dispatchEvent(new Event("change", { bubbles: true }));
  try { feld.focus(); } catch { }
}

// Status zwischenspeichern: GET /api/diktat braucht beim AI-OS gut 2 s (nachgemessen). Ohne Zwischenspeicher würde
// jede Aufnahme erst nach dieser Pause beginnen und die ersten Wörter verlieren.
let diktatStand = { st: null, zeit: 0 };
async function diktatStatusSchnell() {
  if (diktatStand.st && diktatStand.st.bereit && Date.now() - diktatStand.zeit < 60000) return diktatStand.st;
  const st = await diktatStatusHolen();
  diktatStand = { st, zeit: Date.now() };
  return st;
}
setTimeout(() => { diktatStatusSchnell().catch(() => {}); }, 1500);

async function diktatStatusHolen() {
  try {
    const s = await geo.settings.get();
    diktatAdresse = s.diktatAdresse || "http://127.0.0.1:8730";
  } catch { /* Einstellung nicht lesbar, Default bleibt */ }
  const st = await geo.diktat.status();
  return st;
}

function updateMicVisibility(bereit) {
  if (els.btnMic) els.btnMic.hidden = !bereit;
}

els.btnMic.addEventListener("click", async () => {
  // Wenn Aufnahme läuft: beenden.
  if (diktatAktiv && diktatAktiv.knopf === els.btnMic) {
    diktatAktiv.stopp(false);
    return;
  }
  if (diktatAktiv) {
    systemLine("Stop the other recording first.", "error");
    return;
  }

  // Sofort sichtbar machen, dann (meist aus dem Zwischenspeicher) den Status prüfen.
  diktatKnopfSetzen("", true);
  const st = await diktatStatusSchnell();
  if (!st.bereit) {
    diktatKnopfSetzen("", false);
    systemLine(st.hinweis || "Dictation unavailable — cannot reach AI-OS.", "error");
    return;
  }

  // Aufnahme starten.
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    diktatFehler("Recording is unavailable (no microphone access).");
    return;
  }

  diktatKnopfSetzen("", true);
  els.btnMic.classList.add("diktat-laeuft");

  let spur;
  try {
    spur = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const n = (e && e.name) || "Error";
    let msg;
    if (n === "NotAllowedError") {
      msg = "Windows denied microphone access. Enable desktop app access in Settings → Privacy → Microphone.";
    } else if (n === "SecurityError") {
      msg = "Microphone access was blocked for security reasons.";
    } else if (n === "NotFoundError" || n === "OverconstrainedError") {
      msg = "No microphone found.";
    } else if (n === "NotReadableError" || n === "AbortError") {
      msg = "The microphone is in use by another application.";
    } else {
      msg = "Microphone failed: " + ((e && e.message) || e);
    }
    diktatFehler(msg + "  [" + n + "]");
    return;
  }

  const typ = MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
    ? "audio/webm;codecs=opus"
    : MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "audio/ogg;codecs=opus";
  const stuecke = [];
  const t0 = Date.now();
  const MAX_SEKUNDEN = 300;
  const uhr = setInterval(() => {
    const s = (Date.now() - t0) / 1000;
    if (s >= MAX_SEKUNDEN) diktatAktiv.stopp(false);
  }, 200);

  const rec = new MediaRecorder(spur, typ ? { mimeType: typ } : undefined);

  function aufraeumen() {
    clearInterval(uhr);
    spur.getTracks().forEach((t) => t.stop());
    diktatKnopfSetzen("", false);
    diktatAktiv = null;
  }

  rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) stuecke.push(ev.data); };

  rec.onstop = async () => {
    const verworfen = diktatAktiv && diktatAktiv.verworfen;
    aufraeumen();
    if (verworfen) { systemLine("Discarded."); return; }
    const blob = new Blob(stuecke, { type: typ || "audio/webm" });
    if (!blob.size) { diktatFehler("Nothing recorded."); return; }
    if (blob.size > 25_000_000) { diktatFehler("Recording is too large (over 25 MB)."); return; }

    systemLine("Transcribing…", "system");
    const ab = await blob.arrayBuffer();
    const res = await geo.diktat.text(ab, typ || "audio/webm");
    if (!res.ok) {
      diktatFehler(res.error || "Dictation failed.");
      return;
    }
    if (!res.text) {
      diktatFehler("No speech detected. Try speaking louder.");
      return;
    }
    einfuegen(els.input, res.text);
    systemLine("Dictation inserted.", "system");
  };

  diktatAktiv = {
    knopf: els.btnMic,
    verworfen: false,
    stopp: (verwerfen) => {
      diktatAktiv.verworfen = !!verwerfen;
      try { rec.stop(); } catch { aufraeumen(); }
    },
  };
  rec.start();
  systemLine("Recording — speak now. Click again to finish.", "system");
});

document.querySelectorAll("#welcome .sugg").forEach((b) => b.addEventListener("click", () => {
  els.input.value = b.dataset.text;
  els.input.focus();
}));

// ----- Einstellungen -----

els.dlgSettings.querySelector(".settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await geo.settings.set("python", els.setPython.value.trim());
  await geo.settings.set("gdResources", els.setGd.value.trim());
  await geo.settings.set("opencode", els.setOpencode.value.trim());
  await geo.settings.set("opencodeProgram", els.setOpencodeProgram.value.trim());
  await geo.settings.set("opencodeAutoStart", els.setOpencodeAutoStart.checked);
  await geo.settings.set("diktatAdresse", els.setDiktatAdresse.value.trim() || "http://127.0.0.1:8730");
  await geo.settings.set("gdWissenRepo",els.setGdKnowledge.value.trim());
  await geo.settings.set("gdBrainOrdner",els.setGdBrain.value.trim());
  await geo.settings.set("gdAlteReferenzen",els.setGdPrior.value.trim());
  await geo.settings.set("gdLiveEnabled", els.setLiveEnabled.checked);
  await geo.settings.set("qualitaet", document.getElementById("set-quality").checked);
  els.dlgSettings.close();
  loadBrainStatus(true);
  if (!providers.length) loadProviders();         // neuer Verbindungsversuch mit den geänderten Einstellungen
  diktatStatusSchnell().then((st) => updateMicVisibility(st.bereit)).catch(() => updateMicVisibility(false));
});

// B31 Qualitätsprüfung: Schalter und Referenzordner
async function updateQualityUI() {
  const s = await geo.settings.get();
  document.getElementById("set-quality").checked = s.qualitaet !== false;
  const info = await geo.referenzen.info().catch(() => ({ anzahl: 0 }));
  document.getElementById("quality-ref-count").textContent = `Reference images: ${info.anzahl}`;
}
document.getElementById("btn-quality-refs").addEventListener("click", async () => {
  await geo.referenzen.oeffnen();
  setTimeout(updateQualityUI, 1500);
});
document.getElementById("set-quality").addEventListener("change", async (e) => {
  await geo.settings.set("qualitaet", e.target.checked);
});

els.dlgSettings.querySelector("#btn-settings-cancel").addEventListener("click", () => {
  els.dlgSettings.close();
});

// ----- Live-Verbindung (WSLiveEditor) -----

let liveStatusCleanup = null;
let liveBestaetigungCleanup = null;

async function updateLiveUI() {
  const s = await geo.settings.get();
  const enabled = s.gdLiveEnabled === true;
  els.setLiveEnabled.checked = enabled;
  if (enabled) {
    els.liveStatus.classList.remove("hidden");
    els.liveActions.classList.remove("hidden");
    els.liveHint.classList.add("hidden");
    // Link zu WSLiveEditor GitHub
    if (els.linkWsliveeditor && !els.linkWsliveeditor.hasListener) {
      els.linkWsliveeditor.addEventListener("click", (e) => {
        e.preventDefault();
        geo.connect.openExternal("https://github.com/iAndyHD3/WSLiveEditor");
      });
      els.linkWsliveeditor.hasListener = true;
    }
    // Status abfragen
    try {
      const st = await geo.live.status();
      setLiveStatus(st.connected ? "connected" : st.status);
      if (!st.connected) {
        // Automatisch verbinden versuchen
        const res = await geo.live.verbinden();
        if (res.ok) setLiveStatus("connected");
        else setLiveStatus("error", res.error || "Verbindung fehlgeschlagen");
      }
    } catch (e) {
      setLiveStatus("error", e.message);
    }
    // Status-Listener registrieren
    if (!liveStatusCleanup) {
      liveStatusCleanup = geo.live.onStatusChange(({ connected, status }) => {
        setLiveStatus(connected ? "connected" : status);
      });
    }
    // Bestätigungs-Dialog-Listener
    if (!liveBestaetigungCleanup) {
      liveBestaetigungCleanup = geo.live.onBestaetigungFordern(({ sessionId, grund }) => {
        if (sessionId === activeSession?.id) {
          showBestaetigungDialog(grund);
        }
      });
    }
  } else {
    els.liveStatus.classList.add("hidden");
    els.liveActions.classList.add("hidden");
    els.liveHint.classList.remove("hidden");
    setLiveStatus("disconnected");
    if (liveStatusCleanup) { liveStatusCleanup(); liveStatusCleanup = null; }
    if (liveBestaetigungCleanup) { liveBestaetigungCleanup(); liveBestaetigungCleanup = null; }
  }
}

function setLiveStatus(status, detail = "") {
  const dot = els.liveStatusDot;
  const text = els.liveStatusText;
  dot.className = "status-dot " + status;
  switch (status) {
    case "connected":
      text.textContent = "Verbunden";
      break;
    case "connecting":
      text.textContent = "Verbinde…";
      break;
    case "disconnected":
      text.textContent = "Nicht verbunden";
      break;
    case "error":
      text.textContent = "Fehler: " + detail;
      break;
    default:
      text.textContent = status;
  }
}

function showBestaetigungDialog(grund) {
  const d = document.createElement("dialog");
  d.className = "settings-dialog";
  d.innerHTML = `
    <form method="dialog">
      <h3>Bestätigung erforderlich</h3>
      <p>Das Level im Editor unterscheidet sich vom Original (${englishFeedback(grund)}).</p>
      <p>Möchtest du den gesamten Level-String ersetzen? (<strong>Nicht</strong> per „Ohne Speichern verlassen“ umkehrbar, Undo-Verlauf geht verloren.)</p>
      <div class="dialog-actions">
        <button value="cancel" type="submit" class="btn-ghost">Abbrechen</button>
        <button value="ok" type="submit" class="btn-primary">Ersetzen</button>
      </div>
    </form>
  `;
  d.addEventListener("close", () => {
    const ok = d.returnValue === "ok";
    geo.live.bestaetigungAntwort(activeSession.id, ok);
    d.remove();
  });
  document.body.appendChild(d);
  d.showModal();
}

// Live-Buttons & Quick Live Pill in Chat Header
const quickLiveGet = document.getElementById("btn-quick-live-get");
const quickLiveSend = document.getElementById("btn-quick-live-send");
const livePill = document.getElementById("live-pill");

const syncLivePillStatus = async () => {
  if (!livePill) return;
  try {
    const st = await geo.live.status();
    livePill.classList.toggle("connected", Boolean(st?.connected));
  } catch {}
};
syncLivePillStatus();
geo.live.onStatusChange(({ connected }) => {
  if (livePill) livePill.classList.toggle("connected", Boolean(connected));
});

const runLiveGet = async (btn) => {
  if (!activeSession) return;
  if (btn) btn.disabled = true;
  try {
    const st = await geo.live.status();
    if (!st.connected) await geo.live.verbinden().catch(() => {});
    const res = await geo.live.holeLevel(activeSession.id);
    if (res.ok) {
      await geo.level.use(activeSession.id, res.file.name, "original").catch(() => {});
      activeSession = await geo.sessions.active();
      showLevelChip(activeSession);
      renderFiles(activeSession);
      const objCount = Math.max(0, String(res.level || "").split(";").filter(Boolean).length - 1);
      systemLine(`Level loaded & activated from editor: ${res.file.name} (${objCount} objects)`);
      syncLivePillStatus();
    } else {
      systemLine(res.error, "error");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
};

const runLiveSend = async (btn) => {
  if (!activeSession) return;
  if (btn) btn.disabled = true;
  try {
    const res = await geo.live.sendeAnEditor(activeSession.id);
    if (res.ok) {
      if (res.art === "EXPORT_GMD") {
        systemLine(`Editor not connected (${res.grund}). Level exported as ${res.datei?.name} – ${res.objekte} objects. Import that file in GD (Level > Import).`);
        activeSession = await geo.sessions.active().catch(() => activeSession);
        renderFiles(activeSession);
        showLevelChip(activeSession);
        return;
      }
      let msg = res.art === "NICHTS_NEU" ? "Nichts Neues zu senden (Level schon aktuell)." : "Gesendet: " + res.art;
      if (res.gruppe) msg += " (Gruppe " + res.gruppe + ")";
      if (res.neueObjekte) msg += ", " + res.neueObjekte + " neue Objekte";
      if (res.check) {
        if (res.check.ok) msg += " – Prüfung OK: Layout-Objekte unverändert";
        else msg += " – PRÜFUNG FEHLGESCHLAGEN: " + (res.check.fehlend ? "Objekt fehlt" : JSON.stringify(res.check));
      }
      systemLine(msg, res.check?.ok ? undefined : "error");
    } else {
      systemLine(res.error, "error");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
};

if (quickLiveGet) quickLiveGet.addEventListener("click", () => runLiveGet(quickLiveGet));
if (quickLiveSend) quickLiveSend.addEventListener("click", () => runLiveSend(quickLiveSend));

els.setLiveEnabled.addEventListener("change", async () => {
  await geo.settings.set("gdLiveEnabled", els.setLiveEnabled.checked);
  updateLiveUI();
  syncLivePillStatus();
});

els.btnLiveGet.addEventListener("click", () => runLiveGet(els.btnLiveGet));

els.btnLiveSend.addEventListener("click", () => runLiveSend(els.btnLiveSend));

els.btnLiveRemove.addEventListener("click", async () => {
  if (!activeSession) return;
  const gruppe = await frageText("Gruppe-ID der KI-Deko entfernen", "");
  if (!gruppe) return;
  const g = parseInt(gruppe, 10);
  if (isNaN(g)) { systemLine("Ungültige Gruppen-ID.", "error"); return; }
  els.btnLiveRemove.disabled = true;
  try {
    const res = await geo.live.entferneDeko(activeSession.id, g);
    if (res.ok) systemLine("KI-Deko (Gruppe " + g + ") entfernt.");
    else systemLine(res.error, "error");
  } finally {
    els.btnLiveRemove.disabled = false;
  }
});

// Live-UI initial laden, wenn Einstellungen geöffnet werden
const originalSettingsClick = els.btnSettings.onclick;
els.btnSettings.addEventListener("click", async () => {
  const s = await geo.settings.get();
  els.setPython.value = s.python;
  els.setGd.value = s.gdResources;
  els.setOpencode.value = s.opencode;
  els.setOpencodeProgram.value = s.opencodeProgram || "";
  els.setOpencodeAutoStart.checked = s.opencodeAutoStart !== false;
  els.setDiktatAdresse.value = s.diktatAdresse || "http://127.0.0.1:8730";
  els.setGdKnowledge.value = s.gdWissenRepo || "";
  els.setGdBrain.value = s.gdBrainOrdner || "";
  els.setGdPrior.value = s.gdAlteReferenzen || "";
  els.dlgSettings.showModal();
  updateLiveUI();
  updateQualityUI();
  zeigeBetreiber();
});

// Cleanup beim Schließen des Settings-Dialogs
els.dlgSettings.addEventListener("close", () => {
  if (liveStatusCleanup) { liveStatusCleanup(); liveStatusCleanup = null; }
  if (liveBestaetigungCleanup) { liveBestaetigungCleanup(); liveBestaetigungCleanup = null; }
});

// ----- Vorschau einklappen -----

// (siehe „Bedienung“ am Ende der Datei)

// ----- Vorschau -----

// Datei-URL für ein Bild: Pfad kodiert (Leerzeichen, #), Zeitstempel gegen den Bild-Zwischenspeicher
// (ein ersetztes Vorschaubild hat denselben Namen).
function fileUrl(f) {
  return encodeURI("file:///" + f.path.replace(/\\/g, "/")).replace(/#/g, "%23") + "?t=" + Math.round(f.time || Date.now());
}

// Viewport-Mathematik: reine Funktionen für Tests (kamera-relativ: dx, dy, zoom)
function viewportFromPixels(px, py, viewport, centerX, centerY, breite = 600) {
  // px, py: Pixel-Koordinaten im Bild (0,0 = Mitte)
  // viewport: {dx, dy, zoom}
  // centerX, centerY: Bildmitte in Pixeln (bild.clientWidth/2, bild.clientHeight/2)
  // breite: Kamerabreite in Level-Einheiten (default 600)
  // Rückgabe: {dx, dy} in Level-Einheiten relativ zur Kamera
  const epp = (breite / viewport.zoom) / (centerX * 2); // Einheiten pro Pixel
  return {
    dx: viewport.dx + px * epp,
    dy: viewport.dy - py * epp // Y nach oben
  };
}

function pixelsFromViewport(dx, dy, viewport, centerX, centerY, breite = 600) {
  const epp = (breite / viewport.zoom) / (centerX * 2);
  return {
    px: (dx - viewport.dx) / epp + centerX,
    py: -(dy - viewport.dy) / epp + centerY
  };
}

function zoomAtPoint(viewport, mousePx, mousePy, newZoom, imgWidth, imgHeight, breite = 600) {
  // Zoomt um den Mauspunkt: der Punkt unter der Maus bleibt an derselben Bildschirmposition
  const centerX = imgWidth / 2;
  const centerY = imgHeight / 2;
  // Einheiten pro Pixel vor und nach dem Zoom
  const eppBefore = (breite / viewport.zoom) / imgWidth;
  const eppAfter = (breite / newZoom) / imgWidth;
  // Weltkoordinaten (relativ zur Kamera) des Mauspunkts vor dem Zoom
  const worldDx = viewport.dx + (mousePx - centerX) * eppBefore;
  const worldDy = viewport.dy - (mousePy - centerY) * eppBefore;
  // Neuer Viewport: gleiche Weltkoordinaten an gleicher Bildschirmposition
  const newViewport = {
    ...viewport,
    zoom: newZoom,
    dx: worldDx - (mousePx - centerX) * eppAfter,
    dy: worldDy + (mousePy - centerY) * eppAfter
  };
  return newViewport;
}

function clampTime(t, min, max) {
  return Math.max(min, Math.min(max, t));
}

function formatTime(seconds) {
  const sign = seconds < 0 ? "-" : "";
  const abs = Math.abs(seconds);
  const m = Math.floor(abs / 60);
  const s = (abs % 60).toFixed(1).padStart(4, "0");
  return `${sign}${m}:${s}`;
}

function formatTimeDisplay(current, total) {
  return `${formatTime(current)} / ${formatTime(total)}`;
}

// Viewport aus Session laden/speichern
function loadViewportFromSession(session) {
  if (session.previewViewport) {
    previewViewport = { ...session.previewViewport };
  } else {
    // Standard: Spielkamera (dx=0, dy=0, zoom=1)
    previewViewport = { dx: 0, dy: 0, zoom: 1 };
  }
}

function saveViewportToSession() {
  if (activeSession) {
    geo.sessions.update(activeSession.id, { previewViewport: { ...previewViewport } }).catch(() => {});
  }
}

// Render-Funktion mit Viewport-Unterstützung
async function renderPreview(seconds, options = {}) {
  if (!activeSession) return;
  const sid = activeSession.id;

  // Loading-Indikator nach 300ms
  clearTimeout(previewLoadingTimer);
  previewLoadingTimer = setTimeout(() => {
    if (els.previewLoading) els.previewLoading.classList.remove("hidden");
  }, 300);

  // Abbrechen, wenn bereits eine Anfrage läuft (neueste gewinnt)
  if (previewPendingRequest) {
    // Die alte Anfrage wird einfach ignoriert, wenn sie zurückkommt
  }

  previewRenderingNow = true;
  els.previewRendering.classList.remove("hidden");
  if (els.previewImageWrap.classList.contains("hidden")) {
    els.previewPlaceholder.textContent = "Rendering…";
    els.previewPlaceholder.classList.remove("hidden");
  }

  try {
    const viewport = options.viewport || previewViewport;
    // Kamera-Modus wird an den Hauptprozess übergeben
    const res = await geo.preview.render(sid, seconds, {
      viewport: viewport,
      force: options.force
    });
    clearTimeout(previewLoadingTimer);
    if (els.previewLoading) els.previewLoading.classList.add("hidden");

    if (activeSession?.id !== sid) return;
    if (res.ok && res.file) {
      els.previewImage.src = fileUrl(res.file);
      renderFiles(activeSession);
      els.previewImageWrap.classList.remove("hidden");
      els.previewPlaceholder.classList.add("hidden");
      previewSeconds = seconds;
      els.timeSlider.value = seconds;
      updateTimeDisplay();
      if (els.btnSaveFrame) els.btnSaveFrame.hidden = false;
      previewPendingRequest = null;
      return res.file;
    } else {
      els.previewPlaceholder.textContent = "Preview unavailable: " + englishFeedback(res.error || "unknown error");
      els.previewPlaceholder.classList.remove("hidden");
      if (els.btnSaveFrame) els.btnSaveFrame.hidden = true;
    }
  } catch (e) {
    clearTimeout(previewLoadingTimer);
    if (els.previewLoading) els.previewLoading.classList.add("hidden");
    if (activeSession?.id !== sid) return;
    els.previewPlaceholder.textContent = "Preview error: " + englishFeedback(e.message || String(e));
    els.previewPlaceholder.classList.remove("hidden");
    if (els.btnSaveFrame) els.btnSaveFrame.hidden = true;
  } finally {
    els.previewRendering.classList.add("hidden");
    previewRenderingNow = false;
  }
}

// Zeitanzeige aktualisieren (mm:ss.s / Gesamt)
function updateTimeDisplay() {
  const total = previewLevelLength || Number(els.timeSlider.max) || 0;
  els.timeDisplay.textContent = formatTimeDisplay(previewSeconds, total);
}

// Play/Pause mit echter Zeit (requestAnimationFrame)
function stopPlay() {
  previewPlayState.playing = false;
  if (previewPlayState.rafId) {
    cancelAnimationFrame(previewPlayState.rafId);
    previewPlayState.rafId = null;
  }
  els.btnPlay.textContent = "⏯";
  els.btnPlay.dataset.running = "";
}

async function playStep(timestamp) {
  if (!previewPlayState.playing) return;
  const now = timestamp;
  const frameInterval = 1000 / previewPlayState.targetFps; // ~125ms für 8 fps

  if (now - previewPlayState.lastFrameTime >= frameInterval) {
    const nextTime = Math.min(previewSeconds + frameInterval / 1000, Number(els.timeSlider.max));
    if (nextTime <= previewSeconds + 0.001) {
      // Am Ende angekommen
      stopPlay();
      return;
    }
    previewPlayState.lastFrameTime = now;

    // Frame anfordern (nicht warten, falls zu langsam -> überspringen)
    if (!previewRenderingNow) {
      try {
        await renderPreview(nextTime);
        previewSeconds = nextTime;
        els.timeSlider.value = nextTime;
        updateTimeDisplay();
      } catch {
        // Fehler ignorieren, weiterspielen
      }
    }
    // Wenn renderPreview noch läuft, wird dieser Frame übersprungen (kein Stau)
  }

  previewPlayState.rafId = requestAnimationFrame(playStep);
}

function togglePlay() {
  if (previewPlayState.playing) {
    stopPlay();
  } else {
    if (!activeSession?.level || streaming) return;
    previewPlayState.playing = true;
    previewPlayState.lastFrameTime = performance.now();
    els.btnPlay.textContent = "⏹";
    els.btnPlay.dataset.running = "true";
    previewPlayState.rafId = requestAnimationFrame(playStep);
  }
}

// Scrub-Funktionen
function scrub(delta) {
  stopPlay();
  const newTime = clampTime(previewSeconds + delta, 0, Number(els.timeSlider.max));
  previewSeconds = newTime;
  els.timeSlider.value = newTime;
  updateTimeDisplay();
  renderPreview(newTime);
}

// Scrub beim Ziehen des Sliders (gedrosselt)
let scrubThrottleTimer = null;
function scrubLive(time) {
  stopPlay();
  previewSeconds = time;
  updateTimeDisplay();
  clearTimeout(scrubThrottleTimer);
  scrubThrottleTimer = setTimeout(() => {
    renderPreview(time);
  }, 80); // gedrosselt während des Ziehens
}

// Scrub-Buttons
function setupScrubButtons() {
  if (els.btnScrub5b) els.btnScrub5b.addEventListener("click", () => scrub(-5));
  if (els.btnScrub1b) els.btnScrub1b.addEventListener("click", () => scrub(-1));
  if (els.btnScrub1f) els.btnScrub1f.addEventListener("click", () => scrub(1));
  if (els.btnScrub5f) els.btnScrub5f.addEventListener("click", () => scrub(5));
}

// Drag-Ziehen im Bild
function setupPreviewDrag() {
  const wrap = els.previewImageWrap;
  const img = els.previewImage;

  wrap.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return; // nur linke Maustaste
    if (!activeSession?.level) return;
    e.preventDefault();
    const rect = wrap.getBoundingClientRect();
    previewDragState = {
      startX: e.clientX,
      startY: e.clientY,
      startViewportDx: previewViewport.dx,
      startViewportDy: previewViewport.dy,
      wrapRect: rect
    };
    wrap.style.cursor = "grabbing";
  });

  window.addEventListener("mousemove", (e) => {
    if (!previewDragState) return;
    e.preventDefault();
    const dx = e.clientX - previewDragState.startX;
    const dy = e.clientY - previewDragState.startY;
    // Bildschirm-Pixel zu Level-Einheiten (Y invertiert)
    // Einheiten pro Pixel = (600/zoom) / bildBreite
    const img = els.previewImage;
    const imgWidth = img.clientWidth || rect.width;
    const epp = (600 / previewViewport.zoom) / imgWidth;
    previewViewport.dx = previewDragState.startViewportDx - dx * epp;
    previewViewport.dy = previewDragState.startViewportDy + dy * epp;
    saveViewportToSession();
    // Live-Vorschau während des Ziehens (gedrosselt)
    clearTimeout(scrubThrottleTimer);
    scrubThrottleTimer = setTimeout(() => {
      renderPreview(previewSeconds, { viewport: previewViewport });
    }, 50);
  });

  window.addEventListener("mouseup", () => {
    if (!previewDragState) return;
    previewDragState = null;
    wrap.style.cursor = "grab";
    // Scharfes Rendern nach Loslassen
    renderPreview(previewSeconds, { viewport: previewViewport });
  });
}

// Mausrad-Zoom
function setupPreviewWheel() {
  const wrap = els.previewImageWrap;
  wrap.addEventListener("wheel", (e) => {
    if (!activeSession?.level) return;
    e.preventDefault();
    const rect = wrap.getBoundingClientRect();
    const mousePx = e.clientX - rect.left;
    const mousePy = e.clientY - rect.top;

    const zoomFactor = e.deltaY > 0 ? 1 / 1.15 : 1.15; // rein/raus, Faktor 1.15 je Raste
    const newZoom = Math.max(0.25, Math.min(8, previewViewport.zoom * zoomFactor));

    previewViewport = zoomAtPoint(previewViewport, mousePx, mousePy, newZoom, rect.width, rect.height);
    saveViewportToSession();

    // Live-Vorschau während des Zoomens (gedrosselt)
    clearTimeout(scrubThrottleTimer);
    scrubThrottleTimer = setTimeout(() => {
      renderPreview(previewSeconds, { viewport: previewViewport });
    }, 50);
  }, { passive: false });
}

// Doppelklick: zurück zur Spielkamera (dx=0, dy=0, zoom=1)
function setupPreviewDoubleClick() {
  const wrap = els.previewImageWrap;
  wrap.addEventListener("dblclick", () => {
    if (!activeSession?.level) return;
    previewViewport = { dx: 0, dy: 0, zoom: 1 };
    saveViewportToSession();
    renderPreview(previewSeconds, { viewport: previewViewport });
  });
}

// Tastatur-Shortcuts für Vorschau
function setupPreviewKeyboard() {
  document.addEventListener("keydown", (e) => {
    // Nur wenn Vorschau fokussiert ist und kein Eingabefeld aktiv
    const activeEl = document.activeElement;
    const isInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.isContentEditable);
    const previewFocused = els.previewArea?.contains(activeEl) || els.previewImageWrap?.contains(activeEl) || els.timeSlider === activeEl;

    if (!previewFocused || isInput) return;
    if (!activeSession?.level) return;

    switch (e.key) {
      case " ":
        e.preventDefault();
        togglePlay();
        break;
      case "ArrowLeft":
        e.preventDefault();
        scrub(e.shiftKey ? -5 : -1);
        break;
      case "ArrowRight":
        e.preventDefault();
        scrub(e.shiftKey ? 5 : 1);
        break;
      case "Home":
        e.preventDefault();
        scrub(-previewSeconds); // zum Anfang
        break;
      case "End":
        e.preventDefault();
        scrub(Number(els.timeSlider.max) - previewSeconds); // zum Ende
        break;
    }
  });
}

// Slider-Events
function setupTimeSlider() {
  els.timeSlider.addEventListener("input", (e) => {
    const t = Number(e.target.value);
    scrubLive(t);
  });
  els.timeSlider.addEventListener("change", (e) => {
    const t = Number(e.target.value);
    clearTimeout(scrubThrottleTimer);
    renderPreview(t);
  });
  // Fokus für Tastatur
  els.timeSlider.addEventListener("focus", () => {
    els.previewArea?.classList.add("focused");
  });
  els.timeSlider.addEventListener("blur", () => {
    els.previewArea?.classList.remove("focused");
  });
}

// Init alle Preview-Events
function initPreviewEvents() {
  setupScrubButtons();
  setupPreviewDrag();
  setupPreviewWheel();
  setupPreviewDoubleClick();
  setupPreviewKeyboard();
  setupTimeSlider();
  els.btnPlay.addEventListener("click", togglePlay);
}

// Vorschau passend zur Sitzung: neuestes Bild oder Platzhalter; Zeitregler auf die Levellänge.
function syncPreview(session, list) {
  const info = session && (session.workingLevel?.info || session.level?.info);
  previewLevelLength = info?.seconds || 0;
  if (els.timeSlider) {
    els.timeSlider.max = Math.max(1, previewLevelLength).toFixed(1);
    els.timeSlider.disabled = !info;
  }
  loadViewportFromSession(session);

  const latest = (list || []).find((f) => f.name === session.letzteVorschau?.bild) || (list || []).find((f) => f.kind === "render");
  const hasPreview = !!latest;
  if (hasPreview) {
    els.previewImage.src = fileUrl(latest);
    els.previewImageWrap.classList.remove("hidden");
    els.previewPlaceholder.classList.add("hidden");
    const sec = latest.name === session.letzteVorschau?.bild ? session.letzteVorschau.zeit : Number(/-([\d.]+)s\.png$/.exec(latest.name)?.[1] || 0);
    previewSeconds = sec;
    if (els.timeSlider) els.timeSlider.value = sec;
    updateTimeDisplay();
  } else if (!previewRenderingNow) {
    els.previewImage.removeAttribute("src");
    els.previewImageWrap.classList.add("hidden");
    els.previewPlaceholder.textContent = info ? "No preview yet. Drag the time slider to render." : "Load a level to see a preview.";
    els.previewPlaceholder.classList.remove("hidden");
    if (els.timeSlider) els.timeSlider.value = 0;
    previewSeconds = 0;
    updateTimeDisplay();
  }
  if (els.btnSaveFrame) els.btnSaveFrame.hidden = !hasPreview;
  stopPlay();
}

const FOLDER_NAMES = { eingabe: "Input", ausgabe: "Output", bilder: "Images", verlauf:"History" };
let draggingName = null;          // Datei, die gerade aus der Liste gezogen wird (intern oder hinaus)

let renderFilesLauf = 0;          // nur der neueste Aufbau der Liste darf schreiben (sonst doppelte Einträge)

async function renderFiles(session) {
  const lauf = ++renderFilesLauf;
  els.filesList.innerHTML = "";
  if (!session || !session.id) {
    els.filesEmpty.classList.remove("hidden");
    return;
  }
  try {
    const res = await geo.files.list(session.id);
    if (lauf !== renderFilesLauf) return;
    els.filesList.innerHTML = "";
    if (session === activeSession) syncPreview(session, res.ok ? res.files : []);
    const list = res.ok && res.files ? res.files : [];
    els.filesEmpty.classList.toggle("hidden", list.length > 0);
    if (!list.length) return;
    for (const key of Object.keys(FOLDER_NAMES)) {
      const inFolder = list.filter((f) => f.folder === key);
      const box = document.createElement("div");
      box.className = "folder" + ((ui.closed[key] ?? ["bilder","verlauf"].includes(key)) ? " closed" : "");
      box.dataset.folder = key;
      box.innerHTML = `<div class="folder-head"><span class="arrow">▾</span>${FOLDER_NAMES[key]}<span class="count">${inFolder.length}</span></div><ul class="folder-items" role="list"></ul>`;
      box.querySelector(".folder-head").addEventListener("click", () => {
        box.classList.toggle("closed");
        ui.closed[key] = box.classList.contains("closed");
        saveUi();
      });
      const open = document.createElement("button");
      open.textContent = "📂";
      open.title = FOLDER_NAMES[key] + " — open in Explorer";
      open.className = "btn-folder-open";
      open.addEventListener("click",async e=>{
        e.stopPropagation();
        const r = await geo.files.openFolder(session.id,key);
        if (!r.ok) systemLine("Could not open the folder: " + r.error,"error");
      });
      box.querySelector(".folder-head").appendChild(open);
      // Ziel für Dateien aus anderen Ordnern
      box.addEventListener("dragover", (e) => { if (draggingName) { e.preventDefault(); box.classList.add("drop-target"); } });
      box.addEventListener("dragleave", () => box.classList.remove("drop-target"));
      box.addEventListener("drop", async (e) => {
        box.classList.remove("drop-target");
        if (!draggingName) return;
        e.preventDefault();
        e.stopPropagation();
        const name = draggingName;
        draggingName = null;
        const r = await geo.files.setFolder(session.id, name, key);
        if (!r.ok) systemLine("Could not move the file: " + r.error, "error");
        renderFiles(session);
      });
      const ul = box.querySelector(".folder-items");
      if (!inFolder.length) ul.innerHTML = '<li class="folder-empty">Empty — drag files here</li>';
      for (const f of inFolder) ul.appendChild(fileRow(session, f));
      els.filesList.appendChild(box);
    }
  } catch (e) {
    els.filesEmpty.textContent = "File list error: " + (e.message || String(e));
    els.filesEmpty.classList.remove("hidden");
  }
}

function fileRow(session, f) {
  const li = document.createElement("li");
  li.className = "file-item";
  li.draggable = true;
  li.title = "Drag to another folder, the desktop or File Explorer";
  const kindClass = { level: "level", song: "song", render: "render" }[f.kind] || "file";
  const kindText = { level: "Level", song: "Song", render: "Image", audio: "Audio", video: "Video" }[f.kind] || "File";
  li.innerHTML = `
    <span class="kind ${kindClass}">${kindText}</span>
    <span class="name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
    <span class="size">${(f.size / 1024).toFixed(1)} KB</span>
    <span class="actions">
      <button class="btn-show" title="Show in folder">📂</button>
      <button class="btn-save" title="Save as…">⬇</button>
    </span>`;
  if (f.kind === "render" || f.kind === "level") {
    const use = document.createElement("button");
    use.textContent = f.kind === "render" ? "Attach" : ["ausgabe","verlauf"].includes(f.folder) ? "Continue working" : "Use as original";
    use.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      if (streaming) return;
      if (f.kind === "render") { queueImage(session.id, f); return; }
      const r = await geo.level.use(session.id, f.name, ["ausgabe","verlauf"].includes(f.folder) ? "working" : "original");
      if (!r.ok) { systemLine(r.error, "error"); return; }
      activeSession = await geo.sessions.active();
      renderChat(activeSession); renderFiles(activeSession);
      await geo.level.analyse(session.id);
    });
    li.querySelector(".actions").prepend(use);
  }
  // Ziehen: echtes Windows-Ziehen (hinaus auf Desktop/Explorer). Fällt die Datei auf einen Ordner der Liste,
  // erkennt das der Ordner über draggingName und verschiebt nur die Zuordnung.
  li.addEventListener("dragstart", (e) => {
    e.preventDefault();
    draggingName = f.name;
    geo.files.startDrag(session.id, f.name);
    setTimeout(() => { if (draggingName === f.name) draggingName = null; }, 20000);
  });
  if (f.kind === "render") {
    const nameSpan = li.querySelector(".name");
    nameSpan.style.cursor = "pointer";
    nameSpan.title = "Show in preview";
    nameSpan.addEventListener("click", () => {
      els.previewImage.src = fileUrl(f);
      els.previewImageWrap.classList.remove("hidden");
      els.previewPlaceholder.classList.add("hidden");
      previewSeconds = parseFloat(f.name.replace("vorschau-", "")) || 0;
      els.timeSlider.value = previewSeconds;
      els.timeDisplay.textContent = previewSeconds.toFixed(1) + " s";
    });
  }
  li.querySelector(".btn-show").addEventListener("click", (ev) => {
    ev.stopPropagation();
    geo.files.show(session.id, f.name).catch(() => {});
  });
  li.querySelector(".btn-save").addEventListener("click", (ev) => {
    ev.stopPropagation();
    geo.files.saveAs(session.id, f.name).then((r) => {
      if (!r.ok) systemLine("Could not save the file: " + r.error, "error");
    });
  });
  return li;
}

// Zeitregler: erst bei "change" (Loslassen) neu rendern
if (els.timeSlider) {
  els.timeSlider.addEventListener("input", () => {
    els.timeDisplay.textContent = parseFloat(els.timeSlider.value).toFixed(1) + " s";
  });
  els.timeSlider.addEventListener("change", async () => {
    stopPlay();
    if (!activeSession || !activeSession.level) return;
    const s = parseFloat(els.timeSlider.value);
    await renderPreview(s);
  });
  els.btnPlay.title = "Play/Pause (Space)";
  els.btnPlay.addEventListener("click", togglePlay);
  els.btnSaveFrame.addEventListener("click", async () => {
    if (!activeSession) return;
    const res = await geo.preview.saveFrame(activeSession.id);
    if (res.ok) systemLine("Frame saved to Output folder.");
    else systemLine(res.error, "error");
  });
}

// ----- Lizenz (Anmeldung mit Patreon) -----
// Der Dialog liegt über allem, bis eine gültige Lizenz aktiv ist. In der Entwicklung (ohne GEO_LIZENZ=an) bleibt er zu.
const lizenzEls = {
  dlg: document.getElementById("dlg-lizenz"),
  titel: document.getElementById("lizenz-titel"),
  text: document.getElementById("lizenz-text"),
  hinweis: document.getElementById("lizenz-hinweis"),
  nummer: document.getElementById("lizenz-nummer"),
  nummerWert: document.getElementById("lizenz-nummer-wert"),
  geraete: document.getElementById("lizenz-geraete"),
  laeuft: document.getElementById("lizenz-laeuft"),
  knoepfe: document.getElementById("lizenz-knoepfe"),
  konto: document.getElementById("set-konto-section"),
  kontoText: document.getElementById("konto-text"),
  kontoMeldung: document.getElementById("konto-meldung"),
};
let lizenzZustand = {};
let lizenzSichtbar = false;

function zeigeLizenz(z) {
  if (!z) return;
  lizenzZustand = z;
  const a = lizenzAnsicht(z);
  const warSichtbar = lizenzSichtbar;
  lizenzSichtbar = a.sichtbar;
  zeigeKonto(z);
  if (!a.sichtbar) {
    if (lizenzEls.dlg.open) lizenzEls.dlg.close();
    // erster Start: nach der Anmeldung kommt der Einrichtungs-Assistent
    if (warSichtbar) isSetupDone().then((done) => { if (!done) showSetupAssistant(); }).catch(() => {});
    return;
  }
  lizenzEls.titel.textContent = a.titel;
  lizenzEls.text.textContent = a.text || "";
  lizenzEls.text.hidden = !a.text;
  lizenzEls.hinweis.textContent = a.hinweis || "";
  lizenzEls.hinweis.hidden = !a.hinweis;
  lizenzEls.nummerWert.textContent = a.nummer || "";
  lizenzEls.nummer.hidden = !a.nummer;
  lizenzEls.laeuft.hidden = !a.laeuft;
  lizenzEls.geraete.replaceChildren();
  lizenzEls.geraete.hidden = !a.geraete?.length;
  for (const g of a.geraete || []) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = g.name;
    info.append(name);
    if (g.zuletzt) {
      const wann = document.createElement("small");
      wann.textContent = `last used ${new Date(g.zuletzt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
      info.append(wann);
    }
    const knopf = document.createElement("button");
    knopf.type = "button";
    knopf.className = "btn-secondary";
    knopf.textContent = "Sign out";
    knopf.addEventListener("click", () => lizenzAktion(`geraet:${g.id}`));
    li.append(info, knopf);
    lizenzEls.geraete.append(li);
  }
  lizenzEls.knoepfe.replaceChildren(...a.knoepfe.map((k) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = k.art === "link" ? "btn-link" : `btn-${k.art}`;
    b.textContent = k.label;
    b.dataset.aktion = k.id;
    b.addEventListener("click", () => lizenzAktion(k.id));
    return b;
  }));
  // andere offene Dialoge schließen, damit der Anmeldedialog oben liegt
  document.querySelectorAll("dialog[open]").forEach((d) => { if (d !== lizenzEls.dlg) d.close(); });
  if (!lizenzEls.dlg.open) lizenzEls.dlg.showModal();
}

function zeigeKonto(z) {
  const k = kontoAnsicht(z);
  lizenzEls.konto.hidden = !k.sichtbar;
  if (!k.sichtbar) return;
  lizenzEls.kontoText.textContent = k.text;
  lizenzEls.kontoMeldung.textContent = k.meldung || "";
  lizenzEls.kontoMeldung.hidden = !k.meldung;
  document.getElementById("btn-konto-abmelden").hidden = !k.angemeldet;
  document.getElementById("btn-konto-geraet").hidden = !k.angemeldet || !k.geraeteVerwaltung;
  document.getElementById("konto-geraete-hinweis").hidden = !k.geraeteVerwaltung;
}

async function lizenzAktion(id) {
  try {
    if (id === "anmelden") {
      zeigeLizenz({ ...lizenzZustand, laeuft: true });
      zeigeLizenz(await geo.lizenz.anmelden());
    } else if (id === "abbrechen") {
      await geo.lizenz.abbrechen();
    } else if (id === "pruefen") {
      zeigeLizenz({ ...lizenzZustand, pruefe: true });
      zeigeLizenz(await geo.lizenz.pruefen());
    } else if (id === "anderes_konto") {
      zeigeLizenz(await geo.lizenz.abmelden());
    } else if (id === "patreon") {
      await geo.lizenz.patreonSeite();
    } else if (id.startsWith("geraet:")) {
      zeigeLizenz({ ...lizenzZustand, pruefe: true });
      zeigeLizenz(await geo.lizenz.geraetAbmelden(id.slice(7)));
    }
  } catch (e) {
    zeigeLizenz({ pflicht: true, grund: "server_fehler" });
    geo.error("Lizenz:", e?.message || String(e));
  }
}

lizenzEls.dlg.addEventListener("cancel", (e) => e.preventDefault()); // Esc schließt den Anmeldedialog nicht
document.getElementById("btn-konto-abmelden").addEventListener("click", async () => {
  els.dlgSettings.close();
  zeigeLizenz(await geo.lizenz.abmelden());
});
document.getElementById("btn-konto-geraet").addEventListener("click", async () => {
  const z = await geo.lizenz.diesesGeraetFreigeben();
  if (z.angemeldet) zeigeKonto(z);           // offline: Hinweis im Konto-Bereich
  else { els.dlgSettings.close(); zeigeLizenz(z); }
});
geo.lizenz.onAenderung(zeigeLizenz);
geo.lizenz.zustand().then(zeigeLizenz).catch((e) => geo.error("Lizenz-Zustand:", e?.message || String(e)));

// ----- Updates (öffentliche Ausgabe; Host zeigt nur die Version) -----

let appInfo = {};
let updateBannerWeg = null;            // „Later“ gilt für diese Version, bis zum nächsten Start
let updateBannerSoll = false;
const updateBanner = document.getElementById("update-banner");
// Der Hinweis ist ein Popover (oberste Ebene). Ist ein modaler Dialog offen (Anmeldung, Einrichtung), wäre alles außerhalb
// davon nicht klickbar – deshalb wandert der Hinweis in den obersten offenen Dialog und beim Schließen wieder zurück.
function updateBannerPlatzieren() {
  try {
    if (!updateBannerSoll) { if (updateBanner.matches(":popover-open")) updateBanner.hidePopover(); return; }
    const ziel = [...document.querySelectorAll("dialog[open]")].filter((d) => d.matches(":modal")).at(-1) || document.body;
    if (updateBanner.parentElement !== ziel) {
      if (updateBanner.matches(":popover-open")) updateBanner.hidePopover();
      ziel.append(updateBanner);
    }
    if (!updateBanner.matches(":popover-open")) updateBanner.showPopover();
  } catch { updateBanner.hidden = !updateBannerSoll; }
}
new MutationObserver(() => updateBannerPlatzieren())
  .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
function zeigeUpdate(z) {
  const a = updateAnsicht(z || {}, appInfo);
  document.getElementById("update-kopf").textContent = a.kopf;
  document.getElementById("update-text").textContent = a.text;
  document.getElementById("btn-update-pruefen").hidden = !a.pruefen;
  document.getElementById("btn-update-neustart").hidden = !a.neustart;
  updateBannerSoll = !!a.banner && !(updateBannerWeg === z?.neu && !a.banner.automatisch);
  if (updateBannerSoll) {
    document.getElementById("update-banner-titel").textContent = a.banner.titel;
    document.getElementById("update-banner-text").textContent = a.banner.text;
    document.getElementById("update-banner-notizen").textContent = a.banner.notizen;
    document.getElementById("update-banner-details").hidden = !a.banner.notizen;
  }
  updateBannerPlatzieren();
}
async function updateNeustart() {
  const ok = await geo.update.installieren();
  if (!ok) zeigeUpdate(await geo.update.zustand());
}
document.getElementById("btn-update-pruefen").addEventListener("click", async () => {
  zeigeUpdate({ status: "pruefe" });
  zeigeUpdate(await geo.update.pruefen());
});
document.getElementById("btn-update-neustart").addEventListener("click", updateNeustart);
document.getElementById("btn-update-banner-neustart").addEventListener("click", updateNeustart);
document.getElementById("btn-update-banner-spaeter").addEventListener("click", async () => {
  const z = await geo.update.zustand();
  if (z?.status === "neustart") await geo.update.spaeter();    // automatischen Neustart abbrechen → beim Beenden
  updateBannerWeg = z?.neu ?? null;
  updateBannerSoll = false;
  updateBannerPlatzieren();
});
// Ladebildschirm beim Start (nur öffentliche Ausgabe): sichtbar, bis der Sofort-Update-Check fertig ist.
const startupOverlay = document.getElementById("startup-overlay");
const startupStatus = document.getElementById("startup-status");
function startupText(z) {
  if (!z) return "Checking for updates…";
  if (z.status === "laedt") {
    const p = Number.isFinite(z.prozent) && z.prozent > 0 ? ` ${Math.min(100, z.prozent)}%` : "";
    return `Downloading update${p}…`;
  }
  if (z.status === "neustart" || z.status === "bereit") return "Installing update…";
  return "Checking for updates…";
}
function startupZeigen() {
  if (!startupOverlay) return;
  startupOverlay.hidden = false;
  document.body.classList.add("startup-laeuft");
}
function startupVerbergen() {
  if (!startupOverlay || startupOverlay.dataset.splashLock === "1") return;
  startupOverlay.hidden = true;
  document.body.classList.remove("startup-laeuft");
}
geo.update.onZustand((z) => {
  zeigeUpdate(z);
  if (startupOverlay && !startupOverlay.hidden) startupStatus.textContent = startupText(z);
});

// ----- Betreiber-Bereich (nur Host mit Inhaber-Lizenz; der Hauptprozess prüft jeden Aufruf selbst) -----

const betrEl = (id) => document.getElementById(id);
function betreiberMeldung(text) {
  betrEl("betreiber-meldung").textContent = text || "";
  betrEl("betreiber-meldung").hidden = !text;
}
function betreiberLog(zeilen) {
  const pre = betrEl("betreiber-log");
  pre.hidden = !zeilen.length;
  pre.textContent = zeilen.join("\n");
  pre.scrollTop = pre.scrollHeight;
}
async function zeigeBetreiber() {
  const s = await geo.betreiber.stand().catch(() => ({ erlaubt: false }));
  betrEl("set-betreiber-section").hidden = !s.erlaubt;
  if (!s.erlaubt) return;
  const teile = [];
  teile.push(s.repo ? `Project: ${s.repo}` : "Project folder not found.");
  if (s.aktuell) teile.push(`project version ${s.aktuell}`);
  teile.push(`customers: ${s.stabil?.version ?? "nothing released yet"}`);
  teile.push(`test channel: ${s.test?.version ?? "empty"}`);
  betrEl("betreiber-stand").textContent = teile.join(" · ");
  if (!betrEl("betreiber-version").value) betrEl("betreiber-version").value = s.vorschlag || "";
  const freigebbar = s.test && (!s.stabil || s.test.version !== s.stabil.version);
  betrEl("btn-betreiber-freigeben").hidden = !freigebbar || s.laeuft;
  if (freigebbar) betrEl("btn-betreiber-freigeben").textContent = `Release ${s.test.version} to everyone`;
  betrEl("btn-betreiber-host").hidden = !s.hostInstaller || s.laeuft;
  if (s.hostInstaller) betrEl("btn-betreiber-host").textContent = `Install Host ${s.hostInstaller.version}`;
  betrEl("btn-betreiber-veroeffentlichen").disabled = s.laeuft || !s.repo;
  betrEl("btn-betreiber-abbrechen").hidden = !s.laeuft;
  betreiberLog(s.log || []);
}
betrEl("btn-betreiber-veroeffentlichen").addEventListener("click", async () => {
  betreiberMeldung("");
  const r = await geo.betreiber.veroeffentlichen({
    version: betrEl("betreiber-version").value.trim(),
    notizen: betrEl("betreiber-notizen").value,
    ohneMotor: betrEl("betreiber-ohne-motor").checked,
    mitHost: betrEl("betreiber-mit-host").checked,
  });
  if (!r.ok) betreiberMeldung(r.grund);
  zeigeBetreiber();
});
betrEl("btn-betreiber-freigeben").addEventListener("click", async () => {
  const s = await geo.betreiber.stand();
  if (!s.test) return;
  if (!confirm(`Release ${s.test.version} to all customers? Make sure you tested it on your public install first.`)) return;
  const r = await geo.betreiber.freigeben(s.test.version);
  if (!r.ok) betreiberMeldung(r.grund);
  zeigeBetreiber();
});
betrEl("btn-betreiber-host").addEventListener("click", async () => {
  if (!confirm("Install the new Host build now? The studio closes and the installer opens.")) return;
  const r = await geo.betreiber.hostInstallieren();
  if (!r.ok) betreiberMeldung(r.grund);
});
betrEl("btn-betreiber-abbrechen").addEventListener("click", async () => { await geo.betreiber.abbrechen(); zeigeBetreiber(); });
let betreiberZeilen = [];
geo.betreiber.onLog((z) => {
  betreiberZeilen = [...betreiberZeilen, z].slice(-200);
  if (!betrEl("set-betreiber-section").hidden) betreiberLog(betreiberZeilen);
});
geo.betreiber.onEnde((e) => {
  betreiberZeilen = [];
  if (!e.ok) betreiberMeldung(`${e.aufgabe} stopped – see the log.`);
  zeigeBetreiber();
});
geo.app.info()
  .then((i) => {
    appInfo = i || {};
    if (appInfo.variante === "host") document.body.classList.add("ausgabe-host");
    if (appInfo.startup) {
      startupZeigen();
      geo.update.zustand().then((z) => { startupStatus.textContent = startupText(z); }).catch(() => {});
      // Der Hauptprozess hat den Sofort-Check schon gestartet; bis zum Ergebnis bleibt der Ladebildschirm.
      geo.update.startFertig().then(startupVerbergen).catch(startupVerbergen);
    }
    return geo.update.zustand();
  })
  .then(zeigeUpdate)
  .catch((e) => geo.error("Update-Zustand:", e?.message || String(e)));

// ----- Start -----

loadApp();


// ----- KI verbinden -----

const conn = {
  dlg: document.getElementById("dlg-connect"),
  msg: document.getElementById("conn-msg"),
  btn: document.getElementById("btn-connect"),
};
// Anbieter mit eigenem API-Schlüssel (wie FREE_PROVIDERS in main.js) – nur diese lassen sich hier entfernen
const KEY_PROVIDER_NAMES = { nvidia: "NVIDIA", openrouter: "OpenRouter", opencode: "OpenCode Zen", google: "Google AI Studio" };
const say = (text, bad = false) => { conn.msg.textContent = englishFeedback(text); conn.msg.classList.toggle("bad", bad); };
const state = (id, text, kind) => {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = "conn-state" + (kind ? " " + kind : "");
};

async function refreshConnect() {
  const st = await geo.connect.status();
  const c = st.claude || {};
  if (!c.installed) state("st-claude", "Claude Code is not installed", "bad");
  else if (c.abgelaufen) state("st-claude", "sign-in expired – sign in again", "bad");
  else if (c.loggedIn) state("st-claude", "signed in" + (c.plan ? " · " + c.plan : ""), "ok");
  else state("st-claude", "not signed in", "bad");
  document.getElementById("btn-login-claude").disabled = !c.installed;
  const has = (id) => (st.connected || []).includes(id);
  state("st-openai", !st.opencode ? "OpenCode is unavailable" : has("openai") ? "connected" : "not connected", has("openai") ? "ok" : "bad");
  const free = ["nvidia", "openrouter", "google"].filter(has);
  state("st-free", !st.opencode ? "OpenCode is unavailable" : free.length ? "API keys: " + free.join(", ") : has("opencode") ? "OpenCode models" : "not connected",
    free.length || has("opencode") ? "ok" : "bad");
  const local = has("ollama");
  // Lukas 29.11.: lokale KI noch nicht zuverlässig (Auslastung, Tests liefen nie sauber) – „coming soon“ bis zu einem Update.
  state("st-local", "coming soon", "");
  document.getElementById("btn-local-setup").hidden = true;
  document.getElementById("btn-local-other").hidden = true;
  const any = (c.installed && c.loggedIn) || has("openai") || free.length || has("opencode") || local;
  conn.btn.classList.toggle("warn", !any);

  // Saved keys list (API keys only, not opencode/ollama)
  const savedKeysEl = document.getElementById("conn-saved");
  const listEl = document.getElementById("saved-keys-list");
  const saved = (st.connected || []).filter(id => KEY_PROVIDER_NAMES[id]);
  if (saved.length) {
    listEl.innerHTML = saved.map(id => `
      <li>
        <span>${KEY_PROVIDER_NAMES[id]}</span>
        <span class="key-mask">••••</span>
        <button type="button" class="btn-ghost btn-remove-key" data-provider="${id}">Remove</button>
      </li>
    `).join("");
    savedKeysEl.hidden = false;
  } else {
    listEl.innerHTML = "";
    savedKeysEl.hidden = true;
  }

  return st;
}

conn.btn.addEventListener("click", async () => {
  say("");
  conn.dlg.showModal();
  await refreshConnect();
});
document.getElementById("btn-connect-close").addEventListener("click", () => {
  conn.dlg.close();
  loadProviders();
});

document.getElementById("btn-login-claude").addEventListener("click", async () => {
  const r = await geo.connect.claudeLogin();
  if (!r.ok) return say(r.error, true);
  say("The Claude sign-in window is open. Once signed in, click Done to refresh the model list.");
});

let oauthMethod = null;
document.getElementById("btn-login-openai").addEventListener("click", async () => {
  say("Sign-in opens in your browser. This window will wait until you finish…");
  const r = await geo.connect.oauth("openai");
  if (!r.ok) return say("ChatGPT sign-in failed: " + r.error, true);
  if (r.needsCode) {
    oauthMethod = r.method;
    document.getElementById("openai-code-text").textContent = r.instructions || "Paste the code from your browser:";
    document.getElementById("openai-code").hidden = false;
    return say("");
  }
  say("ChatGPT is connected.");
  await refreshConnect();
});
document.getElementById("btn-openai-code").addEventListener("click", async () => {
  const r = await geo.connect.oauthCode("openai", oauthMethod, document.getElementById("openai-code-input").value);
  if (!r.ok) return say("The code was not accepted: " + r.error, true);
  document.getElementById("openai-code").hidden = true;
  say("ChatGPT is connected.");
  await refreshConnect();
});

document.getElementById("btn-key-page").addEventListener("click", () =>
  geo.connect.openKeyPage(document.getElementById("key-provider").value));
document.getElementById("btn-key-save").addEventListener("click", async () => {
  const input = document.getElementById("key-input");
  const r = await geo.connect.setKey(document.getElementById("key-provider").value, input.value);
  input.value = "";
  if (!r.ok) return say(r.error, true);
  say("API key saved.");
  await refreshConnect();
});
document.getElementById("saved-keys-list").addEventListener("click", async (e) => {
  const btn = e.target.closest(".btn-remove-key");
  if (!btn) return;
  const providerID = btn.dataset.provider;
  const r = await geo.connect.removeKey(providerID);
  if (!r.ok) return say(r.error, true);
  say("API key removed.");
  await refreshConnect();
});

let localSetupRunning = false;
let localSetupProgressCleanup = null;

document.getElementById("btn-local-setup").addEventListener("click", async () => {
  if (localSetupRunning) return;
  localSetupRunning = true;
  const setupId = "setup-" + Date.now();
  say("");
  document.getElementById("btn-local-setup").hidden = true;
  document.getElementById("btn-local-other").hidden = true;
  document.getElementById("local-progress").hidden = false;
  document.getElementById("local-result").hidden = true;
  document.getElementById("local-progress-bar").value = 0;
  document.getElementById("local-step-text").textContent = "Scanning hardware…";
  document.getElementById("local-progress-detail").textContent = "";

  const cancelBtn = document.getElementById("btn-local-cancel");
  if (cancelBtn) cancelBtn.hidden = false;

  localSetupProgressCleanup = geo.local.onProgress((msg) => {
    if (msg.setupId !== setupId) return;
    if (msg.type === "step") {
      document.getElementById("local-step-text").textContent = msg.step + (msg.detail ? ": " + msg.detail : "");
    } else if (msg.type === "progress") {
      const pct = msg.percent !== null ? msg.percent : 0;
      document.getElementById("local-progress-bar").value = pct;
      document.getElementById("local-progress-detail").textContent = msg.line;
    }
  });

  try {
    const r = await geo.local.setup({ bestaetigung: false, setupId });
    if (r.ok) {
      document.getElementById("local-progress").hidden = true;
      if (cancelBtn) cancelBtn.hidden = true;
      document.getElementById("local-result").hidden = false;
      document.getElementById("local-result-text").textContent = `Ready: ${r.modell} (self-test ${r.test?.dauerMs ? Math.round(r.test.dauerMs / 1000) + "s" : "passed"})`;
      document.getElementById("local-result-text").className = "ok";
      document.getElementById("btn-local-retry").hidden = true;
      await refreshConnect();
      loadProviders();
    } else {
      document.getElementById("local-progress").hidden = true;
      if (cancelBtn) cancelBtn.hidden = true;
      document.getElementById("local-result").hidden = false;
      document.getElementById("local-result-text").textContent = r.fehler || "Setup failed";
      document.getElementById("local-result-text").className = "bad";
      if (r.brauchtBestaetigung) {
        document.getElementById("btn-local-retry").hidden = false;
        document.getElementById("btn-local-retry").textContent = "Confirm & install Ollama";
        document.getElementById("btn-local-retry").onclick = async () => {
          document.getElementById("btn-local-retry").hidden = true;
          document.getElementById("local-progress").hidden = false;
          document.getElementById("local-result").hidden = true;
          document.getElementById("local-step-text").textContent = "Installing Ollama…";
          const r2 = await geo.local.setup({ bestaetigung: true, setupId: "setup-" + Date.now() });
          if (r2.ok) {
            document.getElementById("local-progress").hidden = true;
            document.getElementById("local-result").hidden = false;
            document.getElementById("local-result-text").textContent = `Ready: ${r2.modell} (self-test ${r2.test?.dauerMs ? Math.round(r2.test.dauerMs / 1000) + "s" : "passed"})`;
            document.getElementById("local-result-text").className = "ok";
            document.getElementById("btn-local-retry").hidden = true;
            await refreshConnect();
            loadProviders();
          } else {
            document.getElementById("local-progress").hidden = true;
            document.getElementById("local-result").hidden = false;
            document.getElementById("local-result-text").textContent = r2.fehler || "Setup failed";
            document.getElementById("local-result-text").className = "bad";
            document.getElementById("btn-local-retry").hidden = false;
            document.getElementById("btn-local-retry").textContent = "Retry";
            document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
          }
        };
      } else {
        document.getElementById("btn-local-retry").hidden = false;
        document.getElementById("btn-local-retry").textContent = "Retry";
        document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
      }
    }
  } catch (e) {
    document.getElementById("local-progress").hidden = true;
    if (cancelBtn) cancelBtn.hidden = true;
    document.getElementById("local-result").hidden = false;
    document.getElementById("local-result-text").textContent = e.message || String(e);
    document.getElementById("local-result-text").className = "bad";
    document.getElementById("btn-local-retry").hidden = false;
    document.getElementById("btn-local-retry").textContent = "Retry";
    document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
  } finally {
    if (localSetupProgressCleanup) {
      localSetupProgressCleanup();
      localSetupProgressCleanup = null;
    }
    localSetupRunning = false;
  }
});

const cancelBtn = document.getElementById("btn-local-cancel");
if (cancelBtn) {
  cancelBtn.addEventListener("click", async () => {
    cancelBtn.hidden = true;
    document.getElementById("local-step-text").textContent = "Cancelling…";
    await geo.local.cancel("setup-" + Date.now());
  });
}

document.getElementById("btn-local-other").addEventListener("click", async () => {
  const hardware = await geo.local.scan();
  const catalog = await geo.local.catalog(hardware);
  showModelSelectionDialog(catalog, hardware);
});

function showModelSelectionDialog(catalog, hardware) {
  const d = document.createElement("dialog");
  d.className = "settings-dialog model-selection-dialog";
  d.innerHTML = `
    <form method="dialog">
      <h3>Choose a model</h3>
      <p class="model-selection-hint">Models marked "may be too slow on this PC" might not pass the self-test.</p>
      <div class="model-list" id="model-list"></div>
      <div class="dialog-actions">
        <button value="cancel" type="submit" class="btn-ghost">Cancel</button>
      </div>
    </form>
  `;
  const list = d.querySelector("#model-list");
  for (const entry of catalog) {
    const row = document.createElement("div");
    row.className = "model-row" + (entry.kompatibel ? "" : " incompatible");
    row.innerHTML = `
      <div class="model-info">
        <strong>${entry.modell}</strong>
        <span class="model-meta">${entry.downloadGB} GB download · ${entry.qualitaet}</span>
        ${!entry.kompatibel ? '<span class="model-warning">⚠ may be too slow on this PC</span>' : ''}
      </div>
      <button type="button" class="btn-primary model-select" data-model="${entry.modell}">Select</button>
    `;
    row.querySelector(".model-select").addEventListener("click", async () => {
      d.close();
      await runLocalSetupForModel(entry.modell, hardware);
    });
    list.appendChild(row);
  }
  document.body.appendChild(d);
  d.showModal();
}

async function runLocalSetupForModel(modell, hardware) {
  if (localSetupRunning) return;
  localSetupRunning = true;
  const setupId = "setup-" + Date.now();
  say("");
  document.getElementById("btn-local-setup").hidden = true;
  document.getElementById("btn-local-other").hidden = true;
  document.getElementById("local-progress").hidden = false;
  document.getElementById("local-result").hidden = true;
  document.getElementById("local-progress-bar").value = 0;
  document.getElementById("local-step-text").textContent = "Starting setup for " + modell + "…";
  document.getElementById("local-progress-detail").textContent = "";

  const cancelBtn = document.getElementById("btn-local-cancel");
  if (cancelBtn) cancelBtn.hidden = false;

  localSetupProgressCleanup = geo.local.onProgress((msg) => {
    if (msg.setupId !== setupId) return;
    if (msg.type === "step") {
      document.getElementById("local-step-text").textContent = msg.step + (msg.detail ? ": " + msg.detail : "");
    } else if (msg.type === "progress") {
      const pct = msg.percent !== null ? msg.percent : 0;
      document.getElementById("local-progress-bar").value = pct;
      document.getElementById("local-progress-detail").textContent = msg.line;
    }
  });

  try {
    const r = await geo.local.setup({ bestaetigung: false, setupId, modell });
    if (r.ok) {
      document.getElementById("local-progress").hidden = true;
      if (cancelBtn) cancelBtn.hidden = true;
      document.getElementById("local-result").hidden = false;
      document.getElementById("local-result-text").textContent = `Ready: ${r.modell} (self-test ${r.test?.dauerMs ? Math.round(r.test.dauerMs / 1000) + "s" : "passed"})`;
      document.getElementById("local-result-text").className = "ok";
      document.getElementById("btn-local-retry").hidden = true;
      await refreshConnect();
      loadProviders();
    } else {
      document.getElementById("local-progress").hidden = true;
      if (cancelBtn) cancelBtn.hidden = true;
      document.getElementById("local-result").hidden = false;
      document.getElementById("local-result-text").textContent = r.fehler || "Setup failed";
      document.getElementById("local-result-text").className = "bad";
      if (r.brauchtBestaetigung) {
        document.getElementById("btn-local-retry").hidden = false;
        document.getElementById("btn-local-retry").textContent = "Confirm & install Ollama";
        document.getElementById("btn-local-retry").onclick = async () => {
          document.getElementById("btn-local-retry").hidden = true;
          document.getElementById("local-progress").hidden = false;
          document.getElementById("local-result").hidden = true;
          document.getElementById("local-step-text").textContent = "Installing Ollama…";
          const r2 = await geo.local.setup({ bestaetigung: true, setupId: "setup-" + Date.now(), modell });
          if (r2.ok) {
            document.getElementById("local-progress").hidden = true;
            document.getElementById("local-result").hidden = false;
            document.getElementById("local-result-text").textContent = `Ready: ${r2.modell} (self-test ${r2.test?.dauerMs ? Math.round(r2.test.dauerMs / 1000) + "s" : "passed"})`;
            document.getElementById("local-result-text").className = "ok";
            document.getElementById("btn-local-retry").hidden = true;
            await refreshConnect();
            loadProviders();
          } else {
            document.getElementById("local-progress").hidden = true;
            document.getElementById("local-result").hidden = false;
            document.getElementById("local-result-text").textContent = r2.fehler || "Setup failed";
            document.getElementById("local-result-text").className = "bad";
            document.getElementById("btn-local-retry").hidden = false;
            document.getElementById("btn-local-retry").textContent = "Retry";
            document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
          }
        };
      } else {
        document.getElementById("btn-local-retry").hidden = false;
        document.getElementById("btn-local-retry").textContent = "Retry";
        document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
      }
    }
  } catch (e) {
    document.getElementById("local-progress").hidden = true;
    if (cancelBtn) cancelBtn.hidden = true;
    document.getElementById("local-result").hidden = false;
    document.getElementById("local-result-text").textContent = e.message || String(e);
    document.getElementById("local-result-text").className = "bad";
    document.getElementById("btn-local-retry").hidden = false;
    document.getElementById("btn-local-retry").textContent = "Retry";
    document.getElementById("btn-local-retry").onclick = () => document.getElementById("btn-local-setup").click();
  } finally {
    if (localSetupProgressCleanup) {
      localSetupProgressCleanup();
      localSetupProgressCleanup = null;
    }
    localSetupRunning = false;
  }
}

refreshConnect().catch(() => {});


// ----- Neue Dateien aus Aktionen der KI -----
// Live: Dateiliste und Vorschau aktualisieren. Gespeichert werden die Bild-Nachrichten und Hinweise am Ende des
// Sendens (sendMessage), damit nichts doppelt in der Sitzung landet.
const hinweise = {};
geo.files.onNeu(({ sessionId, file, hinweis }) => {
  if (hinweis) hinweise[file.name] = englishFeedback(hinweis);
  if (!activeSession || sessionId !== activeSession.id) return;
  renderFiles(activeSession);
  if (file.kind === "render") {
    els.previewImage.src = fileUrl(file);
    els.previewImageWrap.classList.remove("hidden");
    els.previewPlaceholder.classList.add("hidden");
  }
});


// ----- Bedienung: ziehbare Ränder, Einklappen, gespeicherte Größen -----
// Gespeichert nur im Fenster (localStorage) – reine Bequemlichkeit, geht nichts verloren, wenn es fehlt.
const ui = (() => {
  const d = { sessions: 260, preview: 420, files: 260, sessionsCollapsed: false, previewCollapsed: false, closed: {} };
  try { return { ...d, ...JSON.parse(localStorage.getItem("geo.ui") || "{}") }; } catch { return d; }
  if (els.chat) {
    const attachCopyBtn = (el) => {
      if (!el.classList?.contains("msg")) return;
      if (el.classList.contains("system") || el.classList.contains("image")) return;
      if (el.querySelector(".msg-copy-btn, .msg-error-copy")) return;
      const isErr = el.classList.contains("error");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isErr ? "msg-error-copy" : "msg-copy-btn";
      btn.title = "Copy message";
      btn.setAttribute("aria-label", "Copy message");
      btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.75" stroke="currentColor" stroke-width="1.4"/><path d="M11 3.25H4.25A1.75 1.75 0 0 0 2.5 5v6.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><span>Copy</span>`;
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const text = Array.from(el.childNodes)
          .filter((n) => n !== btn && !n.classList?.contains("time") && !n.classList?.contains("cursor"))
          .map((n) => n.textContent || "")
          .join("")
          .trim();
        try {
          await navigator.clipboard.writeText(text);
          const span = btn.querySelector("span");
          if (span) span.textContent = "Copied";
          btn.classList.add("copied");
          setTimeout(() => {
            if (span) span.textContent = "Copy";
            btn.classList.remove("copied");
          }, 1400);
        } catch {}
      });
      el.appendChild(btn);
    };
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach(attachCopyBtn);
    }).observe(els.chat, { childList: true });
    els.chat.querySelectorAll(".msg").forEach(attachCopyBtn);
  }
  // Show Apple Motion Graphics splash on startup, then fade out smoothly
  const startupOverlay = document.getElementById("startup-overlay");
  if (startupOverlay) {
    startupOverlay.dataset.splashLock = "1";
    startupOverlay.hidden = false;
    startupOverlay.style.opacity = "1";
    startupOverlay.style.transform = "scale(1)";
    const spinnerEl = document.getElementById("startup-spinner-sm");
    const statusEl = document.getElementById("startup-status");
    const closeSplash = () => {
      startupOverlay.style.opacity = "0";
      startupOverlay.style.transform = "scale(1.02)";
      setTimeout(() => {
        delete startupOverlay.dataset.splashLock;
        startupOverlay.hidden = true;
      }, 440);
    };
    setTimeout(() => {
      const dlg = document.getElementById("dlg-lizenz");
      const laeuft = document.getElementById("lizenz-laeuft");
      const knoepfe = document.getElementById("lizenz-knoepfe");
      const isChecking = () =>
        dlg && dlg.open && ((laeuft && !laeuft.hidden) || !(knoepfe && knoepfe.children.length > 0));
      if (isChecking()) {
        if (spinnerEl) spinnerEl.hidden = false;
        if (statusEl) statusEl.textContent = "Checking license…";
        const poll = setInterval(() => {
          if (!isChecking()) {
            clearInterval(poll);
            closeSplash();
          }
        }, 120);
        setTimeout(() => { clearInterval(poll); closeSplash(); }, 12000);
      } else {
        closeSplash();
      }
    }, 3700);
  }
})();
function saveUi() { try { localStorage.setItem("geo.ui", JSON.stringify(ui)); } catch { /* egal */ } }

const shell = document.getElementById("shell");
const LIMITS = { sessions: [170, 480], preview: [280, 900], files: [90, 1400] };
const clamp = (k, v) => Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], Math.round(v)));
// Lukas 30.11.: Die Vorschau nahm die halbe Spalte ein. Solange niemand am Rand zieht, bekommt sie nur die Höhe ihres
// Bildes (5:3), der Rest gehört den Dateien; nach dem Ziehen gilt die gezogene Größe, Doppelklick stellt die Vorgabe her.
const previewSpalte = document.getElementById("preview");
function filesVorgabe() {
  const bild = Math.min(380, clamp("preview", ui.preview) - 48) * 0.6;
  return previewSpalte.clientHeight ? previewSpalte.clientHeight - bild - 210 : 260;
}
function applyUi() {
  const root = document.documentElement.style;
  if (!ui.filesGezogen) ui.files = clamp("files", filesVorgabe());
  root.setProperty("--w-sessions", clamp("sessions", ui.sessions) + "px");
  root.setProperty("--w-preview", clamp("preview", ui.preview) + "px");
  root.setProperty("--h-files", clamp("files", ui.files) + "px");
  shell.classList.toggle("sessions-collapsed", !!ui.sessionsCollapsed);
  shell.classList.toggle("preview-collapsed", !!ui.previewCollapsed);
}
applyUi();
window.addEventListener("resize", () => { if (!ui.filesGezogen) applyUi(); });

document.querySelectorAll(".splitter").forEach((sp) => {
  sp.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const key = sp.dataset.split;
    const start = { x: e.clientX, y: e.clientY, v: ui[key] };
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("dragging");
    document.body.classList.add("resizing", sp.classList.contains("h") ? "h" : "v");
    const move = (ev) => {
      // Sitzungen wachsen nach rechts, Vorschau nach links, Dateien nach oben
      const delta = key === "sessions" ? ev.clientX - start.x : key === "preview" ? start.x - ev.clientX : start.y - ev.clientY;
      if (key === "files") ui.filesGezogen = true;
      ui[key] = clamp(key, start.v + delta);
      applyUi();
    };
    const up = () => {
      sp.releasePointerCapture(e.pointerId);
      sp.classList.remove("dragging");
      document.body.classList.remove("resizing", "h", "v");
      sp.removeEventListener("pointermove", move);
      sp.removeEventListener("pointerup", up);
      saveUi();
    };
    sp.addEventListener("pointermove", move);
    sp.addEventListener("pointerup", up);
  });
  sp.addEventListener("dblclick", () => {              // Doppelklick: Standardgröße
    if (sp.dataset.split === "files") ui.filesGezogen = false;
    else ui[sp.dataset.split] = { sessions: 260, preview: 420 }[sp.dataset.split];
    applyUi();
    saveUi();
  });
});

const toggle = (key, value) => { ui[key] = value; applyUi(); saveUi(); };
document.getElementById("btn-collapse-sessions").addEventListener("click", () => toggle("sessionsCollapsed", true));
document.getElementById("rail-sessions").addEventListener("click", () => toggle("sessionsCollapsed", false));
els.btnCollapse.addEventListener("click", () => toggle("previewCollapsed", true));
document.getElementById("rail-preview").addEventListener("click", () => toggle("previewCollapsed", false));


// ====== SETUP ASSISTANT & TUTORIAL TOUR ======

// State key in settings
const SETUP_DONE_KEY = "einrichtung_fertig";

// Tutorial state
let tutorialActive = false;
let currentChapterIndex = 0;
let tutorialCleanup = null;

// Helper: get/set setup done flag in settings
async function isSetupDone() {
  const s = await geo.settings.get();
  return s[SETUP_DONE_KEY] === true;
}

async function markSetupDone() {
  await geo.settings.set(SETUP_DONE_KEY, true);
}

// ----- Setup Assistant -----

const setupEls = {
  dlg: document.getElementById("dlg-setup"),
  pages: document.querySelectorAll(".setup-page"),
  steps: document.querySelectorAll(".setup-step"),
  providerCards: document.getElementById("provider-cards"),
  testBtn: document.getElementById("btn-setup-test"),
  testMsg: document.getElementById("setup-test-msg"),
  backBtn: document.getElementById("btn-setup-back"),
  nextBtn: document.getElementById("btn-setup-next"),
  startTutorialBtn: document.getElementById("btn-start-tutorial"),
  skipBtn: document.getElementById("btn-skip-setup"),
  titles: {
    1: document.getElementById("setup-title-1"),
    2: document.getElementById("setup-title-2"),
    3: document.getElementById("setup-title-3")
  },
  bodies: {
    1: document.getElementById("setup-body-1"),
    2: document.getElementById("setup-body-2"),
    3: document.getElementById("setup-body-3")
  }
};

let currentSetupStep = 1;
let selectedProvider = null;

function showSetupStep(step) {
  currentSetupStep = step;
  setupEls.pages.forEach((p) => p.hidden = Number(p.dataset.step) !== step);
  setupEls.steps.forEach((s) => {
    const n = Number(s.dataset.step);
    s.classList.toggle("active", n === step);
    s.classList.toggle("done", n < step);
  });
  setupEls.backBtn.disabled = step === 1;
  setupEls.nextBtn.hidden = step === 3;
  setupEls.startTutorialBtn.hidden = step !== 3;
  setupEls.skipBtn.hidden = step !== 3;
  if (step === 1) {
    setupEls.nextBtn.textContent = "Next";
  } else if (step === 2) {
    setupEls.nextBtn.textContent = "Next";
  }
  // Update titles and bodies
  if (setupEls.titles[step]) {
    if (step === 1) setupEls.titles[1].textContent = SETUP_ASSISTANT.step1.title;
    if (step === 2) setupEls.titles[2].textContent = SETUP_ASSISTANT.step2.title;
    if (step === 3) setupEls.titles[3].textContent = SETUP_ASSISTANT.step3.title;
  }
  if (setupEls.bodies[step]) {
    if (step === 1) setupEls.bodies[1].textContent = SETUP_ASSISTANT.step1.body;
    if (step === 2) setupEls.bodies[2].textContent = SETUP_ASSISTANT.step2.body;
    if (step === 3) {
      setupEls.bodies[3].textContent = SETUP_ASSISTANT.step3.body;
      setupEls.startTutorialBtn.textContent = SETUP_ASSISTANT.step3.startTutorial;
      setupEls.skipBtn.textContent = SETUP_ASSISTANT.step3.skip;
    }
  }
  if (step === 2) renderProviderCards();
  if (step === 3) setupEls.testBtn.hidden = true;
}

function renderProviderCards() {
  const container = setupEls.providerCards;
  container.innerHTML = "";
  for (const prov of SETUP_ASSISTANT.step2.providers) {
    const card = document.createElement("div");
    card.className = "provider-card" + (prov.comingSoon ? " coming-soon" : "");
    card.dataset.provider = prov.id;
    if (selectedProvider === prov.id) card.classList.add("selected");
    card.innerHTML = `
      <h4>${prov.name}</h4>
      <p class="prov-desc">${prov.description}</p>
      <ol class="prov-steps">${prov.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
      ${!prov.comingSoon ? `<button type="button" class="prov-open">Open connection dialog</button>` : ""}
    `;
    if (!prov.comingSoon) {
      card.querySelector(".prov-open").addEventListener("click", () => {
        selectProvider(prov.id);
        openProviderDialog(prov.id);
      });
    }
    card.addEventListener("click", (e) => {
      if (!e.target.closest("button")) selectProvider(prov.id);
    });
    container.appendChild(card);
  }
  updateTestButton();
}

function selectProvider(id) {
  selectedProvider = id;
  setupEls.providerCards.querySelectorAll(".provider-card").forEach((c) => {
    c.classList.toggle("selected", c.dataset.provider === id);
  });
  updateTestButton();
}

function updateTestButton() {
  const hasSelection = selectedProvider && !SETUP_ASSISTANT.step2.providers.find((p) => p.id === selectedProvider)?.comingSoon;
  setupEls.testBtn.hidden = !hasSelection;
  setupEls.testMsg.textContent = "";
  setupEls.testMsg.className = "setup-msg";
}

async function openProviderDialog(providerId) {
  setupEls.dlg.close();
  // Map provider IDs to existing connect dialog actions
  if (providerId === "nvidia") {
    document.getElementById("key-provider").value = "nvidia";
    conn.dlg.showModal();
    await refreshConnect();
  } else if (providerId === "opencode") {
    // Just open settings to check OpenCode address
    const s = await geo.settings.get();
    els.setOpencode.value = s.opencode || "";
    els.setOpencodeProgram.value = s.opencodeProgram || "";
    els.dlgSettings.showModal();
  } else if (providerId === "chatgpt") {
    document.getElementById("btn-login-openai").click();
  } else if (providerId === "claude") {
    document.getElementById("btn-login-claude").click();
  } else if (providerId === "local") {
    // Verbindungsdialog mit der Zeile „Free local AI“ (Installieren & einrichten)
    conn.dlg.showModal();
    await refreshConnect();
  }
}

async function testConnection() {
  if (!selectedProvider) return;
  setupEls.testBtn.disabled = true;
  setupEls.testMsg.textContent = "Testing…";
  setupEls.testMsg.className = "setup-msg";
  try {
    const res = await geo.connect.status();
    const connected = res.connected || [];
    let ok = false;
    if (selectedProvider === "nvidia" || selectedProvider === "openrouter" || selectedProvider === "google") {
      ok = connected.includes(selectedProvider);
    } else if (selectedProvider === "opencode") {
      ok = res.opencode === true;
    } else if (selectedProvider === "chatgpt") {
      ok = connected.includes("openai");
    } else if (selectedProvider === "claude") {
      ok = res.claude?.loggedIn === true;
    }
    if (ok) {
      setupEls.testMsg.textContent = "Connection successful!";
      setupEls.testMsg.className = "setup-msg ok";
    } else {
      setupEls.testMsg.textContent = "Not connected yet. Complete the steps in the dialog and try again.";
      setupEls.testMsg.className = "setup-msg bad";
    }
  } catch (e) {
    setupEls.testMsg.textContent = "Test failed: " + englishFeedback(e.message);
    setupEls.testMsg.className = "setup-msg bad";
  } finally {
    setupEls.testBtn.disabled = false;
  }
}

async function finishSetup(startTutorial = false) {
  await markSetupDone();
  setupEls.dlg.close();
  if (startTutorial) {
    startTutorialTour();
  }
}

// Setup Assistant event listeners
setupEls.backBtn.addEventListener("click", () => {
  if (currentSetupStep > 1) showSetupStep(currentSetupStep - 1);
});

setupEls.nextBtn.addEventListener("click", () => {
  if (currentSetupStep < 3) showSetupStep(currentSetupStep + 1);
});

setupEls.testBtn.addEventListener("click", testConnection);

setupEls.startTutorialBtn.addEventListener("click", () => finishSetup(true));

setupEls.skipBtn.addEventListener("click", () => finishSetup(false));

// ESC to close setup dialog
setupEls.dlg.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (currentSetupStep > 1) {
      e.preventDefault();
      showSetupStep(currentSetupStep - 1);
    } else {
      setupEls.dlg.close();
    }
  }
});

// ----- Tutorial Tour -----

const tutorialEls = {
  overlay: document.getElementById("tutorial-overlay"),
  backdrop: document.querySelector(".tutorial-backdrop"),
  spotlight: document.querySelector(".tutorial-spotlight"),
  bubble: document.querySelector(".tutorial-bubble"),
  progress: document.getElementById("tutorial-progress"),
  title: document.getElementById("tutorial-chapter-title"),
  body: document.getElementById("tutorial-chapter-body"),
  prevBtn: document.getElementById("btn-tutorial-prev"),
  nextBtn: document.getElementById("btn-tutorial-next"),
  endBtn: document.getElementById("btn-tutorial-end"),
  closeBtn: document.getElementById("btn-tutorial-close")
};

function startTutorialTour(chapterIndex = 0) {
  if (tutorialActive) return;
  tutorialActive = true;
  currentChapterIndex = Math.max(0, Math.min(chapterIndex, TUTORIAL_CHAPTERS.length - 1));
  tutorialEls.overlay.hidden = false;
  document.body.classList.add("tutorial-active");
  showChapter(currentChapterIndex);
  setupKeyboardHandlers();
}

function endTutorialTour() {
  if (!tutorialActive) return;
  tutorialActive = false;
  currentChapterIndex = 0;
  tutorialEls.overlay.hidden = true;
  document.body.classList.remove("tutorial-active");
  clearSpotlight();
  removeKeyboardHandlers();
}

function showChapter(index) {
  const chapter = TUTORIAL_CHAPTERS[index];
  if (!chapter) return;
  currentChapterIndex = index;
  tutorialEls.progress.textContent = `${index + 1} / ${TUTORIAL_CHAPTERS.length}`;
  tutorialEls.title.textContent = chapter.title;
  tutorialEls.body.textContent = chapter.body;
  tutorialEls.prevBtn.disabled = index === 0;
  tutorialEls.nextBtn.textContent = index === TUTORIAL_CHAPTERS.length - 1 ? "Finish" : "Next";
  updateSpotlight(chapter);
}

function updateSpotlight(chapter) {
  clearSpotlight();
  const mittig = () => {
    const b = tutorialEls.bubble.style;
    b.position = "fixed";
    b.left = "50%";
    b.top = "50%";
    b.transform = "translate(-50%, -50%)";
    b.maxWidth = "480px";
    b.maxHeight = (window.innerHeight - 32) + "px";
    tutorialEls.backdrop.style.opacity = "0.6";
  };
  if (!chapter.hasSpotlight || !chapter.target) return mittig();
  const target = document.querySelector(chapter.target);
  if (!target) return mittig();
  const rect = target.getBoundingClientRect();
  const padding = 8;
  // Spotlight
  tutorialEls.spotlight.style.left = (rect.left - padding) + "px";
  tutorialEls.spotlight.style.top = (rect.top - padding) + "px";
  tutorialEls.spotlight.style.width = (rect.width + padding * 2) + "px";
  tutorialEls.spotlight.style.height = (rect.height + padding * 2) + "px";
  tutorialEls.spotlight.hidden = false;
  tutorialEls.backdrop.style.opacity = "0.5";

  // Zuerst maxWidth setzen, position fixed, transform none, left/top 0, dann echte Größe messen
  const maxWidth = Math.min(400, window.innerWidth - 40);
  tutorialEls.bubble.style.position = "fixed";
  tutorialEls.bubble.style.transform = "none";
  tutorialEls.bubble.style.left = "0px";
  tutorialEls.bubble.style.top = "0px";
  tutorialEls.bubble.style.maxWidth = maxWidth + "px";

  // Echte Größe messen (offsetWidth/offsetHeight, nicht getBoundingClientRect, weil eine Animation läuft)
  const bubbleWidth = tutorialEls.bubble.offsetWidth;
  const bubbleHeight = tutorialEls.bubble.offsetHeight;

  // kartenPosition aufrufen
  const position = kartenPosition({
    ziel: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    karte: { width: bubbleWidth, height: bubbleHeight },
    fenster: { width: window.innerWidth, height: window.innerHeight },
    rand: 16,
    abstand: 16
  });

  tutorialEls.bubble.style.left = position.left + "px";
  tutorialEls.bubble.style.top = position.top + "px";
  tutorialEls.bubble.style.maxHeight = position.maxHeight + "px";
}

function clearSpotlight() {
  tutorialEls.spotlight.hidden = true;
  tutorialEls.spotlight.style.left = "";
  tutorialEls.spotlight.style.top = "";
  tutorialEls.spotlight.style.width = "";
  tutorialEls.spotlight.style.height = "";
  tutorialEls.bubble.style.position = "";
  tutorialEls.bubble.style.left = "";
  tutorialEls.bubble.style.top = "";
  tutorialEls.bubble.style.transform = "";
  tutorialEls.bubble.style.maxWidth = "";
  tutorialEls.bubble.style.maxHeight = "";
  tutorialEls.backdrop.style.opacity = "";
}

function nextChapter() {
  if (currentChapterIndex < TUTORIAL_CHAPTERS.length - 1) {
    showChapter(currentChapterIndex + 1);
  } else {
    endTutorialTour();
  }
}

function prevChapter() {
  if (currentChapterIndex > 0) {
    showChapter(currentChapterIndex - 1);
  }
}

// Tutorial event listeners
tutorialEls.nextBtn.addEventListener("click", nextChapter);
tutorialEls.prevBtn.addEventListener("click", prevChapter);
tutorialEls.endBtn.addEventListener("click", endTutorialTour);
tutorialEls.closeBtn.addEventListener("click", endTutorialTour);
tutorialEls.backdrop.addEventListener("click", endTutorialTour);

// Resize handler: nur bei aktivem Tutorial neu positionieren
window.addEventListener("resize", () => {
  if (!tutorialActive) return;
  const chapter = TUTORIAL_CHAPTERS[currentChapterIndex];
  if (chapter) updateSpotlight(chapter);
});

// Keyboard handlers
function onTutorialKey(e) {
  if (!tutorialActive) return;
  if (e.key === "Escape") {
    e.preventDefault();
    endTutorialTour();
  } else if (e.key === "ArrowRight" || e.key === " ") {
    e.preventDefault();
    nextChapter();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    prevChapter();
  }
}

function setupKeyboardHandlers() {
  document.addEventListener("keydown", onTutorialKey);
}

function removeKeyboardHandlers() {
  document.removeEventListener("keydown", onTutorialKey);
}

// ----- Help Menu -----

const helpEls = {
  btn: document.getElementById("btn-help"),
  menu: document.getElementById("help-menu"),
  replay: document.getElementById("help-replay"),
  chapters: document.getElementById("help-chapters"),
  setup: document.getElementById("help-setup")
};

function showHelpMenu() {
  const rect = helpEls.btn.getBoundingClientRect();
  helpEls.menu.style.top = (rect.bottom + 4) + "px";
  helpEls.menu.style.left = (rect.right - 200) + "px";
  helpEls.menu.hidden = false;
  // Close on outside click
  setTimeout(() => document.addEventListener("click", onHelpMenuOutsideClick), 0);
}

function hideHelpMenu() {
  helpEls.menu.hidden = true;
  document.removeEventListener("click", onHelpMenuOutsideClick);
}

function onHelpMenuOutsideClick(e) {
  if (!helpEls.menu.contains(e.target) && e.target !== helpEls.btn) {
    hideHelpMenu();
  }
}

helpEls.btn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (helpEls.menu.hidden) showHelpMenu();
  else hideHelpMenu();
});

helpEls.replay.addEventListener("click", () => {
  hideHelpMenu();
  startTutorialTour(0);
});

helpEls.chapters.addEventListener("click", () => {
  hideHelpMenu();
  showChaptersMenu();
});

helpEls.setup.addEventListener("click", () => {
  hideHelpMenu();
  showSetupAssistant();
});

// Lukas 30.11.: direkte Wege zu den Patreon-Beiträgen für Hilfe und Ideen.
const HILFE_LINKS = {
  "help-support": "https://www.patreon.com/GDAISTUDIO/posts/help-with-gd-ai-176814183",
  "help-ideas": "https://www.patreon.com/GDAISTUDIO/posts/what-should-next-176814474",
};
for (const [id, url] of Object.entries(HILFE_LINKS)) {
  document.getElementById(id).addEventListener("click", () => { hideHelpMenu(); geo.connect.openExternal(url); });
}

// Tipps neben dem Nachrichtenfeld: natives Popover (schließt bei Klick daneben und mit Esc), über dem Knopf.
const tippsKnopf = document.getElementById("btn-tips"), tippsFeld = document.getElementById("tips-panel");
tippsFeld.addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  const r = tippsKnopf.getBoundingClientRect(), breite = tippsFeld.offsetWidth;
  tippsFeld.style.left = Math.max(16, Math.min(window.innerWidth - breite - 16, r.left)) + "px";
  tippsFeld.style.bottom = (window.innerHeight - r.top + 8) + "px";
  tippsFeld.style.maxHeight = (r.top - 24) + "px";
});

function showChaptersMenu() {
  // Kapitelliste als eigener Dialog (window.prompt gibt es in Electron nicht)
  const d = document.createElement("dialog");
  d.className = "settings-dialog chapters-dialog";
  d.innerHTML = `<h3>Tutorial chapters</h3><ol class="chapters-list"></ol>
    <div class="dialog-actions"><button type="button" class="btn-ghost" data-close>Close</button></div>`;
  const ol = d.querySelector("ol");
  TUTORIAL_CHAPTERS.forEach((c, i) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chapter-btn"; btn.textContent = c.title;
    btn.addEventListener("click", () => { d.close(); startTutorialTour(i); });
    li.appendChild(btn); ol.appendChild(li);
  });
  d.querySelector("[data-close]").addEventListener("click", () => d.close());
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}

// Ersatz für window.prompt: kleiner Eingabedialog, liefert den Text oder null (Abbrechen/Esc)
function frageText(titel, vorgabe = "") {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "settings-dialog";
    d.innerHTML = `<form method="dialog"><h3></h3><input type="text" class="text-input" spellcheck="false">
      <div class="dialog-actions"><button value="cancel" type="submit" class="btn-ghost">Cancel</button>
      <button value="ok" type="submit" class="btn-primary">OK</button></div></form>`;
    d.querySelector("h3").textContent = titel;
    const inp = d.querySelector("input"); inp.value = vorgabe;
    d.addEventListener("close", () => { const ok = d.returnValue === "ok"; d.remove(); resolve(ok ? inp.value : null); });
    document.body.appendChild(d);
    d.showModal(); inp.select();
  });
}

function showSetupAssistant() {
  currentSetupStep = 1;
  selectedProvider = null;
  showSetupStep(1);
  setupEls.dlg.showModal();
}

// Check if setup is needed on app load
async function checkSetupNeeded() {
  const done = await isSetupDone();
  if (!done) {
    // Small delay to let the UI settle
    setTimeout(() => showSetupAssistant(), 500);
  }
}

// Call check after loadApp
const originalLoadApp = loadApp;
loadApp = async function() {
  await originalLoadApp();
  await checkSetupNeeded();
};

// Expose for testing
window.__tutorialTest = {
  TUTORIAL_CHAPTERS,
  SETUP_ASSISTANT,
  isSetupDone,
  markSetupDone,
  startTutorialTour,
  endTutorialTour,
  showChapter,
  nextChapter,
  prevChapter,
  currentChapterIndex: () => currentChapterIndex,
  tutorialActive: () => tutorialActive
};
