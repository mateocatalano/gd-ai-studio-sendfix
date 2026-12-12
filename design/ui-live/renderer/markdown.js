// app/renderer/markdown.js – kleines, sicheres Markdown für KI-Antworten (ESM, ohne Pakete, auch in Node testbar).
// Erst wird ALLES HTML entschärft, danach werden nur bekannte Muster in Tags verwandelt. So kann eine Antwort
// nie eigenes HTML oder Skripte ins Fenster bringen.
// Unterstützt: Absätze, Zeilenumbrüche, **fett**, *kursiv*, `Code`, ```Codeblöcke```, # Überschriften,
// Listen mit - / * / 1., und Listen, die ein Modell ohne Zeilenumbruch in einen Absatz schreibt (" - **A** … - **B**").

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function inline(s) {
  return s
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "")      // Bild-Links: Bilder zeigt die App selbst
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+?)__/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
}

// "Ich kann: - **A** (x) - **B** - **C**" -> Einleitung + Liste, wenn mindestens zwei " - " vorkommen.
function splitInlineList(line) {
  const parts = line.split(/\s+-\s+(?=\S)/);
  if (parts.length < 3) return null;
  const items = parts.slice(1);
  // Nur wenn die Punkte wie Listenpunkte aussehen (fett beginnend); ein normaler Satz mit Gedankenstrichen bleibt Satz.
  if (items.filter((i) => i.startsWith("**")).length < 2) return null;
  return { intro: parts[0], items };
}

export function renderMarkdown(text) {
  const src = esc(String(text || "")).replace(/\r\n/g, "\n");
  const out = [];
  const blocks = src.split(/```/);
  blocks.forEach((block, bi) => {
    if (bi % 2 === 1) {                                   // Codeblock
      out.push("<pre><code>" + block.replace(/^[a-z0-9]*\n/i, "").replace(/\n$/, "") + "</code></pre>");
      return;
    }
    for (const para of block.split(/\n{2,}/)) {
      const lines = para.split("\n").filter((l) => l.trim() !== "");
      if (!lines.length) continue;
      let list = null;
      let buf = [];
      const flush = () => { if (buf.length) { out.push("<p>" + buf.map(inline).join("<br>") + "</p>"); buf = []; } };
      const closeList = () => { if (list) { out.push(`<${list.tag}>` + list.items.map((i) => "<li>" + inline(i) + "</li>").join("") + `</${list.tag}>`); list = null; } };
      for (const raw of lines) {
        const line = raw.trim();
        let m;
        if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flush(); closeList(); out.push("<p><strong>" + inline(m[2]) + "</strong></p>"); continue; }
        if ((m = /^[-*•]\s+(.*)$/.exec(line))) { flush(); if (list && list.tag !== "ul") closeList(); list = list || { tag: "ul", items: [] }; list.items.push(m[1]); continue; }
        if ((m = /^\d+[.)]\s+(.*)$/.exec(line))) { flush(); if (list && list.tag !== "ol") closeList(); list = list || { tag: "ol", items: [] }; list.items.push(m[1]); continue; }
        const il = splitInlineList(line);
        if (il) { closeList(); buf.push(il.intro); flush(); out.push("<ul>" + il.items.map((i) => "<li>" + inline(i) + "</li>").join("") + "</ul>"); continue; }
        closeList();
        buf.push(line);
      }
      flush();
      closeList();
    }
  });
  return out.join("");
}
