# Citations Revived (Obsidian plugin)

**Citations Revived** integrates your academic reference manager (e.g. [Zotero](https://www.zotero.org/)) with [Obsidian](https://obsidian.md): search your bibliography from inside Obsidian, insert formatted citations, and create or open literature notes — one per reference.

This is a maintained fork of the original [Citations plugin](https://github.com/hans/obsidian-citation-plugin) by Jon Gauthier, which has been unmaintained since 2021 and no longer works correctly with current Obsidian versions.

![](screenshot.png)

The plugin supports bibliographies in [BibTeX / BibLaTeX `.bib` format](http://www.bibtex.org/) and [CSL-JSON format](https://citeproc-js.readthedocs.io/en/latest/csl-json/markup.html).

## What's new in this fork

- **Works with current Obsidian** (tested on 1.15.x): the plugin now uses the official `Editor` API, so inserting citations works in Live Preview as well as source mode. The original plugin relied on the long-removed CodeMirror 5 internals.
- **Modern BibLaTeX parser**: upgraded from a 2020 version of `@retorquere/bibtex-parser` to the current WASM-based release — the same parser family used by Better BibTeX. Entries that crashed or were dropped by the old parser (modern BBT exports, `\dag` and other TeX commands, exotic escapes) now load correctly. A real-world 7,000+ entry library parses in a few seconds.
- **Parsing still runs in a background worker**, so Obsidian stays responsive while a large library loads.
- **Reliable automatic reloading** when your reference manager re-exports the library (native file watching with debouncing; the watcher now also follows changes to the database path setting).
- Modernized toolchain (esbuild, TypeScript 5, Vitest) and numerous small fixes (deferred startup loading, proper cleanup on unload, settings tab fixes).

## Setup

You can install this plugin via the Obsidian community plugin browser (search for "Citations Revived"). Until it is accepted there, you can install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat) or manually: download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/kreeedit/obsidian-citation-plugin/releases) into `<your vault>/.obsidian/plugins/citations-revived/`, then enable it in **Settings → Community plugins**.

Once the plugin is installed, you must provide it with a bibliography file:

- If you use **Zotero** with [Better BibTeX](https://retorque.re/zotero-better-bibtex/):
  - Select a collection (or your whole library) in Zotero's left sidebar.
  - Click `File` → `Export library…`. Select `Better BibLaTeX` or `Better CSL JSON` as the format. (The BibLaTeX export includes more information that you can reference from Obsidian, such as associated PDF attachments.)
  - Check **"Keep updated"** so Zotero automatically re-exports on changes — the plugin reloads the database automatically whenever the file changes.
- If you use other reference managers, check their documentation for BibLaTeX or CSL-JSON export support.

Now open the Obsidian settings and view the "Citations Revived" tab. Set the **Citation database format** and paste the path to the exported file (`.bib` or `.json`) into **Citation database path** (absolute path, or relative to your vault root). You should then see a message like *"Loaded library with N references."*

## Usage

The plugin offers five commands (open the command palette and search for "Citations"; you can assign hotkeys to any of them in **Settings → Hotkeys**):

1. **Open literature note**: automatically create or open a literature note for a particular reference. The title, folder, and initial content of the note can be configured in the plugin settings. In the search modal, <kbd>Enter</kbd> opens the note, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> opens it in a new pane, <kbd>Tab</kbd> opens the reference in Zotero, and <kbd>Shift</kbd>+<kbd>Tab</kbd> opens the associated PDF.
2. **Insert literature note link**: insert a link to the literature note corresponding to a particular reference at the cursor.
3. **Insert literature note content in the current pane**: insert content describing a particular reference (useful for updating literature notes which are missing reference information).
4. **Insert Markdown citation**: insert a [Pandoc-style citation](https://pandoc.org/MANUAL.html#citations) for a particular reference. (The exact format can be configured in the plugin settings; <kbd>Shift</kbd>+<kbd>Enter</kbd> inserts the secondary format.)
5. **Refresh citation database**: manually re-read the bibliography file (it is also re-read automatically whenever the file changes).

> **Note:** the original plugin shipped default hotkeys (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>, …). Per current Obsidian guidelines this fork does not register default hotkeys — set your own in **Settings → Hotkeys** if you relied on them.

## Template variables

Templates (literature note title, literature note content, Markdown citations) are interpreted using [Handlebars](https://handlebarsjs.com/guide/expressions.html) syntax. The following variables are available:

| Variable | Description |
| --- | --- |
| `{{citekey}}` | Unique citekey |
| `{{abstract}}` | |
| `{{authorString}}` | Comma-separated list of author names |
| `{{containerTitle}}` | Title of the container (book title for a chapter, journal title for an article) |
| `{{DOI}}` | |
| `{{eprint}}` | |
| `{{eprinttype}}` | |
| `{{eventPlace}}` | Location of event |
| `{{note}}` | |
| `{{page}}` | Page or page range |
| `{{publisher}}` | |
| `{{publisherPlace}}` | Location of publisher |
| `{{title}}` | |
| `{{titleShort}}` | |
| `{{URL}}` | |
| `{{year}}` | Publication year |
| `{{zoteroSelectURI}}` | URI which opens the reference in Zotero |

Advanced users may also use the `{{entry}}` variable, which contains the full internal representation of the reference (e.g. `{{#each entry.author}}{{this.family}}{{/each}}`).

## Development

```bash
npm install
npm run build   # type-check + bundle main.js (esbuild)
npm run dev     # watch mode
npm test        # unit tests (vitest)
```

The BibLaTeX parser ships as a WebAssembly binary; the build embeds it (together with the whole parsing pipeline) into a web worker bundled inside `main.js`, so the released plugin is a single file.

## License

Apache-2.0 (see [LICENSE](LICENSE)). Portions inherited from the original MIT-licensed [Citations plugin](https://github.com/hans/obsidian-citation-plugin) by Jon Gauthier retain their attribution — see [NOTICE](NOTICE).
