// app/lib/lokale-ki.js – Lokale KI über Ollama (ESM, reines Node-Modul, ohne Electron testbar).
// Empfehlung, Einrichtung, Selbsttest. Alle Prozessaufrufe über einschleusbare exec-Funktion.

import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KATALOG_PFAD = path.join(__dirname, "lokale-modelle.json");

async function ladeKatalog() {
  const txt = await readFile(KATALOG_PFAD, "utf8");
  return JSON.parse(txt);
}

export function empfehle(hardware) {
  const { gpu, ramGB } = hardware;
  const vram = gpu?.vramGB ?? 0;
  return ladeKatalog().then((katalog) => {
    for (const eintrag of katalog.katalog) {
      if (eintrag.minVRAM && vram >= eintrag.minVRAM) {
        return { modell: eintrag.modell, eintrag, bilder: eintrag.bilder === true, downloadGB: eintrag.downloadGB, qualitaet: eintrag.qualitaet, grund: `GPU: ${gpu?.name} (${vram} GB VRAM)` };
      }
      if (eintrag.minRAM && !gpu && ramGB >= eintrag.minRAM) {
        return { modell: eintrag.modell, eintrag, bilder: eintrag.bilder === true, downloadGB: eintrag.downloadGB, qualitaet: eintrag.qualitaet, grund: `No GPU, ${ramGB} GB RAM` };
      }
    }
    return { modell: null, empfehlung: katalog.fallback.empfehlung, url: katalog.fallback.url, grund: gpu ? `GPU: ${gpu.name} (${vram} GB VRAM)` : `No GPU, ${ramGB} GB RAM` };
  });
}

function execAsync(cmd, args, { exec = execFile } = {}) {
  return new Promise((resolve, reject) => {
    const opts = { windowsHide: true, timeout: 120000, maxBuffer: 10 * 1024 * 1024 };
    const result = exec(cmd, args, opts, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(new Error(stderr || err.message), { code: err.code, signal: err.signal }));
      resolve({ stdout, stderr });
    });
    if (result && typeof result.then === "function") {
      result.then(({ stdout, stderr }) => resolve({ stdout, stderr })).catch(reject);
    }
  });
}

export async function ollamaVorhanden({ exec = execFile } = {}) {
  try {
    const { stdout } = await execAsync("ollama", ["--version"], { exec });
    if (!/^\d+\.\d+\.\d+/.test(stdout.trim())) return false;
    const { stdout: api } = await execAsync("ollama", ["--help"], { exec });
    return true;
  } catch {
    return false;
  }
}

export async function ollamaDienstLaeuft({ exec = execFile } = {}) {
  try {
    const res = await fetch("http://127.0.0.1:11434/api/version", { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ollamaStarten({ exec = execFile } = {}) {
  return new Promise((resolve, reject) => {
    const proc = exec("ollama", ["serve"], { windowsHide: true, detached: true, stdio: "ignore" });
    if (proc.unref) proc.unref();
    setTimeout(() => resolve(true), 2000);
  });
}

export async function ollamaDienstBereit({ maxWaitMs = 30000, intervalMs = 500 } = {}) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    try {
      const res = await fetch("http://127.0.0.1:11434/api/version", { signal: AbortSignal.timeout(2000) });
      if (res.ok) return true;
    } catch { }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

export async function ollamaInstallieren({ exec = execFile } = {}) {
  const { stdout, stderr } = await execAsync("winget", [
    "install", "--id", "Ollama.Ollama", "-e",
    "--accept-source-agreements", "--accept-package-agreements"
  ], { exec });
  if (stdout.includes("Successfully installed") || stderr.includes("Successfully installed")) return true;
  throw new Error("winget installation failed: " + (stderr || stdout));
}

export async function ollamaPull(modell, onProgress, { exec = execFile, signal } = {}) {
  return new Promise((resolve, reject) => {
    const proc = exec("ollama", ["pull", modell], { windowsHide: true, maxBuffer: 50 * 1024 * 1024 });
    let out = "";
    let aborted = false;

    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      aborted = true;
      proc.kill("SIGTERM");
    };

    if (signal) {
      if (signal.aborted) {
        proc.kill("SIGTERM");
        cleanup();
        return reject(new Error("Aborted"));
      }
      signal.addEventListener("abort", onAbort);
    }

    proc.stdout?.on("data", (d) => {
      const chunk = d.toString();
      out += chunk;
      if (onProgress) {
        for (const line of chunk.split(/\r?\n/)) {
          if (line.trim()) {
            const percentMatch = line.match(/(\d+)%/);
            const progress = {
              line: line.trim(),
              percent: percentMatch ? parseInt(percentMatch[1], 10) : null
            };
            onProgress(progress);
          }
        }
      }
    });
    proc.stderr?.on("data", (d) => { out += d.toString(); });
    proc.on("error", (e) => {
      cleanup();
      reject(new Error("ollama pull failed to start: " + e.message));
    });
    proc.on("exit", (code) => {
      cleanup();
      if (aborted) return reject(new Error("Aborted"));
      if (code === 0) resolve({ success: true, output: out });
      else reject(new Error("ollama pull exited with code " + code + ": " + out.slice(-500)));
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Anmelden bei OpenCode (Lukas 25.11., echter Test mit OpenCode 1.19.6 + Ollama): OpenCode findet lokale Ollama-Modelle
// NICHT von selbst (nur „ollama-cloud“). Es braucht einen Anbieter im klassischen Format `provider.ollama` mit
// `npm: @ai-sdk/openai-compatible` und `options.baseURL`, und zwar in der Konfiguration, die der Studio-eigene
// OpenCode-Server liest: <userData>/opencode-config/opencode/opencode.json (XDG_CONFIG_HOME, lib/opencode-server.js).
// Früher landete der Eintrag in ~/.config/opencode im Format `providers.ollama.apiBase` – der Studio-Server sah ihn nie.
// Bildmodelle bekommen `attachment` + `modalities`, sonst schickt OpenCode keine Bilder mit.
const OLLAMA_URL = "http://127.0.0.1:11434";

// Kein Standard auf die globale OpenCode-Konfiguration des Nutzers: ein Test ohne Pfad hat dort am 26.11. einen Eintrag
// hinterlassen. Ohne ausdrücklichen Pfad wird nichts geschrieben.
function standardConfigPfad() {
  throw new Error("cfgPfad fehlt: lokale Modelle werden nur in die Konfiguration des Studio-eigenen OpenCode eingetragen");
}

/** Name des Studio-eigenen Ollama-Modells (abgeleitet, mit passender Kontextlänge). */
export function lokalerName(modell) {
  return `gdai-${String(modell).replace(/[^A-Za-z0-9.]+/g, "-")}`;
}

/** Abgeleitetes Modell mit fester Kontextlänge anlegen (kein Download – nutzt dieselben Gewichte). Ohne Vorgabe legt
 *  Ollama über OpenCode ein riesiges Kontextfenster an (gemessen: 40 GB Speicher für qwen2.5vl:7b). */
export async function modellAnlegen(modell, { kontext = 24576, fetchFn = globalThis.fetch } = {}) {
  const ziel = lokalerName(modell);
  const res = await fetchFn(`${OLLAMA_URL}/api/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: ziel, from: modell, parameters: { num_ctx: kontext }, stream: false }),
    signal: AbortSignal.timeout(300000),
  });
  const text = await res.text();
  if (!res.ok || /"error"/.test(text)) throw new Error(`Ollama create ${ziel}: ${text.slice(0, 200)}`);
  return ziel;
}

export async function anbieterEintragen(modell, { cfgPfad = standardConfigPfad(), name = null, bilder = false, kontext = 24576 } = {}) {
  let cfg = {};
  try { cfg = JSON.parse(await readFile(cfgPfad, "utf8")); } catch { cfg = {}; }
  if (!cfg.$schema) cfg.$schema = "https://opencode.ai/config.json";
  cfg.provider = cfg.provider || {};
  const o = cfg.provider.ollama || {};
  cfg.provider.ollama = {
    npm: "@ai-sdk/openai-compatible",
    name: "Ollama (local)",
    ...o,
    options: { ...(o.options || {}), baseURL: `${OLLAMA_URL}/v1` },
    models: { ...(o.models || {}) },
  };
  cfg.provider.ollama.models[modell] = {
    name: name || `${modell} (local)`,
    ...(bilder ? { attachment: true, modalities: { input: ["text", "image"], output: ["text"] } } : {}),
    limit: { context: kontext, output: 8192 },
  };
  const fs = await import("node:fs");
  await fs.promises.mkdir(path.dirname(cfgPfad), { recursive: true });
  await fs.promises.writeFile(cfgPfad, JSON.stringify(cfg, null, 2), "utf8");
  return true;
}

export async function anbieterEntfernen(modell, { cfgPfad = standardConfigPfad() } = {}) {
  try {
    const cfg = JSON.parse(await readFile(cfgPfad, "utf8"));
    if (cfg.provider?.ollama?.models?.[modell]) {
      delete cfg.provider.ollama.models[modell];
      if (!Object.keys(cfg.provider.ollama.models).length) delete cfg.provider.ollama;
      const fs = await import("node:fs");
      await fs.promises.writeFile(cfgPfad, JSON.stringify(cfg, null, 2), "utf8");
    }
  } catch { /* nichts eingetragen */ }
}

// 32×32 einfarbig blau – für den Bild-Selbsttest
const BLAUES_BILD = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAK0lEQVR42u3NQQEAQAQAMC6DdPr3cCX4bQWW1ROXXhwTCAQCgUAgEAgEWz7XCQGt+Q9U/AAAAABJRU5ErkJggg==";

/** Selbsttest: antwortet das Modell – und erkennt es (bei Bildmodellen) die Farbe eines Bildes? Die App braucht keine
 *  Werkzeugaufrufe (sie arbeitet mit Aktionsblöcken im Text); der alte Werkzeug-Test ließ ausgerechnet Bildmodelle
 *  wie qwen2.5vl durchfallen. */
export async function selbsttest(modell, { bilder = false, fetchFn = globalThis.fetch, timeoutMs = 300000 } = {}) {
  const start = Date.now();
  const inhalt = bilder
    ? [{ type: "text", text: "What colour is this image? Answer with one word." },
       { type: "image_url", image_url: { url: `data:image/png;base64,${BLAUES_BILD}` } }]
    : "Reply with the single word OK.";
  try {
    const res = await fetchFn(`${OLLAMA_URL}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modell, messages: [{ role: "user", content: inhalt }], stream: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const dauerMs = Date.now() - start;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, fehler: `HTTP ${res.status}: ${txt.slice(0, 200)}`, dauerMs };
    }
    const antwort = String((await res.json()).choices?.[0]?.message?.content || "").trim();
    if (!antwort) return { ok: false, fehler: "Model gave no answer", dauerMs };
    if (bilder && !/blue|blau/i.test(antwort)) {
      return { ok: false, fehler: `Model did not recognise the test image (answered "${antwort.slice(0, 40)}")`, dauerMs, antwort };
    }
    return { ok: true, fehler: null, dauerMs, antwort, bilder };
  } catch (e) {
    return { ok: false, fehler: e.message || String(e), dauerMs: Date.now() - start };
  }
}

/** Ein Katalog-Modell fertig machen: abgeleitetes Modell anlegen, bei OpenCode eintragen, selbst testen. */
export async function modellBereitstellen(eintrag, { cfgPfad, fetchFn = globalThis.fetch } = {}) {
  const kontext = eintrag.kontext || 24576;
  const ziel = await modellAnlegen(eintrag.modell, { kontext, fetchFn });
  await anbieterEintragen(ziel, { cfgPfad, name: eintrag.name || `${eintrag.modell} (local)`, bilder: eintrag.bilder === true, kontext });
  const test = await selbsttest(ziel, { bilder: eintrag.bilder === true, fetchFn });
  return { ziel, test };
}

export async function einrichten(hardware, { bestaetigung = false, onProgress, exec = execFile, signal, cfgPfad, fetchFn = globalThis.fetch } = {}) {
  const empf = await empfehle(hardware);
  if (!empf.modell) {
    return { ok: false, fehler: "No suitable local model for this hardware. " + empf.empfehlung, empfehlung: empf };
  }
  if (!(await ollamaVorhanden({ exec }))) {
    if (!bestaetigung) {
      return { ok: false, fehler: "Ollama not installed. Confirm to install via winget.", brauchtBestaetigung: true, empfehlung: empf };
    }
    try {
      await ollamaInstallieren({ exec });
    } catch {
      return { ok: false, fehler: "winget install failed. Download from https://ollama.com/download", empfehlung: empf };
    }
  }
  if (!(await ollamaDienstLaeuft({ exec }))) {
    await ollamaStarten({ exec });
    const bereit = await ollamaDienstBereit({ maxWaitMs: 30000, intervalMs: 500 });
    if (!bereit) {
      return { ok: false, fehler: "Ollama service not reachable at 127.0.0.1:11434 after 30 s", empfehlung: empf };
    }
  }
  await ollamaPull(empf.modell, onProgress, { exec, signal });
  const { ziel, test } = await modellBereitstellen(empf.eintrag || { modell: empf.modell }, { cfgPfad, fetchFn });
  if (!test.ok) {
    return { ok: false, fehler: "Self-test failed: " + test.fehler, empfehlung: empf, test, modell: ziel };
  }
  return { ok: true, modell: ziel, empfehlung: empf, test };
}

export function getKatalog() {
  return ladeKatalog().then((k) => k.katalog);
}

export function getKatalogMitKompatibilitaet(hardware) {
  const { gpu, ramGB } = hardware;
  const vram = gpu?.vramGB ?? 0;
  return ladeKatalog().then((katalog) => {
    return katalog.katalog.map((eintrag) => {
      let kompatibel = false;
      if (eintrag.minVRAM !== undefined && vram >= eintrag.minVRAM) kompatibel = true;
      if (eintrag.minRAM !== undefined && !gpu && ramGB >= eintrag.minRAM) kompatibel = true;
      return { ...eintrag, kompatibel };
    });
  });
}