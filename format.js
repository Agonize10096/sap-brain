// Simple formatting for notes, using the same Markdown style the text files are saved in:
//   **bold**   *italic*   `code`   [link](https://…)   https://… (plain links)
//   - bullet list     1. numbered list     ### small heading     | table | rows |
// Everything is escaped first, so typed HTML is shown as text, never run.
window.SapFormat = (() => {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const BULLET = /^\s*[-*•]\s+(.*)$/;
  const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
  const TABLE = /^\s*\|.*\|\s*$/;
  const HEADING = /^\s*#{1,4}\s+(.*)$/;
  const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  // Inline formatting on one line of text.
  function inline(text) {
    const codes = [];
    let s = esc(text).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
      .replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  }

  const cells = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

  // Whole text → HTML blocks (paragraphs, lists, tables, headings).
  function block(text) {
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let para = [];
    const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; } };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) { flush(); continue; }

      if (TABLE.test(line)) {
        flush();
        const rows = [];
        while (i < lines.length && TABLE.test(lines[i])) rows.push(lines[i++]);
        i--;
        const hasHead = rows.length > 1 && SEPARATOR.test(rows[1]);
        const head = hasHead ? `<thead><tr>${cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>` : "";
        const body = (hasHead ? rows.slice(2) : rows).filter((r) => !SEPARATOR.test(r));
        out.push(`<div class="md-table"><table>${head}<tbody>${body.map((r) =>
          `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
        continue;
      }

      const listType = BULLET.test(line) ? "ul" : NUMBER.test(line) ? "ol" : null;
      if (listType) {
        flush();
        const re = listType === "ul" ? BULLET : NUMBER;
        const items = [];
        while (i < lines.length && re.test(lines[i])) items.push(lines[i++].match(re)[1]);
        i--;
        out.push(`<${listType}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${listType}>`);
        continue;
      }

      const h = line.match(HEADING);
      if (h) { flush(); out.push(`<h4>${inline(h[1])}</h4>`); continue; }

      para.push(line);
    }
    flush();
    return out.join("");
  }

  // True when the text uses lists, tables or headings (then steps are shown as written).
  const hasBlocks = (text) => String(text || "").split("\n").some((l) => BULLET.test(l) || NUMBER.test(l) || TABLE.test(l) || HEADING.test(l));

  return { block, inline, hasBlocks };
})();
