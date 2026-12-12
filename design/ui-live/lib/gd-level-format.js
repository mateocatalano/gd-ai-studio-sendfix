// app/lib/gd-level-format.js - Level-Dateien entpacken und schreiben.
// Der Studio-Export ist mehrfach verpackt: base64(gzip(plist mit k4 = base64(gzip(levelstring)))).
// Zum Vergleichen und Senden wird immer der reine Levelstring gebraucht.

import zlib from "node:zlib";

const B64 = /^[A-Za-z0-9+/=_\-\s]+$/;

function istGzipBase64(text) {
  const s = String(text);
  return /^H4sI/.test(s.trim()) && B64.test(s);
}

function entpackeGzipBase64(text) {
  // GD schreibt base64url ("-" und "_"); Buffer braucht das Standardalphabet.
  const roh = String(text).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  return zlib.gunzipSync(Buffer.from(roh, "base64")).toString("utf8");
}

function k4AusPlist(text) {
  const m = /<k>k4<\/k>\s*<s>([\s\S]*?)<\/s>/.exec(String(text));
  if (!m) return null;
  return m[1]
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Nimmt den Inhalt einer Level-Datei (.gdlvl oder .gmd, beliebig oft verpackt)
// und gibt den reinen Levelstring zurueck. Unbekanntes bleibt unveraendert.
export function levelAusDatei(text) {
  let s = String(text);
  for (let i = 0; i < 6; i++) {
    const t = s.trim();
    if (istGzipBase64(t)) {
      try { s = entpackeGzipBase64(t); continue; } catch { break; }
    }
    if (/^<(\?xml|plist)/i.test(t)) {
      const lv = k4AusPlist(t);
      if (lv === null) break;
      s = lv; continue;
    }
    break;
  }
  return s;
}

// Schreibt den Levelstring als .gmd (XML-plist, k4 unverpackt). GD liest das direkt.
export function gmdAusLevel(levelString, name = "Level") {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return [
    '<?xml version="1.0"?>',
    '<plist version="1.0" gjver="2.0">',
    '<dict>',
    '<k>k2</k><s>' + esc(name) + '</s>',
    '<k>k4</k><s>' + esc(levelString) + '</s>',
    '</dict>',
    '</plist>',
    '',
  ].join("\n");
}

// Prueft, ob ein Text ein brauchbarer Levelstring ist.
export function istLevelString(text) {
  const s = String(text);
  return s.includes(";") && /^\s*k\w*,/i.test(s.split(";")[0] || "");
}
