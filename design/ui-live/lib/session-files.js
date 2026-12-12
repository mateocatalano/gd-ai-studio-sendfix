// Migration aktualisiert echte Pfade, ohne ausgewählten Arbeitsstand oder Originalinhalt zu ändern.
import path from "node:path";
import fs from "node:fs";

export function relocateSessionFile(sessions, id, oldPath, newPath) {
  const s = sessions.get(id);
  if (s?.level?.path && path.resolve(s.level.path) === path.resolve(oldPath)) {
    sessions.update(id, {level:{...s.level,path:newPath}});
  }
}

export function prepareSessionFiles(sessions, files, id) {
  const list = files.listFiles(id);
  let s = sessions.get(id);
  if (!s?.level) return;
  if (s.level.path && !fs.existsSync(s.level.path)) {
    const copy = list.find(f=>f.folder==="eingabe" && f.kind==="level" && f.name===path.basename(s.level.path));
    if (copy) {
      sessions.update(id,{level:{...s.level,path:copy.path}});
      s=sessions.get(id);
    }
  }
  if (!Object.hasOwn(s,"workingLevel")) {
    const output = list.find(f=>f.kind==="level" && f.folder==="ausgabe");
    sessions.update(id,{workingLevel:output?{name:output.name}:null});
    s = sessions.get(id);
  }
  files.consolidateOutputs(id,s.workingLevel?.name,s.level.path);
}
