// asar_peek.mjs — leer e inspeccionar un app.asar (o su respaldo .bak) sin Electron.
//
// Uso:
//   node asar_peek.mjs <asar> --list
//   node asar_peek.mjs <asar> <outDir> [entrada ...] [--flat]
//
// Ejemplo:
//   node asar_peek.mjs "GD AI Studio/resources/app.asar.bak" ./_orig lib/lizenz.js main.js
//
// Formato del contenedor (verificado contra app.asar.bak de GD AI Studio):
//   [0..3]   04 00 00 00             marca
//   [4..7]   h1 = readUInt32LE(4)    tamaño del pickle exterior
//   [8..11]  h1 - 8                  tamaño del payload interior
//   [12..15] h1 - 12                 tamaño del JSON de cabecera
//   [16..]   {"files":{...}}         JSON de cabecera, longitud h1 - 8
//   [h1+8..] datos                   offset de cada entrada relativo a este punto
//
// Cada entrada del JSON es un nodo: o bien un directorio (`files`), o un archivo
// (`offset` + `size`), o un enlace simbólico (`link`).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [, , ASAR, ...rest] = process.argv;
if (!ASAR) {
  console.error("uso: node asar_peek.mjs <asar> --list | <asar> <outDir> [entrada ...] [--flat]");
  process.exit(2);
}

const LIST = rest.includes("--list");
const FLAT = rest.includes("--flat");
const args = rest.filter((a) => a !== "--list" && a !== "--flat");
const OUT = LIST ? null : args[0];
const WANT = LIST ? [] : args.slice(1);

// ----- cabecera -----

const buf = fs.readFileSync(ASAR);
if (buf.length < 16) throw new Error("archivo demasiado corto: " + buf.length);

const h1 = buf.readUInt32LE(4);
if (h1 <= 0 || h1 > buf.length) throw new Error("longitud de cabecera inválida: " + h1);

// pickle-of-pickle: el JSON empieza en 16 si el byte es '{', si no en 8.
let jsonStart = 16;
let jsonLen = h1 - 8;
let dataStart = h1 + 8;
if (buf[jsonStart] !== 0x7b) {
  jsonStart = 8;
  jsonLen = h1;
  dataStart = h1 + 8;
}

const header = JSON.parse(buf.subarray(jsonStart, jsonStart + jsonLen).toString("utf8"));

// ----- recorrido del árbol -----

const entries = [];
(function walk(node, prefix) {
  const files = node.files || {};
  for (const key of Object.keys(files)) {
    const e = files[key];
    const p = prefix ? prefix + "/" + key : key;
    if (e.files) walk(e, p);
    else if (e.link) entries.push({ path: p, link: e.link, offset: -1, size: 0 });
    else entries.push({ path: p, offset: Number.parseInt(e.offset, 10) || 0, size: Number(e.size) || 0 });
  }
})(header, "");

const firstAtZero = entries.find((e) => e.offset === 0);

if (LIST) {
  console.log(`entradas: ${entries.length}`);
  console.log(`dataStart: ${dataStart}`);
  console.log(`primera@0: ${firstAtZero ? firstAtZero.path : "-"}`);
  for (const e of entries.sort((a, b) => a.path.localeCompare(b.path))) {
    console.log(e.link ? `L  ${e.path} -> ${e.link}` : `F  ${String(e.size).padStart(9)}  ${e.path}`);
  }
  process.exit(0);
}

if (!OUT) throw new Error("falta el directorio de salida");
if (!WANT.length) throw new Error("falta al menos una entrada a extraer (o usá --list)");

// ----- extracción -----

fs.mkdirSync(OUT, { recursive: true });

let ok = 0;
let miss = 0;

for (const raw of WANT) {
  const key = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  const entry =
    entries.find((e) => e.path === key) ||
    entries.find((e) => e.path.endsWith("/" + key));

  if (!entry) {
    console.log("MISS " + key);
    miss++;
    continue;
  }
  if (entry.link) {
    console.log("LINK " + key + " -> " + entry.link);
    continue;
  }
  if (entry.size < 0 || entry.offset < 0 || dataStart + entry.offset + entry.size > buf.length) {
    console.log("TRUNC " + key + " (offset " + entry.offset + ", size " + entry.size + ")");
    miss++;
    continue;
  }

  const data = buf.subarray(dataStart + entry.offset, dataStart + entry.offset + entry.size);
  const dest = FLAT
    ? path.join(OUT, key.replace(/\//g, "__"))
    : path.join(OUT, ...key.split("/"));

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, data);

  const sha1 = crypto.createHash("sha1").update(data).digest("hex").slice(0, 16);
  console.log(`OK   ${key}  ${entry.size}  sha1=${sha1}`);
  ok++;
}

console.log(`\nextraídos: ${ok}  faltantes: ${miss}`);
if (miss) process.exit(1);
