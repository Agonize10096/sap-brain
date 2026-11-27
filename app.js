(() => {
  "use strict";

  const STORE_KEY = "sapbrain.v2";
  const OLD_KEY = "sapbrain.entries.v1";

  // Plain-language words → SAP terms, so "invoice not posting" finds billing problems.
  const SYNONYMS = {
    invoice: ["billing", "vbrk", "vf01"],
    bill: ["billing"],
    posting: ["posted", "post", "accounting"],
    gl: ["g/l", "account"],
    gr: ["goods receipt", "migo"],
    receipt: ["gr", "migo"],
    po: ["purchase order", "ekko", "ekpo"],
    order: ["vbak", "sales order"],
    customer: ["bp", "kna1", "business partner"],
    vendor: ["supplier", "bp", "lfa1"],
    supplier: ["vendor"],
    price: ["pricing", "condition"],
    credit: ["credit management", "ukm"],
    blocked: ["block"],
    period: ["posting period", "ob52", "mmpv"],
    close: ["month-end", "period close"],
    flow: ["document flow", "vbfa"],
    s4: ["s/4hana"],
    "s/4": ["s/4hana"],
  };
  const STOP = new Set("a an the is are not no of to for in on and or with my it its does doesnt cant can why how what when".split(" "));

  // ---------- state ----------
  let db; // loaded at the bottom, once all helpers exist
  let tab = "problems";
  let moduleFilter = null;
  let refKind = "";
  let query = "";
  let selectedId = null;
  let visible = [];
  let view = "project";     // "project" or "guides"

  const $ = (s) => document.querySelector(s);
  const el = {
    search: $("#search"), list: $("#list"), detail: $("#detail"), count: $("#resultCount"),
    projectList: $("#projectList"), moduleFilter: $("#moduleFilter"),
    projectName: $("#projectName"), projectDesc: $("#projectDesc"),
    countProblems: $("#countProblems"), countRefs: $("#countRefs"),
    problemsView: $("#problemsView"), refsView: $("#refsView"),
    refRows: $("#refRows"), refCount: $("#refCount"), refKindFilter: $("#refKindFilter"),
    problemDlg: $("#problemDlg"), problemForm: $("#problemForm"),
    refDlg: $("#refDlg"), refForm: $("#refForm"),
    projectDlg: $("#projectDlg"), projectForm: $("#projectForm"),
    guideDlg: $("#guideDlg"), guideForm: $("#guideForm"),
    toast: $("#toast"),
  };

  const project = () => db.projects.find((p) => p.id === db.activeProjectId) || db.projects[0];

  // ---------- persistence ----------
  function seed() {
    const d = structuredClone(window.SEED_DATA);
    d.activeProjectId = d.projects[0].id;
    return d;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return normalizeDb(JSON.parse(raw));
    } catch (e) { /* fall through */ }
    const d = seed();
    // Carry over anything written in the first version of the app.
    try {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || "[]");
      const mine = old.filter((e) => String(e.id).startsWith("e"));
      for (const e of mine) {
        d.projects[0].problems.unshift({
          ...e, problem: e.symptom || "", solution: e.fix || "",
          notes: [e.notes, e.client && `Client: ${e.client}`].filter(Boolean).join("\n"),
        });
      }
    } catch (e) { /* ignore */ }
    return normalizeDb(d);
  }

  // ---------- saving ----------
  // Demo mode (no Google client ID configured): everything lives in this browser.
  // Drive mode: every change becomes a small job ("save this problem", "save this list")
  // that runs in order against Google Drive. Failed jobs are retried; nothing is dropped.
  const CLIENT_ID = (window.SAP_BRAIN_CONFIG || {}).googleClientId || "";
  const DRIVE = !!CLIENT_ID;
  const ACTIVE_KEY = "sapbrain.activeProject";
  let rootId = null;
  const driveMeta = { rootId: null, guidesId: null };
  let queue = [];          // [{ key, run }]
  let running = false;
  let retryTimer = null;
  let retryDelay = 0;       // grows 5s → 10s → … → 60s while Drive keeps failing
  let syncState = DRIVE ? "signedout" : "local";
  let lastLoad = 0;

  function commit(...ops) {
    if (!DRIVE) { localStorage.setItem(STORE_KEY, JSON.stringify(db)); return; }
    const ap = db.projects.find((x) => x.id === db.activeProjectId);
    localStorage.setItem(ACTIVE_KEY, ap?.drive?.folderId || db.activeProjectId || "");
    for (const op of ops) enqueue(op);
    flush();
  }

  function enqueue([type, p, q]) {
    const jobs = {
      project: { key: "project:" + p?.id, run: () => p.deleted ? null : SapDrive.saveProject(rootId, p) },
      refs: { key: "refs:" + p?.id, run: () => p.deleted ? null : SapDrive.saveRefs(p) },
      problem: { key: "problem:" + q?.id, run: () => (q.deleted || p.deleted) ? null : SapDrive.saveProblem(p, q) },
      trashProblem: { key: "trash:" + q?.id, run: () => q.driveId ? SapDrive.trash(q.driveId) : null },
      trashProject: { key: "trash:" + p?.id, run: () => p.drive?.folderId ? SapDrive.trash(p.drive.folderId) : null },
      guide: { key: "guide:" + q?.id, run: () => q.deleted ? null : SapDrive.saveGuide(driveMeta, q) },
      trashGuide: { key: "trash:" + q?.id, run: () => q.driveId ? SapDrive.trash(q.driveId) : null },
    };
    const job = jobs[type];
    // A job that is already waiting will save the latest state anyway.
    if (queue.slice(running ? 1 : 0).some((j) => j.key === job.key)) return;
    queue.push(job);
  }

  async function flush() {
    if (running || !queue.length) { setSync(queue.length ? syncState : "saved"); return; }
    if (!SapDrive.hasToken()) { setSync("signedout"); return; }
    running = true;
    clearTimeout(retryTimer);
    setSync("saving");
    while (queue.length) {
      try {
        await queue[0].run();
        queue.shift();
        retryDelay = 0;
      } catch (e) {
        console.error(e);
        running = false;
        if (e instanceof SapDrive.AuthError) { setSync("signedout"); return; }
        setSync("error", e.message);
        retryDelay = Math.min(retryDelay ? retryDelay * 2 : 5000, 60000);
        retryTimer = setTimeout(flush, retryDelay);
        return;
      }
    }
    running = false;
    setSync("saved");
  }

  function setSync(state, detail = "") {
    syncState = state;
    const s = $("#syncStatus");
    const n = queue.length;
    const text = {
      local: "Demo mode: saved in this browser only",
      saved: "✓ Saved to Google Drive",
      saving: `Saving to Google Drive…${n > 1 ? ` (${n})` : ""}`,
      error: `Not saved yet: retrying${n ? ` (${n} waiting)` : ""}`,
      signedout: n ? `Not connected: ${n} ${n === 1 ? "change" : "changes"} waiting` : "Not connected to Google Drive",
    }[state];
    s.textContent = text;
    s.className = "sync " + state;
    s.title = detail;
    $("#reconnectBar").hidden = !(DRIVE && state === "signedout" && db);
  }

  window.addEventListener("beforeunload", (ev) => {
    if (DRIVE && queue.length) { ev.preventDefault(); ev.returnValue = ""; }
  });
  window.addEventListener("online", () => flush());

  const arr = (v) => [].concat(v || []).filter(Boolean);
  function normalizeProblem(p) {
    return {
      id: p.id || uid("q"), title: p.title || "(untitled)",
      modules: arr(p.modules), tcodes: arr(p.tcodes), tables: arr(p.tables), tags: arr(p.tags),
      problem: p.problem || "", cause: p.cause || "", solution: p.solution || "",
      notes: p.notes || "", code: p.code || "",
      created: p.created || today(), updated: p.updated || today(),
    };
  }
  function normalizeGuide(g) {
    return {
      id: g.id || uid("g"), title: g.title || "(untitled)",
      modules: arr(g.modules), tcodes: arr(g.tcodes), tables: arr(g.tables), tags: arr(g.tags),
      purpose: g.purpose || "", steps: g.steps || "", notes: g.notes || "", code: g.code || "",
      created: g.created || today(), updated: g.updated || today(),
    };
  }
  function normalizeRef(r) {
    return {
      id: r.id || uid("r"), kind: r.kind === "table" ? "table" : "tcode",
      code: String(r.code || "").toUpperCase(), description: r.description || "", notes: r.notes || "",
    };
  }
  function normalizeDb(d) {
    const projects = arr(d.projects).map((p) => ({
      id: p.id || uid("p"), name: p.name || "Project", description: p.description || "",
      problems: arr(p.problems).map(normalizeProblem),
      refs: arr(p.refs).map(normalizeRef).filter((r) => r.code),
    }));
    if (!projects.length) return seed();
    const active = projects.some((p) => p.id === d.activeProjectId) ? d.activeProjectId : projects[0].id;
    return { projects, activeProjectId: active, guides: arr(d.guides).map(normalizeGuide) };
  }

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const splitList = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  // Local date as YYYY-MM-DD (toISOString would give the UTC date, which is wrong around midnight).
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const lines = (s) => String(s || "").split("\n").map((l) => l.trim()).filter(Boolean);
  function uid(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.toast.classList.remove("show"), 2200);
  }

  // ---------- search ----------
  function tokens(q) {
    return q.toLowerCase().replace(/[“”"]/g, " ").split(/[\s,;]+/)
      .map((t) => t.replace(/^[^\w/]+|[^\w/]+$/g, ""))
      .filter((t) => t && !STOP.has(t));
  }

  // Generic scorer: `codes` are exact-match identifiers, `strong` is title-like text, `weak` is body text.
  function scoreFields({ codes, strong, tags = "", weak }, toks) {
    if (!toks.length) return 1;
    codes = codes.map((c) => c.toLowerCase());
    strong = strong.toLowerCase(); tags = tags.toLowerCase(); weak = weak.toLowerCase();
    let total = 0, matched = 0;
    for (const t of toks) {
      let s = 0;
      if (codes.includes(t)) s += 12;
      else if (t.length >= 3 && codes.some((c) => c.startsWith(t))) s += 6;
      if (strong.includes(t)) s += 5;
      if (tags.includes(t)) s += 3;
      if (weak.includes(t)) s += 1.5;
      if (!s) {
        for (const syn of SYNONYMS[t] || []) {
          if (codes.includes(syn)) s += 4;
          if (strong.includes(syn) || tags.includes(syn)) s += 2;
          else if (weak.includes(syn)) s += 0.8;
        }
      }
      if (s) matched++;
      total += s;
    }
    return matched ? total * (matched / toks.length) : 0;
  }

  const scoreProblem = (p, toks) => scoreFields({
    codes: [...p.tcodes, ...p.tables],
    strong: p.title,
    tags: p.tags.join(" "),
    weak: [p.problem, p.cause, p.solution, p.notes, p.code, p.modules.join(" ")].join(" "),
  }, toks);

  const scoreGuide = (g, toks) => scoreFields({
    codes: [...g.tcodes, ...g.tables],
    strong: g.title,
    tags: g.tags.join(" "),
    weak: [g.purpose, g.steps, g.notes, g.code, g.modules.join(" ")].join(" "),
  }, toks);

  const scoreRef = (r, toks) => scoreFields({
    codes: [r.code], strong: r.description, weak: r.notes,
  }, toks);

  function highlight(text, toks) {
    const out = esc(text);
    const words = toks.filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
    if (!words.length) return out;
    const re = new RegExp("(" + words.map((w) => esc(w).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|") + ")", "gi");
    return out.replace(re, "<mark>$1</mark>");
  }

  // ---------- render: shell ----------
  function render() {
    const p = project();
    const inGuides = view === "guides";
    document.body.classList.toggle("guides-view", inGuides);

    el.projectList.innerHTML = db.projects.map((x) => `
      <li data-project="${x.id}" class="${!inGuides && x.id === p.id ? "active" : ""}" title="${esc(x.description)}">
        <span class="pname">${esc(x.name)}</span><span class="count">${x.problems.length}</span>
      </li>`).join("");
    $("#guidesNav").classList.toggle("active", inGuides);
    $("#guidesCount").textContent = db.guides.length;

    // Same projects as buttons in the header, for narrow windows where the sidebar is hidden.
    $("#projectPills").innerHTML = db.projects.map((x) =>
      `<button class="pill ${!inGuides && x.id === p.id ? "active" : ""}" data-project="${x.id}">${esc(x.name)}
         <span class="count">${x.problems.length}</span></button>`).join("") +
      `<button class="pill ${inGuides ? "active" : ""}" data-guides>📘 Guides <span class="count">${db.guides.length}</span></button>` +
      `<button class="pill add" data-add-project title="Add project">+</button>`;

    const items = inGuides ? db.guides : p.problems;
    const mods = new Map();
    for (const q of items) for (const m of q.modules) mods.set(m, (mods.get(m) || 0) + 1);
    if (moduleFilter && !mods.has(moduleFilter)) moduleFilter = null;
    el.moduleFilter.innerHTML =
      `<li data-module="" class="${!moduleFilter ? "active" : ""}"><span>All modules</span><span class="count">${items.length}</span></li>` +
      [...mods.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m, c]) =>
        `<li data-module="${esc(m)}" class="${moduleFilter === m ? "active" : ""}"><span>${esc(m)}</span><span class="count">${c}</span></li>`).join("");

    if (inGuides) {
      el.projectName.textContent = "📘 How-to guides";
      el.projectDesc.textContent = "Step-by-step instructions you can use in any project.";
      document.title = "How-to guides · SAP Brain";
      el.problemsView.hidden = false;
      el.refsView.hidden = true;
      el.refKindFilter.hidden = true;
      el.search.placeholder = "Search guides: keywords or transaction…  e.g. “job”, SM36, “who changed”";
      renderMain();
      return;
    }

    el.projectName.textContent = p.name;
    el.projectDesc.textContent = p.description;
    el.countProblems.textContent = p.problems.length;
    el.countRefs.textContent = p.refs.length;
    document.title = `${p.name} · SAP Brain`;

    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    el.problemsView.hidden = tab !== "problems";
    el.refsView.hidden = tab !== "refs";
    el.refKindFilter.hidden = tab !== "refs";
    el.refKindFilter.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.kind === refKind));
    el.search.placeholder = tab === "problems"
      ? `Search ${p.name}: keywords, error text, T-code or table…  e.g. “billing not posted”, VKOA`
      : `Search transactions & tables in ${p.name}…  e.g. VBRK, “credit”, “posting period”`;

    renderMain();
  }

  // Re-draws only the list and detail (or the table) of the current view.
  function renderMain() {
    if (view === "guides") { renderGuideList(); renderGuideDetail(); }
    else if (tab === "problems") { renderList(); renderDetail(); }
    else renderRefs();
  }

  function showGuides(selectId = null) {
    view = "guides";
    document.querySelector(".content").classList.toggle("show-detail", !!selectId);
    moduleFilter = null; query = ""; el.search.value = "";
    selectedId = selectId;
    render();
  }

  // ---------- render: problems ----------
  function computeVisible() {
    const toks = tokens(query);
    visible = project().problems
      .filter((q) => !moduleFilter || q.modules.includes(moduleFilter))
      .map((q) => ({ q, s: scoreProblem(q, toks) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => toks.length ? b.s - a.s : b.q.updated.localeCompare(a.q.updated))
      .map((x) => x.q);
    return toks;
  }

  function renderList() {
    const toks = computeVisible();
    const total = project().problems.length;
    el.count.textContent = query
      ? `${visible.length} of ${total} matching “${query}”`
      : `${visible.length} solved ${visible.length === 1 ? "problem" : "problems"}`;
    if (!visible.length) {
      el.list.innerHTML = total
        ? `<li class="empty">Nothing found.<br>Try a T-code, a table, or fewer words.</li>`
        : `<li class="empty">No problems in this project yet.<br>Press <kbd>N</kbd> to write down the first one.</li>`;
      selectedId = null;
      return;
    }
    if (!visible.some((q) => q.id === selectedId)) selectedId = visible[0].id;
    el.list.innerHTML = visible.map((q) => `
      <li data-id="${q.id}" class="${q.id === selectedId ? "active" : ""}">
        <div class="entry-title">${highlight(q.title, toks)}</div>
        <div class="entry-meta">
          ${q.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${q.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`).join("");
  }

  function sectionHTML(cls, title, text, asSteps) {
    if (!String(text || "").trim()) return "";
    const ls = lines(text);
    const body = asSteps && ls.length > 1
      ? `<ol>${ls.map((l) => `<li>${esc(l)}</li>`).join("")}</ol>`
      : `<p>${esc(text)}</p>`;
    return `<div class="section ${cls}"><h3>${title}</h3>${body}</div>`;
  }

  function renderDetail() {
    const p = project();
    const q = p.problems.find((x) => x.id === selectedId);
    if (!q || !visible.includes(q)) {
      el.detail.innerHTML = `<div class="empty">Select a problem, or press <kbd>N</kbd> to add one.</div>`;
      return;
    }
    const refLines = (codes) => codes.length
      ? codes.map((c) => {
          const r = p.refs.find((x) => x.code === c.toUpperCase());
          return `<div class="ref-line" data-ref="${esc(c)}" title="Open in Transactions & tables">
                    <span class="chip code">${esc(c)}</span>
                    <span class="ref-desc">${r && r.description ? esc(r.description) : ""}</span></div>`;
        }).join("")
      : `<span class="chip">—</span>`;

    const shared = new Set([...q.tables, ...q.tcodes]);
    const related = p.problems
      .filter((x) => x.id !== q.id)
      .map((x) => ({ x, n: [...x.tables, ...x.tcodes].filter((c) => shared.has(c)).length }))
      .filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);

    el.detail.innerHTML = `
      <button class="btn ghost small back-btn" id="backBtn">← Back to list</button>
      <div class="detail-head">
        <h1>${esc(q.title)}</h1>
        <div class="detail-actions">
          <button class="btn small" id="copyNoteBtn" title="Markdown for a ticket or handover">Copy as ticket note</button>
          <button class="btn small" id="editBtn">Edit <kbd>E</kbd></button>
        </div>
      </div>
      <div class="detail-meta">
        ${q.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
        ${q.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join("")}
      </div>
      <div class="refs">
        <div class="ref-box"><h4>Transactions</h4>${refLines(q.tcodes)}</div>
        <div class="ref-box"><h4>Tables</h4>${refLines(q.tables)}</div>
      </div>
      ${guidesFor(q)}
      ${sectionHTML("symptom", "Problem", q.problem)}
      ${sectionHTML("cause", "Root cause", q.cause)}
      ${sectionHTML("fix", "How I solved it", q.solution, true)}
      ${sectionHTML("", "Notes", q.notes, true)}
      ${q.code ? `<div class="section"><h3>Code / query</h3><div class="code-wrap">
          <button class="btn small" id="copyCodeBtn">Copy</button><pre>${esc(q.code)}</pre></div></div>` : ""}
      ${related.length ? `<div class="related"><h3>Related problems (same transactions / tables)</h3>
          ${related.map((r) => `<a data-id="${r.x.id}">${esc(r.x.title)}</a>`).join("")}</div>` : ""}
      <div class="stamp">Created ${esc(q.created)} · Updated ${esc(q.updated)}</div>`;
  }

  function selectProblem(id) {
    selectedId = id;
    document.querySelector(".content").classList.add("show-detail");
    renderMain();
    el.list.querySelector("li.active")?.scrollIntoView({ block: "nearest" });
  }

  // ---------- render: how-to guides ----------
  const sharesCode = (a, b) => [...a.tcodes, ...a.tables].some((c) => b.tcodes.includes(c) || b.tables.includes(c));

  // "📘 How-to guides" box shown in a problem that uses the same transactions or tables.
  function guidesFor(q) {
    const list = db.guides.filter((g) => sharesCode(q, g));
    if (!list.length) return "";
    return `<div class="section steps guide-links"><h3>📘 How-to guides</h3>
      ${list.map((g) => `<a data-guide="${g.id}">${esc(g.title)}</a>`).join("")}</div>`;
  }

  function renderGuideList() {
    const toks = tokens(query);
    visible = db.guides
      .filter((g) => !moduleFilter || g.modules.includes(moduleFilter))
      .map((g) => ({ g, s: scoreGuide(g, toks) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => toks.length ? b.s - a.s : a.g.title.localeCompare(b.g.title))
      .map((x) => x.g);
    const total = db.guides.length;
    el.count.textContent = query
      ? `${visible.length} of ${total} matching “${query}”`
      : `${visible.length} ${visible.length === 1 ? "guide" : "guides"}`;
    if (!visible.length) {
      el.list.innerHTML = total
        ? `<li class="empty">Nothing found.<br>Try a transaction or fewer words.</li>`
        : `<li class="empty">No guides yet.<br>Press <kbd>N</kbd> to write your first how-to.</li>`;
      selectedId = null;
      return;
    }
    if (!visible.some((g) => g.id === selectedId)) selectedId = visible[0].id;
    el.list.innerHTML = visible.map((g) => `
      <li data-id="${g.id}" class="${g.id === selectedId ? "active" : ""}">
        <div class="entry-title">📘 ${highlight(g.title, toks)}</div>
        <div class="entry-meta">
          ${g.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${g.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`).join("");
  }

  function renderGuideDetail() {
    const g = db.guides.find((x) => x.id === selectedId);
    if (!g || !visible.includes(g)) {
      el.detail.innerHTML = `<div class="empty">Select a guide, or press <kbd>N</kbd> to add one.</div>`;
      return;
    }
    // Descriptions come from any project's Transactions & tables list.
    const describe = (c) => {
      for (const p of db.projects) {
        const r = p.refs.find((x) => x.code === c.toUpperCase() && x.description);
        if (r) return r.description;
      }
      return "";
    };
    const refLines = (codes) => codes.length
      ? codes.map((c) => `<div class="ref-line" data-ref="${esc(c)}" title="Find guides with ${esc(c)}">
          <span class="chip code">${esc(c)}</span><span class="ref-desc">${esc(describe(c))}</span></div>`).join("")
      : `<span class="chip">—</span>`;

    const relatedProblems = [];
    for (const p of db.projects) for (const q of p.problems) if (sharesCode(g, q)) relatedProblems.push({ p, q });

    el.detail.innerHTML = `
      <button class="btn ghost small back-btn" id="backBtn">← Back to list</button>
      <div class="detail-head">
        <h1>📘 ${esc(g.title)}</h1>
        <div class="detail-actions">
          <button class="btn small" id="copyNoteBtn" title="Copy the steps to send or paste">Copy steps</button>
          <button class="btn small" id="editBtn">Edit <kbd>E</kbd></button>
        </div>
      </div>
      <div class="detail-meta">
        ${g.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
        ${g.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join("")}
      </div>
      <div class="refs">
        <div class="ref-box"><h4>Transactions</h4>${refLines(g.tcodes)}</div>
        <div class="ref-box"><h4>Tables</h4>${refLines(g.tables)}</div>
      </div>
      ${sectionHTML("", "When to use", g.purpose)}
      ${sectionHTML("steps", "Steps", g.steps, true)}
      ${sectionHTML("", "Notes / tips", g.notes, true)}
      ${g.code ? `<div class="section"><h3>Code / query</h3><div class="code-wrap">
          <button class="btn small" id="copyCodeBtn">Copy</button><pre>${esc(g.code)}</pre></div></div>` : ""}
      ${relatedProblems.length ? `<div class="related"><h3>Problems that use the same transactions / tables</h3>
          ${relatedProblems.slice(0, 8).map(({ p, q }) =>
            `<a data-problem="${q.id}" data-project="${p.id}">${esc(q.title)}<span class="proj">${esc(p.name)}</span></a>`).join("")}</div>` : ""}
      <div class="stamp">Created ${esc(g.created)} · Updated ${esc(g.updated)}</div>`;
  }

  function guideNote(g) {
    const steps = lines(g.steps).map((l, i) => `${i + 1}. ${l}`).join("\n");
    const parts = [`### ${g.title}`];
    if (g.purpose) parts.push(g.purpose);
    if (g.tcodes.length) parts.push(`**Transactions:** ${g.tcodes.join(", ")}`);
    if (steps) parts.push(`**Steps**\n${steps}`);
    if (g.notes) parts.push(`**Notes**\n${g.notes}`);
    if (g.code) parts.push("```\n" + g.code + "\n```");
    return parts.join("\n\n");
  }

  // ---------- render: transactions & tables ----------
  let flashCode = null;
  function renderRefs() {
    const p = project();
    const toks = tokens(query);
    const usage = (code) => p.problems.filter((q) => [...q.tcodes, ...q.tables].some((c) => c.toUpperCase() === code)).length;
    const rows = p.refs
      .filter((r) => !refKind || r.kind === refKind)
      .map((r) => ({ r, s: scoreRef(r, toks) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => toks.length ? b.s - a.s : (a.r.kind.localeCompare(b.r.kind) || a.r.code.localeCompare(b.r.code)))
      .map((x) => x.r);

    const nT = p.refs.filter((r) => r.kind === "tcode").length;
    el.refCount.textContent = query
      ? `${rows.length} of ${p.refs.length} matching “${query}”`
      : `${nT} transactions · ${p.refs.length - nT} tables`;

    if (!rows.length) {
      el.refRows.innerHTML = `<tr><td colspan="5" class="empty">${p.refs.length
        ? "Nothing found. Try another keyword."
        : "No transactions or tables yet. Press <kbd>N</kbd> to add one."}</td></tr>`;
      return;
    }
    el.refRows.innerHTML = rows.map((r) => {
      const n = usage(r.code);
      return `<tr data-ref-id="${r.id}" class="${r.code === flashCode ? "flash" : ""}">
        <td><span class="kind ${r.kind}">${r.kind === "tcode" ? "Transaction" : "Table"}</span></td>
        <td class="code-cell">${highlight(r.code, toks)}</td>
        <td>${r.description ? highlight(r.description, toks) : `<span class="missing">Add a description…</span>`}</td>
        <td class="notes-cell">${highlight(r.notes, toks)}</td>
        <td>${n ? `<a class="used-link" data-used="${esc(r.code)}">${n} ${n === 1 ? "problem" : "problems"}</a>` : `<span class="missing">—</span>`}</td>
      </tr>`;
    }).join("");
    if (flashCode) {
      el.refRows.querySelector("tr.flash")?.scrollIntoView({ block: "center" });
      flashCode = null;
    }
  }

  // Make sure every code used in a problem exists in the project's list.
  function syncRefs(p, q) {
    let added = 0;
    for (const [kind, codes] of [["tcode", q.tcodes], ["table", q.tables]]) {
      for (const code of codes) {
        if (!p.refs.some((r) => r.code === code)) {
          p.refs.push(normalizeRef({ kind, code }));
          added++;
        }
      }
    }
    return added;
  }

  // ---------- switching ----------
  function setTab(t, q = "") {
    tab = t;
    query = q; el.search.value = q;
    render();
  }

  function switchProject(id) {
    db.activeProjectId = id;
    view = "project";
    document.querySelector(".content").classList.remove("show-detail");
    moduleFilter = null; selectedId = null; query = ""; el.search.value = "";
    commit(); render();
  }

  // ---------- ticket note ----------
  function ticketNote(q) {
    const steps = (s) => lines(s).map((l, i) => `${i + 1}. ${l}`).join("\n");
    const parts = [`### ${q.title}`, `**Project:** ${project().name} · **Modules:** ${q.modules.join(", ") || "—"}`];
    if (q.problem) parts.push(`**Problem**\n${q.problem}`);
    if (q.cause) parts.push(`**Root cause**\n${q.cause}`);
    if (q.solution) parts.push(`**Resolution**\n${steps(q.solution)}`);
    if (q.notes) parts.push(`**Notes**\n${q.notes}`);
    if (q.tcodes.length) parts.push(`**Transactions:** ${q.tcodes.join(", ")}`);
    if (q.tables.length) parts.push(`**Tables:** ${q.tables.join(", ")}`);
    if (q.code) parts.push("```\n" + q.code + "\n```");
    return parts.join("\n\n");
  }

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast("Couldn't access the clipboard"); }
  }

  // ---------- dialogs ----------
  function wireDialog(dlg, form, onSave, onDelete) {
    form.addEventListener("submit", (ev) => { ev.preventDefault(); onSave(); });
    form.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); onSave(); }
    });
    form.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dlg.close()));
    form.querySelector("[data-delete]").addEventListener("click", onDelete);
  }

  // Problem dialog
  let editingProblem = null;
  function openProblem(q) {
    editingProblem = q ? q.id : null;
    const f = el.problemForm.elements;
    $("#problemDlgTitle").textContent = q ? "Edit problem" : `New problem in ${project().name}`;
    el.problemForm.querySelector("[data-delete]").style.visibility = q ? "visible" : "hidden";
    f.title.value = q ? q.title : query;
    f.modules.value = (q ? q.modules : moduleFilter ? [moduleFilter] : []).join(", ");
    f.tcodes.value = (q?.tcodes || []).join(", ");
    f.tables.value = (q?.tables || []).join(", ");
    f.tags.value = (q?.tags || []).join(", ");
    for (const k of ["problem", "cause", "solution", "notes", "code"]) f[k].value = q?.[k] || "";
    el.problemDlg.showModal();
    f.title.focus();
  }

  wireDialog(el.problemDlg, el.problemForm, () => {
    const f = el.problemForm.elements;
    if (!f.title.value.trim()) { f.title.focus(); return; }
    const p = project();
    const up = (s) => [...new Set(splitList(s).map((x) => x.toUpperCase()))];
    const data = {
      title: f.title.value.trim(),
      modules: up(f.modules.value), tcodes: up(f.tcodes.value), tables: up(f.tables.value),
      tags: splitList(f.tags.value).map((x) => x.toLowerCase()),
      problem: f.problem.value.trim(), cause: f.cause.value.trim(), solution: f.solution.value.trim(),
      notes: f.notes.value.trim(), code: f.code.value.replace(/\s+$/, ""),
      updated: today(),
    };
    let q;
    if (editingProblem) {
      q = Object.assign(p.problems.find((x) => x.id === editingProblem), data);
    } else {
      q = normalizeProblem({ id: uid("q"), created: today(), ...data });
      p.problems.unshift(q);
      query = ""; el.search.value = ""; moduleFilter = null;
    }
    const added = syncRefs(p, q);
    selectedId = q.id;
    commit(["problem", p, q], ...(added ? [["refs", p]] : []));
    el.problemDlg.close(); render();
    toast(added ? `Saved. ${added} new ${added === 1 ? "code" : "codes"} added to Transactions & tables` : "Saved");
  }, () => {
    const p = project();
    const q = p.problems.find((x) => x.id === editingProblem);
    if (!q || !confirm(`Delete “${q.title}”?` + (DRIVE
      ? " It goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone (unless you exported a backup)."))) return;
    p.problems = p.problems.filter((x) => x.id !== q.id);
    q.deleted = true;
    selectedId = null; commit(["trashProblem", p, q]); el.problemDlg.close(); render(); toast("Deleted");
  });

  // How-to guide dialog
  let editingGuide = null;
  function openGuide(g) {
    editingGuide = g ? g.id : null;
    const f = el.guideForm.elements;
    $("#guideDlgTitle").textContent = g ? "Edit how-to guide" : "New how-to guide";
    el.guideForm.querySelector("[data-delete]").style.visibility = g ? "visible" : "hidden";
    f.title.value = g ? g.title : query;
    f.modules.value = (g ? g.modules : moduleFilter ? [moduleFilter] : []).join(", ");
    f.tcodes.value = (g?.tcodes || []).join(", ");
    f.tables.value = (g?.tables || []).join(", ");
    f.tags.value = (g?.tags || []).join(", ");
    for (const k of ["purpose", "steps", "notes", "code"]) f[k].value = g?.[k] || "";
    el.guideDlg.showModal();
    f.title.focus();
  }

  wireDialog(el.guideDlg, el.guideForm, () => {
    const f = el.guideForm.elements;
    if (!f.title.value.trim()) { f.title.focus(); return; }
    const up = (s) => [...new Set(splitList(s).map((x) => x.toUpperCase()))];
    const data = {
      title: f.title.value.trim(),
      modules: up(f.modules.value), tcodes: up(f.tcodes.value), tables: up(f.tables.value),
      tags: splitList(f.tags.value).map((x) => x.toLowerCase()),
      purpose: f.purpose.value.trim(), steps: f.steps.value.trim(), notes: f.notes.value.trim(),
      code: f.code.value.replace(/\s+$/, ""),
      updated: today(),
    };
    let g;
    if (editingGuide) {
      g = Object.assign(db.guides.find((x) => x.id === editingGuide), data);
    } else {
      g = normalizeGuide({ id: uid("g"), created: today(), ...data });
      db.guides.unshift(g);
      query = ""; el.search.value = ""; moduleFilter = null;
    }
    selectedId = g.id;
    commit(["guide", null, g]);
    el.guideDlg.close(); render(); toast("Saved");
  }, () => {
    const g = db.guides.find((x) => x.id === editingGuide);
    if (!g || !confirm(`Delete the guide “${g.title}”?` + (DRIVE
      ? " It goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone (unless you exported a backup)."))) return;
    db.guides = db.guides.filter((x) => x.id !== g.id);
    g.deleted = true;
    selectedId = null; commit(["trashGuide", null, g]); el.guideDlg.close(); render(); toast("Deleted");
  });

  // Transaction / table dialog
  let editingRef = null;
  function openRef(r, preset = {}) {
    editingRef = r ? r.id : null;
    const f = el.refForm.elements;
    $("#refDlgTitle").textContent = r ? `Edit ${r.code}` : "New transaction or table";
    el.refForm.querySelector("[data-delete]").style.visibility = r ? "visible" : "hidden";
    f.kind.value = r?.kind || preset.kind || refKind || "tcode";
    f.code.value = r?.code || preset.code || "";
    f.description.value = r?.description || "";
    f.notes.value = r?.notes || "";
    el.refDlg.showModal();
    (r || preset.code ? f.description : f.code).focus();
  }

  wireDialog(el.refDlg, el.refForm, () => {
    const f = el.refForm.elements;
    const code = f.code.value.trim().toUpperCase();
    if (!code) { f.code.focus(); return; }
    const p = project();
    const dup = p.refs.find((r) => r.code === code && r.id !== editingRef);
    if (dup) { toast(`${code} is already in this project`); return; }
    const data = { kind: f.kind.value, code, description: f.description.value.trim(), notes: f.notes.value.trim() };
    if (editingRef) Object.assign(p.refs.find((r) => r.id === editingRef), data);
    else p.refs.push(normalizeRef(data));
    flashCode = code;
    commit(["refs", p]); el.refDlg.close(); render(); toast("Saved");
  }, () => {
    const p = project();
    const r = p.refs.find((x) => x.id === editingRef);
    if (!r || !confirm(`Remove ${r.code} from this project's list? Problems that mention it keep the code.`)) return;
    p.refs = p.refs.filter((x) => x.id !== r.id);
    commit(["refs", p]); el.refDlg.close(); render(); toast("Removed");
  });

  // Project dialog
  let editingProject = null;
  function openProject(p) {
    editingProject = p ? p.id : null;
    const f = el.projectForm.elements;
    $("#projectDlgTitle").textContent = p ? "Rename project" : "New project";
    el.projectForm.querySelector("[data-delete]").style.visibility = p && db.projects.length > 1 ? "visible" : "hidden";
    f.name.value = p?.name || "";
    f.description.value = p?.description || "";
    el.projectDlg.showModal();
    f.name.focus(); f.name.select();
  }

  wireDialog(el.projectDlg, el.projectForm, () => {
    const f = el.projectForm.elements;
    const name = f.name.value.trim();
    if (!name) { f.name.focus(); return; }
    if (editingProject) {
      const p = db.projects.find((x) => x.id === editingProject);
      Object.assign(p, { name, description: f.description.value.trim() });
      commit(["project", p], ["refs", p]); el.projectDlg.close(); render();
    } else {
      const p = { id: uid("p"), name, description: f.description.value.trim(), problems: [], refs: [] };
      db.projects.push(p);
      commit(["project", p], ["refs", p]);
      el.projectDlg.close(); switchProject(p.id);
    }
    toast("Saved");
  }, () => {
    const p = db.projects.find((x) => x.id === editingProject);
    if (!p || db.projects.length < 2) return;
    if (!confirm(`Delete project “${p.name}” with its ${p.problems.length} problems and ${p.refs.length} transactions/tables?` + (DRIVE
      ? " The project folder goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone."))) return;
    db.projects = db.projects.filter((x) => x.id !== p.id);
    p.deleted = true;
    commit(["trashProject", p]);
    el.projectDlg.close(); switchProject(db.projects[0].id); toast("Project deleted");
  });

  // ---------- events ----------
  el.search.addEventListener("input", () => {
    query = el.search.value.trim();
    renderMain();
  });

  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  el.refKindFilter.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    refKind = b.dataset.kind; renderRefs(); render();
  });

  el.projectList.addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-project]");
    if (li) switchProject(li.dataset.project);
  });
  el.projectList.addEventListener("dblclick", (ev) => {
    const li = ev.target.closest("li[data-project]");
    if (li) openProject(db.projects.find((p) => p.id === li.dataset.project));
  });
  $("#addProjectBtn").addEventListener("click", () => openProject(null));
  $("#guidesNav").addEventListener("click", () => showGuides());
  $("#projectPills").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-add-project")) openProject(null);
    else if (b.hasAttribute("data-guides")) showGuides();
    else switchProject(b.dataset.project);
  });
  $("#editProjectBtn").addEventListener("click", () => openProject(project()));

  el.moduleFilter.addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-module]"); if (!li) return;
    const m = li.dataset.module || null;
    moduleFilter = moduleFilter === m ? null : m;
    if (view === "project" && tab !== "problems") tab = "problems";
    render();
  });

  el.list.addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-id]");
    if (li) selectProblem(li.dataset.id);
  });

  el.detail.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t.closest("#backBtn")) { document.querySelector(".content").classList.remove("show-detail"); return; }

    // Links between guides and problems work in both views.
    const toGuide = t.closest("[data-guide]");
    if (toGuide) { showGuides(toGuide.dataset.guide); return; }
    const toProblem = t.closest("[data-problem]");
    if (toProblem) {
      switchProject(toProblem.dataset.project);
      tab = "problems"; selectedId = toProblem.dataset.problem;
      document.querySelector(".content").classList.add("show-detail");
      render(); return;
    }

    if (view === "guides") {
      const g = db.guides.find((x) => x.id === selectedId);
      if (t.closest("#editBtn")) openGuide(g);
      else if (t.closest("#copyNoteBtn")) copy(guideNote(g), "Steps copied");
      else if (t.closest("#copyCodeBtn")) copy(g.code, "Code copied");
      else if (t.closest(".ref-line")) { query = el.search.value = t.closest(".ref-line").dataset.ref; renderMain(); }
      return;
    }

    const q = project().problems.find((x) => x.id === selectedId);
    if (t.closest("#editBtn")) openProblem(q);
    else if (t.closest("#copyNoteBtn")) copy(ticketNote(q), "Ticket note copied as Markdown");
    else if (t.closest("#copyCodeBtn")) copy(q.code, "Code copied");
    else if (t.closest(".ref-line")) {
      const code = t.closest(".ref-line").dataset.ref.toUpperCase();
      refKind = ""; flashCode = code;
      setTab("refs", code);
    } else if (t.closest(".related a")) {
      query = ""; el.search.value = ""; moduleFilter = null;
      selectedId = t.closest("a").dataset.id; render();
    }
  });

  el.refRows.addEventListener("click", (ev) => {
    const used = ev.target.closest("[data-used]");
    if (used) { moduleFilter = null; setTab("problems", used.dataset.used); return; }
    const tr = ev.target.closest("tr[data-ref-id]");
    if (tr) openRef(project().refs.find((r) => r.id === tr.dataset.refId));
  });

  $("#newBtn").addEventListener("click", () =>
    view === "guides" ? openGuide(null) : tab === "problems" ? openProblem(null) : openRef(null));

  $("#exportBtn").addEventListener("click", () => {
    const clean = JSON.stringify(db, (k, v) => (k === "drive" || k === "driveId" || k === "deleted" ? undefined : v), 2);
    const blob = new Blob([clean], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `sap-brain-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("#importInput").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.projects)) throw new Error("bad file");
      const incoming = normalizeDb(data);
      if (DRIVE) {
        const total = incoming.projects.reduce((n, p) => n + p.problems.length, 0);
        if (!confirm(`Add ${incoming.projects.length} projects with ${total} problems and ${incoming.guides.length} guides from this backup to your Google Drive?`)) return;
        for (const g of incoming.guides) {
          g.id = uid("g");
          db.guides.push(g);
          commit(["guide", null, g]);
        }
        for (const p of incoming.projects) {
          p.id = uid("p");
          if (db.projects.some((x) => x.name === p.name)) p.name += " (imported)";
          db.projects.push(p);
          commit(["project", p], ["refs", p], ...p.problems.map((q) => ["problem", p, q]));
        }
        render(); toast("Importing… watch the save status at the top");
        return;
      }
      if (!confirm(`Replace all current data with this backup (${data.projects.length} projects)?`)) return;
      db = incoming; selectedId = null; query = ""; el.search.value = "";
      commit(); render(); toast("Backup imported");
    } catch { toast("That file isn't a SAP Brain backup"); }
    finally { ev.target.value = ""; }
  });

  $("#resetBtn").addEventListener("click", () => {
    if (!confirm("Replace everything with the sample data? Export a backup first if you want to keep yours.")) return;
    db = seed(); selectedId = null; query = ""; el.search.value = ""; moduleFilter = null;
    commit(); render();
  });

  document.addEventListener("keydown", (ev) => {
    if (document.querySelector("dialog[open]")) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (ev.key === "Escape" && document.activeElement === el.search) {
      el.search.value = query = ""; el.search.blur(); render(); return;
    }
    if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) {
      if (ev.key === "ArrowDown" && document.activeElement === el.search && listView()) {
        ev.preventDefault(); el.search.blur(); move(1);
      }
      return;
    }
    if (ev.key === "/") { ev.preventDefault(); el.search.focus(); el.search.select(); }
    else if (ev.key === "n") { ev.preventDefault(); $("#newBtn").click(); }
    else if (ev.key === "e" && view === "guides" && selectedId) {
      ev.preventDefault(); openGuide(db.guides.find((x) => x.id === selectedId));
    }
    else if (ev.key === "e" && tab === "problems" && selectedId) {
      ev.preventDefault(); openProblem(project().problems.find((x) => x.id === selectedId));
    }
    else if (view === "project" && (ev.key === "1" || ev.key === "2")) { setTab(ev.key === "1" ? "problems" : "refs"); }
    else if (listView() && (ev.key === "ArrowDown" || ev.key === "j")) { ev.preventDefault(); move(1); }
    else if (listView() && (ev.key === "ArrowUp" || ev.key === "k")) { ev.preventDefault(); move(-1); }
  });

  const listView = () => view === "guides" || tab === "problems";

  function move(d) {
    if (!visible.length) return;
    const i = visible.findIndex((q) => q.id === selectedId);
    selectProblem(visible[Math.max(0, Math.min(visible.length - 1, i + d))].id);
  }

  // ---------- start-up ----------
  // Turns what was read from Drive into the app's data.
  function fromDrive(result) {
    rootId = result.rootId;
    driveMeta.rootId = result.rootId;
    driveMeta.guidesId = result.guidesId;
    const guides = result.guides.map((g) => ({ ...normalizeGuide(g), id: g.driveId, driveId: g.driveId }));
    const projects = result.projects.map((p) => ({
      id: p.drive.folderId, name: p.name, description: p.description, drive: p.drive,
      problems: p.problems.map((q) => ({ ...normalizeProblem(q), id: q.driveId, driveId: q.driveId })),
      refs: p.refs.map(normalizeRef).filter((r) => r.code),
    }));
    // New items get Drive ids once saved, so match the open project by its folder id.
    const prev = db && db.projects.find((x) => x.id === db.activeProjectId);
    const wanted = prev?.drive?.folderId || prev?.id || localStorage.getItem(ACTIVE_KEY);
    return { projects, guides, activeProjectId: projects.some((p) => p.id === wanted) ? wanted : projects[0]?.id };
  }

  async function loadFromDrive() {
    const status = $("#signinStatus");
    const result = await SapDrive.loadAll((msg) => { status.textContent = msg; });
    db = fromDrive(result);
    lastLoad = Date.now();
    if (!db.projects.length) {
      // First time: start with two empty projects.
      for (const name of ["Project 1", "Project 2"]) {
        const p = { id: uid("p"), name, description: "Rename me: click Rename next to the project name", problems: [], refs: [] };
        db.projects.push(p);
        commit(["project", p], ["refs", p]);
      }
      db.activeProjectId = db.projects[0].id;
      toast("Created a “SAP Brain” folder in your Google Drive");
    }
    if (!driveMeta.guidesId && !db.guides.length) {
      // First time with how-to guides: start with one example to show the format.
      const example = normalizeGuide({ ...structuredClone(window.SEED_DATA.guides[0]), id: uid("g"), created: today(), updated: today() });
      db.guides.push(example);
      commit(["guide", null, example]);
    }
  }

  async function signInAndLoad() {
    const btn = $("#signinBtn"), status = $("#signinStatus");
    btn.disabled = true;
    status.className = "signin-status";
    status.textContent = "Waiting for Google sign-in…";
    try {
      await SapDrive.signIn();
      if (!db) await loadFromDrive();
      $("#signin").hidden = true;
      render();
      flush();
    } catch (e) {
      console.error(e);
      status.className = "signin-status error";
      status.textContent = e.message || String(e);
    } finally {
      btn.disabled = false;
    }
  }

  // Pull changes made on another computer when coming back to the app.
  async function reloadFromDrive(force) {
    if (!DRIVE || !db || queue.length || running || !SapDrive.hasToken()) return;
    if (document.querySelector("dialog[open]")) return;
    if (!force && Date.now() - lastLoad < 120000) return;
    try {
      setSync("saving");
      const openQ = (view === "guides" ? db.guides : project()?.problems || []).find((q) => q.id === selectedId);
      db = fromDrive(await SapDrive.loadAll());
      if (openQ?.driveId) selectedId = openQ.driveId;
      lastLoad = Date.now();
      setSync("saved");
      render();
      if (force) toast("Up to date with Google Drive");
    } catch (e) {
      if (e instanceof SapDrive.AuthError) setSync("signedout");
      else setSync("error", e.message);
    }
  }

  async function start() {
    document.body.classList.toggle("drive-mode", DRIVE);
    if (!DRIVE) {
      db = load();
      commit();
      render();
      setSync("local");
      return;
    }
    $("#signin").hidden = false;
    $("#signinBtn").addEventListener("click", signInAndLoad);
    $("#reconnectBtn").addEventListener("click", async () => {
      try { await SapDrive.signIn(); flush(); reloadFromDrive(false); }
      catch (e) { toast(e.message); }
    });
    $("#reloadBtn").addEventListener("click", () => reloadFromDrive(true));
    $("#signoutBtn").addEventListener("click", () => {
      if (queue.length && !confirm("Some changes are not saved to Google Drive yet. Sign out anyway and lose them?")) return;
      queue = [];
      SapDrive.signOut();
      location.reload();
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reloadFromDrive(false); });
    try {
      await SapDrive.init(CLIENT_ID);
      $("#signinBtn").disabled = false;
    } catch (e) {
      $("#signinStatus").className = "signin-status error";
      $("#signinStatus").textContent = e.message;
    }
  }

  start();
})();
