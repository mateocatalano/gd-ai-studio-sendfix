// app/lib/werkzeuge.js – die fünf Werkzeuge, die die KI über <aktion> anfordern darf (ESM, ohne Electron testbar).
// Alles läuft über die fertigen geo_core-Befehle (analyze, preview, decorate, check) – nichts wird in JavaScript
// nachgebaut. Abhängigkeiten werden übergeben, damit die Tests ohne Python und ohne Electron laufen.
//
//   makeWerkzeuge({ sessionId, getSession, files, geo, tmpDir, notify, wissen })
//     getSession(id) -> App-Sitzung (mit level.path, level.info, level.analyse)
//     files          -> Files aus lib/files.js
//     geo(args, ms)  -> Promise<{ code, stdout, stderr }>   (runGeo aus lib/python.js)
//     tmpDir()       -> neuer leerer Zwischenordner
//     wissen(frage)  -> string   (Wissenssuche über lib/wissen.js)
//     notify(file, hinweis?) -> neue Datei ans Fenster melden

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { referenzListe, referenzPfad } from "./gd-referenzen.js";

const ERST_LEVEL = "In dieser Sitzung ist noch kein Level geladen.";

// Conservative opt-in for this exact legacy recipe. A free design request never grants it.
export function vorlagenWunsch(text="") {
  return /\bneon[\s_-]*dark\b/i.test(text) && /\b(vorlage|rezept)\b/i.test(text) &&
    !/\b(kein\w*|nicht|ohne|statt|vorher|früher)\b/i.test(text);
}

export function makeWerkzeuge({ sessionId, getSession, files, geo, tmpDir, notify = () => {}, resources, wissen,
  updateSession = () => {}, signal, referenceRepo, werkstatt, gedaechtnis }) {
  const level = () => {
    const s = getSession(sessionId);
    if (!s || !s.level || !s.level.path) throw new Error(ERST_LEVEL);
    return s.level;
  };
  const resArgs = resources ? ["--resources", resources] : [];
  let technikFehler = 0;
  // Das getestete Programm aus der Notiz „Neuen Stil entwerfen“ (Seite für Seite gelesen, der erste ```python-Block).
  async function geruest() {
    try {
      let text = "", seite = 0;
      for (let i = 0; i < 12 && seite !== null && seite !== undefined; i++) {
        const r = await wissen({ modus: "lesen", datei: "Neuen Stil entwerfen", seite });
        text += r.text || "";
        seite = r.naechste_seite;
      }
      const code = /```python\r?\n([\s\S]*?)```/.exec(text)?.[1];
      return code ? "Das war der " + technikFehler + ". Fehler in Folge. Fang nicht neu an und weiche NICHT auf bauen mit umgefärbten " +
        "Originalen aus (das ist kein Design). Nimm dieses getestete Programm, es läuft fehlerfrei durch alle Prüfungen. Ändere NUR " +
        "die Farben (rgb), die Motive (art) und Zahlen; Aufbau, Funktionsnamen und Rückgabe bleiben. technik entwickeln mit " +
        "demselben Namen, dann testen mit werte von/bis:\n<code>\n" + code + "</code>" : null;
    } catch { return null; }
  }
  // Eine Level-Datei der Sitzung (nie ein fremder Pfad).
  const levelDerSitzung = (name) => {
    if (!/\.(gdlvl|gmd)$/i.test(String(name))) throw new Error("Bitte eine Level-Datei der Sitzung angeben.");
    const p = files.resolveSafe(sessionId, String(name));
    if (!fs.existsSync(p)) throw new Error(`Die Datei ${name} gibt es in dieser Sitzung nicht.`);
    return p;
  };
  // Neueste Ausgabe der Sitzung (Ordner „Ausgabe“), sonst null.
  const letzteAusgabe = () => {
    const aktuell = getSession(sessionId)?.workingLevel;
    if (aktuell?.name) {
      const p = levelDerSitzung(aktuell.name);
      return { name: aktuell.name, path: p };
    }
    return files.listFiles(sessionId).find((f) => f.kind === "level" && f.folder === "ausgabe") || null;
  };
  const arbeitsdatei = (datei) => datei ? levelDerSitzung(datei) : (letzteAusgabe() || level()).path;
  const aktiv = () => { if (signal?.aborted) throw new Error("Arbeit gestoppt."); };
  function ausgabeName() {
    const current = getSession(sessionId)?.workingLevel?.name;
    const list = files.listFiles(sessionId);
    if (current && list.some(f=>f.name===current && f.folder==="ausgabe")) return current;
    const stem = path.basename(level().path).replace(/\.(gdlvl|gmd)$/i, "").replace(/[^\w äöüÄÖÜß-]+/g,"_") || "Level";
    const output = list.find(f=>f.kind==="level" && f.folder==="ausgabe" &&
      (f.name===`${stem}-dekoriert.gdlvl` || f.name.startsWith(`${stem}-deko-`)));
    if (output) return output.name;
    let name = `${stem}-dekoriert.gdlvl`, n = 2;
    while (list.some(f=>f.name===name && f.folder!=="ausgabe")) name = `${stem}-arbeit-${n++}.gdlvl`;
    return name;
  }
  function veroeffentliche(out) {
    const info = files.publishLevel(sessionId,out,ausgabeName());
    // Dieselbe Dekoration zusaetzlich als .gmd ablegen (kein Handschreiben des Levelstrings noetig).
    try { info.gmd = files.schreibeGmd(sessionId, info.name); } catch (e) { info.gmdFehler = e.message; }
    info.revision = crypto.createHash("sha256").update(fs.readFileSync(info.path)).digest("hex");
    const techniques = {...getSession(sessionId)?.technikAusgaben};
    if (info.previous && techniques[info.name]) techniques[info.previous.name] = techniques[info.name];
    delete techniques[info.name];
    updateSession({technikAusgaben:techniques,letzteVorschau:null});
    return info;
  }
  async function merkeDatei(info) {
    updateSession({ workingLevel: { name: info.name, revision:info.revision } });
    try {
      const results=await Promise.allSettled([geo(["info",info.path,"--json"],30000),geo(["analyze",info.path,"--json"],60000)]);
      const work={name:info.name,revision:info.revision};
      for(let i=0;i<results.length;i++){
        const r=results[i].status==="fulfilled"?results[i].value:null;
        if(!r || r.code!==0)continue;
        try{
          const facts=JSON.parse(r.stdout||"{}");
          if(!Number.isFinite(facts.seconds))continue;
          if(i===0 && Array.isArray(facts.starts))work.info=facts;
          if(i===1)work.analyse=facts;
        }catch{/* Optional metadata must not invalidate an already checked output. */}
      }
      updateSession({workingLevel:work});
    } catch { /* Datei bleibt auch ohne optionale Metadaten der aktuelle Stand. */ }
  }
  const lines = (t) => String(t || "").trim().split(/\r?\n/).filter(Boolean);

  async function pruefeGegen(lv, zielPfad) {
    const r = await geo(["check", lv.path, zielPfad], 60000);
    if (r.code === 0) return "Gameplay unverändert.";
    const verstoesse = lines(r.stderr).filter((l) => /^\s/.test(l)).length;
    return `Gameplay verändert (${verstoesse || "mehrere"} Stelle(n)) – diese Datei nicht benutzen.`;
  }

  const werkzeuge = {
    async rendern({ zeit, datei, ausschnitt, hintergrund }) {
      const lv = datei ? getSession(sessionId)?.level || {} : level();
      const arbeitsInfo = getSession(sessionId)?.workingLevel;
      const max = ((arbeitsInfo && (!datei || datei === arbeitsInfo.name) ? arbeitsInfo.info : datei ? null : lv.info)?.seconds) || 0;
      // datei: eine Level-Datei der Sitzung (z. B. eine Ausgabe der KI); sonst das geladene Level
      const quelle = arbeitsdatei(datei);
      const revision = path.basename(quelle) === arbeitsInfo?.name ?
        crypto.createHash("sha256").update(fs.readFileSync(quelle)).digest("hex") : null;
      const revTag = revision ? `r${revision.slice(0,12)}-` : "";
      const tag = datei ? String(datei).replace(/\.(gdlvl|gmd)$/i, "").replace(/[^\w-]+/g, "_").slice(0, 40) + "-" : "";
      const sek = Number(zeit);
      if (!Number.isFinite(sek) || sek < 0 || (max && sek > max + 0.5)) throw new Error(`Zeit muss zwischen 0 und ${max.toFixed(1)} s liegen.`);
      const t = Math.round(sek * 10) / 10;
      const dir = tmpDir();
      try {
        const out = path.join(dir, "vorschau.png");
        // hintergrund: nur die Ebenen B3–B5 – die KI prüft so auch ihren eigenen Hintergrund (Lukas 28.11.)
        let args = ["preview", quelle, "--time", String(t), "-o", out, "--json", ...(hintergrund ? ["--nur-hintergrund"] : []), ...resArgs];
        if (ausschnitt) {
          const { x, y, breite = 600, hoehe = 360 } = ausschnitt;
          if (![x, y, breite, hoehe].every(Number.isFinite) || breite < 30 || breite > 1600 || hoehe < 30 || hoehe > 1000) {
            throw new Error("Der Bildausschnitt braucht x, y und eine Breite/Höhe zwischen 30 und 1600/1000.");
          }
          args = ["render", quelle, "--x0", String(x-breite/2), "--x1", String(x+breite/2),
            "--y0", String(y-hoehe/2), "--y1", String(y+hoehe/2), "--time", String(t), "--ppu", "1", "-o", out, ...resArgs];
        }
        const r = await geo(args, 90000);
        if (r.code !== 0 || !fs.existsSync(out)) {
          throw new Error(/Ressourcen|resources/i.test(r.stderr) ? "Geometry-Dash-Ressourcen nicht gefunden." : "Rendern fehlgeschlagen.");
        }
        aktiv();
        const info = files.replaceFile(sessionId, out, `vorschau-${tag}${revTag}${hintergrund && !ausschnitt ? "hintergrund-" : ""}${t}s.png`);
        notify(info);
        updateSession({ letzteVorschau: { datei: path.basename(quelle), bild: info.name, zeit: t } });
        const technique=getSession(sessionId)?.technikAusgaben?.[path.basename(quelle)];
        if(technique&&werkstatt)werkstatt.protokoll(technique.name,technique.version,{art:"vorschau",erfolg:true,bild:info.name,zeit:t});
        return { neueDatei: info.name, bild: info.name, zeit: t, datei: path.basename(quelle), ...(revision?{revision}:{}),
          ...(hintergrund && !ausschnitt ? { nur_hintergrund: true } : {}) };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },

    // Nur die Ebenen B3–B5 – so prüft die KI auch ihren eigenen Hintergrund (Lukas 28.11.).
    async rendern_hintergrund({ zeit, datei } = {}) {
      return werkzeuge.rendern({ zeit, datei, hintergrund: true });
    },

    async auswerten({ datei } = {}) {
      if(!datei)level();
      const r = await geo(["analyze", arbeitsdatei(datei), "--json"], 60000);
      if (r.code !== 0) throw new Error("Auswertung fehlgeschlagen.");
      return JSON.parse(r.stdout);
    },

    async dekorieren({ stil = "neon_dark", seed = 5 }) {
      const lv = level();
      if (stil !== "neon_dark") throw new Error("Es gibt bisher nur den Stil \"neon_dark\".");
      const s=getSession(sessionId);
      const auftrag=s.arbeit?.aktuelleNachricht || s.arbeit?.auftrag || [...(s.messages||[])].reverse().find(m=>m.role==="user")?.text || "";
      if(!vorlagenWunsch(auftrag))return {hinweis:"dekorieren übernimmt das feste Neon-Dark-Vorlagenrezept. Der Nutzer hat dieses Rezept nicht ausdrücklich beauftragt. Für den freien Auftrag mit bauen oder technik ein eigenes Design entwickeln und fortfahren; keine Vorlagenfreigabe erfragen."};
      const song = files.listFiles(sessionId).find((f) => /\.song\.json$/i.test(f.name));
      if (!song) return { hinweis: "Für das Dekorieren braucht es die Song-Datei (*.song.json) in den Sitzungsdateien." };
      const basis = path.basename(lv.path).replace(/\.(gdlvl|gmd)$/i, "").replace(/[^\w äöüÄÖÜß-]+/g, "_") || "Level";
      const dir = tmpDir();
      try {
        const out = path.join(dir, "ausgabe.gdlvl");
        const s = Number.isInteger(Number(seed)) ? String(Number(seed)) : "5";
        // --speed auto: der Motor liest den Geschwindigkeitsfaktor aus dem Level (Trigger 3605, Schlüssel 404)
        const r = await geo(["decorate", arbeitsdatei(), out, "--song", song.path, "--seed", s, "--speed", "auto",
          "--name", basis], 180000);
        if (r.code !== 0 || !fs.existsSync(out)) throw new Error("Dekorieren fehlgeschlagen.");
        const gameplay = await pruefeGegen(lv, out);
        if (gameplay !== "Gameplay unverändert.") return { fehler: "Gameplay verändert – Ergebnis verworfen.", gameplay };
        aktiv();
        const info = veroeffentliche(out);
        await merkeDatei(info);
        notify(info, gameplay);
        return { neueDatei: info.name, datei: info.name, revision:info.revision, gameplay, pruefzeiten: [Math.min(5, (lv.info?.seconds || 5)/2)] };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },

    // Freies Bauen (Bauplan, siehe src/geo_core/bauplan.py): baut auf der letzten Ausgabe auf (oder auf `basis`),
    // legt eine neue Ausgabe ab und prüft das Gameplay gegen das geladene Original.
    async bauen({ plan, basis, pruefzeiten }) {
      const lv = level();
      if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new Error("plan muss ein Objekt sein (siehe Werkzeug-Einweisung).");
      // pruefzeiten gehört neben den Plan; steht es darin (echter Lauf 16.11.2026), wird es dorthin verschoben.
      if (plan.pruefzeiten !== undefined) {
        const { pruefzeiten: imPlan, ...rest } = plan;
        if (pruefzeiten === undefined) pruefzeiten = imPlan;
        plan = rest;
      }
      // Ebenso basis (echter Lauf 28.11.2026: Neubau von der Layoutdatei mit basis im Plan wurde abgelehnt).
      if (plan.basis !== undefined) {
        const { basis: imPlan, ...rest } = plan;
        if (basis === undefined) basis = imPlan;
        plan = rest;
      }
      const basisPfad = basis ? levelDerSitzung(basis) : (letzteAusgabe() || { path: lv.path }).path;
      const song = files.listFiles(sessionId).find((f) => /\.song\.json$/i.test(f.name));
      const dir = tmpDir();
      try {
        // Gezielt ändern, der Rest bleibt: Nennt ein erneuter Aufruf eines sw_-Bausteins Stil, Muster, Kantendicke,
        // Seed oder Monster nicht, gelten die zuletzt in dieser Sitzung benutzten Werte (sonst fiele „Kanten dicker"
        // still auf den Standardstil zurück).
        const BLEIBT = ["stil", "module", "umriss_dicke", "seed", "monster"];
        const gemerkt = getSession(sessionId)?.bausteinWerte || {};
        const beibehalten = {};
        const mitWerten = (Array.isArray(plan.bausteine) ? plan.bausteine : []).map((b) => {
          if (!b || typeof b !== "object" || !String(b.name || "").startsWith("sw_")) return b;
          const zusatz = Object.fromEntries(BLEIBT.filter((k) => b[k] === undefined && gemerkt[k] !== undefined).map((k) => [k, gemerkt[k]]));
          Object.assign(beibehalten, zusatz);
          return { ...zusatz, ...b };
        });
        // Bausteine dürfen eine Datei der Sitzung nennen (z. B. die Vorzeichnung für Dornen): Name -> geprüfter Pfad.
        const planMitPfaden = { ...plan, bausteine: mitWerten.map((b) => {
          if (!b || typeof b !== "object" || typeof b.datei !== "string") return b;
          let pfad;
          try { pfad = levelDerSitzung(b.datei); } catch { pfad = null; }
          if (!pfad || !fs.existsSync(pfad)) throw new Error(`Baustein ${b.name}: Die Datei „${b.datei}“ gibt es in dieser Sitzung nicht. Vorhandene Dateien stehen unter „Dateien dieser Sitzung“.`);
          const { datei_pfad: _fremd, ...rest } = b;
          return { ...rest, datei_pfad: pfad };
        }) };
        if (!Array.isArray(plan.bausteine)) delete planMitPfaden.bausteine;
        const planDatei = path.join(dir, "plan.json");
        fs.writeFileSync(planDatei, JSON.stringify(planMitPfaden), "utf8");
        const out = path.join(dir, "ausgabe.gdlvl");
        const r = await geo(["bauen", basisPfad, planDatei, "-o", out, "--original", lv.path, "--json",
          ...(song ? ["--song", song.path] : [])], 300000);
        if (r.code === 3) throw new Error(lines(r.stderr).pop() || "Bauplan abgelehnt.");
        if (!fs.existsSync(out)) throw new Error("Bauen fehlgeschlagen.");
        const erg = JSON.parse(r.stdout || "{}");
        if (r.code !== 0) {
          // Gameplay verändert: diese Datei nie anbieten (sollte nie passieren – der Motor setzt nur Deko)
          return { fehler: "Gameplay verändert – Ergebnis verworfen.", verstoesse: erg.verstoesse || [] };
        }
        aktiv();
        const info = veroeffentliche(out);
        await merkeDatei(info);
        const neueWerte = Object.assign({}, ...mitWerten.filter((b) => b && String(b.name || "").startsWith("sw_"))
          .map((b) => Object.fromEntries(BLEIBT.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]))));
        if (Object.keys(neueWerte).length) updateSession({ bausteinWerte: { ...gemerkt, ...neueWerte } });
        notify(info, `Bau ${erg.bau}: ${erg.neu} neu${erg.entfernt ? `, ${erg.entfernt} entfernt` : ""} – Gameplay unverändert`);
        return { neueDatei: info.name, datei: info.name, revision:info.revision, aufgebaut_auf: path.basename(basisPfad), bau: erg.bau,
          neu: erg.neu, entfernt: erg.entfernt, umgefaerbte_originale: erg.umgefaerbt_nach_art, hinweise: erg.hinweise,
          ...(Object.keys(beibehalten).length ? { beibehalten_aus_dieser_sitzung: beibehalten } : {}),
          gameplay: "unverändert", song: erg.song,
          pruefzeiten: Array.isArray(pruefzeiten) && pruefzeiten.length ? pruefzeiten.slice(0,3) :
            [...(plan.texte || []), ...(plan.objekte || [])].filter((o) => Number.isFinite(o.zeit)).map((o) => o.zeit).slice(0,3)
              .concat((plan.bausteine || []).slice(0,1).flatMap((b) => {
                const von = Number(b.von) || 0, bis = Number(b.bis) || lv.info?.seconds || 10;
                // Ein ganzes Level: Anfang, Mitte und hinteres Drittel ansehen; ein Abschnitt: seine Mitte.
                return bis - von > 30 ? [von + 3, (von + bis) / 2, von + (bis - von) * 0.85].map((t) => Math.round(t * 10) / 10)
                  : [Math.round((von + bis) * 5) / 10];
              }))
              .slice(0,3) };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },

    // Dauerhaftes Gedächtnis (lib/gedaechtnis.js): Korrekturen und Vorlieben des Nutzers über Sitzungen hinweg.
    async merken({ text, gilt = "immer", modus = "merken", id } = {}) {
      if (!gedaechtnis) throw new Error("Das Gedächtnis ist in dieser Umgebung nicht verfügbar.");
      const lv = getSession(sessionId)?.level?.path || null;
      if (modus === "liste") return { eintraege: gedaechtnis.liste(lv || undefined).map((e) => ({ id: e.id, text: e.text, gilt: e.level ? "level" : "immer" })) };
      if (modus === "vergessen") return gedaechtnis.vergiss(id);
      if (modus !== "merken") throw new Error("modus muss merken, liste oder vergessen sein.");
      const e = gedaechtnis.merke({ text, gilt, level: lv });
      return { gemerkt: e.text, id: e.id, gilt: e.level ? "level" : "immer", ...(e.schon_vorhanden ? { hinweis: "Stand schon so im Gedächtnis." } : {}) };
    },

    async stil_speichern({ name, beschreibung, technik, version }) {
      if (!werkstatt) throw new Error("Die GD-Werkstatt ist noch nicht eingerichtet.");
      const eintrag = werkstatt.stilSpeichern({ name, beschreibung, technik, version });
      const session = getSession(sessionId);
      const letzteVorschau = session?.letzteVorschau;
      if (letzteVorschau?.bild) {
        try {
          const quellPfad = files.resolveSafe(sessionId, letzteVorschau.bild);
          werkstatt.stilBildSpeichern(name, quellPfad);
        } catch {
          // Fehler ignorieren
        }
      }
      return { gespeichert: true, stil: eintrag };
    },

    async pruefen({ datei }) {
      const lv = level();
      if (!datei || !/\.(gdlvl|gmd)$/i.test(String(datei))) throw new Error("Bitte eine Level-Datei der Sitzung angeben.");
      const ziel = files.resolveSafe(sessionId, String(datei));       // wirft bei ../ oder fremden Pfaden
      if (!fs.existsSync(ziel)) throw new Error(`Die Datei ${datei} gibt es in dieser Sitzung nicht.`);
      return { datei, gameplay: await pruefeGegen(lv, ziel) };
    },

    async wissen(args) {
      if (args.modus || args.datei || args.id) return wissen(args);
      if (!args.frage || !args.frage.trim()) throw new Error("Bitte eine Frage für die Wissenssuche angeben.");
      return wissen(args.frage);
    },

    async technik(args) {
      if(!werkstatt)throw new Error("Die GD-Werkstatt ist noch nicht eingerichtet.");
      const {modus="liste",name,version}=args;
      if(modus==="liste")return werkstatt.liste(args.ab,args.anzahl);
      if(modus==="lesen")return werkstatt.lesen(name,version);
      if(modus==="entwickeln"){
        const r=werkstatt.entwickeln(args);
        return {name:r.name,version:r.version,hash:r.hash,status:r.status,parameter:r.parameter,
          ...(!r.unveraendert?{technik_hinweis:r.version===1
            ?"Neue Technik: Diese Umsetzung wurde noch nicht geprüft. Ich probiere sie zunächst aus."
            :"Die überarbeitete Technik ist zunächst ungeprüft. Ich teste die neue Variante."}:{}),
          naechster_schritt:"Mit technik testen ausführen; Fehler korrigieren und die erzeugten Bilder ansehen."};
      }
      if(!["testen","anwenden"].includes(modus))throw new Error("Unbekannter Werkstattmodus.");
      if(args.pruefzeiten!==undefined && (!Array.isArray(args.pruefzeiten)||args.pruefzeiten.length>3||
        args.pruefzeiten.some(t=>typeof t!=="number"||!Number.isFinite(t)||t<0||t>10000))) {
        throw new Error("pruefzeiten braucht bis drei gültige Sekundenwerte.");
      }
      const record=werkstatt.lesen(name,version),lv=level(),quelle=arbeitsdatei(args.basis);
      const basisHash=crypto.createHash("sha256").update(fs.readFileSync(quelle)).digest("hex");
      const values=args.werte??{};
      const parameterHash=crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex");
      const evidence={basis_sha256:basisHash,parameter_sha256:parameterHash};
      // Frühere Anwendungen DIESER Technik in der Arbeitsdatei: eine neue Version (oder dieselbe mit denselben
      // Werten) ersetzt sie; dieselbe Version mit anderen Werten kommt dazu (derselbe Effekt an zweiter Stelle).
      if(args.ersetzen!==undefined && typeof args.ersetzen!=="boolean")throw new Error("ersetzen muss true oder false sein.");
      const frueher=getSession(sessionId)?.technikBau?.[record.name]||[];
      const ersetzt=args.basis||args.ersetzen===false?[]:frueher.filter(a=>args.ersetzen===true||a.version!==record.version||a.parameter===parameterHash).map(a=>a.bau);
      const dir=tmpDir();
      try{
        aktiv();
        const request=path.join(dir,"programm.json"),out=path.join(dir,"versuch.gdlvl");
        fs.writeFileSync(request,JSON.stringify({code:record.code,parameter:record.parameter,werte:values,ersetzt}),"utf8");
        const song=files.listFiles(sessionId).find(f=>/\.song\.json$/i.test(f.name));
        const r=await geo(["technik",quelle,request,"-o",out,"--original",lv.path,"--json",...(song?["--song",song.path]:[])],60000);
        if(r.code!==0)throw new Error(lines(r.stderr).at(-1)||"Eigenes GD-Programm fehlgeschlagen.");
        const result=JSON.parse(r.stdout);
        aktiv();
        werkstatt.protokoll(name,record.version,{...evidence,art:result.analyse?"analyse":"datenpruefung",erfolg:true,
          bericht:result.bericht,neu:result.neu,bau:result.bau});
        const technique={name:record.name,version:record.version,hash:record.hash};
        technikFehler=0;
        if(result.analyse)return {technik:technique,status:"ausgefuehrt",bericht:result.bericht,angewendet:false};
        if(!fs.existsSync(out))throw new Error("Das Werkzeug hat keine geprüfte Levelausgabe erzeugt.");
        if(modus==="testen"){
          const bilder=[];const hinweise=[...(Array.isArray(result.hinweise)?result.hinweise:[])];
          const zeiten=(args.pruefzeiten||result.pruefzeiten||[0]).slice(0,3);
          for(const t of zeiten){
            const png=path.join(dir,"probe.png");
            const rendered=await geo(["preview",out,"--time",String(t),"-o",png,"--json",...resArgs],90000);
            aktiv();
            if(rendered.code||!fs.existsSync(png)){hinweise.push("Daten geprüft; Vorschau konnte nicht erstellt werden.");break;}
            const f=files.replaceFile(sessionId,png,`versuch-${name}-v${record.version}-${t}s.png`);
            notify(f);bilder.push(f.name);
            werkstatt.protokoll(name,record.version,{...evidence,art:"vorschau",erfolg:true,bild:f.name,zeit:t});
          }
          // Wüsten-Lauf 28.11.: Der Hintergrund blieb Standard-Blau, die KI behauptete trotzdem Pyramiden. Ein Bild nur
          // mit den hinteren Ebenen zeigt, was dort wirklich liegt.
          let hintergrundbild=null;
          if(bilder.length===zeiten.length&&zeiten.length){
            const t=zeiten[Math.floor(zeiten.length/2)],png=path.join(dir,"probe-hinten.png");
            const h=await geo(["preview",out,"--time",String(t),"-o",png,"--nur-hintergrund","--json",...resArgs],90000);
            aktiv();
            if(!h.code&&fs.existsSync(png)){const f=files.replaceFile(sessionId,png,`versuch-${name}-v${record.version}-${t}s-hintergrund.png`);notify(f);hintergrundbild=f.name;}
          }
          return {technik:technique,status:werkstatt.lesen(name,record.version).status,angewendet:false,
            bilder,...(hintergrundbild?{hintergrundbild}:{}),neu:result.neu,umgefaerbte_originale:result.umgefaerbt_nach_art,bericht:result.bericht,hinweise,
            // Wüsten-Lauf 7 (29.11.): Fakten aus dem Plan – das Modell beschrieb Muster, die das Bild nicht zeigte.
            ...(result.fehlt?{fehlt:result.fehlt,elemente:result.elemente}:{}),
            hinweis:"Nur Versuchsbilder erzeugt (hintergrundbild: nur die hinteren Ebenen; Partikel aus sw_partikel zeigt "+
              "die Vorschau nie). Arbeitslevel unverändert. „fehlt“ sind Fakten aus deinem Plan, nicht Bildeindrücke: "+
              "zuerst diese beheben. Ist „fehlt“ leer, sind die Pflichtteile da – dann anwenden."};
        }
        const published=veroeffentliche(out);
        await merkeDatei(published);
        updateSession({technikAusgaben:{...getSession(sessionId)?.technikAusgaben,[published.name]:technique},
          technikBau:{...getSession(sessionId)?.technikBau,[record.name]:[...frueher.filter(a=>!ersetzt.includes(a.bau)),
            {bau:result.bau,version:record.version,parameter:parameterHash}]}});
        werkstatt.protokoll(name,record.version,{...evidence,art:"angewendet",erfolg:true,datei:published.name});
        notify(published,"Eigene Technik; Datenprüfung bestanden, Spielprüfung weiterhin offen");
        return {neueDatei:published.name,datei:published.name,revision:published.revision,technik:technique,angewendet:true,
          gameplay:"unverändert",neu:result.neu,bau:result.bau,bericht:result.bericht,
          umgefaerbte_originale:result.umgefaerbt_nach_art,...(result.fehlt?{fehlt:result.fehlt}:{}),
          ...(ersetzt.length?{ersetzt,entfernt:result.entfernt,hinweis_ersetzt:`Die frühere Anwendung dieser Technik (Bau ${ersetzt.join(", ")}) wurde ersetzt, nicht überbaut.`}:{}),
          pruefzeiten:args.pruefzeiten||result.pruefzeiten||[0]};
      }catch(e){
        werkstatt.protokoll(name,record.version,{...evidence,art:"fehler",erfolg:false,fehler:e.message});
        // Lauf E (30.11.): nach sechs Programmfehlern gab das Modell die Werkstatt auf und färbte nur die Originale um.
        // Beim dritten und sechsten Fehler in Folge bekommt es das getestete Startprogramm in die Hand.
        technikFehler++;
        if(technikFehler%3===0){const g=await geruest();if(g)throw new Error(e.message+"\n\n"+g);}
        throw e;
      }finally{fs.rmSync(dir,{recursive:true,force:true});}
    },

    async untersuchen({ datei, von = 0, bis, ebene, gruppe, limit = 120 } = {}) {
      if(!datei)level();
      const args = ["inspect", arbeitsdatei(datei), "--von", String(von), "--limit", String(limit), "--json"];
      if (bis !== undefined) args.push("--bis", String(bis));
      if (ebene !== undefined) args.push("--ebene", String(ebene));
      if (gruppe !== undefined) args.push("--gruppe", String(gruppe));
      const r = await geo(args, 60000);
      if (r.code) throw new Error(lines(r.stderr).pop() || "Level-Ausschnitt konnte nicht gelesen werden.");
      return JSON.parse(r.stdout);
    },

    async ansehen({ datei, zeit = 0, anzahl = 4 }) {
      const p = files.resolveSafe(sessionId, String(datei || ""));
      if (!fs.existsSync(p)) throw new Error("Diese Datei gibt es in der Sitzung nicht.");
      if (/\.(png|jpe?g|webp)$/i.test(datei)) return { bild: datei, datei, hinweis: "Referenzbild der Sitzung" };
      const dir = tmpDir();
      try {
        const r = await geo(["frames", p, "--time", String(zeit), "--count", String(anzahl), "-o", dir, "--json"], 90000);
        if (r.code) throw new Error(lines(r.stderr).pop() || "Video konnte nicht gelesen werden.");
        const ergebnis = JSON.parse(r.stdout);
        const bilder = ergebnis.frames.map((f) => files.addFile(sessionId, f.path, "render"));
        for (const b of bilder) notify(b);
        return { bilder: bilder.map((b) => b.name), datei, zeiten: ergebnis.frames.map((f) => f.time) };
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },

    async referenz({datei}={}) {
      if(!referenceRepo)throw new Error("GD-Wissenssammlung mit lokalen Referenzleveln ist nicht eingestellt.");
      const sitzungsDateien = files.listFiles(sessionId).filter(f =>
        f.kind === "level" && f.folder === "eingabe" && /\.(gdlvl|gmd)$/i.test(f.name)
      ).map(f => ({ datei: f.name, bytes: f.size, hinweis: "vom Nutzer angehängt" }));
      const bibliothek = referenzListe(referenceRepo);
      if(!datei)return {referenzen:[...bibliothek,...sitzungsDateien],hinweis:"Mit datei eine Arbeitskopie der Referenz laden; das Ausgangslevel bleibt erhalten."};
      const inBibliothek = bibliothek.some(f => f.datei === datei);
      const inSitzung = sitzungsDateien.some(f => f.datei === datei);
      if(!inBibliothek && !inSitzung)throw new Error("Referenzlevel nicht gefunden. Zuerst referenz ohne datei aufrufen.");
      let source;
      if(inBibliothek){
        source = referenzPfad(referenceRepo,datei);
      }else{
        source = files.resolveSafe(sessionId,datei);
        if(!fs.existsSync(source))throw new Error(`Die Datei ${datei} gibt es in dieser Sitzung nicht.`);
      }
      aktiv();
      const info=files.addFile(sessionId,source,"level");
      files.setFolder(sessionId,info.name,"eingabe");
      info.path=files.resolveSafe(sessionId,info.name);info.folder="eingabe";
      notify(info,"Referenzlevel zum Untersuchen");
      return {neueDatei:info.name,datei:info.name,referenz:true,
        hinweis:"Mit untersuchen/auswerten/rendern und datei ansehen. Die Referenz ersetzt nicht das Ausgangslevel."};
    },

    // Plan Design-Fix C (28.11.): Referenz in EINEM Aufruf studieren – Renders an 3–4 Stellen plus kompakte
    // Strukturzusammenfassung je Stelle (Objekte, Farben mit HSV-Stufen, Ebenen, Überlagerungen, Hintergrund, Trigger).
    // Läufe 26.11.: die KI lud Acu 2, sah es nie an und erfand eine Analyse. Ohne datei: das angehängte Referenzlevel.
    async referenz_studieren({ datei, zeiten } = {}) {
      const s = getSession(sessionId);
      const layout = s?.level?.path ? path.resolve(s.level.path) : null;
      let name = datei ? String(datei) : null;
      if (!name) {
        const kandidaten = files.listFiles(sessionId).filter((f) => f.kind === "level" && /\.(gdlvl|gmd)$/i.test(f.name) &&
          f.folder === "eingabe" && path.resolve(files.resolveSafe(sessionId, f.name)) !== layout);
        name = kandidaten.at(-1)?.name || s?.referenz?.datei || null;
      }
      if (!name) throw new Error("Kein Referenzlevel in der Sitzung. Bitte den Nutzer, eines hineinzuziehen, oder wähle eines aus der Bibliothek (referenz ohne datei).");
      if (!fs.existsSync(files.resolveSafe(sessionId, name))) name = (await werkzeuge.referenz({ datei: name })).datei;
      const p = levelDerSitzung(name);
      if (layout && path.resolve(p) === layout) throw new Error("Das ist das Layout des Nutzers, nicht die Referenz.");
      const a = await geo(["analyze", p, "--json"], 60000);
      if (a.code !== 0) throw new Error("Referenzlevel konnte nicht gelesen werden.");
      const info = JSON.parse(a.stdout);
      const laenge = Number(info.seconds) || 0;
      // Drei Stellen, je ein ganzes Bild und eines nur mit dem Hintergrund (Ebenen B3–B5): höchstens sechs Bilder gehen
      // an das Modell. Lukas 28.11.: Die KI prüfte nur den Vordergrund, der Hintergrund von Acu 2 wurde nicht erkannt.
      let ts = Array.isArray(zeiten) && zeiten.length ? zeiten.slice(0, 3).map(Number).filter((t) => Number.isFinite(t) && t >= 0 && t <= laenge)
        : [0.05, 0.18, 0.4].map((f) => Math.round(laenge * f * 10) / 10);
      if (!ts.length) throw new Error(`zeiten müssen zwischen 0 und ${laenge.toFixed(1)} s liegen.`);
      const struktur = async (t, hinten) => {
        const st = await geo(["studieren", p, "--von", String(Math.max(0, t - 2)), "--bis", String(Math.min(laenge, t + 2)),
          ...(hinten ? ["--hinten"] : []), "--json"], 60000);
        try { if (st.code === 0) return JSON.parse(st.stdout).kurz; } catch { /* unten */ }
        return "Struktur nicht lesbar.";
      };
      const tag = String(name).replace(/\.(gdlvl|gmd)$/i, "").replace(/[^\w-]+/g, "_").slice(0, 40);
      const bilder = [], stellen = [], vorne = [];
      for (const t of ts) {
        aktiv();
        const r = await werkzeuge.rendern({ zeit: t, datei: name });
        bilder.push(r.bild); vorne.push(r.bild);
        let hgBild = null;
        const dir = tmpDir();
        try {
          const out = path.join(dir, "hintergrund.png");
          const h = await geo(["preview", p, "--time", String(t), "-o", out, "--nur-hintergrund", "--json", ...resArgs], 90000);
          if (h.code === 0 && fs.existsSync(out)) {
            const info2 = files.replaceFile(sessionId, out, `vorschau-${tag}-hintergrund-${t}s.png`);
            notify(info2, "Hintergrund der Referenz");
            hgBild = info2.name; bilder.push(hgBild);
          }
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        stellen.push({ zeit: t, bild: r.bild, hintergrund_bild: hgBild, struktur: await struktur(t, false),
          hintergrund: await struktur(t, true) });
      }
      updateSession({ referenz: { datei: name, bilder: vorne, hintergrundBilder: bilder.filter((b) => !vorne.includes(b)), zeiten: ts } });
      const abschnitte = (info.abschnitte || []).slice(0, 10).map((x) => `${x.von}–${x.bis} s ${x.modus} ${x.speed}`).join("; ");
      return { datei: name, laenge, bilder, stellen, abschnitte,
        hinweis: "Je Stelle ein ganzes Bild und ein Bild NUR mit dem Hintergrund (Ebenen B3–B5). Sieh dir beide genau an " +
          "und lies beide Strukturdaten. Schreib dem Nutzer jetzt deine Analyse in 5–7 kurzen Sätzen: Vordergrund (Formen " +
          "der Blöcke, Farben und Farbstufen, Slopes/Diagonalen, Überlagerungen, Stacheln) UND Hintergrund (welche Formen, " +
          "in welchen Tönen und Deckkräften, wie geschichtet, was sich bewegt) und Effekte – nur, was Bilder und Daten " +
          "wirklich zeigen. Beim Bauen baust du beides nach: den Hintergrund mit eigenen Objekten (bauen/technik), " +
          "nicht nur die Blöcke. Erfinde keine IDs." };
    },
  };
  return werkzeuge;
}
