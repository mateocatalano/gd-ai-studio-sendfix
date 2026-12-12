// app/lib/gd-live.js – WebSocket-Client für den Geode-Mod WSLiveEditor v3 (Hauptprozess, Paket ws).
// Protokoll (aus Quellcode/Praxis, siehe auftraege/B23.md): JSON {"action":…, …}; Antwort {"status":"successful"[,"response"]}
// oder {"status":"error","error"|"message":…}. Der Mod arbeitet Aufträge der Reihe nach ab und schickt KEINE Anfrage-ID
// zurück – deshalb streng eine Anfrage nach der anderen (Warteschlange), Antworten in Reihenfolge.
// Verbindet sich nie von selbst: erst verbinden() (nur wenn der Schalter in den Einstellungen an ist).
import WebSocket from "ws";

export const NUR_HOST = "127.0.0.1";

export function erstelleVerbindung({ port = 1313, timeoutMs = 60_000, neuVerbindenMs = 60_000 } = {}) {
  let ws = null, zustand = "disconnected";
  const hoerer = new Set(), schlange = [];
  let laufend = null;                                     // { action, resolve, reject, timer }

  const setze = (z) => { if (zustand !== z) { zustand = z; for (const cb of hoerer) cb(z); } };
  const allesAbbrechen = (grund) => {
    if (laufend) { clearTimeout(laufend.timer); laufend.reject(new Error(grund)); laufend = null; }
    while (schlange.length) schlange.shift().reject(new Error(grund));
  };

  function weiter() {
    if (laufend || !schlange.length) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) { allesAbbrechen(HINWEIS); return; }
    laufend = schlange.shift();
    laufend.timer = setTimeout(() => {
      const a = laufend?.action; const frist = laufend?.frist || timeoutMs; laufend?.reject(new Error(`No answer from the Geometry Dash editor (${frist / 1000} s) for ${a}.`));
      laufend = null; trennen();                          // Reihenfolge wäre sonst unsicher → neu verbinden lassen
    }, timeoutMs);
    ws.send(JSON.stringify({ action: laufend.action, ...laufend.felder }));
  }

  function verbinden() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve({ ok: true });
    setze("connecting");
    return new Promise((resolve) => {
      const s = new WebSocket(`ws://${NUR_HOST}:${port}`);
      const fertig = (erg) => { clearTimeout(t); resolve(erg); };
      const t = setTimeout(() => { s.terminate(); setze("disconnected"); fertig({ ok: false, error: HINWEIS }); }, timeoutMs);
      s.on("open", () => { ws = s; setze("connected"); fertig({ ok: true }); });
      s.on("error", () => { setze("disconnected"); fertig({ ok: false, error: HINWEIS }); });
      s.on("close", () => { if (ws === s) { ws = null; setze("disconnected"); allesAbbrechen("Connection to the editor closed (editor left?)."); } });
      s.on("message", (data) => {
        if (ws !== s || !laufend) return;
        let a; try { a = JSON.parse(data.toString()); } catch { return; }
        const l = laufend; laufend = null; clearTimeout(l.timer);
        if (a.status === "successful") l.resolve(a.response ?? true);
        else l.reject(new Error(a.error || a.message || "Unknown error from WSLiveEditor."));
        weiter();
      });
    });
  }

  function trennen() { if (ws) { const s = ws; ws = null; s.terminate(); } setze("disconnected"); }

  // frist = Zeit bis zur Antwort. Große Level (zigtausend Objekte) brauchen weit mehr als 10 s.
  function sende(action, felder = {}, frist = timeoutMs) {
    return new Promise((resolve, reject) => { schlange.push({ action, felder, frist, resolve, reject }); weiter(); });
  }

  async function ersetze(levelString, save = false) {
    const r = await sende("REPLACE_LEVEL_STRING", { levelString, save }, 300000);
    // Der Mod lädt den Editor neu und trennt dabei alle Verbindungen (≈ 2 s) → danach wieder verbinden
    trennen();
    const bis = Date.now() + neuVerbindenMs;
    while (Date.now() < bis) {
      await new Promise((ok) => setTimeout(ok, 500));
      if ((await verbinden()).ok) return r;
    }
    throw new Error("The editor did not come back after replacing the level. Reopen the level and check it.");
  }

  return {
    verbinden, trennen, ersetze,
    status: () => zustand,
    onStatusChange: (cb) => { hoerer.add(cb); return () => hoerer.delete(cb); },
    holeLevel: () => sende("GET_LEVEL_STRING", {}, 60000),
    fuegeHinzu: (objekte) => sende("ADD_OBJECTS", { objects: objekte }, 180000),
    entferneGruppe: (gruppe) => sende("REMOVE_OBJECTS", { group: Number(gruppe) }, 60000),
  };
}

export const HINWEIS = "Open your level in the Geometry Dash editor and make sure the WSLiveEditor mod is active.";

// Standard-Verbindung für main.js (Port 1313)
const standard = erstelleVerbindung();
export const verbinden = standard.verbinden;
export const trennen = standard.trennen;
export const status = standard.status;
export const onStatusChange = standard.onStatusChange;
export const holeLevel = standard.holeLevel;
export const fuegeHinzu = standard.fuegeHinzu;
export const entferneGruppe = standard.entferneGruppe;
export const ersetze = standard.ersetze;
