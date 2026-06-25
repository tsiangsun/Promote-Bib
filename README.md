# Promote-Bib

Promote-Bib is a Zotero plugin for promoting selected Zotero items into a project BibTeX file and reference Markdown notes library.

The plugin keeps Zotero, a master BibTeX database, and Markdown reference notes synchronized in a single workflow.

---

## Installation

Download the latest release:

[https://github.com/tsiangsun/promote-bib/releases/latest](https://github.com/tsiangsun/promote-bib/releases/latest)

In Zotero, open:

Tools → Add-ons → Install Add-on From File

Then select `promote-bib.xpi`.


## Workflow

1. Select one or more regular Zotero items.
2. Right-click and choose:

   ```
   Promote to bib file → <YourMasterBib>.bib
   ```

3. Review the dry-run preview.
4. Confirm the operation.

The plugin will:

- Append new BibTeX entries to the master `.bib` file.
- Reuse existing entries if the citation key already exists.
- Update the Zotero citation key.
- Optionally create a Markdown reference note using a user-defined template.

---

## Settings

Open

```
Zotero → Settings → Promote-Bib
```

Configure the following paths:

| Setting | Description |
|---------|-------------|
| Master bib file full path | Main BibTeX database |
| ZoteroFiles root | Zotero PDF attachment storage |
| References root | Root folder for Markdown reference notes |
| Markdown note template | Markdown template used when creating new reference notes |
| Journal abbreviations | Journal abbreviation database |


### Markdown reference notes

Enable:

```
☑ Create reference note in Markdown format when promoting to bib.
```

(Default: enabled)

If enabled, a Markdown template must be provided before saving the settings.

The generated note will include the following information:

- YAML frontmatter
- template-controlled field order
- Markdown body layout
- managed annotation block
- Zotero links
- DOI links
- local PDF links

---

## Context Menu

The plugin automatically displays the current master BibTeX filename.

Example:

```
Promote to bib file
    └── Master.bib
```

The filename is taken from the configured **Master bib file full path**.

---

## Dry Run

Before modifying any files, Promote-Bib displays a preview showing

- Existing entries
- New BibTeX entries
- Citation keys
- Markdown notes to be created

No files are modified until confirmation.

---

## Build

From the plugin directory:

```bash
zsh build-xpi.sh
```

The plugin package will be generated as

```
dist/promote-bib.xpi
```

---

## Current Features

- Promote Zotero items into a master BibTeX database
- Detect duplicate citation keys
- Update Zotero citation keys
- Create Markdown reference notes
- Template-based Markdown rendering
- Automatic note naming
- Configurable filesystem locations
- Dry-run preview before writing
- Zotero 9 compatible



