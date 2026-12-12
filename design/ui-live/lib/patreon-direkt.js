// app/lib/patreon-direkt.js – Weg "patreon": die App spricht ohne eigenen Server direkt mit Patreon.
//
//   1. Rücksprung-Empfänger auf 127.0.0.1 (fester Port, im Patreon-Portal eingetragen) nimmt den Code entgegen
//   2. Code → Tokens tauscht der Kern (das Client-Secret bleibt im Bytecode)
//   3. /identity mit memberships lesen → Zugangsregel (entscheideDirekt)
import http from "node:http";

export const PORTS = [53682, 53683];
export const RUECKSPRUNG_PFAD = "/patreon";
const UA = "GDAIStudio/1.0";

export function anmeldeUrl({ basis, clientId, redirectUri, state }) {
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: "identity identity[email]", state });
  return `${basis}/oauth2/authorize?${q}`;
}

const seite = (titel, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titel} – GD AI Studio</title><style>
:root{color-scheme:light dark;--bg:#0f1115;--fg:#e8eaf0;--mut:#9aa1b2;--ak:#0a84ff}
@media (prefers-color-scheme:light){:root{--bg:#f6f7fb;--fg:#151821;--mut:#5b6275}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,"Segoe UI",sans-serif;padding:16px;box-sizing:border-box}
main{max-width:420px;text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:var(--mut);margin:0}.m{color:var(--ak);font-weight:600;margin-bottom:16px}
</style></head><body><main><div class="m">GD AI Studio</div><h1>${titel}</h1><p>${text}</p></main></body></html>`;

/**
 * Startet den Empfänger. → { redirectUri, ergebnis: Promise<{code}|{abgebrochen:true}>, schliessen() }
 * Nimmt den ersten freien Port aus `ports`. Ein falscher state wird abgelehnt (fremde Anfrage), der Empfänger wartet weiter.
 */
export async function starteEmpfaenger({ state, ports = PORTS }) {
  let fertig;
  const ergebnis = new Promise((ok) => { fertig = ok; });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname !== RUECKSPRUNG_PFAD) { res.writeHead(404); res.end(); return; }
    if (url.searchParams.get("state") !== state) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(seite("Sign-in expired", "Please start signing in again in GD AI Studio."));
      return;
    }
    const code = url.searchParams.get("code");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    if (url.searchParams.get("error") || !code) {
      res.end(seite("Sign-in cancelled", "You can close this window and try again in GD AI Studio."));
      fertig({ abgebrochen: true });
    } else {
      res.end(seite("Signed in", "Done! You can close this window and go back to GD AI Studio."));
      fertig({ code });
    }
  });
  let port = null;
  for (const p of ports) {
    try {
      await new Promise((ok, fehler) => {
        server.once("error", fehler);
        server.listen(p, "127.0.0.1", () => { server.off("error", fehler); ok(); });
      });
      port = p;
      break;
    } catch (e) {
      if (e.code !== "EADDRINUSE") throw e;
    }
  }
  if (port === null) {
    const e = new Error("Kein freier Port für die Patreon-Anmeldung");
    e.code = "KEIN_PORT";
    throw e;
  }
  return {
    redirectUri: `http://127.0.0.1:${server.address().port}${RUECKSPRUNG_PFAD}`, // Port 0 (Tests) → tatsächlicher Port
    ergebnis,
    schliessen: () => { server.closeAllConnections?.(); server.close(); },
  };
}

/**
 * /identity mit Mitgliedschaft, Stufen und – wenn Patreon sie dieser Anmeldung zeigt – der Zahlungshistorie
 * (pledge_history: welche Stufe wann bezahlt wurde). Lehnt Patreon die Historie ab (400/403), wird ohne sie gefragt.
 * → { nummer, name, email, mitgliedschaft, historieGelesen, roh }
 */
export async function holeIdentitaet(fetchFn, basis, accessToken) {
  const frage = async (mitHistorie) => {
    const q = new URLSearchParams({
      include: mitHistorie
        ? "memberships,memberships.currently_entitled_tiers,memberships.pledge_history"
        : "memberships,memberships.currently_entitled_tiers",
      "fields[user]": "full_name,email",
      "fields[member]": mitHistorie
        ? "patron_status,is_gifted,last_charge_status,campaign_lifetime_support_cents,pledge_relationship_start"
        : "patron_status,is_gifted,last_charge_status",
    });
    if (mitHistorie) q.set("fields[pledge-event]", "type,tier_id,payment_status,date");
    return fetchFn(`${basis}/api/oauth2/v2/identity?${q}`, {
      headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": UA },
      signal: AbortSignal.timeout(20000),
    });
  };
  let mitHistorie = true;
  let r = await frage(true);
  if (r.status === 400 || r.status === 403) {
    mitHistorie = false;
    r = await frage(false);
  }
  if (!r.ok) {
    const e = new Error(`Patreon-Identität: HTTP ${r.status}`);
    e.code = r.status === 401 ? "PATREON_UNGUELTIG" : "PATREON_FEHLER";
    throw e;
  }
  const roh = await r.json();
  return { ...leseIdentitaet(roh), historieGelesen: mitHistorie, roh };
}

export function leseIdentitaet(doc) {
  const user = doc?.data;
  if (!user?.id) {
    const e = new Error("Patreon-Identität ohne Nutzer");
    e.code = "PATREON_FEHLER";
    throw e;
  }
  const ids = (user.relationships?.memberships?.data ?? []).map((d) => String(d.id));
  const mitglieder = (doc.included ?? []).filter((x) => x.type === "member" && (ids.length === 0 || ids.includes(String(x.id))));
  let mitgliedschaft = null;
  if (mitglieder.length) {
    const stufen = new Set();
    const bezahlteStufen = new Set();   // aus der Zahlungshistorie: Stufen mit mindestens einer bezahlten Zahlung
    let geschenk = false;
    let status = null;
    const ereignisse = new Map((doc.included ?? []).filter((x) => x.type === "pledge-event").map((x) => [String(x.id), x]));
    for (const m of mitglieder) {
      for (const t of m.relationships?.currently_entitled_tiers?.data ?? []) stufen.add(String(t.id));
      if (m.attributes?.is_gifted === true) geschenk = true;
      status = m.attributes?.patron_status ?? status;
      for (const ref of m.relationships?.pledge_history?.data ?? []) {
        const ev = ereignisse.get(String(ref.id));
        const tier = ev?.attributes?.tier_id ?? ev?.relationships?.tier?.data?.id;
        if (tier && String(ev?.attributes?.payment_status ?? "").toLowerCase() === "paid") bezahlteStufen.add(String(tier));
      }
    }
    mitgliedschaft = { stufen: [...stufen], bezahlteStufen: [...bezahlteStufen], geschenk, status };
  }
  return { nummer: String(user.id), name: user.attributes?.full_name ?? null, email: user.attributes?.email ?? null, mitgliedschaft };
}

/**
 * Zugangsregel ohne Server:
 *   in der Lifetime-Stufe, oder laut Zahlungshistorie dort bezahlt  → Zugang "lifetime" (die App merkt es sich)
 *   in einer Studio-Stufe (monatlich/jährlich/Geschenk)              → Zugang ("abo" bzw. "geschenk")
 *   Geschenk aktiv, aber Stufe fehlt in der Antwort (Patreon-Lücke)   → Zugang ("geschenk")
 *   sonst                                                             → kein Zugang
 */
export function entscheideDirekt(mitgliedschaft, stufen, lifetimeStufen = []) {
  const m = mitgliedschaft;
  if (!m) return { zugang: false, grund: "keine_stufe" };
  const inLifetime = m.stufen.some((id) => lifetimeStufen.includes(id))
    || (m.bezahlteStufen ?? []).some((id) => lifetimeStufen.includes(id));
  if (inLifetime) return { zugang: true, art: "lifetime" };
  const inStufe = m.stufen.some((id) => stufen.includes(id));
  if (inStufe) return { zugang: true, art: m.geschenk ? "geschenk" : "abo" };
  if (m.geschenk && m.status === "active_patron" && m.stufen.length === 0) return { zugang: true, art: "geschenk" };
  return { zugang: false, grund: "keine_stufe" };
}

/** Für den Prüfmodus: was Patreon geliefert hat – ohne Name, E-Mail und Tokens. */
export function diagnose(ich) {
  const doc = ich.roh ?? {};
  return {
    nummer: ich.nummer,
    historieGelesen: ich.historieGelesen,
    mitgliedschaft: ich.mitgliedschaft,
    mitglieder: (doc.included ?? []).filter((x) => x.type === "member").map((m) => ({
      attribute: { ...m.attributes, email: undefined, full_name: undefined, note: undefined },
      stufen: (m.relationships?.currently_entitled_tiers?.data ?? []).map((t) => t.id),
      historie: (m.relationships?.pledge_history?.data ?? []).length,
    })),
    zahlungen: (doc.included ?? []).filter((x) => x.type === "pledge-event").map((x) => ({ ...x.attributes, tier: x.relationships?.tier?.data?.id ?? null })),
    stufenInDerAntwort: (doc.included ?? []).filter((x) => x.type === "tier").map((x) => x.id),
  };
}
