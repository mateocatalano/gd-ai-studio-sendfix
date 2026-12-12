// Native reference levels stay outside the knowledge bundle; import a requested local file only.
import fs from "node:fs";
import path from "node:path";

function root(repo) {
  if(!repo)return null;
  const base=fs.realpathSync(repo), folder=path.join(base,"data","private","levels");
  if(!fs.existsSync(folder))return null;
  const real=fs.realpathSync(folder);
  if(!real.startsWith(base+path.sep))throw new Error("Referenzordner liegt außerhalb der GD-Sammlung.");
  return real;
}
export function referenzListe(repo) {
  const dir=root(repo); if(!dir)return [];
  return fs.readdirSync(dir).filter(name=>/\.(gmd|gdlvl)$/i.test(name)).sort().map(name=>{
    const real=fs.realpathSync(path.join(dir,name));
    if(!real.startsWith(dir+path.sep))throw new Error("Referenz verlässt ihren GD-Ordner.");
    return {datei:name,bytes:fs.statSync(real).size};
  });
}
export function referenzPfad(repo,name) {
  if(!referenzListe(repo).some(f=>f.datei===name))throw new Error("Referenzlevel nicht gefunden. Zuerst referenz ohne datei aufrufen.");
  return path.join(root(repo),name);
}
