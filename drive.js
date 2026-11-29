// Google Drive storage for SAP Brain.
//
// Layout in the user's Drive (all plain Markdown, readable without this app):
//   SAP Brain/
//     <Project name>/
//       README.md                       project name + description
//       Transactions and tables.md      one Markdown table
//       Problems/
//         2025-03-14 <title>.md         one file per solved problem
//
// The app uses the "drive.file" permission: it can only see files it created itself,
// never the rest of the user's Drive.
window.SapDrive = (() => {
  "use strict";

  const API = "https://www.googleapis.com/drive/v3";
  const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const FOLDER = "application/vnd.google-apps.folder";
  const CACHE_KEY = "sapbrain.drivecache.v1";
  const TAG = "sapbrain"; // appProperties key marking what each file is

  const tr = (s, v) => (window.SapI18n ? SapI18n.t(s, v) : s);
  let token = null;
  let tokenExpires = 0;
  let tokenClient = null;
  let pendingAuth = null;

  // ---------- sign-in ----------
  function loadGis() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(tr("Could not load Google sign-in. Check the internet connection.")));
      document.head.appendChild(s);
    });
  }

  async function init(clientId) {
    await loadGis();
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        const p = pendingAuth; pendingAuth = null;
        if (!p) return;
        if (resp.error) return p.reject(new Error(resp.error_description || resp.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
          return p.reject(new Error(tr("SAP Brain needs permission to save files in your Google Drive. Please sign in again and tick the Drive box.")));
        }
        token = resp.access_token;
        tokenExpires = Date.now() + (Number(resp.expires_in) || 3600) * 1000 - 60000;
        p.resolve();
      },
      error_callback: (err) => {
        const p = pendingAuth; pendingAuth = null;
        if (p) p.reject(new Error(err.type === "popup_closed" ? tr("Sign-in window was closed.") : tr("Sign-in failed ({type}).", { type: err.type })));
      },
    });
  }

  // Must be called from a click (browsers block the Google pop-up otherwise).
  function signIn() {
    return new Promise((resolve, reject) => {
      pendingAuth = { resolve, reject };
      tokenClient.requestAccessToken({ prompt: "" });
    });
  }

  // Also forgets the cached copies of the notes on this computer.
  function signOut() {
    if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
    token = null; tokenExpires = 0;
    cache = {};
    localStorage.removeItem(CACHE_KEY);
  }

  const hasToken = () => !!token && Date.now() < tokenExpires;
  const expiresIn = () => (token ? tokenExpires - Date.now() : 0);

  // ---------- HTTP ----------
  class AuthError extends Error {}

  async function req(url, opts = {}) {
    if (!hasToken()) throw new AuthError("Signed out");
    const res = await fetch(url, { ...opts, headers: { Authorization: "Bearer " + token, ...(opts.headers || {}) } });
    if (res.status === 401) { token = null; throw new AuthError("Session expired"); }
    if (!res.ok) {
      let msg = res.status + " " + res.statusText;
      try { msg = (await res.json()).error.message || msg; } catch { /* keep status */ }
      throw new Error("Google Drive: " + msg);
    }
    return res;
  }
  const json = async (url, opts) => (await req(url, opts)).json();

  function multipart(meta, content) {
    const boundary = "sapbrain" + Math.random().toString(36).slice(2);
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
    return { body, headers: { "Content-Type": `multipart/related; boundary=${boundary}` } };
  }

  // ---------- local cache (so start-up only downloads files that changed) ----------
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { cache = {}; }
  const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* cache is optional */ } };
  const remember = (file, text) => { cache[file.id] = { m: file.modifiedTime, t: text }; };

  // ---------- files ----------
  const FIELDS = "id,name,mimeType,parents,modifiedTime,createdTime,appProperties";

  async function listAll() {
    const files = [];
    let pageToken = "";
    do {
      const q = encodeURIComponent("trashed = false");
      const url = `${API}/files?q=${q}&pageSize=1000&spaces=drive&fields=nextPageToken,files(${FIELDS})` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
      const page = await json(url);
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  async function download(file) {
    const c = cache[file.id];
    if (c && c.m === file.modifiedTime) return c.t;
    const text = await (await req(`${API}/files/${file.id}?alt=media`)).text();
    remember(file, text);
    return text;
  }

  async function createFolder(name, parent, kind) {
    return json(`${API}/files?fields=${FIELDS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: parent ? [parent] : undefined, appProperties: { [TAG]: kind } }),
    });
  }

  async function createFile(name, parent, kind, content) {
    const m = multipart({ name, parents: [parent], mimeType: "text/markdown", appProperties: { [TAG]: kind } }, content);
    const f = await json(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, { method: "POST", ...m });
    remember(f, content); saveCache();
    return f;
  }

  async function updateFile(id, name, content) {
    const m = multipart({ name }, content);
    const f = await json(`${UPLOAD}/files/${id}?uploadType=multipart&fields=${FIELDS}`, { method: "PATCH", ...m });
    remember(f, content); saveCache();
    return f;
  }

  async function rename(id, name) {
    return json(`${API}/files/${id}?fields=${FIELDS}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
    });
  }

  // Deleting moves to the Drive bin, so it can be restored for 30 days.
  async function trash(id) {
    await json(`${API}/files/${id}?fields=id`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }),
    });
    delete cache[id]; saveCache();
  }

  async function pool(items, size, fn) {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
    }));
    return out;
  }

  // ---------- high level ----------
  const kindOf = (f) => (f.appProperties || {})[TAG];
  const safeName = (s) => String(s || "").replace(/[\\/]+/g, "-").trim() || "Project";

  // Reads everything into { projects: [...] }. Creates the SAP Brain folder on first use.
  async function loadAll(onProgress = () => {}) {
    onProgress(tr("Looking for your SAP Brain folder…"));
    const files = await listAll();
    const byParent = new Map();
    for (const f of files) for (const p of f.parents || []) {
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(f);
    }

    let roots = files.filter((f) => kindOf(f) === "root").sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    let root = roots[0];
    const firstRun = !root;
    if (!root) {
      onProgress(tr("Creating the SAP Brain folder in your Drive…"));
      root = await createFolder("SAP Brain", null, "root");
    }

    const projectFolders = (byParent.get(root.id) || []).filter((f) => kindOf(f) === "project")
      .sort((a, b) => a.createdTime.localeCompare(b.createdTime));

    // Collect every text file we need, then download them in parallel.
    const jobs = [];
    const projects = projectFolders.map((folder) => {
      const kids = byParent.get(folder.id) || [];
      const problemsFolder = kids.find((f) => kindOf(f) === "problems");
      const readme = kids.find((f) => kindOf(f) === "readme");
      const refsFile = kids.find((f) => kindOf(f) === "refs");
      const problemFiles = problemsFolder ? (byParent.get(problemsFolder.id) || []).filter((f) => kindOf(f) === "problem") : [];
      const p = {
        name: folder.name, description: "", problems: [], refs: [],
        drive: { folderId: folder.id, savedName: folder.name, problemsId: problemsFolder?.id || null, readmeId: readme?.id || null, refsId: refsFile?.id || null },
      };
      if (readme) jobs.push({ file: readme, apply: (t) => { p.description = SapMarkdown.projectFromMarkdown(t).description; } });
      if (refsFile) jobs.push({ file: refsFile, apply: (t) => { p.refs = SapMarkdown.refsFromMarkdown(t); } });
      for (const f of problemFiles) {
        jobs.push({ file: f, apply: (t) => { p.problems.push({ ...SapMarkdown.problemFromMarkdown(t), driveId: f.id }); } });
      }
      return p;
    });

    // How-to guides: one folder next to the projects, not tied to any project.
    const guidesFolder = (byParent.get(root.id) || []).find((f) => kindOf(f) === "guides");
    const guides = [];
    for (const f of guidesFolder ? (byParent.get(guidesFolder.id) || []).filter((x) => kindOf(x) === "guide") : []) {
      jobs.push({ file: f, apply: (t) => { guides.push({ ...SapMarkdown.guideFromMarkdown(t), driveId: f.id }); } });
    }

    let done = 0;
    await pool(jobs, 6, async (j) => {
      j.apply(await download(j.file));
      done++;
      if (jobs.length > 5) onProgress(tr("Loading your notes… {done} / {total}", { done, total: jobs.length }));
    });

    // Forget cached files that no longer exist.
    const alive = new Set(files.map((f) => f.id));
    for (const id of Object.keys(cache)) if (!alive.has(id)) delete cache[id];
    saveCache();

    const imagesFolder = (byParent.get(root.id) || []).find((f) => kindOf(f) === "images");
    const libraryFile = (byParent.get(root.id) || []).find((f) => kindOf(f) === "library");
    const library = libraryFile ? SapMarkdown.refsFromMarkdown(await download(libraryFile)) : null;
    return {
      rootId: root.id, guidesId: guidesFolder?.id || null, imagesId: imagesFolder?.id || null,
      libraryId: libraryFile?.id || null, library, firstRun, projects, guides,
    };
  }

  async function saveProject(rootId, p) {
    const d = p.drive || (p.drive = {});
    const name = safeName(p.name);
    if (!d.folderId) {
      d.folderId = (await createFolder(name, rootId, "project")).id;
    } else if (d.savedName !== name) {
      await rename(d.folderId, name);
    }
    d.savedName = name;
    if (!d.problemsId) d.problemsId = (await createFolder("Problems", d.folderId, "problems")).id;
    const readme = SapMarkdown.projectToMarkdown(p);
    if (!d.readmeId) d.readmeId = (await createFile("README.md", d.folderId, "readme", readme)).id;
    else await updateFile(d.readmeId, "README.md", readme);
  }

  // rows: the project's list with descriptions filled in from the shared list (for reading outside the app).
  async function saveRefs(p, rows = p.refs) {
    const d = p.drive;
    const md = SapMarkdown.refsToMarkdown(rows, p.name);
    if (!d.refsId) d.refsId = (await createFile("Transactions and tables.md", d.folderId, "refs", md)).id;
    else await updateFile(d.refsId, "Transactions and tables.md", md);
  }

  async function saveProblem(p, q) {
    const md = SapMarkdown.problemToMarkdown(q);
    const name = SapMarkdown.fileName(q);
    if (!q.driveId) q.driveId = (await createFile(name, p.drive.problemsId, "problem", md)).id;
    else await updateFile(q.driveId, name, md);
  }

  // meta = { rootId, guidesId }; the guides folder is created on first use.
  async function saveGuide(meta, g) {
    if (!meta.guidesId) meta.guidesId = (await createFolder("How-to guides", meta.rootId, "guides")).id;
    const md = SapMarkdown.guideToMarkdown(g);
    const name = SapMarkdown.fileName(g);
    if (!g.driveId) g.driveId = (await createFile(name, meta.guidesId, "guide", md)).id;
    else await updateFile(g.driveId, name, md);
  }

  // The shared transactions & tables list for all projects: "SAP Brain/Transactions and tables (all projects).md".
  async function saveLibrary(meta, library) {
    const name = "Transactions and tables (all projects).md";
    const md = SapMarkdown.refsToMarkdown(library, "", "Notes", "# Transactions & tables (all projects)", true);
    if (!meta.libraryId) meta.libraryId = (await createFile(name, meta.rootId, "library", md)).id;
    else await updateFile(meta.libraryId, name, md);
  }

  // Screenshots live in "SAP Brain/Screenshots"; notes link to them by file id.
  async function uploadImage(meta, blob, name) {
    if (!meta.imagesId) meta.imagesId = (await createFolder("Screenshots", meta.rootId, "images")).id;
    const boundary = "sapbrain" + Math.random().toString(36).slice(2);
    const head =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: [meta.imagesId], appProperties: { [TAG]: "image" } }) +
      `\r\n--${boundary}\r\nContent-Type: ${blob.type || "image/jpeg"}\r\n\r\n`;
    const body = new Blob([head, blob, `\r\n--${boundary}--`]);
    const f = await json(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
    });
    return f.id;
  }

  async function imageBlob(id) {
    return (await req(`${API}/files/${id}?alt=media`)).blob();
  }

  return {
    saveGuide, uploadImage, imageBlob, saveLibrary,
    init, signIn, signOut, hasToken, expiresIn, loadAll, saveProject, saveRefs, saveProblem, trash, AuthError,
  };
})();
