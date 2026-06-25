var PromoteBibPreferences = {
  PREF_PREFIX: "extensions.promoteBib.",
  _bound: false,

  TEXT_FIELDS: {
    qdBibPath: "promote-bib-qdbib",
    referencesRoot: "promote-bib-references",
    zoteroFilesRoot: "promote-bib-zoterofiles",
    journalAbbreviationsPath: "promote-bib-journals",
    mdTemplatePath: "promote-bib-md-template",
  },

  CHECKBOX_FIELDS: {
    createMarkdownNote: "promote-bib-create-md",
  },

  byId(id) {
    return document.getElementById(id);
  },

  prefName(key) {
    return this.PREF_PREFIX + key;
  },

  getTextPref(key) {
    try {
      const value = Zotero.Prefs.get(this.prefName(key));
      return value === undefined || value === null ? "" : String(value);
    } catch (e) {
      Zotero.debug("Promote-Bib getTextPref failed for " + key + ": " + e);
      return "";
    }
  },

  setTextPref(key, value) {
    Zotero.Prefs.set(this.prefName(key), String(value || "").trim());
  },

  getBoolPref(key, fallback = true) {
    try {
      const value = Zotero.Prefs.get(this.prefName(key));
      if (value === undefined || value === null || value === "") {
        return fallback;
      }
      return value === true || value === "true" || value === 1 || value === "1";
    } catch (e) {
      Zotero.debug("Promote-Bib getBoolPref failed for " + key + ": " + e);
      return fallback;
    }
  },

  setBoolPref(key, value) {
    Zotero.Prefs.set(this.prefName(key), Boolean(value));
  },

  init() {
    this.bindEvents();
    this.scheduleRefreshes();

    Zotero.debug("Promote-Bib preferences pane initialized");
  },

  bindEvents() {
    if (this._bound) {
      return;
    }
    this._bound = true;

    const root = this.byId("promote-bib-preferences");
    if (root) {
      root.addEventListener("mouseenter", () => this.refreshFromPrefs("mouseenter"));
      root.addEventListener("click", () => this.refreshFromPrefs("click"));
    }

    window.addEventListener("focus", () => this.refreshFromPrefs("focus"));
    window.addEventListener("pageshow", () => this.refreshFromPrefs("pageshow"));
    document.addEventListener("visibilitychange", () => this.refreshFromPrefs("visibilitychange"));

    const button = this.byId("promote-bib-save-button");
    if (button) {
      button.addEventListener("command", () => this.save());
      button.addEventListener("click", () => this.save());
    }

    for (const id of Object.values(this.TEXT_FIELDS)) {
      const el = this.byId(id);
      if (!el) continue;
      el.addEventListener("input", () => this.setStatus("Unsaved changes."));
    }

    for (const id of Object.values(this.CHECKBOX_FIELDS)) {
      const el = this.byId(id);
      if (!el) continue;
      el.addEventListener("change", () => this.setStatus("Unsaved changes."));
    }
  },

  scheduleRefreshes() {
    this.refreshFromPrefs("immediate");

    for (const delay of [0, 100, 300, 800, 1500]) {
      setTimeout(() => {
        this.refreshFromPrefs("delay-" + delay);
      }, delay);
    }
  },

  refreshFromPrefs(reason = "") {
    let found = 0;

    for (const [key, id] of Object.entries(this.TEXT_FIELDS)) {
      const el = this.byId(id);
      if (!el) continue;

      const value = this.getTextPref(key);

      // In Zotero Settings pane, setting both property and attribute is more reliable.
      el.value = value;
      el.setAttribute("value", value);

      found++;
    }

    for (const [key, id] of Object.entries(this.CHECKBOX_FIELDS)) {
      const el = this.byId(id);
      if (!el) continue;

      const checked = this.getBoolPref(key, true);

      el.checked = checked;
      if (checked) {
        el.setAttribute("checked", "checked");
      } else {
        el.removeAttribute("checked");
      }

      found++;
    }

    Zotero.debug("Promote-Bib preferences refreshed from prefs: " + reason + ", fields=" + found);
    Zotero.debug("Promote-Bib loaded qdBibPath=" + this.getTextPref("qdBibPath"));
    Zotero.debug("Promote-Bib loaded referencesRoot=" + this.getTextPref("referencesRoot"));
    Zotero.debug("Promote-Bib loaded zoteroFilesRoot=" + this.getTextPref("zoteroFilesRoot"));
    Zotero.debug("Promote-Bib loaded journalAbbreviationsPath=" + this.getTextPref("journalAbbreviationsPath"));
    Zotero.debug("Promote-Bib loaded mdTemplatePath=" + this.getTextPref("mdTemplatePath"));
    Zotero.debug("Promote-Bib loaded createMarkdownNote=" + this.getBoolPref("createMarkdownNote", true));
  },

  save() {
    Zotero.debug("Promote-Bib save button triggered");

    const createMarkdownNote = Boolean(this.byId("promote-bib-create-md")?.checked);
    const mdTemplatePath = String(this.byId("promote-bib-md-template")?.value || "").trim();

    if (createMarkdownNote && !mdTemplatePath) {
      this.setStatus("Markdown template is required for creating reference note.");
      Zotero.debug("Promote-Bib preferences save blocked: missing mdTemplatePath");
      return;
    }

    for (const [key, id] of Object.entries(this.TEXT_FIELDS)) {
      const el = this.byId(id);
      if (!el) continue;
      this.setTextPref(key, el.value);
      el.setAttribute("value", el.value);
    }

    this.setBoolPref("createMarkdownNote", createMarkdownNote);

    const checkbox = this.byId("promote-bib-create-md");
    if (checkbox) {
      if (createMarkdownNote) {
        checkbox.setAttribute("checked", "checked");
      } else {
        checkbox.removeAttribute("checked");
      }
    }

    const stamp = this.formatDateTime(new Date());
    this.setStatus(`Settings were saved on ${stamp}.`);

    Zotero.debug("Promote-Bib preferences saved");
    Zotero.debug("Promote-Bib saved qdBibPath=" + this.getTextPref("qdBibPath"));
    Zotero.debug("Promote-Bib saved referencesRoot=" + this.getTextPref("referencesRoot"));
    Zotero.debug("Promote-Bib saved zoteroFilesRoot=" + this.getTextPref("zoteroFilesRoot"));
    Zotero.debug("Promote-Bib saved journalAbbreviationsPath=" + this.getTextPref("journalAbbreviationsPath"));
    Zotero.debug("Promote-Bib saved mdTemplatePath=" + this.getTextPref("mdTemplatePath"));
    Zotero.debug("Promote-Bib saved createMarkdownNote=" + this.getBoolPref("createMarkdownNote", true));
  },

  setStatus(text) {
    const status = this.byId("promote-bib-save-status");
    if (status) {
      status.textContent = text || "";
    }
  },

  formatDateTime(date) {
    const pad = n => String(n).padStart(2, "0");
    return [
      date.getFullYear(),
      "-",
      pad(date.getMonth() + 1),
      "-",
      pad(date.getDate()),
      " ",
      pad(date.getHours()),
      ":",
      pad(date.getMinutes()),
      ":",
      pad(date.getSeconds()),
    ].join("");
  },
};

window.PromoteBibPreferences = PromoteBibPreferences;

function promoteBibPreferencesInit() {
  try {
    PromoteBibPreferences.init();
  } catch (e) {
    Zotero.debug("Promote-Bib preferences init failed: " + e);
    Zotero.debug(e.stack);
  }
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", promoteBibPreferencesInit, { once: true });
  window.addEventListener("load", promoteBibPreferencesInit, { once: true });
} else {
  promoteBibPreferencesInit();
}