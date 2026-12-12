// app/renderer/tutorial-position.js – reine Positionsberechnung für Tutorial-Karte
// Kein DOM, keine Seiteneffekte, reines ESM.

/**
 * Berechnet die Position der Tutorial-Karte relativ zum Ziel-Element.
 * @param {Object} param
 * @param {Object} param.ziel - {left, top, right, bottom, width, height} – Ziel-Rechteck (getBoundingClientRect-ähnlich)
 * @param {Object} param.karte - {width, height} – Karten-Größe (offsetWidth/offsetHeight)
 * @param {Object} param.fenster - {width, height} – Fenster-Größe (window.innerWidth/innerHeight)
 * @param {number} [param.rand=16] – Minimaler Rand zum Fenster (px)
 * @param {number} [param.abstand=16] – Abstand zwischen Ziel und Karte (px)
 * @returns {{left: number, top: number, maxHeight: number}} Position und maxHeight in Pixeln
 */
export function kartenPosition({ ziel, karte, fenster, rand = 16, abstand = 16 }) {
  const maxHeight = fenster.height - 2 * rand;
  const karteHoeheEffektiv = Math.min(karte.height, maxHeight);
  const karteBreite = karte.width;

  // Wenn Karte breiter als Fenster (minus Rand), links ansetzen
  if (karteBreite > fenster.width - 2 * rand) {
    return {
      left: rand,
      top: rand,
      maxHeight
    };
  }

  // Hilfsfunktion: prüft ob Rechteck komplett im Fenster liegt
  const imFenster = (left, top, breite, hoehe) =>
    left >= rand &&
    top >= rand &&
    left + breite <= fenster.width - rand &&
    top + hoehe <= fenster.height - rand;

  // 1. UNTER dem Ziel (mittig waagerecht)
  let left = ziel.left + ziel.width / 2 - karteBreite / 2;
  let top = ziel.bottom + abstand;

  // Horizontal clampen
  if (left < rand) left = rand;
  if (left + karteBreite > fenster.width - rand) left = fenster.width - karteBreite - rand;

  if (imFenster(left, top, karteBreite, karteHoeheEffektiv)) {
    return { left, top, maxHeight };
  }

  // 2. ÜBER dem Ziel (mittig waagerecht)
  left = ziel.left + ziel.width / 2 - karteBreite / 2;
  top = ziel.top - karteHoeheEffektiv - abstand;

  if (left < rand) left = rand;
  if (left + karteBreite > fenster.width - rand) left = fenster.width - karteBreite - rand;

  if (imFenster(left, top, karteBreite, karteHoeheEffektiv)) {
    return { left, top, maxHeight };
  }

  // 3. RECHTS neben dem Ziel (mittig senkrecht)
  left = ziel.right + abstand;
  top = ziel.top + ziel.height / 2 - karteHoeheEffektiv / 2;

  if (top < rand) top = rand;
  if (top + karteHoeheEffektiv > fenster.height - rand) top = fenster.height - karteHoeheEffektiv - rand;

  if (imFenster(left, top, karteBreite, karteHoeheEffektiv)) {
    return { left, top, maxHeight };
  }

  // 4. LINKS neben dem Ziel (mittig senkrecht)
  left = ziel.left - karteBreite - abstand;
  top = ziel.top + ziel.height / 2 - karteHoeheEffektiv / 2;

  if (top < rand) top = rand;
  if (top + karteHoeheEffektiv > fenster.height - rand) top = fenster.height - karteHoeheEffektiv - rand;

  if (imFenster(left, top, karteBreite, karteHoeheEffektiv)) {
    return { left, top, maxHeight };
  }

  // 5. NOTFALL: so verschieben, dass Karte ganz im Fenster liegt (darf Ziel verdecken)
  // Versuche zentriert im Fenster
  left = Math.max(rand, Math.min(fenster.width - karteBreite - rand, fenster.width / 2 - karteBreite / 2));
  top = Math.max(rand, Math.min(fenster.height - karteHoeheEffektiv - rand, fenster.height / 2 - karteHoeheEffektiv / 2));

  // Finale Absicherung (sollte durch Math.max/min schon stimmen, aber sicher ist sicher)
  if (left < rand) left = rand;
  if (top < rand) top = rand;
  if (left + karteBreite > fenster.width - rand) left = fenster.width - karteBreite - rand;
  if (top + karteHoeheEffektiv > fenster.height - rand) top = fenster.height - karteHoeheEffektiv - rand;

  return { left, top, maxHeight };
}