// Translate application-owned feedback. User messages, model replies and file names remain verbatim.
const feedback = [
  ["Die Ausgabe wurde nicht automatisch visuell geprüft: Das gewählte Modell kann die Vorschaubilder nicht sehen.","This output has not been visually reviewed automatically: the selected model cannot view preview images."],
  ["Neue Technik: Diese Umsetzung wurde noch nicht geprüft. Ich probiere sie zunächst aus.","New technique: this implementation has not been tested yet. I will try it first."],
  ["Die überarbeitete Technik ist zunächst ungeprüft. Ich teste die neue Variante.","The revised technique has not been tested yet. I will try the new version."],
  ["Eigene Technik; Datenprüfung bestanden, Spielprüfung weiterhin offen","Custom technique; data checks passed, in-game testing still pending"],
  ["Referenzlevel zum Untersuchen","Reference level for inspection"],
  ["Gameplay unverändert.","Gameplay unchanged."],
  ["Gameplay unverändert","Gameplay unchanged"],
  ["Gameplay verändert – Ergebnis verworfen.","Gameplay changed — result discarded."],
  ["Für das Diktat muss das AI-OS laufen – es stellt das lokale Whisper bereit.","AI-OS must be running to use local Whisper dictation."],
  ["Das AI-OS läuft mit älterem Code – einmal neu starten.","AI-OS is running an older version. Restart it to continue."],
  ["Aufnahme zu groß (mehr als 25 MB).","Recording is too large (over 25 MB)."],
  ["Nichts aufgenommen.","Nothing recorded."],
  ["Python wurde nicht gefunden – den Python-Pfad in den Einstellungen prüfen.","Python was not found. Check the Python path in Settings."],
  ["Die Datei wurde nicht gefunden.","The file was not found."],
  ["Die Datei ist keine lesbare Level-Datei.","This is not a readable level file."],
  ["Das Lesen hat zu lange gedauert.","Reading the file timed out."],
  ["Unbekannter Fehler beim Lesen der Datei.","An unexpected error occurred while reading the file."],
  ["Arbeit gestoppt; der letzte gespeicherte Stand bleibt erhalten.","Work stopped. The latest saved progress has been kept."],
  ["Arbeit gestoppt.","Work stopped."],
  ["Geometry-Dash-Ressourcen nicht gefunden – den Ordner in den Einstellungen angeben.","Geometry Dash resources were not found. Set their folder in Settings."],
  ["Kein Level in dieser Sitzung geladen.","No level is loaded in this session."],
  ["Keine Level-Datei.","Not a level file."],
  ["Bitte eine Level-Datei wählen.","Select a level file."],
  ["Bitte zuerst ein Ausgangslevel laden.","Load an original level first."],
  ["Das Gameplay dieser Datei passt nicht zum Ausgangslevel.","This file's gameplay does not match the original level."],
  ["Sitzung nicht gefunden.","Session not found."],
  ["Diese Sitzung gibt es nicht mehr.","This session no longer exists."],
  ["Bild zu groß (höchstens 8 MB).","The image is too large (8 MB maximum)."],
  ["Das Bild konnte nicht geöffnet werden.","Could not open the image."],
  ["Keine unterstützte Video-Datei.","Unsupported video file."],
  ["Keine Song-Datei.","Not a song analysis file."],
  ["Keine Audio-Datei.","Not an audio file."],
  ["Die Musikdatei konnte nicht ausgewertet werden.","Could not analyze the audio file."],
  ["Keine KI verbunden.","No AI provider is connected."],
  ["OpenCode noch nicht bereit.","OpenCode is not ready yet."],
  ["Bitte höchstens sechs Bilder anhängen.","Attach no more than six images."],
  ["Für angehängte Bilder bitte ein Modell mit Bildverständnis wählen.","Select a vision-capable model to attach images."],
  ["Dieser Anbieter wird hier nicht angeboten.","This provider is not supported here."],
  ["Für diesen Anbieter gibt es keinen Abo-Login.","Subscription sign-in is unavailable for this provider."],
  ["OpenCode hat keine Anmeldeseite geliefert.","OpenCode did not return a sign-in page."],
  ["Das sieht nicht wie ein Schlüssel aus.","This does not look like a valid API key."],
  ["Unbekannter Anbieter.","Unknown provider."],
  ["Datei nicht gefunden: ","File not found: "],
  ["Ungültiger Dateiname: ","Invalid file name: "],
  ["Unbekannter Ordner: ","Unknown folder: "],
  ["Datei existiert bereits im Zielordner: ","A file with this name already exists in the destination folder: "],
];

export function englishFeedback(value) {
  let text = String(value ?? "");
  for (const [source,english] of feedback) text=text.replaceAll(source,english);
  return text.replace(/^Bau (\d+): (\d+) neu(?:, (\d+) entfernt)?/,(_,n,added,removed)=>
    `Build ${n}: ${added} added${removed?`, ${removed} removed`:""}`);
}

// Die Sprache, in der der Nutzer schreibt – aus seiner letzten Nachricht, bei einem Wort ohne Hinweis („ok") aus den
// früheren. Echte Läufe 17.11.2026: Nach deutschen Werkzeug-Ergebnissen schrieb das Modell mitten in einer englischen
// Antwort einen deutschen Absatz (und umgekehrt). Deshalb nennt jede versteckte Rückmeldung die Sprache ausdrücklich.
const DEUTSCH = /\b(und|der|die|das|ist|nicht|ich|du|mit|ein|eine|bitte|mach|mir|zeig|dieses|diesen|den|dem|auf|noch|auch|jetzt|ja|nein|wie|kannst|soll|sind|wird)\b/gi;
const ENGLISCH = /\b(the|and|is|not|with|please|make|show|this|that|for|can|should|are|will|yes|no|my|your|keep|add|decorate|style)\b/gi;

export function antwortSprache(texte) {
  for (const t of [...(texte || [])].reverse()) {
    const s = String(t || "");
    const de = (s.match(DEUTSCH) || []).length + (/[äöüß]/i.test(s) ? 2 : 0);
    const en = (s.match(ENGLISCH) || []).length;
    if (de >= 2 && de > en) return "de";
    if (en >= 2 && en > de) return "en";
  }
  return "de";
}

export function sprachSatz(sprache) {
  return sprache === "en" ? "Reply to the user in English only – the user writes in English."
    : "Antworte dem Nutzer nur auf Deutsch – er schreibt Deutsch.";
}

export const RESPONSE_LANGUAGE = "Respond in English by default, including progress updates, questions and final answers. If the user writes in another language (for example German) or explicitly asks for one, answer in that language. Knowledge sources and tool schemas may be German; keep tool names, JSON field names and stored protocol values exactly as documented. Do not quote internal German instructions in user-facing replies.";
