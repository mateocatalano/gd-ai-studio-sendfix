// app/renderer/lizenz-ansicht.js – was der Anmeldebildschirm und der Konto-Bereich zeigen (englisch wie die UI).
// Reine Funktionen: Lizenz-Zustand aus dem Hauptprozess → Texte und Knöpfe. Getestet in test/lizenz-ansicht.test.js.

// Patreon-Seite von GD AI Studio (Link "Get GD AI Studio on Patreon" im Anmeldefenster). Leer = Link ausblenden.
export const PATREON_SEITE = "https://www.patreon.com/c/GDAISTUDIO/membership";

const ANMELDEN = { id: "anmelden", label: "Sign in with Patreon", art: "primary" };
const PRUEFEN = { id: "pruefen", label: "Check again", art: "primary" };
const ANDERES_KONTO = { id: "anderes_konto", label: "Use another account", art: "ghost" };

const HINWEIS = {
  abgebrochen: "Sign-in was cancelled. Please try again.",
  anmeldung_abgelaufen: "Sign-in took too long. Please try again.",
  neu_anmelden: "Please sign in again.",
  abgemeldet: "You are signed out.",
};

export function lizenzAnsicht(z = {}) {
  if (!z.pflicht || z.angemeldet) return { sichtbar: false };
  if (z.pruefe) return { sichtbar: true, titel: "Checking your license…", text: "", laeuft: true, knoepfe: [] };
  if (z.laeuft) {
    return {
      sichtbar: true,
      titel: "Finish signing in in your browser",
      text: "Patreon opened in your browser. Sign in there and allow access – the studio continues by itself.",
      laeuft: true,
      knoepfe: [{ id: "abbrechen", label: "Cancel", art: "ghost" }],
    };
  }
  const patreon = PATREON_SEITE ? [{ id: "patreon", label: "Get GD AI Studio on Patreon", art: "link" }] : [];
  switch (z.grund) {
    case "kein_zugang":
      return {
        sichtbar: true,
        titel: "No access for this Patreon account yet",
        text: z.weg === "server"
          ? "Make sure your Patreon membership (monthly or Lifetime Beta) is active, then click “Check again”. "
            + "Lifetime Beta: signing in once while your membership is active is enough – you keep access after cancelling."
          : "Members: make sure your monthly or yearly membership is active. Bought a year in the shop? "
            + "You'll get a gift link from us on Patreon – redeem it, then click “Check again”.",
        nummer: z.nummer ?? null,
        knoepfe: [PRUEFEN, ANDERES_KONTO, ...patreon],
      };
    case "gesperrt":
      return {
        sichtbar: true,
        titel: "Access blocked",
        text: "This account has been blocked. If you think this is a mistake, message us on Patreon and include your number.",
        nummer: z.nummer ?? null,
        knoepfe: [ANDERES_KONTO],
      };
    case "geraete_limit":
      return {
        sichtbar: true,
        titel: `Already used on ${z.max ?? 2} devices`,
        text: "Sign out one of your other devices to use GD AI Studio on this one.",
        geraete: (z.geraete ?? []).map((g) => ({ id: g.id, name: g.name || "Unnamed device", zuletzt: g.zuletzt ?? null })),
        knoepfe: [ANDERES_KONTO],
      };
    case "offline":
      return {
        sichtbar: true,
        titel: "Can't reach the license server",
        text: "Check your internet connection and try again. Once you are signed in, the studio also works offline for up to 7 days.",
        knoepfe: [{ ...PRUEFEN, label: "Try again" }],
      };
    case "uhr":
      return {
        sichtbar: true,
        titel: "Your computer's clock looks wrong",
        text: "Please correct the date and time in Windows, then try again.",
        knoepfe: [{ ...PRUEFEN, label: "Try again" }],
      };
    case "lizenz_ungueltig":
    case "server_fehler":
      return {
        sichtbar: true,
        titel: "Something went wrong",
        text: "Please try again. If this keeps happening, install the latest version of GD AI Studio.",
        knoepfe: [{ ...PRUEFEN, label: "Try again" }, { ...ANMELDEN, art: "ghost" }],
      };
    default:
      return {
        sichtbar: true,
        titel: "Sign in to GD AI Studio",
        text: "Use the Patreon account you bought the Lifetime Beta or your membership with.",
        hinweis: HINWEIS[z.grund] ?? null,
        knoepfe: [ANMELDEN, ...patreon],
      };
  }
}

const ART = { lifetime: "Lifetime", abo: "Membership", geschenk: "Gift membership", inhaber: "Owner" };

export function kontoAnsicht(z = {}, datum = (s) => new Date(s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })) {
  if (!z.pflicht) return { sichtbar: false };
  if (!z.angemeldet) return { sichtbar: true, text: "Not signed in.", angemeldet: false };
  const wer = z.name ? `Signed in as ${z.name}` : "Signed in";
  const teile = [wer, `Patreon #${z.nummer}`, ART[z.art] ?? z.art];
  // Lukas 30.11.: „Lifetime … valid until 7 Dec“ las sich wie ein Ablaufdatum. `bis` ist nur die Frist der lokalen
  // Bestätigung, die sich im Hintergrund erneuert – bei Lifetime läuft nichts ab, also kein Datum.
  if (z.art === "lifetime") teile.push("never expires");
  else if (z.bis) teile.push(`license renews automatically (valid until ${datum(z.bis)})`);
  return {
    sichtbar: true,
    angemeldet: true,
    text: teile.join(" · "),
    geraeteVerwaltung: z.weg === "server",   // nur der Server-Weg kennt ein Geräte-Limit
    meldung: z.meldung === "offline" ? "Can't reach the license server right now." : null,
  };
}
