import { setIcon, setTooltip } from 'obsidian';
import type { Task } from '../../types/task';
import type { DependencyIssue } from '../../types/task-dependency';
import { getTaskKey } from '../../utils/task-utils';
import {
  getIssueKindLabel,
  getIssueRowLabel,
  getIssueSourceLabel,
  isActionableTaskIssue,
  summarizeTaskIssues,
} from '../components/task-issues';

/** What the issues surface needs from the dependency manager. */
export interface TaskIssuesManager {
  getIssues(): readonly DependencyIssue[];
  isValidationReady(): boolean;
  getSnapshot(): { ready: boolean };
}

export interface TaskIssuesSurfaceDeps {
  getManager(): TaskIssuesManager | null | undefined;
  getTasks(): Task[];
  openTask(task: Task): void;
}

/**
 * DOM half of the task issues surface: the toolbar indicator and the panel it
 * opens. `src/view/components/task-issues.ts` stays the pure helper module.
 */
export class TaskIssuesSurface {
  private indicatorEl: HTMLElement | null = null;
  private panelEl: HTMLElement | null = null;
  private panelOpen = false;
  private readonly panelId = `todoseq-issues-panel-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  constructor(private readonly deps: TaskIssuesSurfaceDeps) {}

  /** Create the indicator and panel inside the toolbar it belongs to. */
  mount(toolbar: HTMLElement, indicatorHost: HTMLElement): void {
    this.indicatorEl = indicatorHost.createDiv({
      cls: 'todoseq-issues-indicator clickable-icon todoseq-hidden',
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-label': 'Show task issues',
        'aria-expanded': 'false',
        'aria-controls': this.panelId,
      },
    });
    setIcon(this.indicatorEl, 'alert-triangle');
    this.indicatorEl.createSpan({
      cls: 'todoseq-issues-label',
      text: 'Issues',
    });
    this.indicatorEl.createSpan({ cls: 'todoseq-issues-count' });

    const toggleIssues = (): void => this.togglePanel();
    this.indicatorEl.addEventListener('click', toggleIssues);
    this.indicatorEl.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleIssues();
      }
    });

    this.panelEl = toolbar.createDiv({
      cls: 'todoseq-issues-panel todoseq-hidden',
      attr: {
        id: this.panelId,
        role: 'region',
        'aria-label': 'Task issues',
      },
    });
  }

  /** Open the Task List issue panel from the command palette. */
  showTaskIssues(): void {
    this.setPanelOpen(true);
  }

  refresh(container: HTMLElement): void {
    const indicator =
      container.querySelector<HTMLElement>('.todoseq-issues-indicator') ??
      this.indicatorEl;
    if (!indicator) return;

    const issues = this.getActionableIssues();
    const summary = summarizeTaskIssues(issues);
    indicator.toggleClass('todoseq-hidden', summary.total === 0);

    const count = indicator.querySelector<HTMLElement>('.todoseq-issues-count');
    if (count) count.setText(String(summary.total));

    const label = `${summary.total} issue${summary.total === 1 ? '' : 's'}`;
    indicator.setAttr('aria-label', `Show ${label}`);
    setTooltip(indicator, label);

    // Keep an open panel open when the last issue is fixed: the empty state is
    // useful feedback and the panel's close control remains available.
    if (this.panelOpen) this.renderPanel(issues);
  }

  /** Drop DOM references and open state when the view closes. */
  reset(): void {
    this.indicatorEl = null;
    this.panelEl = null;
    this.panelOpen = false;
  }

  private getActionableIssues(): readonly DependencyIssue[] {
    return (
      this.deps.getManager()?.getIssues().filter(isActionableTaskIssue) ?? []
    );
  }

  private isPending(): boolean {
    const manager = this.deps.getManager();
    if (!manager) return true;
    return !manager.isValidationReady() || !manager.getSnapshot().ready;
  }

  private setPanelOpen(open: boolean): void {
    this.panelOpen = open;
    this.indicatorEl?.setAttr('aria-expanded', String(open));
    this.panelEl?.toggleClass('todoseq-hidden', !open);

    if (open) {
      this.renderPanel(this.getActionableIssues());
      this.panelEl?.setAttr('tabindex', '-1');
      this.panelEl?.focus();
      return;
    }

    if (this.indicatorEl && !this.indicatorEl.hasClass('todoseq-hidden')) {
      this.indicatorEl.focus();
    }
  }

  private togglePanel(): void {
    this.setPanelOpen(!this.panelOpen);
  }

  private renderPanel(issues: readonly DependencyIssue[]): void {
    const panel = this.panelEl;
    if (!panel) return;
    const hadFocus = panel.contains(activeDocument.activeElement);
    panel.empty();

    const header = panel.createDiv({ cls: 'todoseq-issues-header' });
    header.createSpan({ cls: 'todoseq-issues-title', text: 'Task issues' });
    const close = header.createDiv({
      cls: 'todoseq-issues-close clickable-icon',
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-label': 'Close task issues',
      },
    });
    setIcon(close, 'x');
    const closePanel = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      this.setPanelOpen(false);
    };
    close.addEventListener('click', closePanel);
    close.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') closePanel(event);
    });

    if (issues.length === 0) {
      panel.createDiv({
        cls: 'todoseq-issues-empty',
        text: this.isPending()
          ? 'Checking task diagnostics…'
          : 'No task issues. Invalid properties and broken dependency references will appear here.',
      });
      if (hadFocus) panel.focus();
      return;
    }

    const tasks = this.deps.getTasks();
    for (const issue of issues) {
      const task = issue.sourceKey
        ? tasks.find((candidate) => getTaskKey(candidate) === issue.sourceKey)
        : undefined;
      const kindLabel = getIssueKindLabel(issue);
      // The visible source is the note name only (plan 138); the full
      // path:line lives in the tooltip below.
      const sourceText = task
        ? getIssueSourceLabel(task)
        : (issue.sourceKey ?? '');
      const row = panel.createDiv({ cls: 'todoseq-issue-row' });

      if (task) {
        row.addClass('is-clickable');
        row.setAttr('role', 'button');
        row.setAttr('tabindex', '0');
        row.setAttr(
          'aria-label',
          getIssueRowLabel(task, kindLabel, issue.message),
        );
        const open = (event: Event): void => {
          event.preventDefault();
          event.stopPropagation();
          this.deps.openTask(task);
        };
        row.addEventListener('click', open);
        row.addEventListener('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') open(event);
        });
      }

      // Row order (plan 138): the task it is about, then kind + note, then
      // the message — the parser's location is no longer the headline.
      if (task) {
        row.createDiv({ cls: 'todoseq-issue-task', text: task.text });
      }
      const meta = row.createDiv({ cls: 'todoseq-issue-meta' });
      meta.createSpan({ cls: 'todoseq-issue-kind', text: kindLabel });
      const sourceSpan = meta.createSpan({
        cls: 'todoseq-issue-source',
        text: sourceText,
      });
      if (task) {
        sourceSpan.setAttr('title', `${task.path}:${task.line + 1}`);
      }
      row.createDiv({ cls: 'todoseq-issue-message', text: issue.message });

      if (task) {
        const openIcon = row.createSpan({ cls: 'todoseq-issue-open' });
        setIcon(openIcon, 'chevron-right');
        openIcon.setAttr('aria-hidden', 'true');
      }
    }

    if (hadFocus) panel.focus();
  }
}
