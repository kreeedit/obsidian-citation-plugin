import {
  Editor,
  FileSystemAdapter,
  normalizePath,
  Plugin,
  TFile,
} from 'obsidian';
import * as fs from 'fs';
import * as path from 'path';

import {
  compile as compileTemplate,
  TemplateDelegate as Template,
} from 'handlebars';

import CitationEvents from './events';
import {
  InsertCitationModal,
  InsertNoteLinkModal,
  InsertNoteContentModal,
  OpenNoteModal,
} from './modals';
import type { VaultExt } from './obsidian-extensions.d';
import { CitationSettingTab, CitationsPluginSettings } from './settings';
import {
  Entry,
  EntryData,
  EntryBibLaTeXAdapter,
  EntryCSLAdapter,
  IIndexable,
  Library,
} from './types';
import {
  createBlobWorker,
  DISALLOWED_FILENAME_CHARACTERS_RE,
  Notifier,
  WorkerManager,
  WorkerManagerBlocked,
} from './util';
import workerSource from 'worker:citation-database';

export default class CitationPlugin extends Plugin {
  settings: CitationsPluginSettings;
  library: Library;

  // Template compilation options
  private templateSettings = {
    noEscape: true,
  };

  private loadWorker: WorkerManager;

  private databaseWatcher: fs.FSWatcher | null = null;
  private databaseReloadTimer: number | null = null;

  events = new CitationEvents();

  loadErrorNotifier = new Notifier(
    'Unable to load citations. Please update Citations plugin settings.',
  );
  literatureNoteErrorNotifier = new Notifier(
    'Unable to access literature note. Please check that the literature note folder exists, or update the Citations plugin settings.',
  );

  get editor(): Editor | null {
    return this.app.workspace.activeEditor?.editor ?? null;
  }

  async loadSettings(): Promise<void> {
    this.settings = new CitationsPluginSettings();

    const loadedSettings = (await this.loadData()) as Record<
      string,
      unknown
    > | null;
    if (!loadedSettings) return;

    const toLoad = [
      'citationExportPath',
      'citationExportFormat',
      'literatureNoteTitleTemplate',
      'literatureNoteFolder',
      'literatureNoteContentTemplate',
      'markdownCitationTemplate',
      'alternativeMarkdownCitationTemplate',
    ];
    toLoad.forEach((setting) => {
      if (setting in loadedSettings) {
        (this.settings as unknown as IIndexable)[setting] =
          loadedSettings[setting];
      }
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async onload(): Promise<void> {
    this.loadWorker = new WorkerManager(createBlobWorker(workerSource), {
      blockingChannel: true,
    });

    await this.loadSettings();

    this.addCommand({
      id: 'open-literature-note',
      name: 'Open literature note',
      callback: () => {
        const modal = new OpenNoteModal(this.app, this);
        modal.open();
      },
    });

    this.addCommand({
      id: 'update-bib-data',
      name: 'Refresh citation database',
      callback: () => {
        void this.loadLibrary();
      },
    });

    this.addCommand({
      id: 'insert-citation',
      name: 'Insert literature note link',
      editorCallback: (editor) => {
        const modal = new InsertNoteLinkModal(this.app, this, editor);
        modal.open();
      },
    });

    this.addCommand({
      id: 'insert-literature-note-content',
      name: 'Insert literature note content in the current pane',
      editorCallback: (editor) => {
        const modal = new InsertNoteContentModal(this.app, this, editor);
        modal.open();
      },
    });

    this.addCommand({
      id: 'insert-markdown-citation',
      name: 'Insert Markdown citation',
      editorCallback: (editor) => {
        const modal = new InsertCitationModal(this.app, this, editor);
        modal.open();
      },
    });

    this.addSettingTab(new CitationSettingTab(this.app, this));

    // Defer the initial database load (and the file watcher setup) until the
    // workspace is ready, so we don't slow down app startup.
    this.app.workspace.onLayoutReady(() => {
      if (this.settings.citationExportPath) {
        void this.loadLibrary();
        this.watchDatabase();
      } else {
        console.warn(
          'Citations plugin: citation export path is not set. Please update plugin settings.',
        );
      }
    });
  }

  onunload(): void {
    this.unwatchDatabase();
    this.loadWorker?.terminate();
    this.loadErrorNotifier.unload();
    this.literatureNoteErrorNotifier.unload();
  }

  /**
   * Watch the citation database file for changes, debouncing rapid change
   * events (e.g. while Zotero / Better BibTeX is still writing the export).
   */
  watchDatabase(): void {
    this.unwatchDatabase();

    try {
      const filePath = this.resolveLibraryPath(
        this.settings.citationExportPath,
      );
      const dirPath = path.dirname(filePath);
      const fileName = path.basename(filePath);

      // Watch the parent directory rather than the file itself: this keeps
      // working when the exporter replaces the file via rename, which breaks
      // direct file watches on some platforms.
      this.databaseWatcher = fs.watch(dirPath, (_eventType, changedFile) => {
        if (changedFile && changedFile !== fileName) return;

        // Debounce: wait until no further events arrive for 500 ms before
        // reloading, so we don't read a half-written export.
        if (this.databaseReloadTimer !== null)
          window.clearTimeout(this.databaseReloadTimer);
        this.databaseReloadTimer = window.setTimeout(() => {
          this.databaseReloadTimer = null;
          void this.loadLibrary();
        }, 500);
      });
    } catch (e) {
      console.error('Citations plugin: could not watch citation database:', e);
      this.loadErrorNotifier.show();
    }
  }

  unwatchDatabase(): void {
    if (this.databaseReloadTimer !== null) {
      window.clearTimeout(this.databaseReloadTimer);
      this.databaseReloadTimer = null;
    }
    this.databaseWatcher?.close();
    this.databaseWatcher = null;
  }

  /**
   * Resolve a provided library path, allowing for relative paths rooted at
   * the vault directory.
   */
  resolveLibraryPath(rawPath: string): string {
    const vaultRoot =
      this.app.vault.adapter instanceof FileSystemAdapter
        ? this.app.vault.adapter.getBasePath()
        : '/';
    return path.resolve(vaultRoot, rawPath);
  }

  async loadLibrary(): Promise<Library> {
    console.debug('Citation plugin: Reloading library');
    if (this.settings.citationExportPath) {
      const filePath = this.resolveLibraryPath(
        this.settings.citationExportPath,
      );

      // Unload current library.
      this.events.trigger('library-load-start');
      this.library = null;

      return FileSystemAdapter.readLocalFile(filePath)
        .then((buffer) => {
          // If there is a remaining error message, hide it
          this.loadErrorNotifier.hide();

          // Decode file as UTF-8.
          const dataView = new DataView(buffer);
          const decoder = new TextDecoder('utf8');
          const value = decoder.decode(dataView);

          return this.loadWorker.post<EntryData[]>({
            databaseRaw: value,
            databaseType: this.settings.citationExportFormat,
          });
        })
        .then((entries: EntryData[]) => {
          let adapter: new (data: EntryData) => Entry;
          let idKey: string;

          switch (this.settings.citationExportFormat) {
            case 'biblatex':
              adapter = EntryBibLaTeXAdapter;
              idKey = 'key';
              break;
            case 'csl-json':
              adapter = EntryCSLAdapter;
              idKey = 'id';
              break;
          }

          this.library = new Library(
            Object.fromEntries(
              entries.map((e) => {
                const id = (e as unknown as IIndexable)[idKey];
                return [typeof id === 'string' ? id : '', new adapter(e)];
              }),
            ),
          );
          console.debug(
            `Citation plugin: successfully loaded library with ${this.library.size} entries.`,
          );

          this.events.trigger('library-load-complete');

          return this.library;
        })
        .catch((e): Library => {
          if (e instanceof WorkerManagerBlocked) {
            // Silently catch WorkerManager error, which will be thrown if the
            // library is already being loaded
            return null;
          }

          console.error(e);
          this.loadErrorNotifier.show();

          return null;
        });
    } else {
      console.warn(
        'Citations plugin: citation export path is not set. Please update plugin settings.',
      );
    }
  }

  /**
   * Returns true iff the library is currently being loaded on the worker thread.
   */
  get isLibraryLoading(): boolean {
    return this.loadWorker.blocked;
  }

  get literatureNoteTitleTemplate(): Template {
    return compileTemplate(
      this.settings.literatureNoteTitleTemplate,
      this.templateSettings,
    );
  }

  get literatureNoteContentTemplate(): Template {
    return compileTemplate(
      this.settings.literatureNoteContentTemplate,
      this.templateSettings,
    );
  }

  get markdownCitationTemplate(): Template {
    return compileTemplate(
      this.settings.markdownCitationTemplate,
      this.templateSettings,
    );
  }

  get alternativeMarkdownCitationTemplate(): Template {
    return compileTemplate(
      this.settings.alternativeMarkdownCitationTemplate,
      this.templateSettings,
    );
  }

  getTitleForCitekey(citekey: string): string {
    const unsafeTitle = this.literatureNoteTitleTemplate(
      this.library.getTemplateVariablesForCitekey(citekey),
    );
    return unsafeTitle.replace(DISALLOWED_FILENAME_CHARACTERS_RE, '_');
  }

  getPathForCitekey(citekey: string): string {
    const title = this.getTitleForCitekey(citekey);
    // TODO escape note title
    return path.join(this.settings.literatureNoteFolder, `${title}.md`);
  }

  getInitialContentForCitekey(citekey: string): string {
    return this.literatureNoteContentTemplate(
      this.library.getTemplateVariablesForCitekey(citekey),
    );
  }

  getMarkdownCitationForCitekey(citekey: string): string {
    return this.markdownCitationTemplate(
      this.library.getTemplateVariablesForCitekey(citekey),
    );
  }

  getAlternativeMarkdownCitationForCitekey(citekey: string): string {
    return this.alternativeMarkdownCitationTemplate(
      this.library.getTemplateVariablesForCitekey(citekey),
    );
  }

  /**
   * Run a case-insensitive search for the literature note file corresponding to
   * the given citekey. If no corresponding file is found, create one.
   */
  async getOrCreateLiteratureNoteFile(citekey: string): Promise<TFile> {
    const path = this.getPathForCitekey(citekey);
    const normalizedPath = normalizePath(path);

    const file = this.app.vault.getAbstractFileByPath(normalizedPath);
    if (file instanceof TFile) {
      return file;
    }

    // First try a case-insensitive lookup.
    const matches = this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.toLowerCase() == normalizedPath.toLowerCase());
    if (matches.length > 0) {
      return matches[0];
    }

    try {
      return await this.app.vault.create(
        path,
        this.getInitialContentForCitekey(citekey),
      );
    } catch (exc) {
      this.literatureNoteErrorNotifier.show();
      throw exc;
    }
  }

  async openLiteratureNote(citekey: string, newPane: boolean): Promise<void> {
    try {
      const file = await this.getOrCreateLiteratureNoteFile(citekey);
      await this.app.workspace.getLeaf(newPane).openFile(file);
    } catch (e) {
      console.error(e);
    }
  }

  async insertLiteratureNoteLink(
    citekey: string,
    editor: Editor,
  ): Promise<void> {
    try {
      const file = await this.getOrCreateLiteratureNoteFile(citekey);
      const useMarkdown =
        (this.app.vault as VaultExt).getConfig('useMarkdownLinks') === true;
      const title = this.getTitleForCitekey(citekey);

      let linkText: string;
      if (useMarkdown) {
        const uri = encodeURI(
          this.app.metadataCache.fileToLinktext(file, '', false),
        );
        linkText = `[${title}](${uri})`;
      } else {
        linkText = `[[${title}]]`;
      }

      editor.replaceSelection(linkText);
    } catch (e) {
      console.error(e);
    }
  }

  /**
   * Format literature note content for a given reference and insert in the
   * currently active pane.
   */
  async insertLiteratureNoteContent(
    citekey: string,
    editor: Editor,
  ): Promise<void> {
    const content = this.getInitialContentForCitekey(citekey);
    editor.replaceRange(content, editor.getCursor());
  }

  async insertMarkdownCitation(
    citekey: string,
    editor: Editor,
    alternative = false,
  ): Promise<void> {
    const citation = alternative
      ? this.getAlternativeMarkdownCitationForCitekey(citekey)
      : this.getMarkdownCitationForCitekey(citekey);

    editor.replaceRange(citation, editor.getCursor());
  }
}
