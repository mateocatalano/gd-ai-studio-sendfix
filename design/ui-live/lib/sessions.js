// app/lib/sessions.js – Sitzungsspeicher (ESM). Reines Node-Modul, ohne Electron testbar.

import fs from "node:fs";
import path from "node:path";

const VERSION = 1;

function makeId() {
  const b = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b.toString("hex").match(/.{1,8}/g).join("-");
}

function nowIso() {
  return new Date().toISOString();
}

export class Sessions {
  constructor(sessionsDir) {
    this.dir = sessionsDir;
    fs.mkdirSync(this.dir, { recursive: true });
    this._activeId = null;
    this._renamedByUser = new Set();
  }

  list() {
    const out = [];
    for (const file of fs.readdirSync(this.dir)) {
      if (!file.endsWith(".json")) continue;
      const s = this._read(path.join(this.dir, file));
      if (s) out.push(s);
    }
    out.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    return out;
  }

  get(id) {
    return this._read(path.join(this.dir, id + ".json"));
  }

  create() {
    const id = makeId();
    const s = {
      id,
      title: "New session",
      created: nowIso(),
      updated: nowIso(),
      messages: [],
      level: null,
      version: VERSION,
    };
    this._write(s);
    this._activeId = id;
    return s;
  }

  delete(id) {
    try { fs.unlinkSync(path.join(this.dir, id + ".json")); } catch (e) {}
    this._renamedByUser.delete(id);
    if (this._activeId === id) this._activeId = null;
  }

  update(id, patch) {
    const s = this.get(id);
    if (!s) return null;
    Object.assign(s, patch);
    s.updated = nowIso();
    this._write(s);
    return s;
  }

  setActive(id) {
    this._activeId = id;
  }

  active() {
    if (!this._activeId) return null;
    return this.get(this._activeId);
  }

  markRenamed(id) {
    this._renamedByUser.add(id);
  }

  isRenamed(id) {
    return this._renamedByUser.has(id);
  }

  autoTitle(id, firstUserText) {
    if (!firstUserText || this.isRenamed(id)) return;
    const s = this.get(id);
    if (!s || !["New session", "Neue Sitzung"].includes(s.title)) return;
    this.update(id, { title: firstUserText.slice(0, 40) });
    this._renamedByUser.add(id);
  }

  _read(file) {
    try {
      const raw = fs.readFileSync(file, "utf8");
      const s = JSON.parse(raw);
      if (s && s.id && Array.isArray(s.messages)) return s;
    } catch (e) {
      console.warn("[sessions] übersprungen (kaputt):", file, e.message);
    }
    return null;
  }

  _write(s) {
    const file = path.join(this.dir, s.id + ".json");
    const tmp = file + ".tmp";
    try {
      fs.writeFileSync(tmp, JSON.stringify(s, null, 2), "utf8");
      fs.renameSync(tmp, file);
    } catch (e) {
      console.warn("[sessions] schreiben fehlgeschlagen:", file, e.message);
      throw e;
    }
  }
}
