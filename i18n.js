// English / German texts for SAP Brain.
// The English text is the key; DE holds the German version. Missing entries fall back to English.
// {name} placeholders are filled in by t(text, { name: … }).
window.SapI18n = (() => {
  "use strict";

  const DE = {
    // ---------- page, sign-in, sidebar ----------
    "SAP Brain — Solved problems by project": "SAP Brain — Gelöste Probleme nach Projekt",
    "Your solved SAP problems, transactions and tables, saved in your own Google Drive.":
      "Deine gelösten SAP-Probleme, Transaktionen und Tabellen – gespeichert in deinem eigenen Google Drive.",
    "Sign in with Google": "Mit Google anmelden",
    "Your notes are stored as text files in a “SAP Brain” folder in your Google Drive. This app can only see the files it created, never the rest of your Drive.":
      "Deine Notizen werden als Textdateien im Ordner „SAP Brain“ in deinem Google Drive gespeichert. Die App sieht nur Dateien, die sie selbst erstellt hat – nie den Rest deines Drives.",
    "Not connected to Google Drive. Your changes are kept here until you reconnect.":
      "Nicht mit Google Drive verbunden. Deine Änderungen bleiben hier, bis du dich wieder verbindest.",
    "Reconnect": "Neu verbinden",
    "Solved problems by project": "Gelöste Probleme nach Projekt",
    "Projects": "Projekte",
    "+ Add project": "+ Projekt hinzufügen",
    "Add project": "Projekt hinzufügen",
    "Not tied to a project": "Projektunabhängig",
    "Library": "Bibliothek",
    "🌐 General (all projects)": "🌐 Allgemein (alle Projekte)",
    "📘 How-to guides": "📘 Anleitungen",
    "⭐ Favorites": "⭐ Favoriten",
    "🕘 Recently opened": "🕘 Zuletzt geöffnet",
    "Module": "Modul",
    "Status": "Status",
    "🌙 Dark": "🌙 Dunkel",
    "☀️ Light": "☀️ Hell",
    "Export backup": "Sicherung exportieren",
    "Import": "Importieren",
    "Reset": "Zurücksetzen",
    "↻ Reload": "↻ Neu laden",
    "Sign out": "Abmelden",
    "Switch light / dark": "Hell / dunkel umschalten",
    "Replace everything with the sample data": "Alles durch die Beispieldaten ersetzen",
    "Load changes made on another computer": "Änderungen von einem anderen Computer laden",
    "Switch language": "Sprache wechseln",

    // ---------- header, toolbar, list ----------
    "Rename": "Umbenennen",
    "Solved problems": "Gelöste Probleme",
    "Transactions & tables": "Transaktionen & Tabellen",
    "🔎 Everywhere": "🔎 Überall",
    "Search all projects and how-to guides at once": "Alle Projekte und Anleitungen auf einmal durchsuchen",
    "All": "Alle",
    "Transactions": "Transaktionen",
    "Tables": "Tabellen",
    "+ New": "+ Neu",
    "Sort": "Sortierung",
    "Sort: best match / newest": "Sortierung: beste Treffer / neueste",
    "Sort: newest first": "Sortierung: neueste zuerst",
    "Sort: oldest first": "Sortierung: älteste zuerst",
    "Sort: A–Z": "Sortierung: A–Z",
    "Sort: last changed": "Sortierung: zuletzt geändert",
    "Type": "Typ",
    "Code": "Code",
    "What it's for": "Wofür",
    "all projects": "alle Projekte",
    "Notes": "Notizen",
    "this project": "dieses Projekt",
    "Used in": "Verwendet in",

    // ---------- dialogs ----------
    "New problem": "Neues Problem",
    "Close": "Schließen",
    "Title": "Titel",
    "Modules": "Module",
    "click to select": "zum Auswählen klicken",
    "Keywords / tags": "Stichwörter / Tags",
    "Transactions used": "Verwendete Transaktionen",
    "Tables used": "Verwendete Tabellen",
    "Ticket number": "Ticketnummer",
    "optional": "optional",
    "Solved": "Gelöst",
    "Workaround": "Workaround",
    "Open": "Offen",
    "Date solved": "Gelöst am",
    "Problem / error message": "Problem / Fehlermeldung",
    "Root cause": "Ursache",
    "How I solved it": "So habe ich es gelöst",
    "one step per line": "ein Schritt pro Zeile",
    "Code / query": "Code / Abfrage",
    "Screenshots": "Screenshots",
    "Paste with Cmd+V / Ctrl+V, or": "Einfügen mit Cmd+V / Strg+V, oder",
    "Add image": "Bild hinzufügen",
    "New transactions and tables are added to this project's “Transactions & tables” list automatically, so you can describe them there.":
      "Neue Transaktionen und Tabellen kommen automatisch in die Liste „Transaktionen & Tabellen“ dieses Projekts – dort kannst du sie beschreiben.",
    "Delete": "Löschen",
    "Cancel": "Abbrechen",
    "Save": "Speichern",
    "New how-to guide": "Neue Anleitung",
    "When to use it": "Wann verwenden",
    "Steps": "Schritte",
    "Notes / tips": "Notizen / Tipps",
    "New transaction or table": "Neue Transaktion oder Tabelle",
    "Transaction": "Transaktion",
    "Table": "Tabelle",
    "Report": "Report",
    "Function module": "Funktionsbaustein",
    "Reports": "Reports",
    "Function modules": "Funktionsbausteine",
    "New entry": "Neuer Eintrag",
    "Standard": "Standard",
    "Valid for": "Gültig für",
    "Standard = shown in every project": "Standard = in jedem Projekt sichtbar",
    "Standard (all projects)": "Standard (alle Projekte)",
    "Only for project": "Nur für Projekt",
    "Standard: shown in every project": "Standard: in jedem Projekt sichtbar",
    "🧾 Transactions & tables": "🧾 Transaktionen & Tabellen",
    "Everything from all projects. Standard entries appear in every project, project entries only in their project.": "Alle Einträge aus allen Projekten. Standard-Einträge erscheinen in jedem Projekt, projektbezogene nur in ihrem Projekt.",
    "Search all transactions, tables, reports and function modules…": "Alle Transaktionen, Tabellen, Reports und Funktionsbausteine durchsuchen…",
    "{code} is already in the list": "{code} ist schon in der Liste",
    "Delete {code} completely? It disappears from the library and from every project. Problems that mention it keep the code.": "{code} ganz löschen? Der Eintrag verschwindet aus der Bibliothek und aus allen Projekten. Probleme, die ihn erwähnen, behalten den Code.",
    "1 report": "1 Report",
    "{n} reports": "{n} Reports",
    "1 function module": "1 Funktionsbaustein",
    "{n} function modules": "{n} Funktionsbausteine",
    "Category": "Kategorie",
    "shared · e.g. Vertragskonto, Billing, Master data": "gemeinsam · z. B. Vertragskonto, Fakturierung, Stammdaten",
    "“What it's for” and “Notes” are shared: write them once and every project shows them.":
      "„Wofür“ und „Notizen“ gelten für alle Projekte: einmal schreiben, überall sichtbar.",
    "shared with all projects": "für alle Projekte",
    "shared: key fields, tips, gotchas": "gemeinsam: wichtige Felder, Tipps, Stolperfallen",
    "Notes for this project only": "Notizen nur für dieses Projekt",
    "e.g. client-specific settings, Z-tables": "z. B. kundenspezifische Einstellungen, Z-Tabellen",
    "Project": "Projekt",
    "Project name": "Projektname",
    "Description": "Beschreibung",
    "Delete project": "Projekt löschen",
    "Short summary you'd search for later": "Kurze Zusammenfassung, nach der du später suchst",
    "month-end, account determination": "Monatsabschluss, Kontenfindung",
    "e.g. Schedule a background job": "z. B. Hintergrundjob einplanen",
    "Choose or type a new one": "Auswählen oder neu eingeben",
    "Revenue account determination": "Erlöskontenfindung",
    "e.g. Client A – SD support": "z. B. Kunde A – SD-Support",
    "System, scope, period…": "System, Umfang, Zeitraum…",

    // ---------- save status ----------
    "Demo mode: saved in this browser only": "Demo-Modus: nur in diesem Browser gespeichert",
    "✓ Saved to Google Drive": "✓ In Google Drive gespeichert",
    "Saving to Google Drive…": "Speichere in Google Drive…",
    "Not saved yet: retrying": "Noch nicht gespeichert: neuer Versuch",
    "({n} waiting)": "({n} wartend)",
    "Not connected: 1 change waiting": "Nicht verbunden: 1 Änderung wartet",
    "Not connected: {n} changes waiting": "Nicht verbunden: {n} Änderungen warten",
    "Not connected to Google Drive": "Nicht mit Google Drive verbunden",

    // ---------- views ----------
    "All modules": "Alle Module",
    "From all projects and how-to guides.": "Aus allen Projekten und Anleitungen.",
    "Filter this list…": "Diese Liste filtern…",
    "Step-by-step instructions you can use in any project.": "Schritt-für-Schritt-Anleitungen für jedes Projekt.",
    "Search guides: keywords or transaction…  e.g. “job”, SM36, “who changed”":
      "Anleitungen durchsuchen: Stichwort oder Transaktion…  z. B. „Job“, SM36, „wer geändert“",
    "Search {name}: keywords, error text, T-code or table…  e.g. “billing not posted”, VKOA":
      "{name} durchsuchen: Stichwort, Fehlertext, Transaktion oder Tabelle…  z. B. „Faktura nicht gebucht“, VKOA",
    "Search transactions & tables in {name}…  e.g. VBRK, “credit”, “posting period”":
      "Transaktionen & Tabellen in {name} durchsuchen…  z. B. VBRK, „Kredit“, „Buchungsperiode“",
    "Search ALL projects and how-to guides…  e.g. VKOA, INC-12345, “background job”":
      "ALLE Projekte und Anleitungen durchsuchen…  z. B. VKOA, INC-12345, „Hintergrundjob“",
    "Searching all projects and guides": "Suche in allen Projekten und Anleitungen",
    "Type a keyword, transaction or ticket number.": "Stichwort, Transaktion oder Ticketnummer eingeben.",
    "🔎 Search everywhere": "🔎 Überall suchen",
    "Finds problems in <b>all projects</b> and your <b>how-to guides</b> at once.<br><br>Click a result to open it. Click <b>🔎 Everywhere</b> again to search only where you are.":
      "Findet Probleme in <b>allen Projekten</b> und deinen <b>Anleitungen</b> auf einmal.<br><br>Klicke auf einen Treffer, um ihn zu öffnen. Klicke nochmals auf <b>🔎 Überall</b>, um nur dort zu suchen, wo du gerade bist.",
    "1 result in all projects and guides": "1 Treffer in allen Projekten und Anleitungen",
    "{n} results in all projects and guides": "{n} Treffer in allen Projekten und Anleitungen",
    "Nothing found anywhere.<br>Try a transaction or fewer words.": "Nirgends etwas gefunden.<br>Versuche eine Transaktion oder weniger Wörter.",
    "1 result": "1 Treffer",
    "{n} results": "{n} Treffer",
    "Click a result to open it in its project or in How-to guides.<br>With the keyboard: <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open.":
      "Klicke auf einen Treffer, um ihn in seinem Projekt oder in den Anleitungen zu öffnen.<br>Mit der Tastatur: <kbd>↑</kbd> <kbd>↓</kbd> auswählen, <kbd>Enter</kbd> öffnen.",
    "📘 How-to guide": "📘 Anleitung",
    "How-to guide": "Anleitung",
    "Remove from favorites": "Aus Favoriten entfernen",
    "Add to favorites": "Zu Favoriten hinzufügen",
    "1 entry": "1 Eintrag",
    "{n} entries": "{n} Einträge",
    "No favorites yet.<br>Open a problem or guide and click ☆ to add it.": "Noch keine Favoriten.<br>Öffne ein Problem oder eine Anleitung und klicke auf ☆.",
    "Nothing opened yet on this computer.": "Auf diesem Computer wurde noch nichts geöffnet.",
    "Your starred problems and guides from all projects.": "Deine markierten Probleme und Anleitungen aus allen Projekten.",
    "The last 20 entries you opened on this computer.": "Die letzten 20 Einträge, die du auf diesem Computer geöffnet hast.",
    "Click one to open it.": "Zum Öffnen anklicken.",
    "Added to favorites": "Zu Favoriten hinzugefügt",
    "Removed from favorites": "Aus Favoriten entfernt",
    "Export ▾": "Exportieren ▾",
    "Word file downloaded": "Word-Datei heruntergeladen",
    "Allow pop-ups for this site to export a PDF": "Erlaube Pop-ups für diese Seite, um ein PDF zu exportieren",

    // ---------- problems ----------
    "{n} of {total} matching “{q}”": "{n} von {total} passend zu „{q}“",
    "1 solved problem": "1 gelöstes Problem",
    "{n} solved problems": "{n} gelöste Probleme",
    "Nothing found.<br>Try a T-code, a table, or fewer words.": "Nichts gefunden.<br>Versuche eine Transaktion, eine Tabelle oder weniger Wörter.",
    "No problems in this project yet.<br>Press <kbd>N</kbd> to write down the first one.":
      "Noch keine Probleme in diesem Projekt.<br>Drücke <kbd>N</kbd>, um das erste zu erfassen.",
    "Select a problem, or press <kbd>N</kbd> to add one.": "Wähle ein Problem aus oder drücke <kbd>N</kbd>, um eins anzulegen.",
    "Open in Transactions & tables": "In Transaktionen & Tabellen öffnen",
    "Markdown for a ticket or handover": "Markdown für ein Ticket oder eine Übergabe",
    "Copy as ticket note": "Als Ticket-Notiz kopieren",
    "Edit": "Bearbeiten",
    "← Back to list": "← Zurück zur Liste",
    "Applies to": "Gilt für",
    "All projects": "Alle Projekte",
    "Selected projects": "Ausgewählte Projekte",
    "🌐 All projects": "🌐 Alle Projekte",
    "🌐 General": "🌐 Allgemein",
    "📘 Guides for this project": "📘 Anleitungen für dieses Projekt",
    "Choose at least one project": "Wähle mindestens ein Projekt aus",
    "✓ Solved {date}": "✓ Gelöst {date}",
    "Date": "Datum",
    "Opened {date}": "Eröffnet {date}",
    "Since {date}": "Seit {date}",
    "Ticket": "Ticket",
    "Problem": "Problem",
    "Copy": "Kopieren",
    "Related problems (same transactions / tables)": "Ähnliche Probleme (gleiche Transaktionen / Tabellen)",
    "Created {c} · Updated {u}": "Erstellt {c} · Geändert {u}",
    "Screenshot": "Screenshot",
    "Edit problem": "Problem bearbeiten",
    "New problem in {name}": "Neues Problem in {name}",
    "Saved": "Gespeichert",
    "Saved. 1 new code added to Transactions & tables": "Gespeichert. 1 neuer Code zu Transaktionen & Tabellen hinzugefügt",
    "Saved. {n} new codes added to Transactions & tables": "Gespeichert. {n} neue Codes zu Transaktionen & Tabellen hinzugefügt",
    "Delete “{title}”?": "„{title}“ löschen?",
    " It goes to the Google Drive bin, where you can restore it for 30 days.": " Es kommt in den Google-Drive-Papierkorb und kann dort 30 Tage lang wiederhergestellt werden.",
    " This can't be undone (unless you exported a backup).": " Das kann nicht rückgängig gemacht werden (außer du hast eine Sicherung exportiert).",
    "Deleted": "Gelöscht",
    "Ticket note copied as Markdown": "Ticket-Notiz als Markdown kopiert",
    "Code copied": "Code kopiert",
    "Couldn't access the clipboard": "Kein Zugriff auf die Zwischenablage",
    "You have unsaved changes. Close without saving?": "Du hast ungespeicherte Änderungen. Ohne Speichern schließen?",
    "Open the existing entry? Your unsaved changes here will be lost.": "Den vorhandenen Eintrag öffnen? Deine ungespeicherten Änderungen hier gehen verloren.",
    "⚠️ Looks similar to something you already have:": "⚠️ Sieht ähnlich aus wie ein vorhandener Eintrag:",
    "+ other": "+ weitere",
    "Type a module and press Enter": "Modul eingeben und Enter drücken",

    // ticket note text
    "Status": "Status",
    "Resolution": "Lösung",

    // ---------- formatting toolbar ----------
    "Bold (Cmd+B)": "Fett (Cmd+B)",
    "Italic (Cmd+I)": "Kursiv (Cmd+I)",
    "Transaction / code style": "Transaktion / Code-Schrift",
    "• List": "• Liste",
    "Bullet list": "Aufzählung",
    "1. List": "1. Liste",
    "Numbered list": "Nummerierte Liste",
    "🔗 Link": "🔗 Link",
    "Link": "Link",
    "▦ Table": "▦ Tabelle",
    "Insert a small table": "Kleine Tabelle einfügen",
    "Link address (https://…)": "Linkadresse (https://…)",
    "bold text": "fetter Text",
    "italic text": "kursiver Text",
    "link text": "Linktext",
    "| Column 1 | Column 2 |\n|---|---|\n| value | value |\n": "| Spalte 1 | Spalte 2 |\n|---|---|\n| Wert | Wert |\n",

    // ---------- screenshots ----------
    "Remove screenshot": "Screenshot entfernen",
    "No screenshots yet.": "Noch keine Screenshots.",
    "Screenshot added": "Screenshot hinzugefügt",
    "{n} screenshots added": "{n} Screenshots hinzugefügt",
    "Screenshot: sign in again to load": "Screenshot: zum Laden erneut anmelden",

    // ---------- guides ----------
    "1 guide": "1 Anleitung",
    "{n} guides": "{n} Anleitungen",
    "Nothing found.<br>Try a transaction or fewer words.": "Nichts gefunden.<br>Versuche eine Transaktion oder weniger Wörter.",
    "No guides yet.<br>Press <kbd>N</kbd> to write your first how-to.": "Noch keine Anleitungen.<br>Drücke <kbd>N</kbd>, um deine erste zu schreiben.",
    "Select a guide, or press <kbd>N</kbd> to add one.": "Wähle eine Anleitung aus oder drücke <kbd>N</kbd>, um eine anzulegen.",
    "Find guides with {code}": "Anleitungen mit {code} finden",
    "Copy the steps to send or paste": "Schritte kopieren, um sie zu senden oder einzufügen",
    "Copy steps": "Schritte kopieren",
    "When to use": "Wann verwenden",
    "Problems that use the same transactions / tables": "Probleme mit denselben Transaktionen / Tabellen",
    "Edit how-to guide": "Anleitung bearbeiten",
    "Delete the guide “{title}”?": "Die Anleitung „{title}“ löschen?",
    "Steps copied": "Schritte kopiert",

    // ---------- transactions & tables ----------
    "All categories": "Alle Kategorien",
    "Without category": "Ohne Kategorie",
    "1 transaction": "1 Transaktion",
    "{n} transactions": "{n} Transaktionen",
    "1 table": "1 Tabelle",
    "{n} tables": "{n} Tabellen",
    "Nothing found. Try another keyword.": "Nichts gefunden. Versuche ein anderes Stichwort.",
    "No transactions or tables yet. Press <kbd>N</kbd> to add one.": "Noch keine Transaktionen oder Tabellen. Drücke <kbd>N</kbd>, um eine hinzuzufügen.",
    "Add a description…": "Beschreibung hinzufügen…",
    "1 problem": "1 Problem",
    "problem": "Problem",
    "problems": "Probleme",
    "{n} problems": "{n} Probleme",
    "Edit {code}": "{code} bearbeiten",
    "{code} is already in this project": "{code} ist bereits in diesem Projekt",
    "Remove {code} from this project's list? Its description stays in the shared list, and problems that mention it keep the code.":
      "{code} aus der Liste dieses Projekts entfernen? Die Beschreibung bleibt in der gemeinsamen Liste, und Probleme behalten den Code.",
    "Removed": "Entfernt",

    // ---------- projects ----------
    "Rename project": "Projekt umbenennen",
    "New project": "Neues Projekt",
    "Delete project “{name}” with its {p} problems and {r} transactions/tables?":
      "Projekt „{name}“ mit {p} Problemen und {r} Transaktionen/Tabellen löschen?",
    " The project folder goes to the Google Drive bin, where you can restore it for 30 days.":
      " Der Projektordner kommt in den Google-Drive-Papierkorb und kann dort 30 Tage lang wiederhergestellt werden.",
    " This can't be undone.": " Das kann nicht rückgängig gemacht werden.",
    "Project deleted": "Projekt gelöscht",
    "Rename me: click Rename next to the project name": "Benenne mich um: auf „Umbenennen“ neben dem Projektnamen klicken",

    // ---------- backup, sign-in, Drive ----------
    "Add {p} projects with {n} problems and {g} guides from this backup to your Google Drive?":
      "{p} Projekte mit {n} Problemen und {g} Anleitungen aus dieser Sicherung zu deinem Google Drive hinzufügen?",
    "Importing… watch the save status at the top": "Importiere… achte oben auf den Speicherstatus",
    "Replace all current data with this backup ({p} projects)?": "Alle aktuellen Daten durch diese Sicherung ersetzen ({p} Projekte)?",
    "Backup imported": "Sicherung importiert",
    "That file isn't a SAP Brain backup": "Diese Datei ist keine SAP-Brain-Sicherung",
    "Replace everything with the sample data? Export a backup first if you want to keep yours.":
      "Alles durch die Beispieldaten ersetzen? Exportiere vorher eine Sicherung, wenn du deine Daten behalten willst.",
    "Created a “SAP Brain” folder in your Google Drive": "Ordner „SAP Brain“ in deinem Google Drive angelegt",
    "Waiting for Google sign-in…": "Warte auf die Google-Anmeldung…",
    "Up to date with Google Drive": "Auf dem neuesten Stand mit Google Drive",
    "Some changes are not saved to Google Drive yet. Sign out anyway and lose them?":
      "Einige Änderungen sind noch nicht in Google Drive gespeichert. Trotzdem abmelden und sie verlieren?",
    "Could not load Google sign-in. Check the internet connection.": "Google-Anmeldung konnte nicht geladen werden. Prüfe die Internetverbindung.",
    "SAP Brain needs permission to save files in your Google Drive. Please sign in again and tick the Drive box.":
      "SAP Brain braucht die Erlaubnis, Dateien in deinem Google Drive zu speichern. Bitte melde dich erneut an und setze das Häkchen bei Drive.",
    "Sign-in window was closed.": "Das Anmeldefenster wurde geschlossen.",
    "Sign-in failed ({type}).": "Anmeldung fehlgeschlagen ({type}).",
    "Looking for your SAP Brain folder…": "Suche deinen SAP-Brain-Ordner…",
    "Creating the SAP Brain folder in your Drive…": "Lege den SAP-Brain-Ordner in deinem Drive an…",
    "Loading your notes… {done} / {total}": "Lade deine Notizen… {done} / {total}",
  };

  const KEY = "sapbrain.lang";
  let lang = localStorage.getItem(KEY) || ((navigator.language || "").toLowerCase().startsWith("de") ? "de" : "en");

  function t(text, vars) {
    let s = lang === "de" && DE[text] !== undefined ? DE[text] : text;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return s;
  }

  // Parts of the page that the app draws itself (and user content) are never touched here.
  const SKIP = [
    "#list", "#detail", "#refRows", "#projectList", "#moduleFilter", "#statusFilter", "#projectPills",
    ".shots-list", ".module-picker", "#projectName", "#projectDesc", "#syncStatus", "#resultCount",
    "#refCount", ".similar", "#signinStatus", "#toast", "#refCatFilter", ".count", ".tab-count",
    "#search", "#themeBtn", "#langBtn", "#problemDlgTitle", "#guideDlgTitle", "#refDlgTitle", "#projectDlgTitle",
    "textarea", "input[type=text]", "script", "style",
  ].join(",");

  // Translates the fixed texts of the page (labels, buttons, placeholders, tooltips).
  function translatePage(root = document.body) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const parent = n.parentElement;
      if (!parent || parent.closest(SKIP)) continue;
      if (n.__src === undefined) {
        const k = n.nodeValue.trim();
        if (!k || DE[k] === undefined) continue;
        n.__src = k;
        n.__shown = k;
      }
      const next = t(n.__src);
      n.nodeValue = n.nodeValue.replace(n.__shown, next);
      n.__shown = next;
    }
    for (const node of root.querySelectorAll("[placeholder], [title]")) {
      if (node.closest(SKIP)) continue;
      for (const attr of ["placeholder", "title"]) {
        if (!node.hasAttribute(attr)) continue;
        const store = "__" + attr;
        if (node[store] === undefined) {
          const v = node.getAttribute(attr);
          if (DE[v] === undefined) continue;
          node[store] = v;
        }
        node.setAttribute(attr, t(node[store]));
      }
    }
    document.documentElement.lang = lang;
  }

  const listeners = [];
  function setLang(next) {
    lang = next === "de" ? "de" : "en";
    localStorage.setItem(KEY, lang);
    translatePage();
    listeners.forEach((fn) => fn(lang));
  }

  return { t, translatePage, setLang, onChange: (fn) => listeners.push(fn), get lang() { return lang; } };
})();
