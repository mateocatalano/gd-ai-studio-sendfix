// app/lib/wissen-pak.js – Pack/Entpacken für Wissens-Paket (ESM, reines Node-Modul).
// Format: 8 Byte Magie "GDAIPAK1", 12 Byte IV, 16 Byte GCM-Tag, dann AES-256-GCM-Chiffrat
// von zlib.deflateRawSync(JSON.stringify({version:1, manifest, dateien:{pfad: base64}})).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { indexCorpus } from "./wissen-dateien.js";
import { regelZuEintrag, vorliebeZuEintrag, mdZuAbschnitten } from "./wissen.js";

const MAGIC = Buffer.from("GDAIPAK1");
const VERSION = 1;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH + TAG_LENGTH;

function readManifestFile(quelleOrdner) {
  const manifestPfad = path.join(quelleOrdner, ".stand.json");
  if (fs.existsSync(manifestPfad)) {
    return JSON.parse(fs.readFileSync(manifestPfad, "utf8"));
  }
  return null;
}

function collectFiles(quelleOrdner) {
  const dateien = new Map();
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(file);
      } else if (entry.isFile() && !entry.name.startsWith(".") && /\.(md|json|py|csv|txt)$/i.test(file)) {
        const relativ = path.relative(quelleOrdner, file).replace(/\\/g, "/");
        const inhalt = fs.readFileSync(file);
        dateien.set(relativ, inhalt.toString("base64"));
      }
    }
  }
  walk(quelleOrdner);
  return dateien;
}

// einweisung: { "geo-agent.md": text, … } – die Einweisung der KI, verschlüsselt mit im Paket (nicht als Wissen
// durchsuchbar, nicht im Manifest). So liegt sie nicht lesbar im Programmpaket (Lukas 25.11.).
export function packen(quelleOrdner, zielPak, schluessel, { einweisung = null } = {}) {
  const manifest = readManifestFile(quelleOrdner);
  const dateien = collectFiles(quelleOrdner);

  const payload = JSON.stringify({
    version: VERSION,
    manifest,
    dateien: Object.fromEntries(dateien),
    ...(einweisung ? { einweisung } : {}),
  });

  const compressed = zlib.deflateRawSync(payload);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", schluessel, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();

  const paket = Buffer.concat([MAGIC, iv, tag, ciphertext]);
  fs.writeFileSync(zielPak, paket);

  return { dateiAnzahl: dateien.size, groesse: paket.length };
}

function parsePaket(paketBuffer) {
  if (paketBuffer.length < HEADER_LENGTH) {
    throw new Error("Paketdatei zu klein oder beschädigt");
  }
  const magic = paketBuffer.subarray(0, MAGIC.length);
  if (!magic.equals(MAGIC)) {
    throw new Error("Keine gültige Wissens-Paketdatei (falsche Magie)");
  }
  const iv = paketBuffer.subarray(MAGIC.length, MAGIC.length + IV_LENGTH);
  const tag = paketBuffer.subarray(MAGIC.length + IV_LENGTH, MAGIC.length + IV_LENGTH + TAG_LENGTH);
  const ciphertext = paketBuffer.subarray(HEADER_LENGTH);
  return { iv, tag, ciphertext };
}

export function entpacken(pakPfad, schluessel) {
  let paketBuffer;
  try {
    paketBuffer = fs.readFileSync(pakPfad);
  } catch (e) {
    throw new Error(`Paketdatei nicht lesbar: ${e.message}`);
  }

  const { iv, tag, ciphertext } = parsePaket(paketBuffer);

  let decipher;
  try {
    decipher = crypto.createDecipheriv("aes-256-gcm", schluessel, iv);
    decipher.setAuthTag(tag);
  } catch (e) {
    throw new Error("Entschlüsselung vorbereitung fehlgeschlagen");
  }

  let compressed;
  try {
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (e) {
    throw new Error("Falscher Schlüssel oder beschädigte Paketdatei");
  }

  let payload;
  try {
    payload = zlib.inflateRawSync(compressed);
  } catch (e) {
    throw new Error("Dekompression fehlgeschlagen – Paketdatei beschädigt");
  }

  let daten;
  try {
    daten = JSON.parse(payload.toString("utf8"));
  } catch (e) {
    throw new Error("Paketinhalt kein gültiges JSON");
  }

  if (daten.version !== VERSION) {
    throw new Error(`Nicht unterstützte Paketversion: ${daten.version}`);
  }

  const dateien = new Map();
  for (const [pfad, base64] of Object.entries(daten.dateien || {})) {
    dateien.set(pfad, Buffer.from(base64, "base64"));
  }

  return { manifest: daten.manifest, dateien, einweisung: daten.einweisung || null };
}

export function indexAusPaket(pakDaten) {
  const { manifest, dateien } = pakDaten;

  const inhalte = manifest?.inhalte || manifest?.dateien || [];
  for (const item of inhalte) {
    const puffer = dateien.get(item.ziel);
    if (!puffer) {
      throw new Error(`Datei im Manifest fehlt im Paket: ${item.ziel}`);
    }
  }

  return indexCorpus("", {
    regelZuEintrag,
    vorliebeZuEintrag,
    mdZuAbschnitten,
    source: dateien,
  });
}