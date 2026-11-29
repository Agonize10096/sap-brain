(() => {
  "use strict";

  const STORE_KEY = "sapbrain.v2";
  const t = (text, vars) => SapI18n.t(text, vars);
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
  let view = "project";     // "project", "guides" or "library" (all transactions & tables)
  let libScope = null;      // library view: null = all, "std" = standard, or a project id
  let statusFilter = null;  // null, "open", "workaround", "solved"
  let everywhere = false;   // search all projects and guides at once
  let sortMode = localStorage.getItem("sapbrain.sort") || "best";
  let guideScope = null;    // guides view: null = all, "general", or a project key
  let collection = null;    // null, "fav" or "recent": cross-project lists in the sidebar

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
  const driveMeta = { rootId: null, guidesId: null, imagesId: null, libraryId: null };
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
      project: { key: "project:" + p?.id, run: async () => {
        if (p.deleted) return;
        await SapDrive.saveProject(rootId, p);
        const lasting = p.drive?.folderId;
        if (lasting && lasting !== p.id) {
          for (const g of db.guides) {
            if (g.projects.includes(p.id)) {
              g.projects = g.projects.map((k) => (k === p.id ? lasting : k));
              enqueue(["guide", null, g]);
            }
          }
        }
      } },
      refs: { key: "refs:" + p?.id, run: () => p.deleted ? null : SapDrive.saveRefs(p, refRowsForFile(p)) },
      library: { key: "library", run: () => SapDrive.saveLibrary(driveMeta, db.library) },
      problem: { key: "problem:" + q?.id, run: async () => {
        if (q.deleted || p.deleted) return;
        await uploadShots(q);
        await SapDrive.saveProblem(p, q);
      } },
      trashProblem: { key: "trash:" + q?.id, run: () => q.driveId ? SapDrive.trash(q.driveId) : null },
      trashProject: { key: "trash:" + p?.id, run: () => p.drive?.folderId ? SapDrive.trash(p.drive.folderId) : null },
      guide: { key: "guide:" + q?.id, run: async () => {
        if (q.deleted) return;
        // A project created moments ago only gets its lasting id when its folder is saved,
        // which happens earlier in this queue, so switch to that id now.
        q.projects = q.projects.map((k) => { const pr = projByKey(k); return pr ? projKey(pr) : k; });
        await uploadShots(q);
        await SapDrive.saveGuide(driveMeta, q);
      } },
      trashFile: { key: "trashfile:" + q?.id, run: () => SapDrive.trash(q.id) },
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
      local: t("Demo mode: saved in this browser only"),
      saved: t("✓ Saved to Google Drive"),
      saving: t("Saving to Google Drive…") + (n > 1 ? ` (${n})` : ""),
      error: t("Not saved yet: retrying") + (n ? " " + t("({n} waiting)", { n }) : ""),
      signedout: n ? t(n === 1 ? "Not connected: 1 change waiting" : "Not connected: {n} changes waiting", { n }) : t("Not connected to Google Drive"),
    }[state];
    s.textContent = text;
    s.className = "sync " + state;
    s.title = detail;
    $("#reconnectBar").hidden = !(DRIVE && state === "signedout" && db);
  }

  window.addEventListener("beforeunload", (ev) => {
    const dirtyDialog = document.querySelector("dialog[open][data-dirty]");
    if ((DRIVE && queue.length) || dirtyDialog) { ev.preventDefault(); ev.returnValue = ""; }
  });
  window.addEventListener("online", () => flush());

  const arr = (v) => [].concat(v || []).filter(Boolean);
  function normalizeProblem(p) {
    return {
      id: p.id || uid("q"), title: p.title || "(untitled)",
      modules: arr(p.modules), tcodes: arr(p.tcodes), tables: arr(p.tables), tags: arr(p.tags),
      problem: p.problem || "", cause: p.cause || "", solution: p.solution || "",
      notes: p.notes || "", code: p.code || "",
      ticket: p.ticket || "",
      status: STATUSES[p.status] ? p.status : "solved",
      solvedOn: p.solvedOn || p.created || today(),
      images: normImages(p.images),
      favorite: !!p.favorite,
      created: p.created || today(), updated: p.updated || today(),
    };
  }
  // Screenshots: { name, driveId } in Drive mode, { name, src: dataURL } in demo mode,
  // plus a temporary { blob } until a new one is uploaded.
  const normImages = (list) => arr(list).filter((i) => i && (i.driveId || i.src || i.blob)).map((i) => ({ ...i }));
  const STATUSES = { open: "Open", workaround: "Workaround", solved: "Solved" };
  function normalizeGuide(g) {
    return {
      id: g.id || uid("g"), title: g.title || "(untitled)",
      modules: arr(g.modules), tcodes: arr(g.tcodes), tables: arr(g.tables), tags: arr(g.tags),
      purpose: g.purpose || "", steps: g.steps || "", notes: g.notes || "", code: g.code || "",
      images: normImages(g.images),
      favorite: !!g.favorite,
      projects: arr(g.projects),   // empty = all projects
      created: g.created || today(), updated: g.updated || today(),
    };
  }
  // Kinds of codes in "Transactions & tables", in display order.
  const REF_KINDS = ["tcode", "table", "report", "fm"];
  const KIND_LABEL = { tcode: "Transaction", table: "Table", report: "Report", fm: "Function module" };
  function normalizeRef(r) {
    return {
      id: r.id || uid("r"), kind: REF_KINDS.includes(r.kind) ? r.kind : "tcode",
      code: String(r.code || "").toUpperCase(), description: r.description || "", notes: r.notes || "",
      category: String(r.category || "").trim(),
      standard: !!r.standard,   // only used in the shared list: shown in every project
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
    const library = d.library ? arr(d.library).map(normalizeRef).filter((r) => r.code) : migrateLibrary(projects);
    return { projects, activeProjectId: active, guides: arr(d.guides).map(normalizeGuide), library };
  }

  // Older data kept descriptions per project. Move them into one shared list:
  // the first description/notes found win; notes that differ stay as notes for that project.
  function migrateLibrary(projects) {
    const lib = new Map();
    for (const p of projects) for (const r of p.refs) {
      const e = lib.get(r.code) || normalizeRef({ kind: r.kind, code: r.code });
      if (!e.description && r.description) e.description = r.description;
      if (!e.notes && r.notes) e.notes = r.notes;
      if (!e.category && r.category) e.category = r.category;
      lib.set(r.code, e);
    }
    for (const p of projects) for (const r of p.refs) {
      if (r.notes && r.notes === lib.get(r.code)?.notes) r.notes = "";
      r.description = "";
    }
    return [...lib.values()];
  }

  const libEntry = (code) => db.library.find((x) => x.code === String(code).toUpperCase());
  const libDesc = (code) => libEntry(code)?.description || "";
  // What goes into a project's file: shared description + this project's notes.
  const refRowsForFile = (p) => p.refs.map((r) => ({ ...r, description: libDesc(r.code), category: libCat(r.code) }));
  const libCat = (code) => libEntry(code)?.category || "";
  const isStd = (code) => !!libEntry(code)?.standard;
  const projectsUsing = (code) => db.projects.filter((p) => p.refs.some((r) => r.code === code));
  // What a project shows: its own list plus every standard entry from the shared list.
  function projectRefs(p) {
    const own = new Set(p.refs.map((r) => r.code));
    return [...p.refs, ...db.library.filter((e) => e.standard && !own.has(e.code))
      .map((e) => ({ id: "std:" + e.code, kind: e.kind, code: e.code, notes: "" }))];
  }
  // Library view: all entries, filtered by "Standard" or by a project.
  const libraryRows = () => db.library.filter((e) => !libScope ||
    (libScope === "std" ? e.standard : !e.standard && projectsUsing(e.code).some((p) => p.id === libScope)));
  const scopeText = (code) => isStd(code) ? t("Standard")
    : projectsUsing(code).map((p) => p.name).join(", ") || "—";
  const allCategories = () => [...new Set(db.library.map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  let refCategory = "";    // category filter in Transactions & tables ("" = all, "-" = without category)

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
    codes: [...p.tcodes, ...p.tables, ...(p.ticket ? [p.ticket] : [])],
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
    codes: [r.code], strong: `${libDesc(r.code)} ${libCat(r.code)}`, weak: `${libEntry(r.code)?.notes || ""} ${r.notes}`,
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
    const inColl = !!collection;
    const inLib = view === "library" && !inColl;
    document.body.classList.toggle("guides-view", inGuides || inColl || inLib);
    document.body.classList.toggle("lib-view", inLib);

    el.projectList.innerHTML = db.projects.map((x) => `
      <li data-project="${x.id}" class="${!inGuides && !inColl && !inLib && x.id === p.id ? "active" : ""}" title="${esc(x.description)}">
        <span class="pname">${esc(x.name)}</span><span class="count">${x.problems.length}</span>
      </li>`).join("");
    $("#guidesNav").classList.toggle("active", inGuides && !inColl);
    $("#favNav").classList.toggle("active", collection === "fav");
    $("#recentNav").classList.toggle("active", collection === "recent");
    $("#favCount").textContent = allEntries().filter((e) => e.item.favorite).length;
    $("#guidesCount").textContent = db.guides.length;
    $("#libNav").classList.toggle("active", inLib);
    $("#libCount").textContent = db.library.length;

    // Same projects as buttons in the header, for narrow windows where the sidebar is hidden.
    $("#projectPills").innerHTML = db.projects.map((x) =>
      `<button class="pill ${!inGuides && !inLib && x.id === p.id ? "active" : ""}" data-project="${x.id}">${esc(x.name)}
         <span class="count">${x.problems.length}</span></button>`).join("") +
      `<button class="pill ${inGuides ? "active" : ""}" data-guides>📘 Guides <span class="count">${db.guides.length}</span></button>` +
      `<button class="pill ${inLib ? "active" : ""}" data-lib>🧾 ${t("Transactions & tables")} <span class="count">${db.library.length}</span></button>` +
      `<button class="pill add" data-add-project title="${t("Add project")}">+</button>`;

    const items = inGuides ? db.guides : p.problems;
    const mods = new Map();
    for (const q of items) for (const m of q.modules) mods.set(m, (mods.get(m) || 0) + 1);
    if (moduleFilter && !mods.has(moduleFilter)) moduleFilter = null;
    el.moduleFilter.innerHTML =
      `<li data-module="" class="${!moduleFilter ? "active" : ""}"><span>${t("All modules")}</span><span class="count">${items.length}</span></li>` +
      [...mods.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m, c]) =>
        `<li data-module="${esc(m)}" class="${moduleFilter === m ? "active" : ""}"><span>${esc(m)}</span><span class="count">${c}</span></li>`).join("");

    $("#scopeSection").hidden = !((inGuides && !inColl) || inLib);
    if (inLib) {
      if (libScope && libScope !== "std" && !db.projects.some((x) => x.id === libScope)) libScope = null;
      const own = (x) => db.library.filter((e) => !e.standard && projectsUsing(e.code).includes(x)).length;
      $("#scopeFilter").innerHTML =
        `<li data-scope="" class="${!libScope ? "active" : ""}"><span>${t("All")}</span><span class="count">${db.library.length}</span></li>` +
        `<li data-scope="std" class="${libScope === "std" ? "active" : ""}"><span>⭐ ${t("Standard")}</span><span class="count">${db.library.filter((e) => e.standard).length}</span></li>` +
        db.projects.map((x) => `<li data-scope="${esc(x.id)}" class="${libScope === x.id ? "active" : ""}"><span class="pname">${esc(x.name)}</span><span class="count">${own(x)}</span></li>`).join("");
    } else if (inGuides && !inColl) {
      if (guideScope && !projByKey(guideScope)) guideScope = null;
      const n = (fn) => db.guides.filter(fn).length;
      $("#scopeFilter").innerHTML =
        `<li data-scope="" class="${!guideScope ? "active" : ""}"><span>${t("All")}</span><span class="count">${db.guides.length}</span></li>` +
        db.projects.map((x) => `<li data-scope="${esc(projKey(x))}" class="${guideScope === projKey(x) ? "active" : ""}"><span class="pname">${esc(x.name)}</span><span class="count">${n((g) => appliesTo(g, x))}</span></li>`).join("");
    }
    const forThis = db.guides.filter((g) => appliesTo(g, p)).length;
    $("#projectGuidesBtn").textContent = `${t("📘 Guides for this project")} (${forThis})`;

    if (!inGuides) {
      if (statusFilter && !p.problems.some((q) => q.status === statusFilter)) statusFilter = null;
      const cnt = (st) => p.problems.filter((q) => q.status === st).length;
      el.statusFilter = el.statusFilter || $("#statusFilter");
      $("#statusFilter").innerHTML =
        `<li data-status="" class="${!statusFilter ? "active" : ""}"><span>${t("All")}</span><span class="count">${p.problems.length}</span></li>` +
        Object.entries(STATUSES).map(([k, label]) =>
          `<li data-status="${k}" class="${statusFilter === k ? "active" : ""}"><span><span class="dot status-dot-${k}"></span>${t(label)}</span><span class="count">${cnt(k)}</span></li>`).join("");
    }

    if (inColl) {
      el.projectName.textContent = t(collection === "fav" ? "⭐ Favorites" : "🕘 Recently opened");
      el.projectDesc.textContent = t("From all projects and how-to guides.");
      document.title = `${el.projectName.textContent} · SAP Brain`;
      el.problemsView.hidden = false;
      el.refsView.hidden = true;
      el.refKindFilter.hidden = true;
      el.search.placeholder = t("Filter this list…");
      renderMain();
      return;
    }

    if (inLib) {
      el.projectName.textContent = t("🧾 Transactions & tables");
      el.projectDesc.textContent = t("Everything from all projects. Standard entries appear in every project, project entries only in their project.");
      document.title = `${t("Transactions & tables")} · SAP Brain`;
      el.problemsView.hidden = true;
      el.refsView.hidden = false;
      el.refKindFilter.hidden = false;
      el.refKindFilter.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.kind === refKind));
      $("#refCatFilter").hidden = false;
      el.search.placeholder = t("Search all transactions, tables, reports and function modules…");
      renderMain();
      return;
    }

    if (inGuides) {
      el.projectName.textContent = t("📘 How-to guides");
      el.projectDesc.textContent = t("Step-by-step instructions you can use in any project.");
      document.title = `${t("📘 How-to guides").replace("📘 ", "")} · SAP Brain`;
      el.problemsView.hidden = false;
      el.refsView.hidden = true;
      el.refKindFilter.hidden = true;
      el.search.placeholder = t("Search guides: keywords or transaction…  e.g. “job”, SM36, “who changed”");
      renderMain();
      return;
    }

    el.projectName.textContent = p.name;
    el.projectDesc.textContent = p.description;
    el.countProblems.textContent = p.problems.length;
    el.countRefs.textContent = projectRefs(p).length;
    document.title = `${p.name} · SAP Brain`;

    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    el.problemsView.hidden = tab !== "problems";
    el.refsView.hidden = tab !== "refs";
    el.refKindFilter.hidden = tab !== "refs";
    el.refKindFilter.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.kind === refKind));
    $("#refCatFilter").hidden = tab !== "refs";
    el.search.placeholder = tab === "problems"
      ? t("Search {name}: keywords, error text, T-code or table…  e.g. “billing not posted”, VKOA", { name: p.name })
      : t("Search transactions & tables in {name}…  e.g. VBRK, “credit”, “posting period”", { name: p.name });

    renderMain();
  }

  // Re-draws only the list and detail (or the table) of the current view.
  function renderMain() {
    if (everywhere && (view === "library" || (view !== "guides" && tab === "refs"))) everywhere = false;
    $("#scopeBtn").classList.toggle("active", everywhere);
    $("#scopeBtn").hidden = view === "library" || (view === "project" && tab === "refs");
    $("#sortSelect").hidden = everywhere;
    if (collection) { renderCollection(); return; }
    if (everywhere) { renderGlobal(); return; }
    if (view === "library") renderRefs();
    else if (view === "guides") { renderGuideList(); renderGuideDetail(); }
    else if (tab === "problems") { renderList(); renderDetail(); }
    else renderRefs();
    hydrateShots(el.detail);
  }

  // ---------- search everywhere ----------
  function renderGlobal() {
    el.search.placeholder = t("Search ALL projects and how-to guides…  e.g. VKOA, INC-12345, “background job”");
    const toks = tokens(query);
    if (!toks.length) {
      visible = [];
      el.count.textContent = t("Searching all projects and guides");
      el.list.innerHTML = `<li class="empty">${t("Type a keyword, transaction or ticket number.")}</li>`;
      el.detail.innerHTML = `<div class="global-hint"><h2>${t("🔎 Search everywhere")}</h2>
        ${t("Finds problems in <b>all projects</b> and your <b>how-to guides</b> at once.<br><br>Click a result to open it. Click <b>🔎 Everywhere</b> again to search only where you are.")}</div>`;
      return;
    }
    const results = [];
    for (const p of db.projects) for (const q of p.problems) {
      const sc = scoreProblem(q, toks);
      if (sc > 0) results.push({ id: `p:${p.id}:${q.id}`, s: sc, item: q, where: p.name, kind: "p" });
    }
    for (const g of db.guides) {
      const sc = scoreGuide(g, toks);
      if (sc > 0) results.push({ id: `g::${g.id}`, s: sc, item: g, where: t("📘 How-to guide"), kind: "g" });
    }
    results.sort((a, b) => b.s - a.s);
    visible = results;
    el.count.textContent = t(results.length === 1 ? "1 result in all projects and guides" : "{n} results in all projects and guides", { n: results.length });
    if (!results.length) {
      el.list.innerHTML = `<li class="empty">${t("Nothing found anywhere.<br>Try a transaction or fewer words.")}</li>`;
      el.detail.innerHTML = "";
      return;
    }
    if (!results.some((r) => r.id === selectedId)) selectedId = results[0].id;
    el.list.innerHTML = results.map((r) => `
      <li data-id="${r.id}" class="${r.id === selectedId ? "active" : ""}">
        <div class="where">${esc(r.where)}</div>
        <div class="entry-title">${highlight(r.item.title, toks)}</div>
        <div class="entry-meta">
          ${r.kind === "p" ? statusChip(r.item) : ""}${r.item.ticket ? `<span class="chip ticket">${highlight(r.item.ticket, toks)}</span>` : ""}
          ${r.item.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${r.item.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`).join("");
    el.detail.innerHTML = `<div class="global-hint"><h2>${t(results.length === 1 ? "1 result" : "{n} results", { n: results.length })}</h2>
      ${t("Click a result to open it in its project or in How-to guides.<br>With the keyboard: <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open.")}</div>`;
  }

  // ---------- favorites + recently opened ----------
  const RECENT_KEY = "sapbrain.recent";
  const favBtn = (item) => `<button class="btn small fav-btn ${item.favorite ? "on" : ""}" id="favBtn"
    title="${t(item.favorite ? "Remove from favorites" : "Add to favorites")}">${item.favorite ? "★" : "☆"}</button>`;

  // Called while a detail is drawn; returns "" so it can sit inside the template.
  function remember(key) {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { /* start fresh */ }
    list = [key, ...list.filter((k) => k !== key)].slice(0, 20);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    return "";
  }

  function findByKey(key) {
    const [kind, pid, id] = key.split(":");
    if (kind === "g") { const g = db.guides.find((x) => x.id === id); return g && { key, item: g, where: t("📘 How-to guide"), kind }; }
    const p = db.projects.find((x) => x.id === pid);
    const q = p?.problems.find((x) => x.id === id);
    return q && { key, item: q, where: p.name, kind };
  }

  function allEntries() {
    const out = [];
    for (const p of db.projects) for (const q of p.problems) out.push({ key: `p:${p.id}:${q.id}`, item: q, where: p.name, kind: "p" });
    for (const g of db.guides) out.push({ key: `g::${g.id}`, item: g, where: t("📘 How-to guide"), kind: "g" });
    return out;
  }

  function showCollection(name) {
    collection = name; everywhere = false;
    query = ""; el.search.value = ""; selectedId = null;
    document.querySelector(".content").classList.remove("show-detail");
    render();
  }

  function renderCollection() {
    const toks = tokens(query);
    let items;
    if (collection === "fav") items = allEntries().filter((e) => e.item.favorite).sort((a, b) => a.item.title.localeCompare(b.item.title));
    else {
      let keys = [];
      try { keys = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { /* none */ }
      items = keys.map(findByKey).filter(Boolean);
    }
    if (toks.length) items = items.filter((e) => (e.kind === "g" ? scoreGuide(e.item, toks) : scoreProblem(e.item, toks)) > 0);
    visible = items.map((e) => ({ ...e, id: e.key }));
    el.count.textContent = t(items.length === 1 ? "1 entry" : "{n} entries", { n: items.length });
    if (!items.length) {
      el.list.innerHTML = `<li class="empty">${t(collection === "fav"
        ? "No favorites yet.<br>Open a problem or guide and click ☆ to add it."
        : "Nothing opened yet on this computer.")}</li>`;
      el.detail.innerHTML = "";
      return;
    }
    if (!visible.some((r) => r.id === selectedId)) selectedId = visible[0].id;
    el.list.innerHTML = items.map((e) => `
      <li data-id="${e.key}" class="${e.key === selectedId ? "active" : ""}">
        <div class="where">${esc(e.where)}</div>
        <div class="entry-title">${e.item.favorite ? "⭐ " : ""}${highlight(e.item.title, toks)}</div>
        <div class="entry-meta">
          ${e.kind === "p" ? statusChip(e.item) : ""}
          ${e.item.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${e.item.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`).join("");
    el.detail.innerHTML = `<div class="global-hint"><h2>${t(collection === "fav" ? "⭐ Favorites" : "🕘 Recently opened")}</h2>
      ${t(collection === "fav" ? "Your starred problems and guides from all projects." : "The last 20 entries you opened on this computer.")}<br>
      ${t("Click one to open it.")}</div>`;
  }

  function toggleFavorite() {
    const item = view === "guides" ? db.guides.find((x) => x.id === selectedId) : project().problems.find((x) => x.id === selectedId);
    if (!item) return;
    item.favorite = !item.favorite;
    commit(view === "guides" ? ["guide", null, item] : ["problem", project(), item]);
    render();
    toast(t(item.favorite ? "Added to favorites" : "Removed from favorites"));
  }

  // ---------- export (PDF via print, Word as .doc) ----------
  const exportMenu = () => `<details class="export-menu"><summary class="btn small">${t("Export ▾")}</summary>
    <div class="export-pop"><button type="button" data-export="pdf">📄 PDF</button><button type="button" data-export="word">📝 Word</button></div></details>`;

  async function exportDetail(kind) {
    const item = view === "guides" ? db.guides.find((x) => x.id === selectedId) : project().problems.find((x) => x.id === selectedId);
    if (!item) return;
    const clone = el.detail.cloneNode(true);
    clone.querySelectorAll(".back-btn, .detail-actions, .related, .guide-links, .copy-btn, .code-wrap .btn").forEach((n) => n.remove());
    // Images become embedded data so they survive outside the app.
    for (const img of clone.querySelectorAll("img")) {
      try {
        const blob = await (await fetch(img.src)).blob();
        img.src = await toDataURL(blob);
        img.removeAttribute("class");
        img.style.cssText = "max-width:100%;border:1px solid #ccc;margin:6px 0;";
      } catch { img.remove(); }
    }
    const where = view === "guides" ? t("How-to guide") : project().name;
    const css = `body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#1b2430;max-width:780px;margin:24px auto;line-height:1.45}
      h1{font-size:18pt;margin:0 0 6px} h3{font-size:10pt;text-transform:uppercase;letter-spacing:.05em;color:#667085;margin:14px 0 4px}
      .chip{display:inline-block;border:1px solid #ccd;border-radius:10px;padding:0 7px;margin:0 4px 4px 0;font-size:9pt}
      .ref-box{display:inline-block;vertical-align:top;width:46%;margin-right:3%} .ref-box h4{font-size:9pt;color:#667085;margin:8px 0 4px}
      .ref-line{margin:2px 0} .ref-desc{color:#667085;font-size:9pt}
      pre{background:#f3f5f8;border:1px solid #dde;padding:8px;font-size:9pt;white-space:pre-wrap}
      .section{margin-bottom:6px} .stamp{color:#888;font-size:9pt;margin-top:14px}
      .facts{display:flex;flex-wrap:wrap;gap:6px 28px;margin:8px 0} .f-l{display:block;color:#667085;font-size:9pt} .f-v{font-weight:600}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(item.title)}</title><style>${css}</style></head>
      <body><div style="color:#667085;font-size:9pt">SAP Brain · ${esc(where)}</div>${clone.innerHTML}</body></html>`;
    const safe = item.title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "SAP Brain";
    if (kind === "word") {
      const blob = new Blob(["﻿", html], { type: "application/msword" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${safe}.doc`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(t("Word file downloaded"));
    } else {
      const w = window.open("", "_blank");
      if (!w) { toast(t("Allow pop-ups for this site to export a PDF")); return; }
      w.document.write(html + `<script>window.onload=()=>{setTimeout(()=>window.print(),300)}<\/script>`);
      w.document.close();
    }
  }

  // Opens a search result where it lives, keeping the search text.
  function openGlobal(id) {
    const [kind, pid, itemId] = id.split(":");
    everywhere = false; collection = null;
    moduleFilter = null; statusFilter = null;
    if (kind === "g") view = "guides";
    else { view = "project"; tab = "problems"; db.activeProjectId = pid; }
    selectedId = itemId;
    document.querySelector(".content").classList.add("show-detail");
    commit();
    render();
  }

  function showGuides(selectId = null, scope = null) {
    view = "guides";
    everywhere = false; collection = null;
    guideScope = scope;
    document.querySelector(".content").classList.toggle("show-detail", !!selectId);
    moduleFilter = null; query = ""; el.search.value = "";
    selectedId = selectId;
    render();
  }

  function showLibrary() {
    view = "library";
    everywhere = false; collection = null; libScope = null;
    document.querySelector(".content").classList.remove("show-detail");
    query = ""; el.search.value = ""; selectedId = null;
    render();
  }

  // ---------- render: problems ----------
  function computeVisible() {
    const toks = tokens(query);
    visible = project().problems
      .filter((q) => !moduleFilter || q.modules.includes(moduleFilter))
      .filter((q) => !statusFilter || q.status === statusFilter)
      .map((q) => ({ x: q, s: scoreProblem(q, toks) }))
      .filter((x) => x.s > 0)
      .sort(sorter(toks, (q) => q.solvedOn, "newest"))
      .map((x) => x.x);
    return toks;
  }

  // Sort order from the dropdown. "best" = best search match, or `fallback` when not searching.
  function sorter(toks, dateOf, fallback) {
    const mode = sortMode === "best" ? (toks.length ? "best" : fallback) : sortMode;
    const byTitle = (a, b) => a.x.title.localeCompare(b.x.title);
    return {
      best: (a, b) => b.s - a.s,
      newest: (a, b) => dateOf(b.x).localeCompare(dateOf(a.x)) || b.x.updated.localeCompare(a.x.updated),
      oldest: (a, b) => dateOf(a.x).localeCompare(dateOf(b.x)) || byTitle(a, b),
      az: byTitle,
      changed: (a, b) => b.x.updated.localeCompare(a.x.updated) || byTitle(a, b),
    }[mode] || ((a, b) => b.s - a.s);
  }

  function renderList() {
    const toks = computeVisible();
    const total = project().problems.length;
    el.count.textContent = query
      ? t("{n} of {total} matching “{q}”", { n: visible.length, total, q: query })
      : t(visible.length === 1 ? "1 solved problem" : "{n} solved problems", { n: visible.length });
    if (!visible.length) {
      el.list.innerHTML = total
        ? `<li class="empty">${t("Nothing found.<br>Try a T-code, a table, or fewer words.")}</li>`
        : `<li class="empty">${t("No problems in this project yet.<br>Press <kbd>N</kbd> to write down the first one.")}</li>`;
      selectedId = null;
      return;
    }
    if (!visible.some((q) => q.id === selectedId)) selectedId = visible[0].id;
    el.list.innerHTML = visible.map((q) => `
      <li data-id="${q.id}" class="${q.id === selectedId ? "active" : ""}">
        <div class="entry-title">${q.favorite ? "⭐ " : ""}${highlight(q.title, toks)}</div>
        <div class="entry-meta">
          ${statusChip(q)}${q.ticket ? `<span class="chip ticket">${highlight(q.ticket, toks)}</span>` : ""}
          ${q.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${q.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`).join("");
  }

  // Only unsolved problems get a status chip, so the list stays calm.
  const statusChip = (q, always) => (always || q.status !== "solved")
    ? `<span class="chip status-${q.status}">${t(STATUSES[q.status])}</span>` : "";

  // asSteps: plain lines become numbered steps; text with its own lists/tables is shown as written.
  function sectionHTML(cls, title, text, asSteps) {
    if (!String(text || "").trim()) return "";
    const ls = lines(text);
    const body = asSteps && ls.length > 1 && !SapFormat.hasBlocks(text)
      ? `<ol>${ls.map((l) => `<li>${SapFormat.inline(l)}</li>`).join("")}</ol>`
      : SapFormat.block(text);
    return `<div class="section ${cls}"><h3>${title}</h3><div class="md">${body}</div></div>`;
  }

  function renderDetail() {
    const p = project();
    const q = p.problems.find((x) => x.id === selectedId);
    if (!q || !visible.includes(q)) {
      el.detail.innerHTML = `<div class="empty">${t("Select a problem, or press <kbd>N</kbd> to add one.")}</div>`;
      return;
    }
    const refLines = (codes) => codes.length
      ? codes.map((c) => {
          return `<div class="ref-line" data-ref="${esc(c)}" title="${t("Open in Transactions & tables")}">
                    <span class="chip code">${esc(c)}</span>
                    <span class="ref-desc">${esc(libDesc(c))}</span></div>`;
        }).join("")
      : `<span class="chip">—</span>`;

    const shared = new Set([...q.tables, ...q.tcodes]);
    const related = p.problems
      .filter((x) => x.id !== q.id)
      .map((x) => ({ x, n: [...x.tables, ...x.tcodes].filter((c) => shared.has(c)).length }))
      .filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);

    el.detail.innerHTML = `
      <button class="btn ghost small back-btn" id="backBtn">${t("← Back to list")}</button>
      <div class="obj-header">
      <div class="detail-head">
        <h1>${esc(q.title)}</h1>
        <div class="detail-actions">
          ${favBtn(q)}
          <button class="btn small" id="copyNoteBtn" title="${t("Markdown for a ticket or handover")}">${t("Copy as ticket note")}</button>
          ${exportMenu()}
          <button class="btn small" id="editBtn">${t("Edit")} <kbd>E</kbd></button>
        </div>
      </div>
      <div class="facts">
        <div><span class="f-l">${t("Status")}</span><span class="f-v st-${q.status}">${t(STATUSES[q.status])}</span></div>
        <div><span class="f-l">${t("Ticket")}</span><span class="f-v mono">${q.ticket ? esc(q.ticket) : "—"}</span></div>
        <div><span class="f-l">${t(q.status === "solved" ? "Date solved" : "Date")}</span><span class="f-v">${esc(q.solvedOn)}</span></div>
        <div><span class="f-l">${t("Modules")}</span><span class="f-v">${q.modules.length ? esc(q.modules.join(", ")) : "—"}</span></div>
      </div>
      ${q.tags.length ? `<div class="detail-meta">${q.tags.map((tag) => `<span class="chip">#${esc(tag)}</span>`).join("")}</div>` : ""}
      </div>
      <div class="refs">
        <div class="ref-box"><h4>${t("Transactions")}</h4>${refLines(q.tcodes)}</div>
        <div class="ref-box"><h4>${t("Tables")}</h4>${refLines(q.tables)}</div>
      </div>
      ${remember(`p:${p.id}:${q.id}`)}${guidesFor(q)}
      ${sectionHTML("symptom", t("Problem"), q.problem)}
      ${sectionHTML("cause", t("Root cause"), q.cause)}
      ${sectionHTML("fix", t("How I solved it"), q.solution, true)}
      ${sectionHTML("", t("Notes"), q.notes)}
      ${shotsHTML(q)}
      ${q.code ? `<div class="section"><h3>${t("Code / query")}</h3><div class="code-wrap">
          <button class="btn small" id="copyCodeBtn">${t("Copy")}</button><pre>${esc(q.code)}</pre></div></div>` : ""}
      ${related.length ? `<div class="related"><h3>${t("Related problems (same transactions / tables)")}</h3>
          ${related.map((r) => `<a data-id="${r.x.id}">${esc(r.x.title)}</a>`).join("")}</div>` : ""}
      <div class="stamp">${t("Created {c} · Updated {u}", { c: esc(q.created), u: esc(q.updated) })}</div>`;
  }

  // ---------- screenshots ----------
  const imgCache = new Map(); // Drive file id → local image URL

  function shotsHTML(item) {
    if (!item.images?.length) return "";
    return `<div class="section"><h3>${t("Screenshots")}</h3><div class="shots">${item.images.map((im) =>
      `<img class="shot" alt="${esc(im.name || t("Screenshot"))}" ${shotSrc(im)}>`).join("")}</div></div>`;
  }
  const shotSrc = (im) => im.src ? `src="${im.src}"`
    : im.driveId && imgCache.has(im.driveId) ? `src="${imgCache.get(im.driveId)}"`
    : im.driveId ? `data-drive="${im.driveId}"` : "";

  // Downloads Drive screenshots that aren't shown yet (needs the Google sign-in).
  async function hydrateShots(root) {
    for (const img of root.querySelectorAll("img[data-drive]")) {
      const id = img.dataset.drive;
      img.removeAttribute("data-drive");
      try {
        if (!imgCache.has(id)) imgCache.set(id, URL.createObjectURL(await SapDrive.imageBlob(id)));
        img.src = imgCache.get(id);
      } catch (e) {
        img.alt = t("Screenshot: sign in again to load");
        img.classList.add("missing-shot");
      }
    }
  }

  // Large screenshots are scaled to 1920 px wide and saved as JPEG to keep them small.
  async function shrink(file) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1920 / bmp.width);
      if (scale === 1 && file.size < 600000) return file;
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
    } catch { return file; }
  }
  const toDataURL = (blob) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });

  // Upload screenshots added since the last save (runs inside the save job).
  async function uploadShots(item) {
    const list = item.images || [];
    for (let i = 0; i < list.length; i++) {
      const im = list[i];
      if (im.driveId || !im.blob) continue;
      const ext = im.blob.type === "image/png" ? "png" : "jpg";
      const name = `${SapMarkdown.fileName(item).replace(/\.md$/, "")} ${i + 1}.${ext}`;
      im.driveId = await SapDrive.uploadImage(driveMeta, im.blob, name);
      im.name = name;
      if (im.src) imgCache.set(im.driveId, im.src);
      delete im.blob;
      delete im.src;
    }
  }

  // ---------- module picker + "similar entries" warning (both dialogs) ----------
  const DEFAULT_MODULES = ["SD", "MM", "FI", "CO", "PP", "QM", "PM", "WM", "EWM", "BC", "ABAP", "MDG", "PS", "HCM", "BW"];
  let editingItem = null; // the problem/guide being edited, so it doesn't warn about itself

  function preparePicker(form, item) {
    editingItem = item || null;
    renderPicker(form);
    const sim = form.querySelector(".similar");
    sim.hidden = true; sim.innerHTML = "";
  }

  function renderPicker(form) {
    const chosen = splitList(form.elements.modules.value).map((m) => m.toUpperCase());
    const used = new Set(DEFAULT_MODULES);
    for (const p of db.projects) for (const q of p.problems) q.modules.forEach((m) => used.add(m));
    for (const g of db.guides) g.modules.forEach((m) => used.add(m));
    chosen.forEach((m) => used.add(m));
    const all = [...used].sort((a, b) => a.localeCompare(b));
    form.querySelector(".module-picker").innerHTML =
      all.map((m) => `<button type="button" class="mod-chip ${chosen.includes(m) ? "on" : ""}" data-mod="${esc(m)}">${esc(m)}</button>`).join("") +
      `<input class="mod-add" placeholder="${t("+ other")}" maxlength="12" title="${t("Type a module and press Enter")}">`;
  }

  function setModules(form, list) {
    form.elements.modules.value = list.join(", ");
    form.closest("dialog").dataset.dirty = "1";
    renderPicker(form);
  }

  for (const form of [el.problemForm, el.guideForm]) {
    const picker = form.querySelector(".module-picker");
    picker.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-mod]"); if (!b) return;
      const chosen = splitList(form.elements.modules.value).map((m) => m.toUpperCase());
      const m = b.dataset.mod;
      setModules(form, chosen.includes(m) ? chosen.filter((x) => x !== m) : [...chosen, m]);
    });
    picker.addEventListener("keydown", (ev) => {
      if (!ev.target.classList.contains("mod-add") || ev.key !== "Enter") return;
      ev.preventDefault();
      const m = ev.target.value.trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, "");
      if (!m) return;
      const chosen = splitList(form.elements.modules.value).map((x) => x.toUpperCase());
      if (!chosen.includes(m)) setModules(form, [...chosen, m]);
      form.querySelector(".mod-add")?.focus();
    });

    // While typing a title, show entries that look the same.
    let timer = null;
    form.elements.title.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => showSimilar(form), 250);
    });
    form.querySelector(".similar").addEventListener("click", (ev) => {
      const a = ev.target.closest("[data-open]"); if (!a) return;
      const dlg = form.closest("dialog");
      if (dlg.dataset.dirty && !confirm(t("Open the existing entry? Your unsaved changes here will be lost."))) return;
      dlg.close();
      openGlobal(a.dataset.open);
    });
  }

  const titleWords = (s) => new Set(tokens(s).filter((w) => w.length > 2));
  function showSimilar(form) {
    const sim = form.querySelector(".similar");
    const mine = titleWords(form.elements.title.value);
    if (mine.size < 2) { sim.hidden = true; return; }
    const candidates = [];
    for (const p of db.projects) for (const q of p.problems) candidates.push({ key: `p:${p.id}:${q.id}`, item: q, where: p.name });
    for (const g of db.guides) candidates.push({ key: `g::${g.id}`, item: g, where: t("How-to guide") });
    const hits = candidates
      .filter((c) => c.item !== editingItem)
      .map((c) => {
        const theirs = titleWords(c.item.title);
        const same = [...mine].filter((w) => theirs.has(w) || [...theirs].some((x) => x.startsWith(w) || w.startsWith(x))).length;
        return { ...c, score: same / Math.max(mine.size, 1), same };
      })
      .filter((c) => c.same >= 2 && c.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    sim.hidden = !hits.length;
    sim.innerHTML = hits.length ? `<b>${t("⚠️ Looks similar to something you already have:")}</b>` +
      hits.map((h) => `<a data-open="${h.key}">${esc(h.item.title)} <span class="proj">${esc(h.where)}</span></a>`).join("") : "";
  }

  // ---------- formatting toolbar for text fields ----------
  const FORMAT_FIELDS = ["problem", "cause", "solution", "notes", "purpose", "steps"];
  const TOOLS = [
    ["bold", "<b>B</b>", "Bold (Cmd+B)"],
    ["italic", "<i>I</i>", "Italic (Cmd+I)"],
    ["code", "<code>T</code>", "Transaction / code style"],
    ["bullet", "• List", "Bullet list"],
    ["number", "1. List", "Numbered list"],
    ["link", "🔗 Link", "Link"],
    ["table", "▦ Table", "Insert a small table"],
  ];

  const fillBar = (bar) => {
    bar.innerHTML = TOOLS.map(([tool, label, tip]) => `<button type="button" data-fmt="${tool}" title="${t(tip)}">${t(label)}</button>`).join("");
  };

  function applyTool(ta, tool) {
    const { selectionStart: a, selectionEnd: b, value } = ta;
    const sel = value.slice(a, b);
    let insert, caretFrom, caretTo;
    const wrap = (left, right, placeholder) => {
      const text = sel || placeholder;
      insert = left + text + right;
      caretFrom = a + left.length; caretTo = caretFrom + text.length;
    };
    const lineStart = value.lastIndexOf("\n", a - 1) + 1;
    if (tool === "bold") wrap("**", "**", t("bold text"));
    else if (tool === "italic") wrap("*", "*", t("italic text"));
    else if (tool === "code") wrap("`", "`", "VKOA");
    else if (tool === "link") {
      const url = prompt(t("Link address (https://…)"), "https://");
      if (!url || url === "https://") return;
      wrap("[", `](${url.trim()})`, t("link text"));
    } else if (tool === "table") {
      const tbl = t("| Column 1 | Column 2 |\n|---|---|\n| value | value |\n");
      insert = (a > 0 && value[a - 1] !== "\n" ? "\n" : "") + tbl;
      caretFrom = caretTo = a + insert.length;
    } else {
      // Lists: prefix every selected line (or the current line).
      const from = lineStart;
      const to = b > a ? b : (value.indexOf("\n", a) === -1 ? value.length : value.indexOf("\n", a));
      const block = value.slice(from, to).split("\n");
      const done = block.map((l, i) => (tool === "bullet" ? "- " : `${i + 1}. `) + l.replace(/^\s*([-*•]|\d+[.)])\s+/, "")).join("\n");
      ta.setRangeText(done, from, to, "end");
      ta.focus();
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    ta.setRangeText(insert, a, b, "end");
    ta.setSelectionRange(caretFrom, caretTo);
    ta.focus();
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }

  for (const form of [el.problemForm, el.guideForm]) {
    for (const name of FORMAT_FIELDS) {
      const ta = form.elements[name];
      if (!ta || ta.tagName !== "TEXTAREA") continue;
      // A <label> would forward clicks to the first button, so turn it into a plain block.
      const lab = ta.closest("label");
      if (lab) {
        const d = document.createElement("div");
        d.className = "lbl";
        while (lab.firstChild) d.appendChild(lab.firstChild);
        lab.replaceWith(d);
      }
      const bar = document.createElement("div");
      bar.className = "fmt-bar";
      fillBar(bar);
      bar.addEventListener("mousedown", (ev) => ev.preventDefault()); // keep the text selection
      bar.addEventListener("click", (ev) => { const b = ev.target.closest("[data-fmt]"); if (b) applyTool(ta, b.dataset.fmt); });
      ta.before(bar);
      ta.addEventListener("keydown", (ev) => {
        if (!(ev.metaKey || ev.ctrlKey)) return;
        if (ev.key === "b") { ev.preventDefault(); applyTool(ta, "bold"); }
        if (ev.key === "i") { ev.preventDefault(); applyTool(ta, "italic"); }
      });
    }
  }

  // Screenshot editing inside the problem / guide dialogs.
  let editShots = [];
  let removedShots = [];
  function startShots(form, item) {
    editShots = (item?.images || []).map((im) => ({ ...im }));
    removedShots = [];
    renderShotsEdit(form);
  }
  function renderShotsEdit(form) {
    const list = form.querySelector(".shots-list");
    list.innerHTML = editShots.length
      ? editShots.map((im, i) => `<div class="shot-thumb"><img alt="" ${shotSrc(im)}>
          <button type="button" data-remove-shot="${i}" title="${t("Remove screenshot")}">✕</button></div>`).join("")
      : `<span class="shots-empty">${t("No screenshots yet.")}</span>`;
    hydrateShots(list);
  }
  async function addShotFiles(form, files) {
    const images = [...files].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return false;
    for (const f of images) {
      const blob = await shrink(f);
      const im = { name: f.name || "screenshot" };
      if (DRIVE) { im.blob = blob; im.src = URL.createObjectURL(blob); }
      else im.src = await toDataURL(blob);
      editShots.push(im);
    }
    renderShotsEdit(form);
    form.closest("dialog").dataset.dirty = "1";
    toast(t(images.length === 1 ? "Screenshot added" : "{n} screenshots added", { n: images.length }));
    return true;
  }
  const removedShotOps = () => removedShots.map((id) => ["trashFile", null, { id }]);

  for (const form of [el.problemForm, el.guideForm]) {
    form.addEventListener("paste", (ev) => {
      const files = [...(ev.clipboardData?.files || [])];
      if (files.some((f) => f.type.startsWith("image/"))) { ev.preventDefault(); addShotFiles(form, files); }
    });
    form.querySelector('[data-shots] input[type="file"]').addEventListener("change", async (ev) => {
      await addShotFiles(form, ev.target.files);
      ev.target.value = "";
    });
    form.querySelector(".shots-list").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-remove-shot]");
      if (!b) return;
      const [im] = editShots.splice(Number(b.dataset.removeShot), 1);
      if (im?.driveId) removedShots.push(im.driveId);
      form.closest("dialog").dataset.dirty = "1";
      renderShotsEdit(form);
    });
  }

  // Click a screenshot to see it large.
  el.detail.addEventListener("click", (ev) => {
    const img = ev.target.closest("img.shot");
    if (!img || !img.src || img.classList.contains("missing-shot")) return;
    $("#lightbox img").src = img.src;
    $("#lightbox").hidden = false;
  });
  $("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });

  function selectProblem(id) {
    selectedId = id;
    if (!everywhere && !collection) document.querySelector(".content").classList.add("show-detail");
    renderMain();
    el.list.querySelector("li.active")?.scrollIntoView({ block: "nearest" });
  }

  // ---------- render: how-to guides ----------
  const sharesCode = (a, b) => [...a.tcodes, ...a.tables].some((c) => b.tcodes.includes(c) || b.tables.includes(c));

  // "📘 How-to guides" box shown in a problem that uses the same transactions or tables.
  // ---------- which projects a guide belongs to ----------
  const projKey = (p) => p.drive?.folderId || p.id;
  const projByKey = (k) => db.projects.find((p) => projKey(p) === k || p.id === k);
  // The projects a guide is limited to (removed projects are ignored); empty = all projects.
  const guideProjects = (g) => g.projects.map(projByKey).filter(Boolean);
  const isGeneral = (g) => guideProjects(g).length === 0;
  const appliesTo = (g, p) => isGeneral(g) || guideProjects(g).includes(p);
  const scopeChips = (g) => isGeneral(g)
    ? `<span class="chip scope-all">${t("🌐 All projects")}</span>`
    : guideProjects(g).map((p) => `<span class="chip scope-one">${esc(p.name)}</span>`).join("");

  function guidesFor(q) {
    const p = project();
    const list = db.guides.filter((g) => sharesCode(q, g) && appliesTo(g, p));
    if (!list.length) return "";
    return `<div class="section steps guide-links"><h3>${t("📘 How-to guides")}</h3>
      ${list.map((g) => `<a data-guide="${g.id}">${esc(g.title)}</a>`).join("")}</div>`;
  }

  function renderGuideList() {
    const toks = tokens(query);
    visible = db.guides
      .filter((g) => !moduleFilter || g.modules.includes(moduleFilter))
      .filter((g) => !guideScope || (guideScope === "general" ? isGeneral(g) : appliesTo(g, projByKey(guideScope))))
      .map((g) => ({ x: g, s: scoreGuide(g, toks) }))
      .filter((x) => x.s > 0)
      .sort(sorter(toks, (g) => g.created, "az"))
      .map((x) => x.x);
    const total = db.guides.length;
    el.count.textContent = query
      ? t("{n} of {total} matching “{q}”", { n: visible.length, total, q: query })
      : t(visible.length === 1 ? "1 guide" : "{n} guides", { n: visible.length });
    if (!visible.length) {
      el.list.innerHTML = total
        ? `<li class="empty">${t("Nothing found.<br>Try a transaction or fewer words.")}</li>`
        : `<li class="empty">${t("No guides yet.<br>Press <kbd>N</kbd> to write your first how-to.")}</li>`;
      selectedId = null;
      return;
    }
    // Group under headings: general guides first, then each project (in sidebar order).
    // The list keeps the chosen sort inside each group.
    const groupOf = (g) => {
      const ps = guideProjects(g);
      return ps.length
        ? { key: ps.map(projKey).join("|"), label: ps.map((p) => p.name).join(", "), rank: 1 + Math.min(...ps.map((p) => db.projects.indexOf(p))) }
        : { key: "general", label: t("🌐 General (all projects)"), rank: 0 };
    };
    const groups = new Map();
    for (const g of visible) {
      const info = groupOf(g);
      if (!groups.has(info.key)) groups.set(info.key, { ...info, items: [] });
      groups.get(info.key).items.push(g);
    }
    const ordered = [...groups.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
    visible = ordered.flatMap((gr) => gr.items);

    if (!visible.some((g) => g.id === selectedId)) selectedId = visible[0].id;
    const item = (g) => `
      <li data-id="${g.id}" class="${g.id === selectedId ? "active" : ""}">
        <div class="entry-title">📘 ${g.favorite ? "⭐ " : ""}${highlight(g.title, toks)}</div>
        <div class="entry-meta">
          ${g.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
          ${g.tcodes.slice(0, 4).map((t) => `<span class="chip code">${esc(t)}</span>`).join("")}
        </div>
      </li>`;
    el.list.innerHTML = ordered.map((gr) =>
      `<li class="group-head${gr.key === "general" ? " general" : ""}">${esc(gr.label)} <span class="count">${gr.items.length}</span></li>` +
      gr.items.map(item).join("")).join("");
  }

  function renderGuideDetail() {
    const g = db.guides.find((x) => x.id === selectedId);
    if (!g || !visible.includes(g)) {
      el.detail.innerHTML = `<div class="empty">${t("Select a guide, or press <kbd>N</kbd> to add one.")}</div>`;
      return;
    }
    // Descriptions come from any project's Transactions & tables list.
    const describe = libDesc;
    const refLines = (codes) => codes.length
      ? codes.map((c) => `<div class="ref-line" data-ref="${esc(c)}" title="${t("Find guides with {code}", { code: esc(c) })}">
          <span class="chip code">${esc(c)}</span><span class="ref-desc">${esc(describe(c))}</span></div>`).join("")
      : `<span class="chip">—</span>`;

    const relatedProblems = [];
    for (const p of db.projects) for (const q of p.problems) if (sharesCode(g, q)) relatedProblems.push({ p, q });

    el.detail.innerHTML = `
      <button class="btn ghost small back-btn" id="backBtn">${t("← Back to list")}</button>
      <div class="obj-header">
      <div class="detail-head">
        <h1>📘 ${esc(g.title)}</h1>
        <div class="detail-actions">
          ${favBtn(g)}
          <button class="btn small" id="copyNoteBtn" title="${t("Copy the steps to send or paste")}">${t("Copy steps")}</button>
          ${exportMenu()}
          <button class="btn small" id="editBtn">${t("Edit")} <kbd>E</kbd></button>
        </div>
      </div>
      <div class="detail-meta">
        ${scopeChips(g)}
        ${g.modules.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}
        ${g.tags.map((tag) => `<span class="chip">#${esc(tag)}</span>`).join("")}
      </div>
      </div>
      <div class="refs">
        <div class="ref-box"><h4>${t("Transactions")}</h4>${refLines(g.tcodes)}</div>
        <div class="ref-box"><h4>${t("Tables")}</h4>${refLines(g.tables)}</div>
      </div>
      ${remember(`g::${g.id}`)}${sectionHTML("", t("When to use"), g.purpose)}
      ${sectionHTML("steps", t("Steps"), g.steps, true)}
      ${sectionHTML("", t("Notes / tips"), g.notes)}
      ${shotsHTML(g)}
      ${g.code ? `<div class="section"><h3>${t("Code / query")}</h3><div class="code-wrap">
          <button class="btn small" id="copyCodeBtn">${t("Copy")}</button><pre>${esc(g.code)}</pre></div></div>` : ""}
      ${relatedProblems.length ? `<div class="related"><h3>${t("Problems that use the same transactions / tables")}</h3>
          ${relatedProblems.slice(0, 8).map(({ p, q }) =>
            `<a data-problem="${q.id}" data-project="${p.id}">${esc(q.title)}<span class="proj">${esc(p.name)}</span></a>`).join("")}</div>` : ""}
      <div class="stamp">${t("Created {c} · Updated {u}", { c: esc(g.created), u: esc(g.updated) })}</div>`;
  }

  function guideNote(g) {
    const steps = lines(g.steps).map((l, i) => `${i + 1}. ${l}`).join("\n");
    const parts = [`### ${g.title}`];
    if (g.purpose) parts.push(g.purpose);
    if (g.tcodes.length) parts.push(`**${t("Transactions")}:** ${g.tcodes.join(", ")}`);
    if (steps) parts.push(`**${t("Steps")}**\n${steps}`);
    if (g.notes) parts.push(`**${t("Notes")}**\n${g.notes}`);
    if (g.code) parts.push("```\n" + g.code + "\n```");
    return parts.join("\n\n");
  }

  // ---------- render: transactions & tables ----------
  let flashCode = null;
  function renderRefs() {
    const inLib = view === "library";
    const p = project();
    const source = inLib ? libraryRows() : projectRefs(p);
    const toks = tokens(query);
    const probs = inLib ? db.projects.flatMap((x) => x.problems) : p.problems;
    const usage = (code) => probs.filter((q) => [...q.tcodes, ...q.tables].some((c) => c.toUpperCase() === code)).length;
    $("#refsView thead th:nth-child(5)").innerHTML = inLib ? t("Valid for")
      : `${t("Notes")} <span class="th-hint">${t("this project")}</span>`;
    const cats = [...new Set(source.map((r) => libCat(r.code)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (refCategory && refCategory !== "-" && !cats.includes(refCategory)) refCategory = "";
    const catSel = $("#refCatFilter");
    catSel.innerHTML = `<option value="">${t("All categories")}</option>` +
      cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("") +
      `<option value="-">${t("Without category")}</option>`;
    catSel.value = refCategory;

    // Grouped by category (A–Z, "Without category" last); inside a group by best match or by code.
    const groupOf = (r) => libCat(r.code) || "\uffff";
    const rows = source
      .filter((r) => !refKind || r.kind === refKind)
      .filter((r) => !refCategory || (refCategory === "-" ? !libCat(r.code) : libCat(r.code) === refCategory))
      .map((r) => ({ r, s: scoreRef(r, toks) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => groupOf(a.r).localeCompare(groupOf(b.r)) ||
        (toks.length ? b.s - a.s : (REF_KINDS.indexOf(a.r.kind) - REF_KINDS.indexOf(b.r.kind) || a.r.code.localeCompare(b.r.code))))
      .map((x) => x.r);

    const countOf = (k) => source.filter((r) => r.kind === k).length;
    const COUNT_TEXT = {
      tcode: ["1 transaction", "{n} transactions"], table: ["1 table", "{n} tables"],
      report: ["1 report", "{n} reports"], fm: ["1 function module", "{n} function modules"],
    };
    el.refCount.textContent = query
      ? t("{n} of {total} matching “{q}”", { n: rows.length, total: source.length, q: query })
      : REF_KINDS.filter((k) => k === "tcode" || k === "table" || countOf(k))
          .map((k) => { const n = countOf(k); return t(n === 1 ? COUNT_TEXT[k][0] : COUNT_TEXT[k][1], { n }); }).join(" · ");

    if (!rows.length) {
      el.refRows.innerHTML = `<tr><td colspan="6" class="empty">${source.length
        ? t("Nothing found. Try another keyword.")
        : t("No transactions or tables yet. Press <kbd>N</kbd> to add one.")}</td></tr>`;
      return;
    }
    const showGroups = cats.length > 0;
    let lastGroup = null;
    el.refRows.innerHTML = rows.map((r) => {
      const n = usage(r.code);
      const g = libCat(r.code);
      let head = "";
      if (showGroups && g !== lastGroup) {
        lastGroup = g;
        const count = rows.filter((x) => libCat(x.code) === g).length;
        head = `<tr class="group-row"><td colspan="6">${g ? `📂 ${highlight(g, toks)}` : t("Without category")} <span class="count">${count}</span></td></tr>`;
      }
      return head + `<tr data-ref-id="${r.id}" class="${r.code === flashCode ? "flash" : ""}">
        <td><span class="kind ${r.kind}">${t(KIND_LABEL[r.kind])}</span></td>
        <td class="code-cell">${highlight(r.code, toks)}${!inLib && isStd(r.code) ? ` <span class="std-tag" title="${t("Standard: shown in every project")}">${t("Standard")}</span>` : ""}</td>
        <td>${libDesc(r.code) ? highlight(libDesc(r.code), toks) : `<span class="missing">${t("Add a description…")}</span>`}</td>
        <td class="notes-cell">${highlight(libEntry(r.code)?.notes || "", toks)}</td>
        <td class="notes-cell">${inLib ? `<span class="${isStd(r.code) ? "std-tag" : "scope-text"}">${esc(scopeText(r.code))}</span>` : highlight(r.notes, toks)}</td>
        <td>${n ? (inLib ? `${n} ${t(n === 1 ? "problem" : "problems")}` : `<a class="used-link" data-used="${esc(r.code)}">${n} ${t(n === 1 ? "problem" : "problems")}</a>`) : `<span class="missing">—</span>`}</td>
      </tr>`;
    }).join("");
    if (flashCode) {
      el.refRows.querySelector("tr.flash")?.scrollIntoView({ block: "center" });
      flashCode = null;
    }
  }

  // Make sure every code used in a problem exists in the project's list.
  // Make sure every code used in a problem is in the project's list and in the shared list.
  function syncRefs(p, q) {
    let added = 0;
    libChanged = false;
    for (const [kind, codes] of [["tcode", q.tcodes], ["table", q.tables]]) {
      for (const code of codes) {
        if (!p.refs.some((r) => r.code === code)) {
          p.refs.push(normalizeRef({ kind, code }));
          added++;
        }
        if (!libEntry(code)) { db.library.push(normalizeRef({ kind, code })); libChanged = true; }
      }
    }
    return added;
  }
  let libChanged = false;

  // ---------- switching ----------
  function setTab(t, q = "") {
    tab = t;
    query = q; el.search.value = q;
    render();
  }

  function switchProject(id) {
    db.activeProjectId = id;
    view = "project";
    everywhere = false; statusFilter = null; collection = null;
    document.querySelector(".content").classList.remove("show-detail");
    moduleFilter = null; selectedId = null; query = ""; el.search.value = "";
    commit(); render();
  }

  // ---------- ticket note ----------
  function ticketNote(q) {
    const steps = (s) => lines(s).map((l, i) => `${i + 1}. ${l}`).join("\n");
    const parts = [`### ${q.title}`,
      [q.ticket && `**${t("Ticket")}:** ${q.ticket}`, `**${t("Status")}:** ${t(STATUSES[q.status])} (${q.solvedOn})`,
       `**${t("Project")}:** ${project().name}`, `**${t("Modules")}:** ${q.modules.join(", ") || "—"}`].filter(Boolean).join(" · ")];
    if (q.problem) parts.push(`**${t("Problem")}**\n${q.problem}`);
    if (q.cause) parts.push(`**${t("Root cause")}**\n${q.cause}`);
    if (q.solution) parts.push(`**${t("Resolution")}**\n${steps(q.solution)}`);
    if (q.notes) parts.push(`**${t("Notes")}**\n${q.notes}`);
    if (q.tcodes.length) parts.push(`**${t("Transactions")}:** ${q.tcodes.join(", ")}`);
    if (q.tables.length) parts.push(`**${t("Tables")}:** ${q.tables.join(", ")}`);
    if (q.code) parts.push("```\n" + q.code + "\n```");
    return parts.join("\n\n");
  }

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast(t("Couldn't access the clipboard")); }
  }

  // ---------- dialogs ----------
  function wireDialog(dlg, form, onSave, onDelete) {
    form.addEventListener("submit", (ev) => { ev.preventDefault(); onSave(); });
    form.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); onSave(); }
    });
    // Warn before throwing away typed changes (Close, Cancel or Esc).
    form.addEventListener("input", () => { dlg.dataset.dirty = "1"; });
    const tryClose = () => {
      if (dlg.dataset.dirty && !confirm(t("You have unsaved changes. Close without saving?"))) return;
      dlg.close();
    };
    form.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", tryClose));
    dlg.addEventListener("cancel", (ev) => { if (dlg.dataset.dirty) { ev.preventDefault(); tryClose(); } });
    dlg.addEventListener("close", () => { delete dlg.dataset.dirty; });
    form.querySelector("[data-delete]").addEventListener("click", onDelete);
  }

  // Problem dialog
  let editingProblem = null;
  function openProblem(q) {
    editingProblem = q ? q.id : null;
    const f = el.problemForm.elements;
    $("#problemDlgTitle").textContent = q ? t("Edit problem") : t("New problem in {name}", { name: project().name });
    el.problemForm.querySelector("[data-delete]").style.visibility = q ? "visible" : "hidden";
    f.title.value = q ? q.title : query;
    f.modules.value = (q ? q.modules : moduleFilter ? [moduleFilter] : []).join(", ");
    f.tcodes.value = (q?.tcodes || []).join(", ");
    f.tables.value = (q?.tables || []).join(", ");
    f.tags.value = (q?.tags || []).join(", ");
    for (const k of ["problem", "cause", "solution", "notes", "code"]) f[k].value = q?.[k] || "";
    preparePicker(el.problemForm, q);
    f.ticket.value = q?.ticket || "";
    f.status.value = q?.status || "solved";
    f.solvedOn.value = q?.solvedOn || today();
    startShots(el.problemForm, q);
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
      ticket: f.ticket.value.trim(), status: f.status.value, solvedOn: f.solvedOn.value || today(),
      images: editShots,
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
    commit(["problem", p, q], ...(added ? [["refs", p]] : []), ...(libChanged ? [["library"]] : []), ...removedShotOps());
    el.problemDlg.close(); render();
    toast(added ? t(added === 1 ? "Saved. 1 new code added to Transactions & tables" : "Saved. {n} new codes added to Transactions & tables", { n: added }) : t("Saved"));
  }, () => {
    const p = project();
    const q = p.problems.find((x) => x.id === editingProblem);
    if (!q || !confirm(t("Delete “{title}”?", { title: q.title }) + t(DRIVE
      ? " It goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone (unless you exported a backup)."))) return;
    p.problems = p.problems.filter((x) => x.id !== q.id);
    q.deleted = true;
    selectedId = null; commit(["trashProblem", p, q]); el.problemDlg.close(); render(); toast(t("Deleted"));
  });

  // "Applies to" in the guide dialog: all projects, or the ticked ones.
  let editScope = [];
  function renderScope() {
    const box = el.guideForm.querySelector(".scope-projects");
    const some = el.guideForm.elements.scope.value === "some";
    box.hidden = !some;
    box.innerHTML = db.projects.map((p) => {
      const k = projKey(p);
      return `<button type="button" class="mod-chip ${editScope.includes(k) ? "on" : ""}" data-proj="${esc(k)}">${esc(p.name)}</button>`;
    }).join("");
  }
  el.guideForm.querySelectorAll('input[name="scope"]').forEach((r) => r.addEventListener("change", () => {
    if (r.value === "some" && !editScope.length && view === "project") editScope = [projKey(project())];
    renderScope();
  }));
  el.guideForm.querySelector(".scope-projects").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-proj]"); if (!b) return;
    const k = b.dataset.proj;
    editScope = editScope.includes(k) ? editScope.filter((x) => x !== k) : [...editScope, k];
    el.guideDlg.dataset.dirty = "1";
    renderScope();
  });

  // How-to guide dialog
  let editingGuide = null;
  function openGuide(g) {
    editingGuide = g ? g.id : null;
    const f = el.guideForm.elements;
    $("#guideDlgTitle").textContent = t(g ? "Edit how-to guide" : "New how-to guide");
    el.guideForm.querySelector("[data-delete]").style.visibility = g ? "visible" : "hidden";
    f.title.value = g ? g.title : query;
    f.modules.value = (g ? g.modules : moduleFilter ? [moduleFilter] : []).join(", ");
    f.tcodes.value = (g?.tcodes || []).join(", ");
    f.tables.value = (g?.tables || []).join(", ");
    f.tags.value = (g?.tags || []).join(", ");
    // Applies to: a new guide made from inside a project's guide filter starts with that project.
    editScope = g ? guideProjects(g).map(projKey) : (guideScope && guideScope !== "general" ? [guideScope] : []);
    el.guideForm.querySelector(`input[name="scope"][value="${editScope.length ? "some" : "all"}"]`).checked = true;
    renderScope();
    for (const k of ["purpose", "steps", "notes", "code"]) f[k].value = g?.[k] || "";
    preparePicker(el.guideForm, g);
    startShots(el.guideForm, g);
    el.guideDlg.showModal();
    f.title.focus();
  }

  wireDialog(el.guideDlg, el.guideForm, () => {
    const f = el.guideForm.elements;
    if (!f.title.value.trim()) { f.title.focus(); return; }
    if (f.scope.value === "some" && !editScope.length) { toast(t("Choose at least one project")); return; }
    const up = (s) => [...new Set(splitList(s).map((x) => x.toUpperCase()))];
    const data = {
      title: f.title.value.trim(),
      modules: up(f.modules.value), tcodes: up(f.tcodes.value), tables: up(f.tables.value),
      tags: splitList(f.tags.value).map((x) => x.toLowerCase()),
      projects: f.scope.value === "some" ? editScope.filter((k) => projByKey(k)) : [],
      purpose: f.purpose.value.trim(), steps: f.steps.value.trim(), notes: f.notes.value.trim(),
      code: f.code.value.replace(/\s+$/, ""),
      images: editShots,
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
    commit(["guide", null, g], ...removedShotOps());
    el.guideDlg.close(); render(); toast(t("Saved"));
  }, () => {
    const g = db.guides.find((x) => x.id === editingGuide);
    if (!g || !confirm(t("Delete the guide “{title}”?", { title: g.title }) + t(DRIVE
      ? " It goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone (unless you exported a backup)."))) return;
    db.guides = db.guides.filter((x) => x.id !== g.id);
    g.deleted = true;
    selectedId = null; commit(["trashGuide", null, g]); el.guideDlg.close(); render(); toast(t("Deleted"));
  });

  // Transaction / table dialog
  let editingRef = null, editingCode = null, scopeTouched = false;
  const guessScope = (code) => /^[ZY]/i.test(code) ? project().id : "std";   // Z/Y = customer objects
  function openRef(r, preset = {}) {
    editingRef = r ? r.id : null;
    editingCode = r ? r.code : null;
    scopeTouched = !!r;
    const inLib = view === "library";
    const f = el.refForm.elements;
    f.scope.innerHTML = `<option value="std">${t("Standard (all projects)")}</option>` +
      db.projects.map((x) => `<option value="${esc(x.id)}">${t("Only for project")}: ${esc(x.name)}</option>`).join("");
    const cur = r?.code || preset.code || "";
    f.scope.value = r ? (isStd(cur) ? "std" : (inLib ? (projectsUsing(cur)[0] || project()).id : project().id))
      : (inLib && libScope ? libScope : guessScope(cur));
    f.notes.closest(".lbl, label").hidden = inLib;
    $("#refDlgTitle").textContent = r ? t("Edit {code}", { code: r.code }) : t("New entry");
    el.refForm.querySelector("[data-delete]").style.visibility = r ? "visible" : "hidden";
    f.kind.value = r?.kind || preset.kind || refKind || "tcode";
    f.code.value = r?.code || preset.code || "";
    const code = r?.code || preset.code || "";
    f.description.value = libDesc(code);
    f.category.value = libCat(code);
    $("#categoryList").innerHTML = allCategories().map((c) => `<option value="${esc(c)}">`).join("");
    f.sharedNotes.value = libEntry(code)?.notes || "";
    f.notes.value = r?.notes || "";
    el.refDlg.showModal();
    (r || preset.code ? f.description : f.code).focus();
  }

  el.refForm.elements.scope.addEventListener("change", () => { scopeTouched = true; });
  el.refForm.elements.code.addEventListener("input", (ev) => {
    if (!scopeTouched && !(view === "library" && libScope)) el.refForm.elements.scope.value = guessScope(ev.target.value.trim());
  });

  wireDialog(el.refDlg, el.refForm, () => {
    const f = el.refForm.elements;
    const code = f.code.value.trim().toUpperCase();
    if (!code) { f.code.focus(); return; }
    const inLib = view === "library";
    const kind = f.kind.value;
    const scope = f.scope.value;
    const target = scope === "std" ? (inLib ? null : project()) : db.projects.find((x) => x.id === scope);
    const existing = libEntry(code);
    if (code !== editingCode && existing && (inLib || existing.standard || target?.refs.some((r) => r.code === code))) {
      toast(t("{code} is already in the list", { code })); return;
    }
    // The shared entry (description, notes, category, standard) — used by every project.
    let lib = editingCode ? libEntry(editingCode) : existing;
    const touched = new Set(projectsUsing(editingCode || code));
    if (lib && editingCode && editingCode !== code) {
      if (existing) { db.library = db.library.filter((e) => e !== lib); lib = existing; }
      else lib.code = code;
      for (const x of db.projects) for (const r of x.refs) if (r.code === editingCode) r.code = code;
    }
    if (!lib) { lib = normalizeRef({ kind, code }); db.library.push(lib); }
    Object.assign(lib, {
      kind, description: f.description.value.trim(), notes: f.sharedNotes.value.trim(),
      category: f.category.value.trim(), standard: scope === "std",
    });
    // The project's own list holds the entry (and its project notes).
    if (target) {
      let pr = target.refs.find((r) => r.code === code);
      if (!pr) { pr = normalizeRef({ kind, code }); target.refs.push(pr); }
      pr.kind = kind;
      if (!inLib && target === project()) pr.notes = f.notes.value.trim();
      touched.add(target);
    }
    for (const x of db.projects) if (x.refs.some((r) => r.code === code)) { x.refs.forEach((r) => { if (r.code === code) r.kind = kind; }); touched.add(x); }
    flashCode = code;
    commit(["library"], ...[...touched].map((x) => ["refs", x]));
    el.refDlg.close(); render(); toast(t("Saved"));
  }, () => {
    const code = editingCode;
    if (!code) return;
    if (view === "library" || isStd(code)) {
      if (!confirm(t("Delete {code} completely? It disappears from the library and from every project. Problems that mention it keep the code.", { code }))) return;
      const ps = projectsUsing(code);
      db.library = db.library.filter((e) => e.code !== code);
      ps.forEach((x) => { x.refs = x.refs.filter((r) => r.code !== code); });
      commit(["library"], ...ps.map((x) => ["refs", x]));
    } else {
      const p = project();
      if (!confirm(t("Remove {code} from this project's list? Its description stays in the shared list, and problems that mention it keep the code.", { code }))) return;
      p.refs = p.refs.filter((x) => x.code !== code);
      commit(["refs", p]);
    }
    el.refDlg.close(); render(); toast(t("Removed"));
  });

  // Project dialog
  let editingProject = null;
  function openProject(p) {
    editingProject = p ? p.id : null;
    const f = el.projectForm.elements;
    $("#projectDlgTitle").textContent = t(p ? "Rename project" : "New project");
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
    toast(t("Saved"));
  }, () => {
    const p = db.projects.find((x) => x.id === editingProject);
    if (!p || db.projects.length < 2) return;
    if (!confirm(t("Delete project “{name}” with its {p} problems and {r} transactions/tables?", { name: p.name, p: p.problems.length, r: p.refs.length }) + t(DRIVE
      ? " The project folder goes to the Google Drive bin, where you can restore it for 30 days."
      : " This can't be undone."))) return;
    db.projects = db.projects.filter((x) => x.id !== p.id);
    p.deleted = true;
    commit(["trashProject", p]);
    el.projectDlg.close(); switchProject(db.projects[0].id); toast(t("Project deleted"));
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
  $("#libNav").addEventListener("click", () => showLibrary());
  $("#favNav").addEventListener("click", () => showCollection("fav"));
  $("#scopeFilter").addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-scope]"); if (!li) return;
    if (view === "library") libScope = li.dataset.scope || null;
    else guideScope = li.dataset.scope || null;
    selectedId = null;
    render();
  });
  $("#projectGuidesBtn").addEventListener("click", () => showGuides(null, projKey(project())));
  $("#recentNav").addEventListener("click", () => showCollection("recent"));
  $("#projectPills").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-add-project")) openProject(null);
    else if (b.hasAttribute("data-guides")) showGuides();
    else if (b.hasAttribute("data-lib")) showLibrary();
    else switchProject(b.dataset.project);
  });
  $("#editProjectBtn").addEventListener("click", () => openProject(project()));

  el.moduleFilter.addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-module]"); if (!li) return;
    const m = li.dataset.module || null;
    moduleFilter = moduleFilter === m ? null : m;
    if (view === "library") view = "project";
    if (view === "project" && tab !== "problems") tab = "problems";
    render();
  });

  $("#statusFilter").addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-status]"); if (!li) return;
    const st = li.dataset.status || null;
    statusFilter = statusFilter === st ? null : st;
    tab = "problems"; everywhere = false;
    if (view === "library") view = "project";
    render();
  });

  $("#scopeBtn").addEventListener("click", () => {
    everywhere = !everywhere;
    collection = null;
    selectedId = null;
    render();
    el.search.focus();
  });

  el.list.addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-id]");
    if (li && (everywhere || collection)) openGlobal(li.dataset.id);
    else if (li) selectProblem(li.dataset.id);
  });

  el.detail.addEventListener("click", (ev) => {
    const tg = ev.target;
    if (tg.closest("#backBtn")) { document.querySelector(".content").classList.remove("show-detail"); return; }
    if (tg.closest("#favBtn")) { toggleFavorite(); return; }
    const exp = tg.closest("[data-export]");
    if (exp) { exp.closest("details").open = false; exportDetail(exp.dataset.export); return; }

    // Links between guides and problems work in both views.
    const toGuide = tg.closest("[data-guide]");
    if (toGuide) { showGuides(toGuide.dataset.guide); return; }
    const toProblem = tg.closest("[data-problem]");
    if (toProblem) {
      switchProject(toProblem.dataset.project);
      tab = "problems"; selectedId = toProblem.dataset.problem;
      document.querySelector(".content").classList.add("show-detail");
      render(); return;
    }

    if (view === "guides") {
      const g = db.guides.find((x) => x.id === selectedId);
      if (tg.closest("#editBtn")) openGuide(g);
      else if (tg.closest("#copyNoteBtn")) copy(guideNote(g), t("Steps copied"));
      else if (tg.closest("#copyCodeBtn")) copy(g.code, t("Code copied"));
      else if (tg.closest(".ref-line")) { query = el.search.value = tg.closest(".ref-line").dataset.ref; renderMain(); }
      return;
    }

    const q = project().problems.find((x) => x.id === selectedId);
    if (tg.closest("#editBtn")) openProblem(q);
    else if (tg.closest("#copyNoteBtn")) copy(ticketNote(q), t("Ticket note copied as Markdown"));
    else if (tg.closest("#copyCodeBtn")) copy(q.code, t("Code copied"));
    else if (tg.closest(".ref-line")) {
      const code = tg.closest(".ref-line").dataset.ref.toUpperCase();
      refKind = ""; flashCode = code;
      setTab("refs", code);
    } else if (tg.closest(".related a")) {
      query = ""; el.search.value = ""; moduleFilter = null;
      selectedId = tg.closest("a").dataset.id; render();
    }
  });

  el.refRows.addEventListener("click", (ev) => {
    const used = ev.target.closest("[data-used]");
    if (used) { moduleFilter = null; setTab("problems", used.dataset.used); return; }
    const tr = ev.target.closest("tr[data-ref-id]");
    if (!tr) return;
    const id = tr.dataset.refId;
    openRef(view === "library" ? db.library.find((e) => e.id === id) : projectRefs(project()).find((r) => r.id === id));
  });

  $("#newBtn").addEventListener("click", () =>
    view === "library" ? openRef(null) : view === "guides" ? openGuide(null) : tab === "problems" ? openProblem(null) : openRef(null));

  $("#exportBtn").addEventListener("click", () => {
    const clean = JSON.stringify(db, (k, v) =>
      (["drive", "driveId", "deleted", "blob"].includes(k) || (k === "src" && String(v).startsWith("blob:")) ? undefined : v), 2);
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
        if (!confirm(t("Add {p} projects with {n} problems and {g} guides from this backup to your Google Drive?", { p: incoming.projects.length, n: total, g: incoming.guides.length }))) return;
        for (const r of incoming.library) {
          const mine = libEntry(r.code);
          if (!mine) db.library.push(r);
          else {
            if (!mine.description) mine.description = r.description;
            if (!mine.notes) mine.notes = r.notes;
            if (!mine.category) mine.category = r.category;
          }
        }
        commit(["library"]);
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
        render(); toast(t("Importing… watch the save status at the top"));
        return;
      }
      if (!confirm(t("Replace all current data with this backup ({p} projects)?", { p: data.projects.length }))) return;
      db = incoming; selectedId = null; query = ""; el.search.value = "";
      commit(); render(); toast(t("Backup imported"));
    } catch { toast(t("That file isn't a SAP Brain backup")); }
    finally { ev.target.value = ""; }
  });

  $("#resetBtn").addEventListener("click", () => {
    if (!confirm(t("Replace everything with the sample data? Export a backup first if you want to keep yours."))) return;
    db = seed(); selectedId = null; query = ""; el.search.value = ""; moduleFilter = null;
    commit(); render();
  });

  document.addEventListener("keydown", (ev) => {
    if (document.querySelector("dialog[open]")) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (ev.key === "Escape" && everywhere && !el.search.value) { everywhere = false; render(); return; }
    if (ev.key === "Escape" && document.activeElement === el.search) {
      el.search.value = query = ""; el.search.blur(); render(); return;
    }
    if ((everywhere || collection) && ev.key === "Enter" && selectedId && !ev.metaKey && !ev.ctrlKey &&
        (document.activeElement === el.search || !typing)) {
      ev.preventDefault(); openGlobal(selectedId); return;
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
    else if (ev.key === "e" && view === "project" && tab === "problems" && selectedId) {
      ev.preventDefault(); openProblem(project().problems.find((x) => x.id === selectedId));
    }
    else if (view === "project" && (ev.key === "1" || ev.key === "2")) { setTab(ev.key === "1" ? "problems" : "refs"); }
    else if (listView() && (ev.key === "ArrowDown" || ev.key === "j")) { ev.preventDefault(); move(1); }
    else if (listView() && (ev.key === "ArrowUp" || ev.key === "k")) { ev.preventDefault(); move(-1); }
  });

  const listView = () => view === "guides" || (view === "project" && tab === "problems");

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
    driveMeta.imagesId = result.imagesId;
    driveMeta.libraryId = result.libraryId;
    const guides = result.guides.map((g) => ({ ...normalizeGuide(g), id: g.driveId, driveId: g.driveId }));
    const projects = result.projects.map((p) => ({
      id: p.drive.folderId, name: p.name, description: p.description, drive: p.drive,
      problems: p.problems.map((q) => ({ ...normalizeProblem(q), id: q.driveId, driveId: q.driveId })),
      refs: p.refs.map(normalizeRef).filter((r) => r.code),
    }));
    // New items get Drive ids once saved, so match the open project by its folder id.
    const prev = db && db.projects.find((x) => x.id === db.activeProjectId);
    const wanted = prev?.drive?.folderId || prev?.id || localStorage.getItem(ACTIVE_KEY);
    let library;
    if (result.library) {
      library = result.library.map(normalizeRef).filter((r) => r.code);
      for (const p of projects) for (const r of p.refs) r.description = "";
    } else {
      // First load with the shared list: build it from the projects and save everything once.
      library = migrateLibrary(projects);
      needsLibrarySave = true;
    }
    return { projects, guides, library, activeProjectId: projects.some((p) => p.id === wanted) ? wanted : projects[0]?.id };
  }

  let needsLibrarySave = false;
  async function loadFromDrive() {
    const status = $("#signinStatus");
    const result = await SapDrive.loadAll((msg) => { status.textContent = msg; });
    db = fromDrive(result);
    if (needsLibrarySave) {
      needsLibrarySave = false;
      commit(["library"], ...db.projects.map((p) => ["refs", p]));
    }
    lastLoad = Date.now();
    if (!db.projects.length) {
      // First time: start with two empty projects.
      for (const name of ["Project 1", "Project 2"]) {
        const p = { id: uid("p"), name, description: t("Rename me: click Rename next to the project name"), problems: [], refs: [] };
        db.projects.push(p);
        commit(["project", p], ["refs", p]);
      }
      db.activeProjectId = db.projects[0].id;
      toast(t("Created a “SAP Brain” folder in your Google Drive"));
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
    status.textContent = t("Waiting for Google sign-in…");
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
      if (needsLibrarySave) { needsLibrarySave = false; commit(["library"], ...db.projects.map((p) => ["refs", p])); }
      lastLoad = Date.now();
      setSync("saved");
      render();
      if (force) toast(t("Up to date with Google Drive"));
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
      if (queue.length && !confirm(t("Some changes are not saved to Google Drive yet. Sign out anyway and lose them?"))) return;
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

  $("#refCatFilter").addEventListener("change", (ev) => { refCategory = ev.target.value; renderRefs(); });

  // ---------- sort dropdown ----------
  const sortSelect = $("#sortSelect");
  sortSelect.value = sortMode;
  sortSelect.addEventListener("change", () => {
    sortMode = sortSelect.value;
    localStorage.setItem("sapbrain.sort", sortMode);
    renderMain();
  });

  // ---------- light / dark ----------
  const THEME_KEY = "sapbrain.theme";
  function applyTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    $("#themeBtn").textContent = t(dark ? "☀️ Light" : "🌙 Dark");
  }
  $("#themeBtn").addEventListener("click", () => {
    localStorage.setItem(THEME_KEY, document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    applyTheme();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  applyTheme();

  // ---------- language ----------
  function showLang() {
    $("#langBtn").textContent = SapI18n.lang === "de" ? "🌐 English" : "🌐 Deutsch";
    document.querySelectorAll(".lang-pick").forEach((b) => b.classList.toggle("on", b.dataset.lang === SapI18n.lang));
  }
  $("#langBtn").addEventListener("click", () => SapI18n.setLang(SapI18n.lang === "de" ? "en" : "de"));
  document.querySelectorAll(".lang-pick").forEach((b) => b.addEventListener("click", () => SapI18n.setLang(b.dataset.lang)));
  SapI18n.onChange(() => {
    showLang();
    applyTheme();
    document.querySelectorAll(".fmt-bar").forEach(fillBar);
    if (db) { render(); setSync(syncState); }
  });
  SapI18n.translatePage();
  showLang();

  // ---------- stay signed in ----------
  // Google sign-ins last about an hour. Shortly before that (or after it ran out), the next
  // click anywhere quietly renews it, so the "Reconnect" bar rarely shows up.
  let renewing = false;
  document.addEventListener("click", (ev) => {
    if (!DRIVE || !db || renewing || ev.target.closest("#reconnectBtn, #signinBtn, #signoutBtn")) return;
    if (SapDrive.expiresIn() > 10 * 60 * 1000) return;
    renewing = true;
    SapDrive.signIn()
      .then(() => { flush(); setSync(queue.length ? "saving" : "saved"); })
      .catch(() => { /* the Reconnect bar stays as fallback */ })
      .finally(() => { renewing = false; });
  }, true);

  start();
})();
