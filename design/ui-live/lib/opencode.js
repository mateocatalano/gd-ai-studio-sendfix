// app/lib/opencode.js – OpenCode-Client (ESM, reines Node-Modul, ohne Electron testbar).
// Spricht mit einem lokalen `opencode serve` über fetch. Keine Pakete.
// Ereignisfolge nachgemessen an OpenCode 1.19.5 (Claude, 2026-11-07):
//   message.updated (role user) -> message.part.updated (Nutzertext!) -> message.updated (role assistant)
//   -> part.updated reasoning '' -> deltas (field "text", obwohl Denk-Teil!) -> part.updated text '' -> deltas
//   -> part.updated text <vollständig> -> ... (mehrere Assistenz-Nachrichten möglich) -> session.idle
// Deshalb zählen nur Teile vom Typ "text" aus Nachrichten mit role "assistant".

import { openCodeBilder, bildFaehigkeit } from "./bilder.js";
import { kostenArt } from "./modell-kosten.js";

const TOOL_IDS_FALLBACK = [
  "bash", "edit", "write", "read", "glob", "grep", "list", "patch",
  "todowrite", "todoread", "webfetch", "task", "websearch", "skill", "apply_patch", "question",
];

// "*" sperrt auch MCP-Werkzeuge und Skills aus der globalen OpenCode-Konfiguration; die stehen NICHT in
// /experimental/tool/ids (nachgemessen: ohne "*" las das Modell per brain_brain_katalog das Brain).
export function toolsDisabled(toolIds) {
  const tools = { "*": false };
  for (const id of toolIds) tools[id] = false;
  return tools;
}

// Zeilenpuffer für Server-Sent Events; Ereignisse dürfen über Chunk-Grenzen reichen.
export class SseParser {
  constructor() { this.buf = ""; }
  push(chunk) {
    this.buf = (this.buf + chunk).replace(/\r\n/g, "\n");   // \r und \n können in zwei Stücken kommen
    const out = [];
    let i;
    while ((i = this.buf.indexOf("\n\n")) >= 0) {
      const block = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      const data = block.split("\n").filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      if (!data) continue;
      try { out.push(JSON.parse(data)); } catch { /* kaputtes Ereignis überspringen */ }
    }
    return out;
  }
}

function sessionOf(evt) {
  const p = evt && evt.properties;
  if (!p) return null;
  return p.sessionID || (p.info && p.info.sessionID) || (p.part && p.part.sessionID) || null;
}

// Nur Modelle, die Text annehmen und Text liefern (NVIDIA listet auch Bild-, Video- und Sprachmodelle).
// Fehlen die Angaben, wird das Modell gezeigt.
function chats(m) {
  const c = m && m.capabilities;
  if (!c || !c.input || !c.output) return true;
  return c.input.text !== false && c.output.text !== false;
}

function errorText(err) {
  if (!err) return "Unbekannter OpenCode-Fehler";
  return (err.data && err.data.message) || err.message || err.name || "Unbekannter OpenCode-Fehler";
}

export class OpenCode {
  constructor(baseUrl) {
    this.baseUrl = String(baseUrl).replace(/\/$/, "");
    this._toolIds = null;
  }

  async _req(path, { method = "GET", body, timeoutMs = 10000 } = {}) {
    let res;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new Error(`OpenCode nicht erreichbar (${this.baseUrl}): ${e.cause?.code || e.message}`);
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`OpenCode antwortet ${res.status} auf ${path}${txt ? ": " + txt.slice(0, 200) : ""}`);
    }
    return res;
  }

  async health() {
    try { await this._req("/global/health", { timeoutMs: 3000 }); return true; } catch { return false; }
  }

  // /provider baut die Liste aus der lokalen Datenbank. Bei großer DB dauert die erste Antwort
  // Minuten - 10 s Standard-Timeout würde die Oberfläche fälschlich "unavailable" melden lassen.
  async providers(timeoutMs = 180000) {
    const data = await (await this._req("/provider", { timeoutMs })).json();
    const connected = new Set(data.connected || []);
    const out = [];
    for (const p of data.all || []) {
      if (!connected.has(p.id)) continue;
      const models = Object.entries(p.models || {}).filter(([, m]) => chats(m))
        .map(([modelID, m]) => ({ modelID, name: (m && m.name) || modelID,
          ...(bildFaehigkeit(m) === null ? {} : { images: bildFaehigkeit(m) }),
          kosten: kostenArt(p.id, modelID, m) }));
      models.sort((a, b) => a.name.localeCompare(b.name));
      if (models.length) out.push({ providerID: p.id, name: p.name || p.id, models });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  // Liste der verbundenen Anbieter-IDs (für den Dialog „KI verbinden“).
  async connected(timeoutMs = 180000) {
    return (await (await this._req("/provider", { timeoutMs })).json()).connected || [];
  }

  // Abo-Login (z. B. ChatGPT) über OpenCode. Nachgemessen 1.19.5: GET /provider/auth listet je Anbieter die
  // Methoden; openai: [0] "ChatGPT Pro/Plus (browser)", [1] headless, [2] API-Schlüssel. authorize liefert
  // { url, method: "auto"|"code", instructions }; bei "auto" wartet callback, bis der Browser fertig ist.
  async oauthMethod(providerID) {
    const all = await (await this._req("/provider/auth")).json();
    const list = all[providerID] || [];
    const i = list.findIndex((m) => m.type === "oauth" && /browser/i.test(m.label || ""));
    return i >= 0 ? i : list.findIndex((m) => m.type === "oauth");
  }

  async oauthAuthorize(providerID, method) {
    return (await this._req(`/provider/${encodeURIComponent(providerID)}/oauth/authorize`, { method: "POST", body: { method } })).json();
  }

  async oauthCallback(providerID, method, code, timeoutMs = 300000) {
    const body = code ? { method, code } : { method };
    return (await this._req(`/provider/${encodeURIComponent(providerID)}/oauth/callback`, { method: "POST", body, timeoutMs })).json();
  }

  // API-Schlüssel eintragen (kostenlose Kontingente). Wirkt sofort, ohne Neustart (nachgemessen).
  async setKey(providerID, key) {
    await this._req(`/auth/${encodeURIComponent(providerID)}`, { method: "PUT", body: { type: "api", key } });
  }

  // API-Schlüssel entfernen. DELETE /auth/{providerID} steht in OpenCode 1.19.6 im /doc (nachgemessen 26.11.).
  async removeKey(providerID) {
    await this._req(`/auth/${encodeURIComponent(providerID)}`, { method: "DELETE" });
  }

  async createSession(title) {
    return (await this._req("/session", { method: "POST", body: { title: title || "GD AI Studio" } })).json();
  }

  // Brauchbar ist eine Sitzung nur, wenn es sie gibt UND sie zum Verzeichnis dieses Servers gehört.
  // Nachgemessen 2026-11-07: Die Sitzungsablage ist global, GET /session/{id} findet also auch Sitzungen eines
  // anderen Servers (anderer Arbeitsordner). Deren Ereignisse laufen aber über den Strom IHRES Verzeichnisses –
  // eine Nachricht dorthin wird beantwortet, nur hört man hier nie etwas davon (Zeitgrenze nach 120 s).
  async sessionExists(sessionID) {
    try {
      const s = await (await this._req(`/session/${encodeURIComponent(sessionID)}`, { timeoutMs: 5000 })).json();
      const here = await (await this._req("/path", { timeoutMs: 5000 })).json();
      const norm = (d) => String(d || "").replace(/[\\/]+$/, "").toLowerCase();
      return !!s && norm(s.directory) === norm(here.directory);
    } catch {
      return false;
    }
  }

  async abort(sessionID) {
    await this._req(`/session/${encodeURIComponent(sessionID)}/abort`, { method: "POST", body: {} });
  }

  // Gibt es den App-Agenten auf diesem Server? Nur dann wird er benutzt (ein fremder Server kennt ihn nicht).
  async hasAgent(name) {
    if (!this._agents) {
      try { this._agents = (await (await this._req("/agent")).json()).map((a) => a.name); } catch { this._agents = []; }
    }
    return this._agents.includes(name);
  }

  async toolIds() {
    if (this._toolIds) return this._toolIds;
    try {
      const ids = await (await this._req("/experimental/tool/ids")).json();
      this._toolIds = Array.isArray(ids) && ids.length ? ids : TOOL_IDS_FALLBACK;
    } catch {
      this._toolIds = TOOL_IDS_FALLBACK;
    }
    return this._toolIds;
  }

  // Berechtigungsanfragen werden immer abgelehnt (Body laut GET /doc: { reply: "reject" }).
  _reject(evt) {
    const p = evt.properties;
    const path = evt.type === "permission.v2.asked"
      ? `/api/session/${encodeURIComponent(p.sessionID)}/permission/${encodeURIComponent(p.id)}/reply`
      : `/permission/${encodeURIComponent(p.id)}/reply`;
    return this._req(path, { method: "POST", body: { reply: "reject" } }).catch(() => {});
  }

  // Schickt eine Nachricht und streamt die Antwort. onDelta(gesamtText) nach jeder Änderung.
  // signal: Abbruch durch den Nutzer -> POST /abort, Ergebnis { text, aborted: true }.
  // idleMs: Zeitgrenze ohne ein einziges Ereignis dieser Sitzung (gezählt ab dem letzten Ereignis).
  async send(sessionID, text, { model, system, agent, onDelta, signal, images = [], idleMs = 120000 } = {}) {
    const bildTeile = openCodeBilder(images);
    if (signal?.aborted) return { text: "", aborted: true };
    const tools = toolsDisabled(await this.toolIds());
    const useAgent = agent && (await this.hasAgent(agent)) ? agent : undefined;
    const stream = new AbortController();
    let res;
    try {
      res = await fetch(this.baseUrl + "/event", { headers: { Accept: "text/event-stream" }, signal: stream.signal });
    } catch (e) {
      throw new Error(`OpenCode nicht erreichbar (${this.baseUrl}): ${e.cause?.code || e.message}`);
    }
    if (!res.ok || !res.body) throw new Error(`OpenCode-Ereignisstrom: HTTP ${res.status}`);

    const roles = new Map();      // messageID -> role
    const parts = new Map();      // partID -> { messageID, type, text }  (Reihenfolge = Erscheinen)
    const pending = new Map();    // partID -> Deltas, bevor der Typ des Teils bekannt ist
    const answer = () => [...parts.values()]
      .filter((p) => p.type === "text" && roles.get(p.messageID) === "assistant").map((p) => p.text).join("\n\n");
    let last = "";
    const changed = () => { const a = answer(); if (a !== last) { last = a; if (onDelta) onDelta(a); } };

    let timer = null;
    let finish;
    const result = new Promise((resolve, reject) => { finish = { resolve, reject }; });
    const end = (fn, val) => { clearTimeout(timer); stream.abort(); fn(val); };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        this.abort(sessionID).catch(() => {});
        end(finish.reject, new Error(`Keine Antwort von OpenCode seit ${Math.round(idleMs / 1000)} s – abgebrochen.`));
      }, idleMs);
    };
    const onUserAbort = () => {
      this.abort(sessionID).catch(() => {});
      end(finish.resolve, { text: last, aborted: true });
    };
    if (signal) {
      if (signal.aborted) { stream.abort(); return { text: "", aborted: true }; }
      signal.addEventListener("abort", onUserAbort, { once: true });
    }

    const handle = (evt) => {
      if (sessionOf(evt) !== sessionID) return;
      arm();
      const p = evt.properties;
      switch (evt.type) {
        case "message.updated":
          if (p.info && p.info.id) { roles.set(p.info.id, p.info.role); changed(); }
          break;
        case "message.part.updated": {
          const q = p.part || {};
          const prev = parts.get(q.id);
          let t = q.type === "text" ? (q.text || "") : "";
          if (prev && !t) t = prev.text;                       // leere Erst-Meldung überschreibt keine Deltas
          if (!prev && pending.has(q.id) && q.type === "text") t = t || pending.get(q.id);
          pending.delete(q.id);
          parts.set(q.id, { messageID: q.messageID, type: q.type, text: t });
          changed();
          break;
        }
        case "message.part.delta": {
          if (p.field !== "text" || typeof p.delta !== "string") break;
          const prt = parts.get(p.partID);
          if (prt) { if (prt.type === "text") { prt.text += p.delta; changed(); } }
          else pending.set(p.partID, (pending.get(p.partID) || "") + p.delta);
          break;
        }
        case "permission.asked":
        case "permission.v2.asked":
          this._reject(evt);
          break;
        case "session.error":
          if (p.error && p.error.name === "MessageAbortedError") end(finish.resolve, { text: last, aborted: true });
          else end(finish.reject, new Error(errorText(p.error)));
          break;
        case "session.idle":
          end(finish.resolve, { text: last });
          break;
      }
    };

    (async () => {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      const parser = new SseParser();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const evt of parser.push(dec.decode(value, { stream: true }))) handle(evt);
        }
        end(finish.reject, new Error("Der Ereignisstrom von OpenCode wurde beendet, bevor die Antwort fertig war."));
      } catch (e) {
        if (!stream.signal.aborted) end(finish.reject, new Error("Ereignisstrom von OpenCode abgerissen: " + e.message));
      }
    })();

    arm();
    try {
      await this._req(`/session/${encodeURIComponent(sessionID)}/prompt_async`, {
        method: "POST",
        body: { model, ...(useAgent ? { agent: useAgent } : {}), system: system || "", tools,
          parts: [{ type: "text", text }, ...bildTeile] },
      });
    } catch (e) {
      end(finish.reject, e);
    }
    try {
      return await result;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onUserAbort);
    }
  }
}
