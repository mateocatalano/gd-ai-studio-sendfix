// Persistent, versioned source and evidence for tools invented by the studio model.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const NAME=/^[a-z][a-z0-9_-]{1,63}$/;
const hash=(code,parameter)=>crypto.createHash("sha256").update(JSON.stringify({code,parameter})).digest("hex");

export class Werkstatt {
  constructor(root){this.root=root;fs.mkdirSync(root,{recursive:true});}
  directory(name){
    if(!NAME.test(name||""))throw new Error("Technikname: 2–64 kleine Buchstaben, Zahlen, Unterstrich oder Bindestrich.");
    return path.join(this.root,name);
  }
  versions(name){
    const dir=this.directory(name);
    return fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>/^\d+\.json$/.test(f)).map(f=>Number(f.slice(0,-5))).sort((a,b)=>a-b):[];
  }
  lesen(name,version){
    const dir=this.directory(name);const v=version??this.versions(name).at(-1);
    if(!Number.isInteger(v)||v<1||v>10000)throw new Error("Technikversion nicht gefunden.");
    const r=JSON.parse(fs.readFileSync(path.join(dir,v+".json"),"utf8"));
    if(r.hash!==hash(r.code,r.parameter))throw new Error("Technikdatei wurde außerhalb der Werkstatt verändert.");
    return r;
  }
  liste(ab=0,anzahl=20){
    if(!Number.isInteger(ab)||ab<0||!Number.isInteger(anzahl)||anzahl<1||anzahl>50)throw new Error("Ungültige Katalogseite.");
    const rows=[],errors=[];
    for(const f of fs.readdirSync(this.root,{withFileTypes:true})){
      if(!f.isDirectory()||!NAME.test(f.name))continue;
      try{
        const r=this.lesen(f.name);
        rows.push({name:r.name,version:r.version,hash:r.hash,beschreibung:r.beschreibung,parameter:r.parameter,
          status:r.status,letzter_versuch:r.versuche.at(-1)});
      }catch(e){errors.push({name:f.name,fehler:e.message});}
    }
    rows.sort((a,b)=>a.name.localeCompare(b.name));
    return {gesamt:rows.length,werkzeuge:rows.slice(ab,ab+anzahl),naechste:ab+anzahl<rows.length?ab+anzahl:null,fehler:errors};
  }
  entwickeln({name,beschreibung,code,parameter={}}){
    const dir=this.directory(name);
    if(typeof code!=="string"||!code.trim()||code.length>64000)throw new Error("GD-Programm braucht Code bis 64000 Zeichen.");
    if(typeof beschreibung!=="string"||!beschreibung.trim()||beschreibung.length>1000)throw new Error("Kurze Technikbeschreibung fehlt.");
    if(!parameter||typeof parameter!=="object"||Array.isArray(parameter)||JSON.stringify(parameter).length>16000)throw new Error("Ungültige Parameterbeschreibung.");
    for(const p of Object.values(parameter))if(!p||typeof p!=="object"||Array.isArray(p))throw new Error("Parameter brauchen Beschreibung und optional typ/standard/min/max.");
    const current=this.versions(name).at(-1);
    const fingerprint=hash(code,parameter);
    if(current){
      try{const old=this.lesen(name,current);if(old.hash===fingerprint)return {...old,unveraendert:true};}
      catch{/* A new immutable version can recover an interrupted/corrupt draft. */}
    }
    fs.mkdirSync(dir,{recursive:true});
    let version=(current||0)+1;
    if(version>10000)throw new Error("Zu viele Technikversionen.");
    const data={name,version,beschreibung,code,parameter,hash:fingerprint,status:"experimentell",versuche:[],erstellt:new Date().toISOString()};
    for(;;){
      data.version=version;
      try{fs.writeFileSync(path.join(dir,version+".json"),JSON.stringify(data,null,2),{encoding:"utf8",flag:"wx"});return data;}
      catch(e){if(e.code!=="EEXIST")throw e;version++;if(version>10000)throw new Error("Zu viele Technikversionen.");}
    }
  }
  protokoll(name,version,event){
    const data=this.lesen(name,version);
    data.versuche=[...data.versuche,{...event,zeit:new Date().toISOString()}].slice(-20);
    if(event.art==="datenpruefung"&&event.erfolg)data.status="datengeprueft";
    if(event.art==="analyse"&&event.erfolg)data.status="ausgefuehrt";
    if(event.art==="vorschau"&&data.status!=="experimentell")data.status="vorschau_erzeugt";
    const file=path.join(this.directory(name),version+".json"),temp=file+"."+crypto.randomUUID()+".tmp";
    try{fs.writeFileSync(temp,JSON.stringify(data,null,2),"utf8");fs.renameSync(temp,file);}
    finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    return data;
  }
  stilSpeichern({name,beschreibung,technik,version}){
    if(typeof name!=="string"||name.length<2||name.length>60)throw new Error("Name: 2–60 Zeichen.");
    if(typeof beschreibung!=="string"||beschreibung.length<1||beschreibung.length>400)throw new Error("Beschreibung: 1–400 Zeichen.");
    const record=this.lesen(technik,version);
    const stilePfad=path.join(this.root,"stile.json");
    let liste=[];
    if(fs.existsSync(stilePfad)){
      try{liste=JSON.parse(fs.readFileSync(stilePfad,"utf8"));}catch{}
      if(!Array.isArray(liste))liste=[];
    }
    const idx=liste.findIndex(s=>s.name===name);
    const eintrag={name,beschreibung,technik,version:record.version,gespeichert:new Date().toISOString()};
    if(idx>=0)liste[idx]=eintrag;
    else liste.push(eintrag);
    fs.writeFileSync(stilePfad,JSON.stringify(liste,null,2),"utf8");
    return eintrag;
  }
  stile(){
    const stilePfad=path.join(this.root,"stile.json");
    if(!fs.existsSync(stilePfad))return [];
    try{
      const liste=JSON.parse(fs.readFileSync(stilePfad,"utf8"));
      return Array.isArray(liste)?liste:[];
    }catch{
      return [];
    }
  }
  stilBildSpeichern(name, quellPfad){
    const bilderDir=path.join(this.root,"stile");
    fs.mkdirSync(bilderDir,{recursive:true});
    const dateiname=name.toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"")+".png";
    const zielPfad=path.join(bilderDir,dateiname);
    fs.copyFileSync(quellPfad,zielPfad);
    return zielPfad;
  }
  stilBildPfad(name){
    const bilderDir=path.join(this.root,"stile");
    const dateiname=name.toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"")+".png";
    const zielPfad=path.join(bilderDir,dateiname);
    return fs.existsSync(zielPfad)?zielPfad:null;
  }
}
