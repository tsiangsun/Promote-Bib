var PromoteBib;
var chromeHandle;

function load(rootURI) {
  const scope = {
    Zotero,
    Services,
    ChromeUtils,
    Cc,
    Ci,
    setTimeout,
    clearTimeout,
  };

  Services.scriptloader.loadSubScript(rootURI + "content/promote-bib.js", scope);
  PromoteBib = scope.PromoteBib;
}

async function startup({ id, version, resourceURI, rootURI = resourceURI.spec }) {
  try {
    Zotero.debug(`Promote-Bib startup begin: ${id} ${version}`);

    const aomStartup = Cc["@mozilla.org/addons/addon-manager-startup;1"]
      .getService(Ci.amIAddonManagerStartup);

    const manifestURI = Services.io.newURI(rootURI + "manifest.json");

    chromeHandle = aomStartup.registerChrome(manifestURI, [
      ["content", "promote-bib", "content/"],
    ]);

    load(rootURI);

    if (!PromoteBib) {
      throw new Error("PromoteBib was not loaded from content/promote-bib.js");
    }

    Zotero.PreferencePanes.register({
      pluginID: id,
      src: rootURI + "content/preferences.xhtml",
      scripts: [rootURI + "content/preferences.js"],
    });

    await PromoteBib.startup({ id, version, rootURI });

    // Ensure UI is injected into already-open main windows
    for (const win of Zotero.getMainWindows()) {
      PromoteBib.onMainWindowLoad(win);
    }

    Zotero.debug("Promote-Bib startup done");
  } catch (e) {
    Zotero.debug("Promote-Bib startup failed: " + e);
    Zotero.debug(e.stack);
    throw e;
  }
}

async function shutdown() {
  try {
    for (const win of Zotero.getMainWindows()) {
      PromoteBib?.onMainWindowUnload(win);
    }

    if (chromeHandle) {
      chromeHandle.destruct();
      chromeHandle = null;
    }

    PromoteBib = null;
  } catch (e) {
    Zotero.debug("Promote-Bib shutdown failed: " + e);
    Zotero.debug(e.stack);
  }
}

function install() {}

function uninstall() {}

function onMainWindowLoad({ window }) {
  try {
    PromoteBib?.onMainWindowLoad(window);
  } catch (e) {
    Zotero.debug("Promote-Bib onMainWindowLoad failed: " + e);
    Zotero.debug(e.stack);
  }
}

function onMainWindowUnload({ window }) {
  try {
    PromoteBib?.onMainWindowUnload(window);
  } catch (e) {
    Zotero.debug("Promote-Bib onMainWindowUnload failed: " + e);
    Zotero.debug(e.stack);
  }
}