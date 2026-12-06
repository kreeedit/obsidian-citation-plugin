import {
  AbstractTextComponent,
  App,
  DropdownComponent,
  FileSystemAdapter,
  PluginSettingTab,
  Setting,
} from 'obsidian';

import CitationPlugin from './main';
import { IIndexable, DatabaseType, TEMPLATE_VARIABLES } from './types';

const CITATION_DATABASE_FORMAT_LABELS: Record<DatabaseType, string> = {
  'csl-json': 'CSL-JSON',
  biblatex: 'BibLaTeX',
};

export class CitationsPluginSettings {
  public citationExportPath: string;
  citationExportFormat: DatabaseType = 'csl-json';

  literatureNoteTitleTemplate = '@{{citekey}}';
  literatureNoteFolder = 'Reading notes';
  literatureNoteContentTemplate: string =
    '---\n' +
    'title: {{title}}\n' +
    'authors: {{authorString}}\n' +
    'year: {{year}}\n' +
    '---\n\n';

  markdownCitationTemplate = '[@{{citekey}}]';
  alternativeMarkdownCitationTemplate = '@{{citekey}}';
}

export class CitationSettingTab extends PluginSettingTab {
  private plugin: CitationPlugin;

  citationPathLoadingEl: HTMLElement;
  citationPathErrorEl: HTMLElement;
  citationPathSuccessEl: HTMLElement;

  constructor(app: App, plugin: CitationPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  addValueChangeCallback<T extends HTMLTextAreaElement | HTMLInputElement>(
    component: AbstractTextComponent<T> | DropdownComponent,
    settingsKey: string,
    cb?: (value: string) => void,
  ): void {
    component.onChange((value) => {
      (this.plugin.settings as unknown as IIndexable)[settingsKey] = value;
      this.plugin
        .saveSettings()
        .then(() => {
          if (cb) {
            cb(value);
          }
        })
        .catch(console.error);
    });
  }

  buildValueInput<T extends HTMLTextAreaElement | HTMLInputElement>(
    component: AbstractTextComponent<T> | DropdownComponent,
    settingsKey: string,
    cb?: (value: string) => void,
  ): void {
    const value = (this.plugin.settings as unknown as IIndexable)[
      settingsKey
    ];
    component.setValue(typeof value === 'string' ? value : '');
    this.addValueChangeCallback(component, settingsKey, cb);
  }

  display(): void {
    const { containerEl } = this;

    containerEl.empty();
    containerEl.setAttr('id', 'zoteroSettingTab');

    new Setting(containerEl)
      .setName('Citation database format')
      .addDropdown((component) =>
        this.buildValueInput(
          component.addOptions(CITATION_DATABASE_FORMAT_LABELS),
          'citationExportFormat',
          () => {
            this.checkCitationExportPath(
              this.plugin.settings.citationExportPath,
            )
              .then(async (success) => {
                if (success) {
                  this.citationPathSuccessEl.addClass('d-none');
                  this.citationPathLoadingEl.removeClass('d-none');

                  await this.plugin.loadLibrary();
                  this.citationPathLoadingEl.addClass('d-none');
                  this.showCitationExportPathSuccess();
                }
              })
              .catch(console.error);
          },
        ),
      );

    // NB: we force reload of the library on path change.
    new Setting(containerEl)
      .setName('Citation database path')
      .setDesc(
        'Path to citation library exported by your reference manager. ' +
          'Can be an absolute path or a path relative to the current vault root folder. ' +
          'Citations will be automatically reloaded whenever this file updates.',
      )
      .addText((input) =>
        this.buildValueInput(
          input.setPlaceholder('/path/to/export.json'),
          'citationExportPath',
          (value) => {
            this.checkCitationExportPath(value)
              .then(async (success) => {
                if (!success) return;
                // Watch the new path for changes from now on.
                this.plugin.watchDatabase();
                await this.plugin.loadLibrary();
                this.showCitationExportPathSuccess();
              })
              .catch(console.error);
          },
        ),
      );

    this.citationPathLoadingEl = containerEl.createEl('p', {
      cls: 'zoteroSettingCitationPathLoading d-none',
      text: 'Loading citation database...',
    });
    this.citationPathErrorEl = containerEl.createEl('p', {
      cls: 'zoteroSettingCitationPathError d-none',
      text:
        'The citation export file cannot be found. Please check the path above.',
    });
    this.citationPathSuccessEl = containerEl.createEl('p', {
      cls: 'zoteroSettingCitationPathSuccess d-none',
      text: 'Loaded library with {{n}} references.',
    });

    new Setting(containerEl)
      .setName('Literature note folder')
      .addText((input) => this.buildValueInput(input, 'literatureNoteFolder'))
      .setDesc(
        'Save literature note files in this folder within your vault. If empty, notes will be stored in the root directory of the vault.',
      );

    new Setting(containerEl).setName('Templates').setHeading();
    const templateInstructionsEl = containerEl.createEl('p');
    templateInstructionsEl.createSpan({
      text:
        'The following settings determine how the notes and links created by ' +
        'the plugin will be rendered. You may specify a custom template for ' +
        'each type of content. Templates are interpreted using ',
    });
    templateInstructionsEl.createEl('a', {
      text: 'Handlebars',
      href: 'https://handlebarsjs.com/guide/expressions.html',
    });
    templateInstructionsEl.createSpan({
      text: ' syntax. You can make reference to the following variables:',
    });

    const templateVariableUl = containerEl.createEl('ul', {
      attr: { id: 'citationTemplateVariables' },
    });
    Object.entries(TEMPLATE_VARIABLES).forEach((variableData) => {
      const [key, description] = variableData,
        templateVariableItem = templateVariableUl.createEl('li');

      templateVariableItem.createSpan({
        cls: 'text-monospace',
        text: '{{' + key + '}}',
      });

      templateVariableItem.createSpan({
        text: description ? ` — ${description}` : '',
      });
    });

    const templateEntryInstructionsEl = containerEl.createEl('p');
    templateEntryInstructionsEl.createSpan({
      text: 'Advanced users may also refer to the ',
    });
    templateEntryInstructionsEl.createSpan({
      text: '{{entry}}',
      cls: 'text-monospace',
    });
    templateEntryInstructionsEl.createSpan({
      text:
        ' variable, which contains the full object representation of the ' +
        'reference as used internally by the plugin. See the ',
    });
    templateEntryInstructionsEl.createEl('a', {
      text: 'plugin documentation',
      href:
        'https://github.com/kreeedit/obsidian-citation-plugin#template-variables',
    });
    templateEntryInstructionsEl.createSpan({
      text: " for information on this object's structure.",
    });

    new Setting(containerEl).setName('Literature note templates').setHeading();

    new Setting(containerEl)
      .setName('Literature note title template')
      .addText((input) =>
        this.buildValueInput(input, 'literatureNoteTitleTemplate'),
      );

    new Setting(containerEl)
      .setName('Literature note content template')
      .addTextArea((input) =>
        this.buildValueInput(input, 'literatureNoteContentTemplate'),
      );

    new Setting(containerEl)
      .setName('Markdown citation templates')
      .setHeading();
    containerEl.createEl('p', {
      text:
        'You can insert Pandoc-style Markdown citations rather than literature notes by using the "Insert Markdown citation" command. The below options allow customization of the Markdown citation format.',
    });

    new Setting(containerEl)
      .setName('Markdown primary citation template')
      .addText((input) =>
        this.buildValueInput(input, 'markdownCitationTemplate'),
      );

    new Setting(containerEl)
      .setName('Markdown secondary citation template')
      .addText((input) =>
        this.buildValueInput(input, 'alternativeMarkdownCitationTemplate'),
      );

    // Validate the current database path once the elements above exist, and
    // show the loaded-library status.
    if (this.plugin.settings.citationExportPath) {
      this.checkCitationExportPath(this.plugin.settings.citationExportPath)
        .then((success) => {
          if (success) this.showCitationExportPathSuccess();
        })
        .catch(console.error);
    }
  }

  /**
   * Returns true iff the path exists; displays error as a side-effect
   */
  async checkCitationExportPath(filePath: string): Promise<boolean> {
    this.citationPathLoadingEl.addClass('d-none');

    try {
      await FileSystemAdapter.readLocalFile(
        this.plugin.resolveLibraryPath(filePath),
      );
      this.citationPathErrorEl.addClass('d-none');
    } catch {
      this.citationPathSuccessEl.addClass('d-none');
      this.citationPathErrorEl.removeClass('d-none');
      return false;
    }

    return true;
  }

  showCitationExportPathSuccess(): void {
    if (!this.plugin.library) return;

    this.citationPathSuccessEl.setText(
      `Loaded library with ${this.plugin.library.size} references.`,
    );
    this.citationPathSuccessEl.removeClass('d-none');
  }
}
