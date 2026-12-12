// app/lib/diktat.js – Diktat an das AI-OS unter http://127.0.0.1:8730 (ESM, reines Node-Modul, ohne Pakete).
// Sprecht über eingebautes http/https/https.FormData/Blob gegen POST /api/diktat/text.
//
//   diktatStatus(adresse) -> { bereit, weg: "ai-os" | null, hinweis }
//   transkribiere(adresse, bytes, mime) -> { text } oder wirft verständlichen Fehler

import http from "node:http";
import https from "node:https";

const MAX_BYTES = 25_000_000; // 25 MB

// Zeitgrenzen in ms.
const STATUS_TIMEOUT = 5000;   // 5 s für Lebenszeichen (GET /api/diktat)
const TEXT_TIMEOUT = 300000;   // 300 s für Transkription (POST /api/diktat/text)

// Fehlertexte.
const ERR_NICHT_ERREICHBAR =
  "Für das Diktat muss das AI-OS laufen – es stellt das lokale Whisper bereit.";
const ERR_ALTER_CODE =
  "Das AI-OS läuft mit älterem Code – einmal neu starten.";
const ERR_ZU_GROSS =
  "Aufnahme zu groß (mehr als 25 MB).";

function httpModuleFor(url) {
  return url.startsWith("https:") ? https : http;
}

// HTTP-Request mit Zeitgrenze. Liefert { status, body: string }.
function httpRequest(url, { method, headers, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod = parsed.protocol === "https:" ? https : http;
    const opts = {
      method,
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      headers: { ...headers },
    };
    if (body) opts.headers["Content-Length"] = String(body.byteLength || body.length);
    const req = mod.request(opts, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", (e) => reject(e));
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("timeout"));
    });
    if (body) req.write(body);
    req.end();
  });
}

// AI-OS nicht erreichbar: Verbindungsfehler.
function nichtErreichbar(e) {
  return e && (e.code === "ECONNREFUSED" || e.code === "ENOTFOUND" ||
    e.code === "ETIMEDOUT" || e.code === "ENETUNREACH" ||
    e.message === "timeout" || /fetch|request/i.test(e.message || ""));
}

// Status abfragen: GET /api/diktat (Zeitgrenze 5 s).
export async function diktatStatus(adresse) {
  let r;
  try {
    r = await httpRequest(`${adresse}/api/diktat`, {
      method: "GET",
      headers: {},
      timeoutMs: STATUS_TIMEOUT,
    });
  } catch (e) {
    if (nichtErreichbar(e)) {
      return { bereit: false, weg: null, hinweis: ERR_NICHT_ERREICHBAR };
    }
    return { bereit: false, weg: null, hinweis: ERR_NICHT_ERREICHBAR + " (" + (e.message || String(e)) + ")" };
  }

  let d;
  try {
    d = JSON.parse(r.body);
  } catch {
    return { bereit: false, weg: null, hinweis: ERR_NICHT_ERREICHBAR };
  }

  // Nachgemessen 2026-11-09: GET /api/diktat des AI-OS liefert { fehler, einstellungen, verlauf } – ein Feld
  // "bereit" gibt es dort nicht. Bereit = HTTP 200 mit JSON-Objekt, ohne fehler und ohne ausdrückliches bereit:false.
  if (r.status === 404 || r.status === 405) return { bereit: false, weg: null, hinweis: ERR_ALTER_CODE };
  if (r.status !== 200 || !d || typeof d !== "object") return { bereit: false, weg: null, hinweis: ERR_NICHT_ERREICHBAR };
  if (d.fehler) return { bereit: false, weg: null, hinweis: String(d.fehler) };
  if (d.bereit === false) return { bereit: false, weg: null, hinweis: d.hinweis || ERR_NICHT_ERREICHBAR };
  return { bereit: true, weg: "ai-os", hinweis: d.hinweis || "" };
}

// Transkribieren: POST /api/diktat/text als multipart/form-data.
// Felder: datei (die Aufnahme), sprache ("de"), quelle ("Geometry AI Studio"), vorgabe (leer).
export async function transkribiere(adresse, bytes, mime) {
  const daten = Buffer.isBuffer(bytes) ? bytes
    : bytes instanceof ArrayBuffer ? Buffer.from(new Uint8Array(bytes))
    : Buffer.from(bytes.buffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes);
  if (!daten.length) throw new Error("Nichts aufgenommen.");
  if (daten.length > MAX_BYTES) {
    throw new Error(ERR_ZU_GROSS);
  }

  const boundary = "----DiktatBoundary" + Date.now();
  const parts = [];
  // datei-Feld
  parts.push(`--${boundary}`);
  parts.push(`Content-Disposition: form-data; name="datei"; filename="aufnahme.webm"`);
  parts.push(`Content-Type: ${mime || "audio/webm"}`);
  parts.push("");
  parts.push("\u0000AUFNAHME\u0000");                      // Platzhalter, wird unten durch die Bytes ersetzt
  parts.push(`--${boundary}`);
  // sprache-Feld
  parts.push(`Content-Disposition: form-data; name="sprache"`);
  parts.push("");
  parts.push("de");
  parts.push(`--${boundary}`);
  // quelle-Feld
  parts.push(`Content-Disposition: form-data; name="quelle"`);
  parts.push("");
  parts.push("Geometry AI Studio");
  parts.push(`--${boundary}`);
  // vorgabe-Feld
  parts.push(`Content-Disposition: form-data; name="vorgabe"`);
  parts.push("");
  parts.push("");
  parts.push(`--${boundary}--`);
  parts.push("");

  const [vor, nach] = parts.join("\r\n").split("\u0000AUFNAHME\u0000");
  const formBytes = Buffer.concat([Buffer.from(vor, "utf8"), daten, Buffer.from(nach, "utf8")]);

  let r;
  try {
    r = await httpRequest(`${adresse}/api/diktat/text`, {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      body: formBytes,
      timeoutMs: TEXT_TIMEOUT,
    });
  } catch (e) {
    if (nichtErreichbar(e)) {
      throw new Error(ERR_NICHT_ERREICHBAR);
    }
    throw new Error(ERR_NICHT_ERREICHBAR + " (" + (e.message || String(e)) + ")");
  }

  // 404/405 = AI-OS läuft mit älterem Code.
  if (r.status === 404 || r.status === 405) {
    throw new Error(ERR_ALTER_CODE);
  }

  let d;
  try {
    d = JSON.parse(r.body);
  } catch {
    throw new Error("Das AI-OS antwortete mit ungültigen Daten (HTTP " + r.status + ").");
  }

  if (r.status !== 200) {
    throw new Error("Das AI-OS antwortete mit HTTP " + r.status + ".");
  }

  // fehler aus der Antwort unverändert durchreichen.
  if (d && d.fehler) {
    throw new Error(String(d.fehler));
  }

  return { ok: true, text: d && d.text ? String(d.text) : "" };
}
