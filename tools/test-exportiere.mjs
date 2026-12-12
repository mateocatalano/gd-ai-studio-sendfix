// test-exportiere.mjs — prueba aislada de exportiereDeko() y gueltigeObjekte().
// No necesita Electron ni Geometry Dash: usa la clase Files real sobre un userData temporal.
//
// Uso:
//   node test-exportiere.mjs                      (asume ./GD AI Studio/resources/app)
//   node test-exportiere.mjs --app ".\GD-AI-Studio-fresh\resources\app"
//
// Sale con código 1 si alguna comprobación falla.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// ----- argumentos -----

const argv = process.argv.slice(2);
const appIdx = argv.indexOf("--app");
const APP = path.resolve(appIdx >= 0 ? argv[appIdx + 1] : "./GD AI Studio/resources/app");

if (!fs.existsSync(path.join(APP, "lib", "gd-live-senden.js"))) {
  console.error(`No encuentro lib/gd-live-senden.js en: ${APP}`);
  console.error("Pasá la ruta con --app \"<...>\\resources\\app\"");
  process.exit(2);
}

const url = (rel) => pathToFileURL(path.join(APP, rel)).href;
const { Files } = await import(url("lib/files.js"));
const { exportiereDeko, gueltigeObjekte } = await import(url("lib/gd-live-senden.js"));

// ----- entorno -----

const SID = "aaaaaaaa-bbbbbbbb-cccccccc-dddddddd"; // formato válido: /^[0-9a-f]{8}(-[0-9a-f]{8}){0,7}$/
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "sendfix-test-"));
const files = new Files(userData);
files.migrate(SID);

const HEADER_ONLY = "kA13,0;kA15,0;";
const TWO_OBJECTS = "kA13,0;1,1,2,15,3,15;1,1,2,45,3,15;";
const THREE_OBJECTS = "kA13,0;1,1,2,15,3,15;1,1,2,45,3,15;1,1,2,75,3,15;";

let fails = 0;
function check(name, cond, extra = "") {
  console.log(`${cond ? "ok  " : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fails++;
}

// ----- 1. nivel sin objetos: debe rechazar -----

let rejected = null;
try {
  await exportiereDeko({ files, sessionId: SID, aktuellerStand: HEADER_ONLY });
} catch (e) {
  rejected = e.message;
}
check("nivel solo-cabecera rechazado", Boolean(rejected), rejected ? `"${rejected.slice(0, 58)}"` : "NO LANZÓ");

// ----- 2. export directo con aktuellerStand -----

const r = await exportiereDeko({ files, sessionId: SID, aktuellerStand: TWO_OBJECTS });
check("art = EXPORT_GMD", r.art === "EXPORT_GMD", r.art);
check("2 objetos", r.objekte === 2, String(r.objekte));
check("nombre esperado", r.datei?.name === "deko-gd.gmd", String(r.datei?.name));
check("carpeta ausgabe", r.datei?.folder === "ausgabe", String(r.datei?.folder));
check("la ruta existe", fs.existsSync(r.datei?.path || ""), String(r.datei?.path));

// contenido del plist
const gmd = fs.readFileSync(r.datei.path, "utf8");
check("plist tiene k4", gmd.includes("<k>k4</k>"));
check("plist contiene el levelstring", gmd.includes("1,1,2,15,3,15"));

// ----- 3. sin aktuellerStand: elige el último nivel de la sesión -----

files.writeText(SID, THREE_OBJECTS, "test-deko-1.gdlvl");
const r2 = await exportiereDeko({ files, sessionId: SID });
check("export desde archivo de sesión", r2.art === "EXPORT_GMD" && r2.objekte === 3, `${r2.art} / ${r2.objekte}`);

// ----- 4. gueltigeObjekte -----

check("gueltige: sólo cabecera = 0", gueltigeObjekte(HEADER_ONLY).length === 0, String(gueltigeObjekte(HEADER_ONLY).length));
check("gueltige: 2 objetos = 2", gueltigeObjekte(TWO_OBJECTS).length === 2, String(gueltigeObjekte(TWO_OBJECTS).length));
check("gueltige: mixto = 2", gueltigeObjekte("kS38,1;1,1,2,15,3,15;kA15,0;1,1,2,75,3,15;").length === 2);

// ----- 5. no debe quedar basura en el origen -----

const listado = files.listFiles(SID).map((f) => f.folder + "/" + f.name).sort();
console.log("\narchivos de la sesión de prueba:");
for (const f of listado) console.log("  " + f);

// limpieza
fs.rmSync(userData, { recursive: true, force: true });

console.log(`\n${fails === 0 ? "TODO OK" : fails + " COMPROBACIONES FALLIDAS"}`);
process.exit(fails === 0 ? 0 : 1);
