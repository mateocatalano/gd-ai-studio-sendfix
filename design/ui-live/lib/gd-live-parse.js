// app/lib/gd-live-parse.js – Parser für GD-Level-Strings (reines Node-Modul, testbar).
// Format: {kopf};{objekt};{objekt};...  Keys/Values durch , getrennt.

export function parsePairs(s, sep) {
  const parts = s.split(sep);
  const out = {};
  for (let i = 0; i < parts.length - 1; i += 2) {
    out[parts[i]] = parts[i + 1];
  }
  return out;
}

export function parseLevel(levelString) {
  const chunks = levelString.split(";").filter((c) => c.length > 0);
  if (chunks.length === 0) return { header: {}, objects: [] };
  const header = parsePairs(chunks[0], ",");
  const objects = chunks.slice(1).map((c) => parsePairs(c, ","));
  return { header, objects };
}

export function serializeLevel(header, objects) {
  const headerStr = Object.entries(header).flatMap(([k, v]) => [k, v]).join(",");
  const objectStrs = objects.map((obj) => Object.entries(obj).flatMap(([k, v]) => [k, v]).join(","));
  return [headerStr, ...objectStrs].join(";");
}