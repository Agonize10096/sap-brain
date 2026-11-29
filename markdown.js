// Turns problems, transaction/table lists and project info into plain Markdown
// text files (and back). The files are meant to be readable without this app.
window.SapMarkdown = (() => {
  "use strict";

  // [field, heading in the file]. Fields listed in STEP_FIELDS are written as numbered steps.
  const SECTIONS = [
    ["problem", "Problem"],
    ["cause", "Root cause"],
    ["solution", "How I solved it"],
    ["notes", "Notes"],
    ["code", "Code"],
  ];
  const GUIDE_SECTIONS = [
    ["purpose", "When to use"],
    ["steps", "Steps"],
    ["notes", "Notes"],
    ["code", "Code"],
  ];
  const STEP_FIELDS = ["solution", "steps"];
  // Types in the Transactions & tables files. Written in English so files stay the same in both languages.
  const KINDS = ["tcode", "table", "report", "fm"];
  const KIND_NAMES = { tcode: "Transaction", table: "Table", report: "Report", fm: "Function module" };
  function kindFromText(s) {
    const v = String(s || "").trim().toLowerCase();
    if (/^tab/.test(v)) return "table";
    if (/^(rep|prog)/.test(v)) return "report";
    if (/^(func|funk|fb|fm|bapi)/.test(v)) return "fm";
    return "tcode";
  }
  const LIST_KEYS = ["modules", "tcodes", "tables", "tags"];

  const oneLine = (s) => String(s || "").replace(/\s*\n\s*/g, " ").trim();
  const list = (v) => String(v || "").replace(/^\[|\]$/g, "").split(",").map((x) => x.trim()).filter(Boolean);

  // A content line starting with "## " would look like a new section, so indent it by one space.
  const guard = (text) => String(text || "").split("\n").map((l) => (/^#{1,6} /.test(l) ? " " + l : l)).join("\n");

  function problemToMarkdown(q) { return docToMarkdown(q, SECTIONS); }
  function guideToMarkdown(g) { return docToMarkdown(g, GUIDE_SECTIONS); }
  function problemFromMarkdown(text) { return docFromMarkdown(text, SECTIONS); }
  function guideFromMarkdown(text) { return docFromMarkdown(text, GUIDE_SECTIONS); }

  function docToMarkdown(q, sections) {
    const fm = [
      "---",
      `title: ${oneLine(q.title)}`,
      ...LIST_KEYS.map((k) => `${k}: ${(q[k] || []).map(oneLine).join(", ")}`),
      ...(q.status !== undefined ? [
        `ticket: ${oneLine(q.ticket)}`,
        `status: ${q.status}`,
        `solved_on: ${q.solvedOn || ""}`,
      ] : []),
      ...(q.favorite ? ["favorite: yes"] : []),
      ...(q.projects && q.projects.length ? [`projects: ${q.projects.join(", ")}`] : []),
      `created: ${q.created || ""}`,
      `updated: ${q.updated || ""}`,
      "---",
      "",
      `# ${oneLine(q.title)}`,
      "",
    ];
    const body = [];
    for (const [key, heading] of sections) {
      const val = String(q[key] || "").replace(/\s+$/, "");
      if (!val.trim()) continue;
      body.push(`## ${heading}`, "");
      if (STEP_FIELDS.includes(key)) {
        const steps = val.split("\n").map((l) => l.trim()).filter(Boolean);
        const ownFormat = /^\s*([-*•]\s|\d+[.)]\s|\||#{1,4}\s)/m.test(val);
        body.push(steps.length > 1 && !ownFormat ? steps.map((l, i) => `${i + 1}. ${l}`).join("\n") : guard(val));
      } else if (key === "code") {
        const longest = Math.max(0, ...(val.match(/`+/g) || []).map((m) => m.length));
        const fence = "`".repeat(Math.max(3, longest + 1));
        body.push(fence, val, fence);
      } else {
        body.push(guard(val));
      }
      body.push("");
    }
    const shots = (q.images || []).filter((i) => i.driveId);
    if (shots.length) {
      body.push("## Screenshots", "");
      for (const i of shots) body.push(`![${oneLine(i.name).replace(/[[\]]/g, "")}](https://drive.google.com/file/d/${i.driveId}/view)`);
      body.push("");
    }
    return fm.join("\n") + "\n" + body.join("\n");
  }

  function parseFrontMatter(text) {
    const m = text.replace(/^﻿/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!m) return { meta: {}, body: text };
    const meta = {};
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    return { meta, body: text.slice(m[0].length) };
  }

  function docFromMarkdown(text, sections) {
    const { meta, body } = parseFrontMatter(String(text || "").replace(/\r\n/g, "\n"));
    const q = { title: meta.title || "", created: meta.created || "", updated: meta.updated || "", images: [] };
    q.favorite = /^(yes|true)$/i.test(meta.favorite || "");
    q.projects = list(meta.projects);
    if (meta.status !== undefined) {
      q.ticket = meta.ticket || "";
      q.status = meta.status;
      q.solvedOn = meta.solved_on || "";
    }
    for (const k of LIST_KEYS) q[k] = list(meta[k]);

    const byHeading = Object.fromEntries(sections.map(([k, h]) => [h.toLowerCase(), k]));
    let current = null;
    const buf = {};
    for (const line of body.split("\n")) {
      const h1 = line.match(/^# (.+)$/);
      const h2 = line.match(/^## (.+)$/);
      if (h1 && !current && !q.title) { q.title = h1[1].trim(); continue; }
      if (h1 && !current) continue;
      if (h2 && h2[1].trim().toLowerCase() === "screenshots") { current = "__images"; buf.__images = []; continue; }
      if (h2) {
        current = byHeading[h2[1].trim().toLowerCase()] || null;
        if (current) buf[current] = [];
        continue;
      }
      if (current) buf[current].push(line.replace(/^ (#{1,6} )/, "$1"));
    }
    for (const [key] of sections) {
      let ls = buf[key] || [];
      if (key === "code") {
        const start = ls.findIndex((l) => /^(`{3,}|~{3,})/.test(l));
        if (start >= 0) {
          const fence = ls[start].match(/^(`{3,}|~{3,})/)[1];
          let end = ls.length - 1;
          while (end > start && !ls[end].startsWith(fence)) end--;
          ls = end > start ? ls.slice(start + 1, end) : ls.slice(start + 1);
        }
        q.code = ls.join("\n").replace(/^\n+|\s+$/g, "");
      } else if (STEP_FIELDS.includes(key)) {
        const filled = ls.filter((l) => l.trim());
        const allNumbered = filled.length > 1 && filled.every((l) => /^\s*\d+[.)]\s+/.test(l));
        q[key] = (allNumbered ? ls.map((l) => l.replace(/^\s*\d+[.)]\s+/, "")) : ls).join("\n").trim();
      } else {
        q[key] = ls.join("\n").trim();
      }
    }
    for (const l of buf.__images || []) {
      const m = l.match(/!\[(.*?)\]\(https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/);
      if (m) q.images.push({ name: m[1], driveId: m[2] });
    }
    if (!q.title) q.title = "(untitled)";
    return q;
  }

  // Transactions & tables: one Markdown table per project.
  const cell = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
  const uncell = (s) => String(s || "").trim().replace(/<br\s*\/?>/gi, "\n").replace(/\\\|/g, "|");

  // Project files: "Notes for this project". The shared file (all projects) passes its own title/label.
  // withScope: the shared file also says "Standard" (every project) or "Project" (only where it's listed).
  function refsToMarkdown(refs, projectName, notesLabel = "Notes for this project", title, withScope = false) {
    const rows = [...refs]
      .sort((a, b) => (a.category || "~").localeCompare(b.category || "~") || (KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)) || a.code.localeCompare(b.code))
      .map((r) => `| ${KIND_NAMES[r.kind] || "Transaction"} | ${cell(r.code)} | ${cell(r.category)} | ${cell(r.description)} | ${cell(r.notes)} |` +
        (withScope ? ` ${r.standard ? "Standard" : "Project"} |` : ""));
    return [
      title || `# Transactions & tables: ${oneLine(projectName)}`,
      "",
      `| Type | Code | Category | What it's for | ${notesLabel} |` + (withScope ? " Valid for |" : ""),
      "|---|---|---|---|---|" + (withScope ? "---|" : ""),
      ...rows,
      "",
    ].join("\n");
  }

  // Columns are found by their header name, so files with or without "Category" both work.
  function refsFromMarkdown(text) {
    const out = [];
    let col = { type: 0, code: 1, category: -1, description: 2, notes: 3, scope: -1 };
    for (const line of String(text || "").split(/\r?\n/)) {
      if (!line.trim().startsWith("|")) continue;
      const cells = line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(uncell);
      if (cells.length < 2 || /^-+$/.test(cells[0].replace(/[:\s]/g, ""))) continue;
      if (cells[0].toLowerCase() === "type") {
        const h = cells.map((c) => c.toLowerCase());
        const find = (re, fallback) => { const i = h.findIndex((c) => re.test(c)); return i >= 0 ? i : fallback; };
        col = {
          type: 0, code: find(/^code/, 1), category: find(/^categor/, -1),
          description: find(/what it/, 2), notes: find(/note/, 3), scope: find(/^(valid|scope|gültig)/, -1),
        };
        continue;
      }
      const code = (cells[col.code] || "").toUpperCase();
      if (!code) continue;
      out.push({
        kind: kindFromText(cells[col.type]),
        code,
        category: col.category >= 0 ? cells[col.category] || "" : "",
        description: cells[col.description] || "",
        notes: cells[col.notes] || "",
        standard: col.scope >= 0 && /^stand/i.test(cells[col.scope] || ""),
      });
    }
    return out;
  }

  function projectToMarkdown(p) {
    return `# ${oneLine(p.name)}\n\n${String(p.description || "").trim()}\n`;
  }
  function projectFromMarkdown(text) {
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    const h = lines.findIndex((l) => /^# /.test(l));
    return {
      name: h >= 0 ? lines[h].slice(2).trim() : "",
      description: lines.slice(h + 1).join("\n").trim(),
    };
  }

  function fileName(q) {
    const safe = oneLine(q.title).replace(/[\\/:*?"<>|#%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
    return `${q.created || ""} ${safe || "untitled"}.md`.trim();
  }

  return { problemToMarkdown, problemFromMarkdown, guideToMarkdown, guideFromMarkdown, refsToMarkdown, refsFromMarkdown, projectToMarkdown, projectFromMarkdown, fileName };
})();
