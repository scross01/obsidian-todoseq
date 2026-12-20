import { App, FuzzySuggestModal, MarkdownView, TFile } from 'obsidian';
import { orderDestinationFiles } from '../../utils/page-candidates';

export interface MoveTaskPageOptions {
  onChoose: (file: TFile) => void;
}

/**
 * Native Obsidian page picker for moving a task. Open notes come first, then
 * every other Markdown file; Obsidian owns filtering, keyboard, focus and the
 * mobile/pop-out layout.
 */
export class MoveTaskPageModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly options: MoveTaskPageOptions,
  ) {
    super(app);
    this.setPlaceholder('Select a page to move the task to…');
    this.setInstructions([
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: 'to move the task here' },
      { command: 'esc', purpose: 'to dismiss' },
    ]);
  }

  getItems(): TFile[] {
    const openFiles: TFile[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      if (leaf.view instanceof MarkdownView && leaf.view.file) {
        openFiles.push(leaf.view.file);
      }
    }
    return orderDestinationFiles(openFiles, this.app.vault.getMarkdownFiles());
  }

  getItemText(file: TFile): string {
    // Full path: shows the folder and makes folder names fuzzy-searchable.
    return file.path;
  }

  onChooseItem(file: TFile): void {
    this.options.onChoose(file);
  }
}
