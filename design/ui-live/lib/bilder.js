// Bilder werden ausschließlich aus den Dateien der aktuellen Sitzung geladen.
import fs from "node:fs";
import path from "node:path";

export const MAX_BILDER = 6;
export const MAX_BILD_BYTES = 8 * 1024 * 1024;
const MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function bildTyp(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  throw new Error("Bitte ein lesbares PNG-, JPEG- oder WebP-Bild verwenden.");
}

export function ladeBilder(files, sessionId, namen = []) {
  if (!Array.isArray(namen) || namen.length > MAX_BILDER) throw new Error(`Höchstens ${MAX_BILDER} Bilder gleichzeitig anhängen.`);
  const root = fs.realpathSync(files.dir(sessionId));
  let gesamt = 0;
  return [...new Set(namen)].map((name) => {
    const file = files.resolveSafe(sessionId, name);
    const real = fs.realpathSync(file);
    if (!real.startsWith(root + path.sep)) throw new Error("Das Bild gehört nicht zu dieser Sitzung.");
    const st = fs.statSync(real);
    if (!st.isFile() || st.size > MAX_BILD_BYTES || (gesamt += st.size) > 24 * 1024 * 1024) {
      throw new Error("Bilder sind zu groß: höchstens 8 MB je Bild und 24 MB zusammen.");
    }
    const bytes = fs.readFileSync(real);
    return { name, mime: bildTyp(bytes), data: bytes.toString("base64") };
  });
}

function pruefe(bilder) {
  if (!Array.isArray(bilder) || bilder.length > MAX_BILDER) throw new Error("Zu viele Bilder.");
  for (const b of bilder) {
    if (!MIMES.has(b.mime) || typeof b.data !== "string" || Buffer.byteLength(b.data, "base64") > MAX_BILD_BYTES) {
      throw new Error("Ungültiges oder zu großes Bild.");
    }
    if (bildTyp(Buffer.from(b.data, "base64")) !== b.mime) throw new Error("Bildformat stimmt nicht mit dem Inhalt überein.");
  }
}

export function openCodeBilder(bilder = []) {
  pruefe(bilder);
  return bilder.map((b) => ({ type: "file", mime: b.mime, filename: b.name,
    url: `data:${b.mime};base64,${b.data}` }));
}

export function claudeBildNachricht(text, bilder = []) {
  pruefe(bilder);
  return { type: "user", message: { role: "user", content: [
    { type: "text", text },
    ...bilder.map((b) => ({ type: "image", source: { type: "base64", media_type: b.mime, data: b.data } })),
  ] }, parent_tool_use_id: null };
}

export function bildFaehigkeit(m) {
  const known = m?.capabilities?.input?.image ?? m?.capabilities?.attachment ?? m?.attachment;
  if (typeof known === "boolean") return known;
  if (Array.isArray(m?.modalities?.input)) return m.modalities.input.includes("image");
  return null;
}
