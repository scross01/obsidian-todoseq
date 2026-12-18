import { MarkdownView, Platform, TFile, WorkspaceLeaf } from 'obsidian';
import type { App } from 'obsidian';
import type { Task } from '../../types/task';

export interface TaskListNavigationDeps {
  app: App;
  /** True when `view` is one of this plugin's own task list views. */
  isOwnView(view: unknown): boolean;
}

/**
 * Opening a task's source file from the Task List view. Kept out of the view
 * so leaf selection, navigation and mobile panel collapse live together.
 */
export class TaskListNavigation {
  constructor(private readonly deps: TaskListNavigationDeps) {}

  // Open the source file in the vault where the task is declared, honoring Obsidian default-like modifiers.
  // Behavior:
  // - Default click (no modifiers): navigate to existing tab or open in new tab.
  // - Cmd (mac) / Ctrl (win/linux) click, or Middle-click: open in new tab.
  // - Shift-click: open in split.
  // - Alt-click: pin the target leaf after opening.
  // Additionally: Never open pages in the TODOseq tab (ensure this on mobile too).
  async openTaskLocation(evt: MouseEvent, task: Task): Promise<void> {
    const file = this.deps.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return;

    const { workspace } = this.deps.app;
    const isMac = Platform.isMacOS;
    const isMiddle = evt.button === 1;
    const metaOrCtrl = isMac ? evt.metaKey : evt.ctrlKey;

    // Helpers
    const isMarkdownLeaf = (
      leaf: WorkspaceLeaf | null | undefined,
    ): boolean => {
      if (!leaf) return false;
      if (leaf.view instanceof MarkdownView) return true;
      return leaf.view?.getViewType?.() === 'markdown';
    };
    const isTodoSeqLeaf = (leaf: WorkspaceLeaf | null | undefined): boolean => {
      if (!leaf) return false;
      return this.deps.isOwnView(leaf.view);
    };
    const findExistingLeafForFile = (): WorkspaceLeaf | null => {
      const leaves = workspace.getLeavesOfType('markdown');
      for (const leaf of leaves) {
        if (isTodoSeqLeaf(leaf)) continue;
        if (leaf.view instanceof MarkdownView) {
          const openFile = leaf.view.file;
          if (openFile && openFile.path === file.path) {
            return leaf;
          }
        }
      }
      return null;
    };
    const forceNewTab = isMiddle || metaOrCtrl;
    const doSplit = evt.shiftKey;

    let targetLeaf: WorkspaceLeaf | null = null;

    // Get current active leaf and check if it's a markdown view
    const currentActiveLeaf = workspace.getLeaf(false);
    const isCurrentActiveMarkdown =
      currentActiveLeaf && isMarkdownLeaf(currentActiveLeaf);

    // Check if file is already open
    const existingLeafForFile = findExistingLeafForFile();
    const isFileAlreadyOpen = existingLeafForFile !== null;

    // Shift-click: Always open new tab in split pane, even if already open
    if (doSplit) {
      targetLeaf = workspace.getLeaf('split');
      // For shift-click, we should ALWAYS use the split leaf, even if it's not perfect
      // Don't fall back to existing leaves - this ensures the page opens in the split
    }
    // Cmd/Ctrl-click: Always open new tab, even if page is already open
    else if (forceNewTab) {
      targetLeaf = workspace.getLeaf('tab');
      // For cmd/ctrl-click, we should ALWAYS use the new tab, even if it's not perfect
      // Don't fall back to existing leaves - this ensures the page opens in the new tab
    }
    // Default click: Order of preference
    // 1. Bring page into focus if already open
    // 2. Reuse existing open tab to display new page
    // 3. Open in current active tab if it's markdown
    // 4. Open new tab if no pages already open
    else {
      // Priority 1: If file is already open, focus it
      if (isFileAlreadyOpen) {
        targetLeaf = existingLeafForFile;
      }
      // Priority 2: Reuse existing markdown leaf (any leaf, not just same file)
      else {
        const allLeaves = workspace.getLeavesOfType('markdown');
        for (const leaf of allLeaves) {
          if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
            targetLeaf = leaf;
            break;
          }
        }
        // Priority 3: If current active tab is markdown, use it
        if (!targetLeaf && isCurrentActiveMarkdown) {
          targetLeaf = currentActiveLeaf;
        }
        // Priority 4: Create new tab
        if (!targetLeaf) {
          targetLeaf = workspace.getLeaf('tab');
          // Guard against TODOseq leaf
          if (isTodoSeqLeaf(targetLeaf)) {
            const allLeaves = workspace.getLeavesOfType('markdown');
            for (const leaf of allLeaves) {
              if (isMarkdownLeaf(leaf) && !isTodoSeqLeaf(leaf)) {
                targetLeaf = leaf;
                break;
              }
            }
            // If still no good leaf, create regular tab
            if (isTodoSeqLeaf(targetLeaf) || !isMarkdownLeaf(targetLeaf)) {
              targetLeaf = workspace.getLeaf('tab');
            }
          }
        }
      }
    }

    if (!targetLeaf) {
      // Fallback to creating a new tab if somehow targetLeaf is null
      targetLeaf = workspace.getLeaf('tab');
    }
    await targetLeaf.openFile(file);

    if (evt.altKey) {
      try {
        (
          targetLeaf as {
            setPinned?: (pinned: boolean) => void;
          }
        ).setPinned?.(true);
      } catch {
        /* ignore */
      }
      try {
        (targetLeaf as { pinned?: boolean }).pinned = true;
      } catch {
        /* ignore */
      }
    }

    // Check if the correct file was successfully opened before navigation
    // This prevents navigation to invalid pages when Obsidian doesn't support
    // certain file types (e.g., .org files)
    const isFileOpenSuccessfully =
      targetLeaf.view instanceof MarkdownView &&
      targetLeaf.view.file &&
      targetLeaf.view.file.path === task.path;

    if (!isFileOpenSuccessfully) {
      console.debug(
        `TODOseq: File '${task.path}' was not successfully opened. The file type may not be supported by Obsidian.`,
      );
      return;
    }

    const markdownView = targetLeaf.view as MarkdownView;
    const editor = markdownView.editor;
    const lineContent = editor.getLine(task.line);
    const pos = { line: task.line, ch: lineContent.length };
    editor.setCursor(pos);
    try {
      (
        markdownView as unknown as {
          setEphemeralState?: (state: { line: number; col: number }) => void;
        }
      ).setEphemeralState?.({ line: task.line, col: lineContent.length });
    } catch {
      // Ignore if ephemeral state is not available
    }
    editor.scrollIntoView({ from: pos, to: pos }, true);

    if (targetLeaf) {
      await workspace.revealLeaf(targetLeaf);
    }

    // Collapse right side panel on mobile after opening task
    if (Platform.isMobile) {
      workspace.rightSplit.collapse();
    }
  }
}
