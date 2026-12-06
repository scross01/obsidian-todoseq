import { App, Notice, setTooltip } from 'obsidian';
import { TodoTrackerSettings } from '../../settings/settings-types';
import { KeywordManager } from '../../utils/keyword-manager';
import { DateUtils } from '../../utils/date-utils';
import { Task } from '../../types/task';
import {
  ArchiveMappingRow,
  buildArchiveMappingRows,
  computeBulkInclude,
  findAliasMappingGroup,
  getMatchKey,
  getSharedMappingLabel,
  mergeMappingRowsIntoStored,
  PREVIEW_RENDER_LIMIT,
  reconcileInclusions,
} from './archive-dialog-model';
import {
  ApplyArchiveDeps,
  ArchiveCandidate,
  ArchiveMatch,
  ArchiveRunConfig,
  ArchiveRunResult,
} from '../../services/archive-service';

// TODOseq plugin type (structural; avoids importing main.ts which does not import views).
interface ArchiveDialogPlugin {
  settings: TodoTrackerSettings;
  taskStateManager: {
    getTasks(): Task[];
    findTaskByPathAndLine(
      path: string,
      line: number,
      cellIndex?: number,
    ): Task | null;
  };
  taskUpdateCoordinator: {
    updateTaskState(
      task: Task,
      newState: string,
      source?: string,
    ): Promise<
      import('../../services/task-update-coordinator').TaskUpdateOutcome
    >;
  };
  archiveService: {
    evaluateArchiveCriteria(
      tasks: readonly ArchiveCandidate[],
      config?: ArchiveRunConfig,
      referenceDate?: Date,
    ): ArchiveMatch[];
    applyArchives(
      matches: readonly ArchiveMatch[],
      deps: ApplyArchiveDeps,
    ): Promise<ArchiveRunResult>;
    hasUndoableRun(): boolean;
  };
  keywordManager: KeywordManager;
  vaultScanner: { getKeywordManager(): KeywordManager } | null;
  taskDependencyManager?: {
    getIncomingActiveReferences(task: Task): {
      dependent: Task;
      references: string[];
    }[];
  } | null;
  migrateArchivedDependents?: (
    task: Task,
    incoming: readonly { dependent: Task; references: string[] }[],
  ) => Promise<{
    migrated: number;
    failures: { path: string; reference: string; reason?: string }[];
  }>;
  saveSettings(): Promise<void>;
  /** Revert the most recent archive run (same flow as the palette command). */
  performUndo(): void | Promise<void>;
  /** Retry dependent-reference migrations that failed during the run. */
  retryReferenceRepairs?: () => void | Promise<void>;
  app: App;
}

/**
 * Archive-run completion notice: message and (optional) action button laid
 * out in one flex row with a real gap — the raw Notice message element
 * renders its children inline, which jammed the text against the button.
 * Styling lives in styles.css under `.todoseq-notice-*` (theme-native
 * tokens only).
 *
 * Shared by the auto-run notice and the dialog's manual-run notice so the
 * two surfaces cannot drift.
 */
export function showArchiveRunNotice(
  message: string,
  options: {
    /** Label for the action button, e.g. 'Undo'. Omit for no action. */
    actionLabel?: string;
    /** Invoked when the action button is clicked; the notice dismisses itself. */
    onAction?: () => void;
    /** Notice timeout in ms. Default: Obsidian's standard notice duration. */
    timeoutMs?: number;
  } = {},
): Notice {
  // Build the content ourselves (empty constructor message) so message and
  // action sit in ONE flex row with a real gap — the raw Notice message
  // element renders its children inline, which jammed the text against the
  // button. Styling lives in styles.css under `.todoseq-notice-*`
  // (theme-native tokens only).
  const notice = new Notice('', options.timeoutMs);
  const row = notice.messageEl.createDiv({
    cls: 'todoseq-notice-actions',
  });
  row.createSpan({
    cls: 'todoseq-notice-message',
    text: message,
  });
  if (options.actionLabel) {
    const btn = row.createEl('button', {
      cls: 'todoseq-notice-action-btn',
      text: options.actionLabel,
      attr: { type: 'button' },
    });
    btn.addEventListener('click', () => {
      notice.hide();
      options.onAction?.();
    });
  }
  return notice;
}

const DAYS_PRESETS = [30, 90, 180, 365];

export class ArchiveDialog {
  private modalEl: HTMLElement | null = null;
  private backdropEl: HTMLElement | null = null;
  private rows: ArchiveMappingRow[] = [];
  private includedPaths = new Set<string>();
  /**
   * Every task key this dialog has ever offered, whether included or not.
   *
   * Needed because absence from `includedPaths` means two different things —
   * "not seen yet" and "the user unchecked it" — and the preview refresh has
   * to tell them apart to default new tasks to included without resurrecting
   * the ones a user deliberately excluded.
   */
  private seenMatchKeys = new Set<string>();
  private applyBtn: HTMLButtonElement | null = null;
  private applyLabel = '';
  private previewCountEl: HTMLElement | null = null;
  private previewMappingEl: HTMLElement | null = null;
  private previewListEl: HTMLElement | null = null;
  private bulkRowEl: HTMLElement | null = null;
  private mappingWarningEl: HTMLElement | null = null;
  private dateModeNoteEl: HTMLElement | null = null;
  private failureRowEl: HTMLElement | null = null;

  constructor(
    private plugin: ArchiveDialogPlugin,
    private keywordManager: KeywordManager,
  ) {}

  private lastFocused: HTMLElement | null = null;

  open(): void {
    // Guard at the DOM, not on `this.modalEl`: the plugin builds a fresh
    // ArchiveDialog per command invocation, so an instance-level check would
    // never see an already-open dialog. Two invocations stacked two backdrops,
    // and close() only removes the newest — leaving one the user cannot
    // dismiss. Querying the document also self-heals if a dialog was orphaned.
    if (activeDocument.querySelector('.todoseq-archive-backdrop')) return;

    // Capture by capability, not by the main realm's HTMLElement constructor:
    // focus restoration must survive pop-out windows. Native `instanceof`
    // matches across windows for HTMLElement on 1.16+, but capability capture
    const openingDocument = activeDocument;
    const active = openingDocument.activeElement as HTMLElement | null;
    this.lastFocused =
      active && typeof active.focus === 'function' ? active : null;

    const backdrop = openingDocument.body.createDiv({
      cls: 'todoseq-archive-backdrop',
    });
    backdrop.addEventListener('click', () => this.close());
    this.backdropEl = backdrop;

    const modal = openingDocument.body.createDiv({
      cls: 'todoseq-archive-modal',
    });
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Archive completed tasks');
    modal.addEventListener('click', (e) => e.stopPropagation());
    modal.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.close();
        return;
      }
      if (e.key === 'Tab') this.trapFocus(e);
    });
    this.modalEl = modal;

    this.buildHeader();
    this.buildCriteriaSection();
    this.buildMappingSection();
    this.buildPreviewSection();
    this.buildFooter();

    this.refreshPreview();

    // Initial focus lands on the first control (the criterion select).
    this.modalEl
      ?.querySelector<HTMLSelectElement>('#todoseq-archive-criterion-select')
      ?.focus();
  }

  /**
   * Keep Tab cycling inside the dialog while it is open (WCAG 2.4.3):
   * Shift+Tab from the first control wraps to the last, Tab from the last
   * wraps to the first.
   */
  private trapFocus(e: KeyboardEvent): void {
    const modal = this.modalEl;
    if (!modal) return;
    const focusables = Array.from(
      modal.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hasAttribute('disabled'));
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    // The dialog may live in a pop-out window: read its own document and
    // compare actual element identity rather than the main realm's
    // HTMLElement constructor.
    const doc = modal.ownerDocument;
    const active = doc.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (active === first || !modal.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !modal.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  close(): void {
    if (this.modalEl) {
      this.modalEl.remove();
      this.modalEl = null;
    }
    if (this.backdropEl) {
      this.backdropEl.remove();
      this.backdropEl = null;
    }
    const target = this.lastFocused;
    this.lastFocused = null;
    if (target && typeof target.focus === 'function' && target.isConnected) {
      target.focus();
    }
  }

  private buildHeader(): void {
    if (!this.modalEl) return;
    const titleEl = this.modalEl.createDiv({ cls: 'todoseq-archive-title' });
    titleEl.createSpan({ text: 'Archive completed tasks' });
    const closeBtn = titleEl.createEl('button', {
      cls: 'todoseq-archive-close clickable-icon',
      attr: { 'aria-label': 'Close', type: 'button' },
    });
    closeBtn.createSpan({ text: '\u00D7' });
    closeBtn.addEventListener('click', () => this.close());
  }

  // ── Criteria ────────────────────────────────────────────────────────────

  private buildCriteriaSection(): void {
    if (!this.modalEl) return;
    const archive = this.plugin.settings.taskArchive;

    const section = this.modalEl.createDiv({
      cls: 'todoseq-archive-section',
    });
    section.createEl('label', {
      text: 'Archive criterion',
      attr: { for: 'todoseq-archive-criterion-select' },
    });

    const criteriaRow = section.createDiv({ cls: 'todoseq-archive-criteria' });

    const modeSelect = criteriaRow.createEl('select', {
      attr: {
        id: 'todoseq-archive-criterion-select',
        'aria-label': 'Archive criterion',
      },
    });
    modeSelect.createEl('option', {
      attr: { value: 'days' },
      // "At least" matches the evaluator's `ageDays >= criterionDays` and the
      // settings tab / docs wording ("Tasks closed at least this many days
      // ago").
      text: 'Closed at least',
    });
    modeSelect.createEl('option', {
      attr: { value: 'date' },
      text: 'Closed before',
    });
    modeSelect.value = archive.criterionMode;
    modeSelect.addEventListener('change', () => {
      archive.criterionMode = modeSelect.value as 'days' | 'date';
      this.plugin
        .saveSettings()
        .then(() => {
          this.renderCriteriaInputs(criteriaRow);
          this.updateDateModeNote(section);
          this.refreshPreview();
        })
        .catch((error) =>
          console.debug('TODOseq: archive dialog settings save failed:', error),
        );
    });

    this.renderCriteriaInputs(criteriaRow);

    // The section is fresh DOM on every build — any note element from a
    // previous dialog open is gone, so reset the tracked reference before
    // syncing the note with the saved mode.
    this.dateModeNoteEl = null;
    this.updateDateModeNote(section);
  }

  private renderCriteriaInputs(container: HTMLElement): void {
    container
      .querySelectorAll('.todoseq-archive-criteria-input')
      .forEach((el) => el.remove());
    const archive = this.plugin.settings.taskArchive;

    if (archive.criterionMode === 'days') {
      const daysInput = container.createEl('input', {
        cls: 'todoseq-archive-criteria-input',
        attr: {
          type: 'number',
          min: '1',
          max: '3650',
          'aria-label': 'Days threshold',
        },
      });
      daysInput.value = String(archive.criterionDays);
      daysInput.addEventListener('change', () => {
        const parsed = Number.parseInt(daysInput.value, 10);
        if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 3650) {
          archive.criterionDays = parsed;
          this.plugin
            .saveSettings()
            .then(() => {
              this.refreshPreview();
            })
            .catch((error) =>
              console.debug(
                'TODOseq: archive dialog settings save failed:',
                error,
              ),
            );
        }
      });
      container.createSpan({
        cls: 'todoseq-archive-criteria-input',
        text: 'Days ago',
      });

      for (const preset of DAYS_PRESETS) {
        const presetBtn = container.createEl('button', {
          cls: 'todoseq-archive-preset todoseq-archive-criteria-input',
          text: String(preset),
          attr: {
            type: 'button',
            'aria-label': `Use ${preset} days threshold`,
          },
        });
        presetBtn.addEventListener('click', () => {
          archive.criterionDays = preset;
          this.plugin
            .saveSettings()
            .then(() => {
              daysInput.value = String(preset);
              this.refreshPreview();
            })
            .catch((error) =>
              console.debug(
                'TODOseq: archive dialog settings save failed:',
                error,
              ),
            );
        });
      }
    } else {
      const dateInput = container.createEl('input', {
        cls: 'todoseq-archive-criteria-input',
        attr: { type: 'date', 'aria-label': 'Closed before date' },
      });
      dateInput.value = archive.criterionDate;
      dateInput.addEventListener('change', () => {
        archive.criterionDate = dateInput.value;
        this.plugin
          .saveSettings()
          .then(() => {
            this.refreshPreview();
          })
          .catch((error) =>
            console.debug(
              'TODOseq: archive dialog settings save failed:',
              error,
            ),
          );
      });
    }
  }

  /**
   * Keep the informational note in sync with the LIVE criterion mode, not
   * the mode saved when the dialog opened: present only while the dialog is
   * in date mode, added and removed on every mode switch.
   */
  private updateDateModeNote(section: HTMLElement): void {
    if (this.plugin.settings.taskArchive.criterionMode === 'date') {
      if (!this.dateModeNoteEl) {
        const note = section.createDiv({ cls: 'todoseq-archive-note' });
        note.setText(
          'Specific-date mode is available for manual runs only. Automatic archiving (if enabled in settings) always uses the days threshold.',
        );
        this.dateModeNoteEl = note;
      }
    } else if (this.dateModeNoteEl) {
      this.dateModeNoteEl.remove();
      this.dateModeNoteEl = null;
    }
  }

  // ── Mapping rows ────────────────────────────────────────────────────────

  private buildMappingSection(): void {
    if (!this.modalEl) return;
    const archive = this.plugin.settings.taskArchive;
    const completed =
      this.keywordManager.getKeywordsForGroup('completedKeywords');
    const archived =
      this.keywordManager.getKeywordsForGroup('archivedKeywords');
    const defaultTarget = archived[0] ?? 'ARCHIVED';

    this.rows = buildArchiveMappingRows(
      completed,
      archived,
      archive.stateMappings,
      defaultTarget,
    );

    const section = this.modalEl.createDiv({
      cls: 'todoseq-archive-section',
    });
    section.createEl('label', { text: 'State mappings' });

    // Display-only grouping (plan 135): identical CANCELED/CANCELLED rows
    // collapse into one row that writes both sources; divergent ones stay
    // honest and separate. Stored mappings remain one-per-keyword.
    const aliasGroup = findAliasMappingGroup(this.rows);
    const grouped = new Set(aliasGroup ?? []);
    let renderedAliasRow = false;
    for (const row of this.rows) {
      if (!grouped.has(row)) {
        this.buildMappingRow(section, row.source, [row]);
        continue;
      }
      if (renderedAliasRow) continue;
      renderedAliasRow = true;
      this.buildMappingRow(section, 'CANCELED / CANCELLED', aliasGroup!);
    }

    this.mappingWarningEl = section.createDiv({
      cls: 'todoseq-archive-note todoseq-archive-mapping-warning',
    });
  }

  /**
   * Render one mapping row controlling one or more row objects. A single
   * member is the ordinary per-keyword row; the alias pair shares one
   * checkbox and target dropdown that write through to both members, so
   * `persistMappings` still records one stored mapping per keyword.
   */
  private buildMappingRow(
    section: HTMLElement,
    label: string,
    members: ArchiveMappingRow[],
  ): void {
    const rowEl = section.createDiv({ cls: 'todoseq-archive-mapping' });

    const toggle = rowEl.createEl('input', {
      // The visible source keyword is a sibling span, not a label, so the
      // checkbox needs an explicit accessible name (WCAG 4.1.2) — matching
      // the target select beside it.
      attr: { type: 'checkbox', 'aria-label': `Archive ${label} tasks` },
    });
    toggle.checked = members[0].enabled;
    toggle.addEventListener('change', () => {
      for (const row of members) row.enabled = toggle.checked;
      void this.persistMappings();
    });

    rowEl.createSpan({ cls: 'todoseq-archive-source', text: label });
    rowEl.createSpan({ cls: 'todoseq-archive-arrow', text: '\u2192' });

    const targetSelect = rowEl.createEl('select', {
      attr: { 'aria-label': `Target state for ${label}` },
    });
    for (const target of members[0].validTargets) {
      targetSelect.createEl('option', {
        attr: { value: target },
        text: target,
      });
    }
    // An invalid stored target is shown as an extra (flagged) option so the
    // user sees what was configured instead of a silent swap.
    if (members[0].targetInvalid) {
      targetSelect.createEl('option', {
        attr: { value: members[0].target },
        text: `${members[0].target} (invalid)`,
      });
      targetSelect.addClass('todoseq-archive-target-invalid');
    }
    targetSelect.value = members[0].target;
    targetSelect.addEventListener('change', () => {
      for (const row of members) {
        row.target = targetSelect.value;
        row.targetInvalid = !row.validTargets.includes(row.target);
      }
      targetSelect.removeClass('todoseq-archive-target-invalid');
      void this.persistMappings();
    });
  }

  private async persistMappings(): Promise<void> {
    // Merge, don't replace: the settings tab is a simultaneous writer (the
    // dialog opens from it), so a whole-array write would clobber toggle
    // changes made there while this dialog is open.
    this.plugin.settings.taskArchive.stateMappings = mergeMappingRowsIntoStored(
      this.rows,
      this.plugin.settings.taskArchive.stateMappings,
    );
    await this.plugin.saveSettings();
    this.refreshPreview();
  }

  // ── Preview ─────────────────────────────────────────────────────────────

  private buildPreviewSection(): void {
    if (!this.modalEl) return;
    const section = this.modalEl.createDiv({
      cls: 'todoseq-archive-section todoseq-archive-preview-section',
    });
    this.previewCountEl = section.createDiv({
      cls: 'todoseq-archive-preview-count',
    });

    // Bulk include controls (plan 015 deferred P2): scoped to the VISIBLE
    // rows — the cap means "all" would silently differ from "rendered".
    const bulkRow = section.createDiv({ cls: 'todoseq-archive-bulk' });
    this.bulkRowEl = bulkRow;
    const bulkTooltip = `Applies to the rendered rows only — the list is capped at ${PREVIEW_RENDER_LIMIT} tasks and the rest are not shown.`;
    const selectShownBtn = bulkRow.createEl('button', {
      cls: 'todoseq-archive-bulk-btn',
      text: 'Select shown',
      attr: { type: 'button' },
    });
    setTooltip(selectShownBtn, bulkTooltip);
    selectShownBtn.addEventListener('click', () => this.bulkSetVisible(true));
    const deselectShownBtn = bulkRow.createEl('button', {
      cls: 'todoseq-archive-bulk-btn',
      text: 'Deselect shown',
      attr: { type: 'button' },
    });
    setTooltip(deselectShownBtn, bulkTooltip);
    deselectShownBtn.addEventListener('click', () =>
      this.bulkSetVisible(false),
    );

    // When every rendered match shares one state rewrite, it is stated once
    // here instead of repeating the same chip on every row.
    this.previewMappingEl = section.createDiv({
      cls: 'todoseq-archive-preview-mapping todoseq-hidden',
    });

    this.previewListEl = section.createDiv({
      cls: 'todoseq-archive-preview',
    });
  }

  /** Bulk include/exclude the currently rendered rows (plan 015). */
  private bulkSetVisible(include: boolean): void {
    const visibleCount = Math.min(
      this.currentMatches.length,
      PREVIEW_RENDER_LIMIT,
    );
    const visibleKeys = this.currentMatches
      .slice(0, visibleCount)
      .map((m) => getMatchKey(m));
    const { includeKeys, excludeKeys } = computeBulkInclude(
      visibleKeys,
      include,
    );
    for (const key of includeKeys) this.includedPaths.add(key);
    for (const key of excludeKeys) this.includedPaths.delete(key);

    // Sync the rendered checkboxes without rebuilding the list.
    if (this.previewListEl) {
      const boxes = this.previewListEl.querySelectorAll<HTMLInputElement>(
        '.todoseq-archive-row input[type="checkbox"]',
      );
      boxes.forEach((box) => {
        box.checked = include;
      });
    }

    const included = this.currentMatches.filter((m) =>
      this.includedPaths.has(getMatchKey(m)),
    );
    this.updateCountsAndButton(included.length, this.currentMatches);
  }

  private refreshPreview(): void {
    if (!this.previewCountEl || !this.previewListEl) return;

    const matches = this.evaluateMatches();

    // Newly-seen tasks default to included; exclusions the user already made
    // survive the refresh. Doing this with `includedPaths` alone re-added every
    // match, so changing any criteria field silently re-checked every box the
    // user had unticked.
    reconcileInclusions(
      this.includedPaths,
      this.seenMatchKeys,
      matches.map((m) => getMatchKey(m)),
    );

    const included = matches.filter((m) =>
      this.includedPaths.has(getMatchKey(m)),
    );

    this.previewListEl.empty();

    // Dead controls in the empty state: hide the bulk row with it.
    this.bulkRowEl?.toggleClass('todoseq-hidden', matches.length === 0);

    if (matches.length === 0) {
      this.renderSharedMapping(null);
      this.previewListEl
        .createDiv({ cls: 'todoseq-archive-empty' })
        .setText('No tasks match the current criteria.');
    } else {
      const visible = matches.slice(0, PREVIEW_RENDER_LIMIT);
      // One shared rewrite is stated once above the list; only divergent
      // mappings need the per-row chip.
      const sharedMapping = getSharedMappingLabel(visible);
      this.renderSharedMapping(sharedMapping);
      for (const match of visible) {
        this.buildPreviewRow(match, sharedMapping);
      }
      if (matches.length > PREVIEW_RENDER_LIMIT) {
        this.previewListEl
          .createDiv({ cls: 'todoseq-archive-more' })
          .setText(`+${matches.length - PREVIEW_RENDER_LIMIT} more not shown`);
      }
    }

    this.updateMappingWarning();
    this.updateCountsAndButton(included.length, matches);
  }

  /** Show the shared mapping summary above the list, or hide it. */
  private renderSharedMapping(label: string | null): void {
    if (!this.previewMappingEl) return;
    this.previewMappingEl.setText(label ?? '');
    this.previewMappingEl.toggleClass('todoseq-hidden', label === null);
  }

  private buildPreviewRow(
    match: ArchiveMatch,
    sharedMapping: string | null,
  ): void {
    if (!this.previewListEl) return;
    const key = getMatchKey(match);
    const rowEl = this.previewListEl.createDiv({
      cls: 'todoseq-archive-row',
    });

    const taskText = match.rawText.replace(/^\s*-\s*\[.?\]\s*/, '').trim();
    const checkbox = rowEl.createEl('input', {
      attr: { type: 'checkbox', 'aria-label': `Include ${taskText}` },
    });
    checkbox.checked = this.includedPaths.has(key);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        this.includedPaths.add(key);
      } else {
        this.includedPaths.delete(key);
      }
      const included = this.currentMatches.filter((m) =>
        this.includedPaths.has(getMatchKey(m)),
      );
      this.updateCountsAndButton(included.length, this.currentMatches);
    });

    const textWrap = rowEl.createDiv({ cls: 'todoseq-archive-row-text' });
    textWrap.createSpan({
      cls: 'todoseq-archive-task-text',
      text: taskText,
      // Row text is ellipsized; the title lets desktop users hover to
      // confirm the full text before archiving (plan 015 deferred P3).
      attr: { title: taskText },
    });
    const meta = textWrap.createDiv({ cls: 'todoseq-archive-row-meta' });
    meta.createSpan({
      cls: 'todoseq-archive-path',
      text: match.path,
    });
    if (match.closedDate) {
      meta.createSpan({
        cls: 'todoseq-archive-closed',
        text: DateUtils.formatDateForDisplay(match.closedDate, false),
      });
    }
    // The shared summary replaces the chip when every rendered row carries
    // the same rewrite (plan 135: state each fact once).
    if (sharedMapping === null) {
      rowEl.createSpan({
        cls: 'todoseq-archive-chip',
        text: `${match.state} \u2192 ${match.target}`,
      });
    }
  }

  // Snapshot of the most recent evaluation, for checkbox toggles.
  private currentMatches: ArchiveMatch[] = [];

  private evaluateMatches(): ArchiveMatch[] {
    const archive = this.plugin.settings.taskArchive;
    const tasks = this.plugin.taskStateManager.getTasks();
    this.currentMatches = this.plugin.archiveService.evaluateArchiveCriteria(
      tasks,
      {
        criterionMode: archive.criterionMode,
        criterionDays: archive.criterionDays,
        criterionDate: archive.criterionDate,
        stateMappings: archive.stateMappings,
        includeNoClosedDate: false,
      },
      new Date(),
    );
    return this.currentMatches;
  }

  private updateMappingWarning(): void {
    if (!this.mappingWarningEl) return;
    const invalidEnabled = this.rows.some((r) => r.enabled && r.targetInvalid);
    this.mappingWarningEl.setText(
      invalidEnabled
        ? 'An enabled mapping has an invalid target. Add it under Archived keywords in settings or pick another target.'
        : '',
    );
    this.mappingWarningEl.toggleClass('todoseq-hidden', !invalidEnabled);
  }

  /**
   * One source of truth for the three counts the dialog states: the header
   * (match total and how many are selected) and the apply button (the exact
   * archive scope). Every inclusion change — checkbox, bulk controls,
   * refresh — funnels through here so they can never disagree.
   */
  private updateCountsAndButton(
    includedCount: number,
    matches: ArchiveMatch[],
  ): void {
    if (this.previewCountEl) {
      const noun = matches.length === 1 ? 'task' : 'tasks';
      const verb = matches.length === 1 ? 'matches' : 'match';
      this.previewCountEl.setText(
        `${matches.length} ${noun} ${verb} \u00B7 ${includedCount} selected`,
      );
    }
    if (!this.applyBtn) return;
    const invalidEnabled = this.rows.some((r) => r.enabled && r.targetInvalid);
    if (matches.length === 0) {
      // No matches at all: a count label would be a lie ("Archive 0 tasks").
      this.applyLabel = 'Nothing to archive';
    } else {
      this.applyLabel =
        includedCount === matches.length
          ? `Archive ${includedCount} task${includedCount === 1 ? '' : 's'}`
          : `Archive ${includedCount} of ${matches.length} tasks`;
    }
    this.applyBtn.textContent = this.applyLabel;
    this.applyBtn.disabled = includedCount === 0 || invalidEnabled;
  }

  // ── Footer + apply ──────────────────────────────────────────────────────

  private buildFooter(): void {
    if (!this.modalEl) return;
    const footer = this.modalEl.createDiv({ cls: 'todoseq-archive-footer' });

    footer
      .createDiv({ cls: 'todoseq-archive-undo-note' })
      .setText(
        'You can undo this run until Obsidian restarts (command: "Undo last archive run").',
      );

    const buttons = footer.createDiv({ cls: 'todoseq-archive-buttons' });
    const cancelBtn = buttons.createEl('button', { text: 'Cancel' });
    cancelBtn.addEventListener('click', () => this.close());

    this.applyBtn = buttons.createEl('button', {
      cls: 'mod-cta',
    });
    this.applyBtn.addEventListener('click', () => void this.apply());

    // Inline failure report (plan 135): a failed run is stated here — with a
    // working Retry — instead of pointing the user at the console. Hidden
    // until a run fails.
    this.failureRowEl = footer.createDiv({
      cls: 'todoseq-archive-failure todoseq-hidden',
    });
    this.failureRowEl.setAttribute('role', 'alert');
    this.failureRowEl.createSpan({
      cls: 'todoseq-archive-failure-message',
      text: 'Nothing was archived. Your tasks are unchanged.',
    });
    const retryBtn = this.failureRowEl.createEl('button', {
      text: 'Retry',
      attr: { type: 'button' },
    });
    retryBtn.addEventListener('click', () => void this.apply());
  }

  private async apply(): Promise<void> {
    if (!this.applyBtn || this.applyBtn.disabled) return;
    const matches = this.evaluateMatches();
    const toApply = matches.filter((m) =>
      this.includedPaths.has(getMatchKey(m)),
    );
    if (toApply.length === 0) return;

    // A fresh attempt clears the previous run's inline failure report.
    this.failureRowEl?.addClass('todoseq-hidden');
    this.applyBtn.disabled = true;
    this.applyBtn.textContent = 'Archiving\u2026';

    try {
      const result = await this.plugin.archiveService.applyArchives(toApply, {
        getTask: (path, line, cellIndex) =>
          this.plugin.taskStateManager.findTaskByPathAndLine(
            path,
            line,
            cellIndex,
          ),
        apply: (task, target) =>
          this.plugin.taskUpdateCoordinator.updateTaskState(
            task,
            target,
            'task-list',
          ),
        getIncomingReferences: (task) =>
          this.plugin.taskDependencyManager?.getIncomingActiveReferences(
            task,
          ) ?? [],
        migrateDependents: this.plugin.migrateArchivedDependents
          ? (task, incoming) =>
              this.plugin.migrateArchivedDependents!(task, incoming)
          : undefined,
      });

      const archivedCount = result.archived.length;
      const skippedCount = result.skipped.length;
      const blockedCount = result.skipped.filter(
        (skip) => skip.reason === 'blocked',
      ).length;
      const staleCount = skippedCount - blockedCount;
      const skipped: string[] = [];
      if (blockedCount > 0) {
        skipped.push(
          `${blockedCount} task${
            blockedCount === 1 ? '' : 's'
          } blocked by dependencies`,
        );
      }
      if (staleCount > 0) {
        skipped.push(
          `${staleCount} task${
            staleCount === 1 ? '' : 's'
          } changed since preview`,
        );
      }
      const failureCount = result.referenceFailures.length;
      const summary = [
        `TODOseq archived ${archivedCount} task${
          archivedCount === 1 ? '' : 's'
        }.`,
        skipped.length > 0 ? `Skipped ${skipped.join(' and ')}.` : '',
        failureCount > 0
          ? `${failureCount} dependent reference${
              failureCount === 1 ? '' : 's'
            } could not be updated.`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
      this.close();
      showArchiveRunNotice(
        summary,
        failureCount > 0 && this.plugin.retryReferenceRepairs
          ? {
              actionLabel: 'Retry repairs',
              onAction: () => void this.plugin.retryReferenceRepairs?.(),
            }
          : {
              actionLabel: 'Undo',
              onAction: () => void this.plugin.performUndo(),
            },
      );
      // No vault rescan here. The update coordinator already refreshed the
      // state manager (archived tasks were removed). A full rescan would read
      // the file via cachedRead, which lags the editor buffer for open files
      // until autosave — resurrecting stale pre-archive states in the list.
    } catch (error) {
      console.debug('TODOseq: archive run failed:', error);
      this.applyBtn.disabled = false;
      this.applyBtn.textContent = this.applyLabel;
      // State the outcome in the dialog (plan 135): nothing was written, the
      // user can retry, and the console holds the technical detail.
      this.failureRowEl?.removeClass('todoseq-hidden');
    }
  }
}
