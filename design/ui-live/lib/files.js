// app/lib/files.js – Sitzungsordner und Dateiliste (ESM, reines Node-Modul, ohne Electron testbar).
// Jede Sitzung hat einen eigenen Ordner: <userData>/sessions/<id>/files/.

import fs from "node:fs";
import { levelAusDatei, gmdAusLevel as gmdDateiAusLevel, istLevelString } from "./gd-level-format.js";
import path from "node:path";

// Sitzungs-IDs sehen aus wie "66533153-aa8944c4-…" (lib/sessions.js). Alles andere wird abgelehnt, damit eine
// ID aus dem Fenster nie aus dem Sitzungsordner herausführt (z. B. "../..").
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{8}){0,7}$/;

function filesDir(userData, sessionId) {
  if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
    throw new Error("Ungültige Sitzung: " + String(sessionId).slice(0, 40));
  }
  return path.join(userData, "sessions", sessionId, "files");
}

// Echte Unterordner; Verlauf enthält wiederherstellbare frühere Arbeitsstände.
export const FOLDERS = ["eingabe", "ausgabe", "bilder", "verlauf"];
export function defaultFolder(f) {
  if (f.kind === "render") return "bilder";
  if (f.kind === "level" && /-(deko-\d+|dekoriert)\.(gdlvl|gmd)$/i.test(f.name)) return "ausgabe";
  return "eingabe";
}

// Art einer Datei aus der Endung.
export function kindOf(name) {
  if (/\.(gdlvl|gmd)$/i.test(name)) return "level";
  if (/\.song\.json$/i.test(name)) return "song";
  if (/\.(mp3|ogg|wav|m4a|flac)$/i.test(name)) return "audio";
  if (/\.(mp4|webm|mov|mkv|gif)$/i.test(name)) return "video";
  if (/\.(png|jpe?g|webp)$/i.test(name)) return "render";
  return "file";
}

function safeName(name) {
  // Keine Pfadtrenner, keine Punkte am Anfang, keine Steuerzeichen
  if (typeof name !== "string" || !name || /[\\/:<>"|?*\x00-\x1f]/.test(name) || name.startsWith(".")) {
    throw new Error("Ungültiger Dateiname: " + name);
  }
  return name;
}

function isWithin(dir, target) {
  const resolved = path.resolve(target);
  const resolvedDir = path.resolve(dir);
  return resolved === resolvedDir || resolved.startsWith(resolvedDir + path.sep);
}

export class Files {
  constructor(userData, { onRelocate = () => {} } = {}) {
    this.userData = userData;
    this.onRelocate = onRelocate;
  }

  dir(sessionId) {
    return filesDir(this.userData, sessionId);
  }

  folderDir(sessionId, folder) {
    if (!FOLDERS.includes(folder)) throw new Error("Unbekannter Ordner: " + folder);
    const d = path.join(this.dir(sessionId), folder);
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  // Alte flache Ablage verlustfrei übernehmen. Namen bleiben als stabile Datei-IDs erhalten.
  migrate(sessionId) {
    const root = this.dir(sessionId), folders = this._ordner(sessionId);
    fs.mkdirSync(root, { recursive: true });
    for (const folder of FOLDERS) this.folderDir(sessionId, folder);
    for (const name of fs.readdirSync(root)) {
      const old = path.join(root, name);
      if (!fs.lstatSync(old).isFile()) continue;
      safeName(name);
      const folder = FOLDERS.includes(folders[name]) ? folders[name] : defaultFolder({ name, kind: kindOf(name) });
      const target = path.join(root, folder, name);
      if (fs.existsSync(target)) continue; // Keine Datei bei einer unterbrochenen Migration überschreiben.
      fs.renameSync(old, target);
      this.onRelocate(sessionId, old, target);
    }
  }

  // Liefert eine Liste aller Dateien der Sitzung, neueste zuerst.
  listFiles(sessionId) {
    this.migrate(sessionId);
    const d = filesDir(this.userData, sessionId);
    const files = [];
    for (const folder of [...FOLDERS, null]) {
      for (const name of fs.readdirSync(folder ? path.join(d, folder) : d)) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(d, folder || "", name);
        try {
          const st = fs.statSync(full);
          if (st.isFile()) {
            files.push({ name, path: full, kind: kindOf(name), size: st.size, time: st.mtimeMs,
              folder: folder || this._ordner(sessionId)[name] || defaultFolder({name,kind:kindOf(name)}) });
          }
        } catch (e) { /* Datei zwischenzeitlich weg */ }
      }
    }
    files.sort((a, b) => b.time - a.time);
    return files;
  }

  // Echtes Verschieben; alte Zuordnung zusätzlich für kompatible Restdateien erhalten.
  setFolder(sessionId, name, folder) {
    if (!FOLDERS.includes(folder)) throw new Error("Unbekannter Ordner: " + folder);
    const target = this.resolveSafe(sessionId, name);
    if (!fs.existsSync(target)) throw new Error("Datei nicht gefunden: " + name);
    const moved = path.join(this.folderDir(sessionId, folder), name);
    if (target !== moved) {
      if (fs.existsSync(moved)) throw new Error("Datei existiert bereits im Zielordner: " + name);
      fs.renameSync(target, moved);
      this.onRelocate(sessionId, target, moved);
    }
    const z = this._ordner(sessionId);
    if (folder === defaultFolder({ name, kind: kindOf(name) })) delete z[name]; else z[name] = folder;
    fs.writeFileSync(this._ordnerDatei(sessionId), JSON.stringify(z, null, 2), "utf8");
    return folder;
  }

  _ordnerDatei(sessionId) {
    return path.join(path.dirname(filesDir(this.userData, sessionId)), "ordner.json");
  }

  _ordner(sessionId) {
    try {
      const z = JSON.parse(fs.readFileSync(this._ordnerDatei(sessionId), "utf8"));
      return z && typeof z === "object" && !Array.isArray(z) ? z : {};
    } catch { return {}; }
  }

  // Kopiert srcPath in den Sitzungsordner (kind: "level", "render", "song" oder "audio").
  // Namenskonflikt → "name (2).ext". Gibt { name, path, kind, size, time } zurück.
  addFile(sessionId, srcPath, kind) {
    if (!["level", "render", "song", "audio", "video"].includes(kind)) {
      throw new Error("Ungültiger kind: " + kind);
    }
    this.migrate(sessionId);

    const src = path.resolve(srcPath);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
      throw new Error("Quelldatei nicht gefunden: " + srcPath);
    }

    const base = path.basename(src);
    const name = safeName(base);
    const folder = defaultFolder({ name, kind: kindOf(name) });
    const d = this.folderDir(sessionId, folder);
    let target = path.join(d, name);
    let counter = 2;
    while (fs.existsSync(this.resolveSafe(sessionId, path.basename(target)))) {
      const ext = path.extname(name);
      const stem = path.basename(name, ext);
      target = path.join(d, stem + " (" + counter + ")" + ext);
      counter++;
    }

    fs.copyFileSync(src, target);
    const st = fs.statSync(target);
    return {
      name: path.basename(target),
      path: target,
      kind,
      folder,
      size: st.size,
      time: st.mtimeMs,
    };
  }

  // Legt Textinhalt unter genau diesem Namen ab und ersetzt eine vorhandene Datei.
  // Für Inhalte, die nie als Datei auf der Platte lagen (z. B. der Level-String aus dem Editor).
  writeText(sessionId, content, name) {
    this.migrate(sessionId);
    const target = this.resolveSafe(sessionId, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(content), "utf8");
    const st = fs.statSync(target);
    return { name, path: target, kind: kindOf(name), size: st.size, time: st.mtimeMs,
      folder: path.basename(path.dirname(target)) };
  }

  // Legt srcPath unter genau diesem Namen ab und ersetzt eine vorhandene Datei (für Vorschaubilder).
  replaceFile(sessionId, srcPath, name) {
    this.migrate(sessionId);
    const target = this.resolveSafe(sessionId, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.resolve(srcPath), target);
    const st = fs.statSync(target);
    return { name, path: target, kind: kindOf(name), size: st.size, time: st.mtimeMs,
      folder: path.basename(path.dirname(target)) };
  }

  // Nur die aktuelle Ausgabe ersetzen. Vorherigen Stand sichern; Original/Referenzen nie überschreiben.
  publishLevel(sessionId, srcPath, name) {
    this.migrate(sessionId);
    safeName(name);
    const target = path.join(this.folderDir(sessionId, "ausgabe"), name);
    const existing = this.resolveSafe(sessionId, name);
    if (fs.existsSync(existing) && existing !== target) throw new Error("Ausgabename gehört zu einer Eingabe oder Sicherung: " + name);
    let previous = null;
    if (fs.existsSync(target)) {
      const ext = path.extname(name), stem = path.basename(name, ext);
      let n = 1, snapshot;
      do { snapshot = `${stem}-stand-${String(n++).padStart(4,"0")}${ext}`; }
      while (fs.existsSync(this.resolveSafe(sessionId, snapshot)));
      const saved = path.join(this.folderDir(sessionId,"verlauf"), snapshot);
      fs.copyFileSync(target, saved);
      previous = {name:snapshot,path:saved};
    }
    const tmp = target + ".tmp";
    try {
      fs.copyFileSync(srcPath, tmp);
      fs.renameSync(tmp, target);
    } finally { fs.rmSync(tmp, {force:true}); }
    const st = fs.statSync(target);
    return { name, path:target, folder:"ausgabe", kind:"level", size:st.size, time:st.mtimeMs, previous };
  }

  consolidateOutputs(sessionId, current, originalPath) {
    for (const f of this.listFiles(sessionId)) {
      if (f.folder === "ausgabe" && f.kind === "level" && f.name !== current &&
          path.resolve(f.path) !== path.resolve(originalPath || this.dir(sessionId)) && /-deko-\d+\.gdlvl$/i.test(f.name)) {
        this.setFolder(sessionId, f.name, "verlauf");
      }
    }
  }

  // Prüft, dass ein aus dem Fenster kommender Pfad/Name innerhalb des Sitzungsordners liegt.
  // Lehnt .., absolute Pfade, Laufwerkswechsel und ungültige Dateinamen ab.
  resolveSafe(sessionId, name) {
    safeName(name);
    const d = filesDir(this.userData, sessionId);
    const candidates = [path.resolve(d, name), ...FOLDERS.map(folder => path.resolve(d, folder, name))];
    const target = candidates.find(p => fs.existsSync(p)) ||
      path.resolve(d, defaultFolder({name, kind:kindOf(name)}), name);
    if (!isWithin(d, target)) {
      throw new Error("Pfad außerhalb des Sitzungsordners: " + name);
    }
    return target;
  }

  // GD-Levelstring -> .gmd (plist). GD liest im Feld k4 den Levelstring; mehr braucht eine .gmd nicht.
  gmdAusLevel(levelString, name = "Level") {
    return gmdDateiAusLevel(levelString, name);
  }

  // Liest den Levelstring aus einer .gmd bzw. egal wie oft verpackten .gdlvl.
  levelAusGmd(text) {
    return levelAusDatei(text);
  }

  // Legt neben dem Level im Ordner "ausgabe" dieselbe Dekoration als .gmd ab.
  // Damit muss niemand den rohen Levelstring von Hand in eine Datei schreiben.
  schreibeGmd(sessionId, levelName) {
    this.migrate(sessionId);
    const src = this.resolveSafe(sessionId, levelName);
    if (!fs.existsSync(src)) throw new Error("Level-Datei nicht gefunden: " + levelName);
    const levelString = levelAusDatei(fs.readFileSync(src, "utf8"));
    if (!istLevelString(levelString)) throw new Error("Die Datei " + levelName + " enthaelt keinen Levelstring.");
    const stem = path.basename(levelName).replace(/\.(gdlvl|gmd)$/i, "");
    const name = stem + ".gmd";
    const target = path.join(this.folderDir(sessionId, "ausgabe"), name);
    fs.writeFileSync(target, gmdDateiAusLevel(levelString, stem), "utf8");
    const st = fs.statSync(target);
    return { name, path: target, kind: "level", folder: "ausgabe", size: st.size, time: st.mtimeMs };
  }

  // Löscht den gesamten Datei-Ordner einer Sitzung (wird aufgerufen, wenn eine Sitzung gelöscht wird).
  removeSessionFiles(sessionId) {
    const d = path.dirname(filesDir(this.userData, sessionId));    // Dateien und ordner.json
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch (e) { /* Ordner existiert nicht oder ist bereits weg */ }
  }
}
