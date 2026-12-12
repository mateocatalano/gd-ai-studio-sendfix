// app/lib/gd-finden.js – findet den Resources-Ordner von Geometry Dash (für Sprites/Renderer des Motors).
// Reihenfolge: gespeicherte Einstellung → Steam (Registry SteamPath + alle Bibliotheken aus libraryfolders.vdf) →
// übliche Steam-Pfade. Nichts gefunden → null (die App zeigt dann „Locate Geometry Dash folder“).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const UNTER = path.join("steamapps", "common", "Geometry Dash", "Resources");

export function steamPfadAusRegistry({ exec = execFileSync } = {}) {
  try {
    const out = exec("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"], { encoding: "utf8", windowsHide: true });
    const m = String(out).match(/SteamPath\s+REG_SZ\s+(.+)/);
    return m ? path.normalize(m[1].trim()) : null;
  } catch { return null; }
}

export function bibliothekenAusVdf(text) {
  return [...String(text).matchAll(/"path"\s+"([^"]+)"/g)].map((m) => path.normalize(m[1].replace(/\\\\/g, "\\")));
}

// einstellung darf der Resources-Ordner oder der Geometry-Dash-Ordner selbst sein
export function findeGdResources({ einstellung = null, exec, existiert = fs.existsSync, lies = (p) => fs.readFileSync(p, "utf8") } = {}) {
  const kandidaten = [];
  if (einstellung) kandidaten.push(path.join(einstellung, "Resources"), einstellung);
  const wurzeln = [];
  const neu = (w) => { if (w && !wurzeln.some((x) => x.toLowerCase() === w.toLowerCase())) wurzeln.push(w); };
  neu(steamPfadAusRegistry({ exec }));
  neu("C:\\Program Files (x86)\\Steam");
  neu("C:\\Program Files\\Steam");
  for (const w of [...wurzeln]) {
    const vdf = path.join(w, "steamapps", "libraryfolders.vdf");
    try { if (existiert(vdf)) bibliothekenAusVdf(lies(vdf)).forEach(neu); } catch { /* unlesbar: überspringen */ }
  }
  for (const w of wurzeln) kandidaten.push(path.join(w, UNTER));
  for (const k of kandidaten) {
    if (k && existiert(k) && existiert(path.join(k, "GJ_GameSheet03-uhd.png")) !== false) return k;
  }
  return null;
}
