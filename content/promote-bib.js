var PromoteBib = (() => {
  const PREF_PREFIX = "extensions.promoteBib.";
  const MENU_ID = "promote-bib-menu";
  const MENUITEM_ID = "promote-bib-qdbib-menuitem";


  let pluginRootURI = "";

  function pref(key, fallback = "") {
    const value = Zotero.Prefs.get(PREF_PREFIX + key);
    return value === undefined || value === null ? fallback : value;
  }

  function setPref(key, value) {
    Zotero.Prefs.set(PREF_PREFIX + key, value);
  }

  function boolPref(key, fallback = true) {
    const value = pref(key, fallback);
    if (value === undefined || value === null || value === "") {
      return fallback;
    }
    return value === true || value === "true" || value === 1 || value === "1";
  }

  function settings() {
    return {
      qdBibPath: String(pref("qdBibPath")),
      referencesRoot: String(pref("referencesRoot")),
      zoteroFilesRoot: String(pref("zoteroFilesRoot")),
      journalAbbreviationsPath: String(pref("journalAbbreviationsPath")),
      mdTemplatePath: String(pref("mdTemplatePath")),
      createMarkdownNote: boolPref("createMarkdownNote", true),
    };
  }

  async function startup({ rootURI }) {
    pluginRootURI = rootURI;
  }

  async function shutdown() {
    for (const win of Zotero.getMainWindows()) {
      onMainWindowUnload(win);
    }
  }

  function onMainWindowLoad(win) {
    addItemContextMenu(win);
  }

  function addItemContextMenu(win) {
    const doc = win.document;
    const itemMenu = doc.getElementById("zotero-itemmenu");

    if (!itemMenu || doc.getElementById(MENU_ID)) {
      return;
    }

    const menu = doc.createXULElement("menu");
    menu.id = MENU_ID;
    menu.setAttribute("label", "Promote to bib file");
    menu.setAttribute("class", "menu-iconic");
    menu.setAttribute("image", "chrome://promote-bib/content/icons/favicon-32.png");

    const popup = doc.createXULElement("menupopup");

    const qdItem = doc.createXULElement("menuitem");
    qdItem.id = MENUITEM_ID;
    qdItem.setAttribute("label", masterBibMenuLabel());
    qdItem.addEventListener("command", () => promoteSelected(win, false));
    popup.appendChild(qdItem);

    menu.appendChild(popup);
    itemMenu.appendChild(menu);

    itemMenu.addEventListener("popupshowing", () => updateMenuState(win));

    Zotero.debug("Promote-Bib: item context menu added");
  }


  function onMainWindowUnload(win) {
    const doc = win.document;
    doc.getElementById(MENU_ID)?.remove();
  }

  function updateMenuState(win) {
    const doc = win.document;
    const menuItem = doc.getElementById(MENUITEM_ID);
    if (!menuItem) return;

    menuItem.setAttribute("label", masterBibMenuLabel());

    const selected = selectedRegularItems(win);
    if (selected.length) {
      menuItem.removeAttribute("disabled");
    } else {
      menuItem.setAttribute("disabled", "true");
    }
  }

  function masterBibMenuLabel() {
    const path = String(pref("qdBibPath") || "").trim();
    return basename(path) || "Master bib file";
  }

  function basename(path) {
    return String(path || "")
      .replace(/[\\\/]+$/, "")
      .split(/[\\\/]/)
      .pop();
  }

  function selectedRegularItems(win) {
    const items = win.ZoteroPane?.getSelectedItems?.() || [];
    return items.filter(item => item && item.isRegularItem && item.isRegularItem());
  }

  async function promoteSelected(win, apply) {
    const selected = selectedRegularItems(win);
    if (!selected.length) {
      await alert(win, "Promote-Bib", "Select one or more regular Zotero items first.");
      return;
    }

    const config = settings();
    const missing = requiredSettings(config);
    if (missing.length) {
      await alert(
        win,
        "Promote-Bib settings required",
        "Set these paths first in Zotero Settings -> Promote-Bib:\n\n" + missing.join("\n")
      );
      return;
    }

    try {
      const result = await promoteItems(selected, config, apply);
      const confirmText = result.stdout + (apply ? "" : "\nApply these changes now?");
      if (!apply) {
        const ok = Services.prompt.confirm(win, "Promote-Bib dry run", confirmText);
        if (ok) {
          await promoteItems(selected, config, true);
          await alert(win, "Promote-Bib", "Applied changes.");
        }
      } else {
        await alert(win, "Promote-Bib", result.stdout);
      }
    } catch (error) {
      Zotero.debug(`Promote-Bib error: ${error.stack || error}`);
      await alert(win, "Promote-Bib error", String(error.message || error));
    }
  }

  function requiredSettings(config) {
    const missing = [];
    if (!config.qdBibPath) missing.push("Master bib file path");
    if (!config.referencesRoot) missing.push("References root");
    if (!config.zoteroFilesRoot) missing.push("ZoteroFiles root");
    if (config.createMarkdownNote && !config.mdTemplatePath) {
      missing.push("Reference note Markdown template");
    }
    return missing;
  }

  async function promoteItems(items, config, apply) {
    const qdText = await readText(config.qdBibPath);
    const entries = parseBibEntries(qdText);
    const usedKeys = new Set(entries.map(entry => entry.key));
    const plans = [];

    for (const item of items) {
      const meta = await itemMetadata(item, config);
      const duplicate = duplicateMatch(meta, entries);
      const status = duplicate ? "existing" : "new";
      const bibKey = duplicate ? duplicate.key : nextBibKey(meta, usedKeys);
      const bibEntry = duplicate ? "" : buildBibEntry(meta, bibKey);
      plans.push({ item, meta, duplicate, status, bibKey, bibEntry });
    }

    const stdout = formatPlan(plans, config, apply);
    await writeNewBibEntries(config.qdBibPath, plans);

    if (apply) {
      await applyPlans(plans, config, qdText);
    }

    return { stdout, plans };
  }

  async function itemMetadata(item, config) {
    const creators = item.getCreators().map(creator => ({
      firstName: creator.firstName || "",
      lastName: creator.lastName || creator.name || "",
      fieldMode: creator.fieldMode || 0,
    }));
    const title = item.getField("title") || "";
    const date = item.getField("date") || "";
    const year = ((date.match(/\b(18|19|20|21)\d{2}\b/) || [])[0]) || "";
    const journal = item.getField("journalAbbreviation") || item.getField("publicationTitle") || "";
    const volume = item.getField("volume") || "";
    const number = item.getField("issue") || "";
    const pages = normalizePages(item.getField("pages") || "");
    const doi = item.getField("DOI") || "";
    const citationKey = item.getField("citationKey") || parseExtraCitationKey(item.getField("extra") || "");
    const pdfInfo = await firstPDFInfo(item);
    const pdfPath = pdfInfo.path;
    const pdfKey = pdfInfo.key;
    const collections = await itemCollections(item);
    const tags = item.getTags ? item.getTags().map(tag => tag.tag).filter(Boolean).sort() : [];

    return {
      itemID: item.id,
      itemKey: item.key,
      itemType: item.itemType,
      citationKey,
      title,
      creators,
      firstAuthor: creators[0]?.lastName || "NoAuthor",
      year,
      journal,
      volume,
      number,
      pages,
      doi,
      url: item.getField("url") || "",
      pdfPath,
      pdfExists: Boolean(pdfPath),
      pdfKey,
      zoteroItemLink: `zotero://select/library/items/${item.key}`,
      zoteroPDFLink: pdfKey ? `zotero://open/library/items/${pdfKey}` : "",
      zoteroCollections: collections,
      zoteroTags: tags,
      referencesRoot: config.referencesRoot,
      zoteroFilesRoot: config.zoteroFilesRoot,
    };
  }

  async function firstPDFInfo(item) {
    const ids = item.getAttachments();
    for (const id of ids) {
      const attachment = await Zotero.Items.getAsync(id);
      if (attachment?.attachmentContentType === "application/pdf" && attachment.getFilePathAsync) {
        return {
          key: attachment.key || "",
          path: await attachment.getFilePathAsync(),
        };
      }
    }
    return { key: "", path: "" };
  }

  async function itemCollections(item) {
    try {
      const ids = item.getCollections ? item.getCollections() : [];
      const names = [];
      for (const id of ids) {
        const collection = await Zotero.Collections.getAsync(id);
        if (collection?.name) {
          names.push(collection.name);
        }
      }
      return names.sort();
    } catch (e) {
      Zotero.debug("Promote-Bib collection lookup failed: " + e);
      return [];
    }
  }

  function parseExtraCitationKey(extra) {
    const match = String(extra).match(/^Citation Key:\s*(.+)$/mi);
    return match ? match[1].trim() : "";
  }

  function parseBibEntries(text) {
    const entries = [];
    const re = /@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
    let match;
    while ((match = re.exec(text))) {
      entries.push({
        type: match[1],
        key: match[2],
        fields: parseBibFields(match[3]),
      });
    }
    return entries;
  }

  function parseBibFields(body) {
    const fields = {};
    const re = /([A-Za-z][A-Za-z0-9_-]*)\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|[^,\n]+),?/g;
    let match;
    while ((match = re.exec(body))) {
      fields[match[1].toLowerCase()] = cleanBibValue(match[2]);
    }
    return fields;
  }

  function cleanBibValue(value) {
    return String(value || "").replace(/^\{+|\}+$/g, "").replace(/\s+/g, " ").trim();
  }

  function duplicateMatch(meta, entries) {
    const doi = normalizeID(meta.doi);
    if (doi) {
      const byDOI = entries.find(entry => normalizeID(entry.fields.doi) === doi);
      if (byDOI) return byDOI;
    }
    const targetTitle = normalizeTitle(meta.title);
    const targetAuthor = normalizeText(meta.firstAuthor);
    const targetJournal = normalizeText(meta.journal);
    let best = null;
    for (const entry of entries) {
      if (normalizeText(firstBibAuthor(entry.fields.author)) !== targetAuthor) continue;
      if (String(entry.fields.year || "") !== String(meta.year || "")) continue;
      if (normalizeText(entry.fields.journal || "") !== targetJournal) continue;
      const score = similarity(targetTitle, normalizeTitle(entry.fields.title || ""));
      if (!best || score > best.score) best = { entry, score };
    }
    return best && best.score >= 0.94 ? best.entry : null;
  }

  function nextBibKey(meta, usedKeys) {
    const base = `${authorKeyPart(meta.firstAuthor)}${meta.year}`;
    for (const suffix of suffixes()) {
      const key = base + suffix;
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        return key;
      }
    }
    throw new Error(`Cannot generate key for ${meta.title}`);
  }

  function suffixes() {
    const values = [""];
    const letters = "abcdefghijklmnopqrstuvwxyz";
    for (const a of letters) values.push(a);
    for (const a of letters) for (const b of letters) values.push(a + b);
    return values;
  }

  function authorKeyPart(lastName) {
    return String(lastName || "NoAuthor")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map(part => part[0].toUpperCase() + part.slice(1))
      .join("") || "NoAuthor";
  }

  function buildBibEntry(meta, bibKey) {
    const fields = [
      ["author", meta.creators.map(bibName).join(" and "), true],
      ["title", `{{${titleCase(meta.title)}}}`, false],
      ["journal", meta.journal, true],
      ["year", meta.year, true],
      ["volume", meta.volume, true],
      ["number", meta.number, true],
      ["pages", meta.pages, true],
    ];
    if (meta.doi && !citationComplete(meta)) {
      fields.push(["doi", meta.doi, true]);
    }
    const lines = [`@article{${bibKey},`];
    for (const [name, value, brace] of fields) {
      if (!value) continue;
      lines.push(`  ${name} = ${brace ? `{${value}}` : value},`);
    }
    lines.push("}");
    return lines.join("\n");
  }

  function bibName(creator) {
    return creator.firstName && creator.lastName ? `${creator.lastName}, ${creator.firstName}` : creator.lastName || creator.firstName;
  }

  function formatPlan(plans, config, apply) {
    const lines = ["Promotion plan:"];
    plans.forEach((plan, index) => {
      const citation = journalCitation(plan.meta);
      lines.push(`[${index + 1}] Key: ${plan.meta.citationKey} -> ${plan.bibKey}: ${plan.status}`);
      lines.push(`    Title: ${plan.meta.title}`);
      lines.push(`    Journal citation: ${citation}`);
      if (plan.status === "existing") {
        lines.push("    This reference is already in bib file:");
        lines.push(`    - BibTeX key: ${plan.bibKey}`);
        lines.push(`    - Title: ${plan.duplicate.fields.title || plan.meta.title}`);
        lines.push(`    - Journal citation: ${existingJournalCitation(plan.duplicate)}`);
      }
      if (config.createMarkdownNote) {
        const noteText = `Note: ${referenceNotePath(plan.meta, plan.bibKey)}`;
        lines.push(`    ${citationComplete(plan.meta) ? "" : "Citation info is not complete, thus DOI is added. "}${noteText}`);
      } else {
        lines.push("    Markdown reference note creation is disabled.");
      }
      lines.push("");
    });
    lines.push(apply ? "Applied changes to bib file, Zotero citation keys, and reference notes." : `Dry-run BibTeX output: ${newBibEntriesPath(config.qdBibPath)}`);
    return lines.join("\n");
  }

  async function writeNewBibEntries(qdBibPath, plans) {
    const entries = plans.filter(plan => plan.status === "new").map(plan => plan.bibEntry);
    await writeText(newBibEntriesPath(qdBibPath), entries.length ? entries.join("\n\n") + "\n" : "% No new BibTeX entries generated.\n");
  }

  async function applyPlans(plans, config, originalQDText) {
    const newEntries = plans.filter(plan => plan.status === "new").map(plan => plan.bibEntry);
    if (newEntries.length) {
      await writeText(config.qdBibPath, appendEntries(originalQDText, newEntries));
    }

    for (const plan of plans) {
      await setCitationKey(plan.item, plan.bibKey);

      if (config.createMarkdownNote) {
        await writeReferenceNote(plan, config);
      }
    }
  }

  async function setCitationKey(item, key) {
    try {
      item.setField("citationKey", key);
    } catch (error) {
      const extra = item.getField("extra") || "";
      const nextExtra = extra.match(/^Citation Key:/mi)
        ? extra.replace(/^Citation Key:.*$/mi, `Citation Key: ${key}`)
        : `Citation Key: ${key}\n${extra}`.trim();
      item.setField("extra", nextExtra);
    }
    await item.saveTx();
  }

  async function writeReferenceNote(plan, config) {
    if (!config.mdTemplatePath) {
      throw new Error("Markdown template is required for creating reference note.");
    }

    const path = referenceNotePath(plan.meta, plan.bibKey);
    if (await exists(path)) return;

    const text = await referenceNoteTextFromTemplate(plan.meta, plan.bibKey, config.mdTemplatePath);
    await ensureDirectory(parentPath(path));
    await writeText(path, text);
  }

  function referenceNotePath(meta, bibKey) {
    const filename = `${sanitize(meta.firstAuthor)}-${meta.year}-${sanitize(titleCase(meta.title))}.md`;
    if (meta.pdfPath && meta.pdfPath.startsWith(meta.zoteroFilesRoot)) {
      const relDir = parentPath(meta.pdfPath.slice(meta.zoteroFilesRoot.length).replace(/^\/+/, ""));
      return joinPath(meta.referencesRoot, relDir, filename);
    }
    return joinPath(meta.referencesRoot, "_Unsorted", filename);
  }

  async function referenceNoteTextFromTemplate(meta, bibKey, templatePath) {
    const templateText = await readText(templatePath);
    const template = loadReferenceTemplate(templateText, templatePath);

    const computed = computedReferenceFrontmatter(meta, bibKey);
    const frontmatter = referenceFrontmatterFromTemplate(
      computed,
      template.defaults,
      template.keyOrder
    );

    const publicFrontmatter = {};
    for (const [key, value] of Object.entries(frontmatter)) {
      if (!key.startsWith("_")) {
        publicFrontmatter[key] = value;
      }
    }

    const body = renderReferenceTemplateBody(
      template.body,
      frontmatter,
      {},
      ""
    );

    return dumpFrontmatterWithOrder(publicFrontmatter, template.keyOrder) + "\n\n" + body;
  }

  function computedReferenceFrontmatter(meta, bibKey) {
    const today = new Date().toISOString().slice(0, 10);
    const referenceType = meta.itemType === "journalArticle" ? "article" : (meta.itemType || "article");

    return {
      bib_citation_key: bibKey,
      key_status: bibKey ? "bib-ready" : "zotero-only",
      citation_ready: Boolean(bibKey),
      aliases: referenceAliases(bibKey, meta.citationKey),
      type: "reference",
      reference_type: referenceType,
      title: meta.title,
      authors: meta.creators.map(c => `${c.firstName} ${c.lastName}`.trim()).filter(Boolean),
      first_author: meta.firstAuthor || "",
      year: meta.year ? Number(meta.year) : "",
      journal: meta.journal || "",
      doi: meta.doi || "",
      url: meta.url || "",
      volume: meta.volume || "",
      issue: meta.number || "",
      pages: meta.pages || "",
      pdf_path: meta.pdfPath || "",
      pdf_exists: Boolean(meta.pdfPath),
      zotero_citation_key: meta.citationKey || "",
      zotero_item_id: meta.itemKey || "",
      zotero_pdf_id: meta.pdfKey || "",
      zotero_item_link: meta.zoteroItemLink || "",
      zotero_pdf_link: meta.zoteroPDFLink || "",
      zotero_collections: meta.zoteroCollections || [],
      ai_status: "none",
      topics: [],
      claims_supported: [],
      claims_challenged: [],
      related_references: [],
      importance: 3,
      citation_roles: [],
      zotero_tags: meta.zoteroTags || [],
      obsidian_tags: [],
      created: today,
      modified: today,
      last_checked: today,
    };
  }

  function referenceAliases(bibKey, citationKey) {
    if (bibKey) return [bibKey];
    if (citationKey) return [`@${citationKey}`];
    return [];
  }

  function loadReferenceTemplate(text, templatePath) {
    const parts = splitFrontmatterText(text, templatePath);
    const defaults = parseSimpleYAML(parts.frontmatter);
    const keyOrder = frontmatterKeyOrder(parts.frontmatter);
    return {
      defaults,
      keyOrder,
      body: parts.body,
    };
  }

  function splitFrontmatterText(text, path) {
    const match = String(text || "").match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)([\s\S]*)$/);
    if (!match) {
      throw new Error(`${path} does not start with YAML frontmatter`);
    }
    return {
      frontmatter: match[1],
      body: String(match[2] || "").replace(/^\n+/, ""),
    };
  }

  function parseSimpleYAML(frontmatter) {
    const data = {};
    let currentKey = null;

    for (const rawLine of String(frontmatter || "").split(/\r?\n/)) {
      if (!rawLine.trim()) continue;

      if (/^\s/.test(rawLine) && currentKey) {
        const stripped = rawLine.trim();
        if (stripped.startsWith("- ")) {
          if (!Array.isArray(data[currentKey])) data[currentKey] = [];
          data[currentKey].push(parseScalar(stripped.slice(2).trim()));
        }
        continue;
      }

      const index = rawLine.indexOf(":");
      if (index < 0) continue;

      currentKey = rawLine.slice(0, index).trim();
      const value = rawLine.slice(index + 1).trim();

      if (value === "") {
        data[currentKey] = [];
      } else {
        data[currentKey] = parseScalar(value);
      }
    }

    return data;
  }

  function parseScalar(value) {
    if (value === "[]") return [];
    if (value === "\"\"" || value === "''") return "";
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      return value.slice(1, -1).replace(/\\"/g, "\"").replace(/\\'/g, "'");
    }
    if (value === "true") return true;
    if (value === "false") return false;
    if (value === "null" || value === "None" || value === "~") return null;
    if (/^-?\d+$/.test(value)) return Number(value);
    return value;
  }

  function frontmatterKeyOrder(frontmatterText) {
    const keys = [];
    for (const line of String(frontmatterText || "").split(/\r?\n/)) {
      if (/^\s/.test(line) || !line.trim()) continue;
      const index = line.indexOf(":");
      if (index < 0) continue;
      const key = line.slice(0, index).trim();
      if (key && !keys.includes(key)) keys.push(key);
    }
    return keys;
  }

  function referenceFrontmatterFromTemplate(computed, templateDefaults, templateKeyOrder) {
    const merged = Object.assign({}, templateDefaults);

    for (const key of templateKeyOrder) {
      if (Object.prototype.hasOwnProperty.call(computed, key)) {
        merged[key] = computed[key];
      }
    }

    for (const [key, value] of Object.entries(computed)) {
      if (key.startsWith("_")) {
        merged[key] = value;
      } else if (!Object.prototype.hasOwnProperty.call(merged, key) && !templateKeyOrder.includes(key)) {
        merged[key] = value;
      }
    }

    return merged;
  }

  function dumpFrontmatterWithOrder(frontmatter, keyOrder) {
    const orderedKeys = keyOrder.filter(key => Object.prototype.hasOwnProperty.call(frontmatter, key));
    for (const key of Object.keys(frontmatter)) {
      if (!orderedKeys.includes(key)) orderedKeys.push(key);
    }

    const lines = ["---"];
    for (const key of orderedKeys) {
      const dumped = dumpYAMLValue(frontmatter[key]);
      if (dumped.length === 1) {
        lines.push(`${key}: ${dumped[0]}`);
      } else {
        lines.push(`${key}:${dumped[0]}`);
        lines.push(...dumped.slice(1));
      }
    }
    lines.push("---");
    return lines.join("\n");
  }

  function dumpYAMLValue(value) {
    if (typeof value === "boolean") return [value ? "true" : "false"];
    if (typeof value === "number" && Number.isFinite(value)) return [String(value)];
    if (value === null || value === undefined) return [""];
    if (Array.isArray(value)) {
      if (!value.length) return ["[]"];
      return ["", ...value.map(item => `  - ${yamlQuote(String(item))}`)];
    }
    return [yamlQuote(String(value))];
  }

  function yamlQuote(value) {
    return `"${String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }

  function renderReferenceTemplateBody(templateBody, frontmatter, rawFrontmatter, rawBody) {
    let body = String(templateBody || "");
    const title = String(frontmatter.title || "");
    body = body.replace(/\{\{title\}\}/g, title);

    const replacements = {
      "Zotero item": markdownLink("Open item", String(frontmatter.zotero_item_link || "")),
      "Zotero PDF": markdownLink("Open PDF", String(frontmatter.zotero_pdf_link || "")),
      "DOI": doiMarkdownLink(String(frontmatter.doi || "")),
      "Local PDF": fileMarkdownLink("Open local PDF", String(frontmatter.pdf_path || "")),
      "BibTeX key": "`" + String(frontmatter.bib_citation_key || "") + "`",
      "Zotero key": "`" + String(frontmatter.zotero_citation_key || "") + "`",
    };

    for (const [label, value] of Object.entries(replacements)) {
      const pattern = new RegExp(`^- ${escapeRegExp(label)}:[ \\t]*.*$`, "gm");
      body = body.replace(pattern, `- ${label}: ${value}`);
    }

    const rawNoteTitle = String(rawFrontmatter.zotero_note_title || "");
    const sourceNoteLine = rawNoteTitle ? `Source note: ${rawNoteTitle}` : "No raw Zotero note was imported.";
    const imported = [sourceNoteLine, String(rawBody || "").trimEnd()].filter(Boolean).join("\n").trim();

    body = replaceManagedBlock(
      body,
      "<!-- BEGIN:ZOTERO_IMPORTED_ANNOTATIONS -->",
      "<!-- END:ZOTERO_IMPORTED_ANNOTATIONS -->",
      imported
    );

    return body.trimEnd() + "\n";
  }

  function replaceManagedBlock(body, startMarker, endMarker, content) {
    const pattern = new RegExp(`(${escapeRegExp(startMarker)})([\\s\\S]*?)${escapeRegExp(endMarker)}`);
    if (!pattern.test(body)) return body;

    return body.replace(
      pattern,
      `$1\n\n${content}\n\n${endMarker}`
    );
  }

  function markdownLink(label, target) {
    if (!target) return "";
    const escapedLabel = String(label).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
    return `[${escapedLabel}](${target})`;
  }

  function fileMarkdownLink(label, path) {
    if (!path) return "";
    return markdownLink(label, "file://" + encodeURI(path));
  }

  function doiMarkdownLink(doi) {
    if (!doi) return "";
    return markdownLink(doi, `https://doi.org/${doi}`);
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function appendEntries(text, entries) {
    const updated = `% Updated ${new Date().getFullYear()}/${new Date().getMonth() + 1}/${new Date().getDate()} by Xiang Sun`;
    const body = text.trimEnd().replace(/\n% Updated \d{4}\/\d{1,2}\/\d{1,2} by Xiang Sun\s*$/, "").trimEnd();
    return `${body}\n\n${entries.join("\n\n")}\n\n\n${updated}\n`;
  }

  function citationComplete(meta) {
    return Boolean(meta.volume && meta.number && meta.pages);
  }

  function journalCitation(meta) {
    const authors = meta.creators.map(c => shortName(c)).join(", ");
    const venue = [meta.journal, meta.volume].filter(Boolean).join(" ");
    const pagePart = meta.pages ? `${venue}, ${meta.pages}` : venue;
    return `${[authors, pagePart].filter(Boolean).join(", ")}${meta.year ? ` (${meta.year})` : ""}`;
  }

  function existingJournalCitation(entry) {
    const fields = entry.fields;
    const authors = String(fields.author || "").split(" and ").map(abbrevBibName).join(", ");
    const venue = [fields.journal, fields.volume].filter(Boolean).join(" ");
    const pagePart = fields.pages ? `${venue}, ${fields.pages}` : venue;
    return `${[authors, pagePart].filter(Boolean).join(", ")}${fields.year ? ` (${fields.year})` : ""}`;
  }

  function shortName(c) {
    const initials = String(c.firstName || "").split(/\s+/).filter(Boolean).map(p => p[0] + ".").join(" ");
    return initials && c.lastName ? `${initials} ${c.lastName}` : c.lastName || c.firstName;
  }

  function abbrevBibName(author) {
    const [last, first = ""] = author.includes(",") ? author.split(",", 2).map(s => s.trim()) : [author.trim().split(/\s+/).pop(), ""];
    const initials = first.split(/\s+/).filter(Boolean).map(p => p[0] + ".").join(" ");
    return initials ? `${initials} ${last}` : last;
  }

  function titleCase(value) {
    return String(value || "").replace(/\w\S*/g, word => word[0].toUpperCase() + word.slice(1).toLowerCase());
  }

  function firstBibAuthor(authorField) {
    const first = String(authorField || "").split(" and ")[0].trim();
    return first.includes(",") ? first.split(",")[0].trim() : first.split(/\s+/).pop();
  }

  function normalizePages(value) {
    return String(value || "").replace(/\s*[-–—]\s*/g, "--").trim();
  }

  function normalizeID(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function normalizeTitle(value) {
    return normalizeText(String(value || "").replace(/[{}]/g, ""));
  }

  function normalizeText(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function similarity(a, b) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const longer = a.length > b.length ? a : b;
    const shorter = a.length > b.length ? b : a;
    return (longer.length - editDistance(longer, shorter)) / longer.length;
  }

  function editDistance(a, b) {
    const costs = [];
    for (let i = 0; i <= a.length; i++) {
      let last = i;
      for (let j = 0; j <= b.length; j++) {
        if (i === 0) costs[j] = j;
        else if (j > 0) {
          let next = costs[j - 1];
          if (a[i - 1] !== b[j - 1]) next = Math.min(Math.min(next, last), costs[j]) + 1;
          costs[j - 1] = last;
          last = next;
        }
      }
      if (i > 0) costs[b.length] = last;
    }
    return costs[b.length];
  }

  function newBibEntriesPath(qdBibPath) {
      return joinPath(parentPath(qdBibPath), "new-bib-entries.bib");
    }

  async function readText(path) {
    return Zotero.File.getContentsAsync(path);
  }

  async function writeText(path, text) {
    await ensureDirectory(parentPath(path));
    return Zotero.File.putContentsAsync(path, text);
  }

  async function exists(path) {
    try {
      return await OS.File.exists(path);
    } catch (e) {
      try {
        await Zotero.File.getContentsAsync(path);
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  async function ensureDirectory(path) {
    if (!path) return;
    try {
      await OS.File.makeDir(path, { from: parentPath(path), ignoreExisting: true });
    } catch (e) {
      // Directory may already exist
    }
  }

  function parentPath(path) {
    return String(path || "").replace(/[\\\/][^\\\/]*$/, "");
  }

  function joinPath(...parts) {
    return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
  }

  function sanitize(value) {
    return String(value || "").replace(/[\/\\?%*:|"<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 150);
  }

  function yaml(value) {
    return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  async function alert(win, title, text) {
    Services.prompt.alert(win, title, text);
  }

  return {
    startup,
    shutdown,
    onMainWindowLoad,
    onMainWindowUnload,
    pref,
    setPref,
  };
})();
