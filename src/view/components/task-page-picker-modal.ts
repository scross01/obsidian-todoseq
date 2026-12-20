import { App, FuzzySuggestModal, MarkdownView, TFile } from 'obsidian';
import { orderDestinationFiles } from '../../utils/page-candidates';

export type TaskPageTransferAction = 'copy' | 'move' | 'migrate';

export interface TaskPagePickerOptions {
  action: TaskPageTransferAction;
  onChoose: (file: TFile) => void;
}

const ACTION_TEXT: Record<
  TaskPageTransferAction,
  { placeholder: string; purpose: string }
> = {
  copy: {
    placeholder: 'Select a page to copy the task to…',
    purpose: 'to copy the task here',
  },
  move: {
    placeholder: 'Select a page to move the task to…',
    purpose: 'to move the task here',
  },
  migrate: {
    placeholder: 'Select a page to migrate the task to…',
    purpose: 'to migrate the task here',
  },
};

/**
 * Native Obsidian page picker for copying, moving or migrating a task. Open
 * notes come first, then every other Markdown file; Obsidian owns filtering,
 * keyboard, focus and the mobile/pop-out layout.
 */
export class TaskPagePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly options: TaskPagePickerOptions,
  ) {
    super(app);
    const text = ACTION_TEXT[options.action];
    this.setPlaceholder(text.placeholder);
    this.setInstructions([
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: text.purpose },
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
