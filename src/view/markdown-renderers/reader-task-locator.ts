import { Task } from '../../types/task';
import { TaskParser } from '../../parser/task-parser';
import { MarkdownPostProcessorContext } from 'obsidian';

/**
 * Formatter-owned capabilities the locator still needs: the task snapshot it
 * indexes, and the DOM helpers shared with the keyword pipeline.
 */
export interface ReaderTaskLocatorDeps {
  getTasks: () => Task[];
  getRevision: () => number;
  containsTaskKeyword: (text: string) => boolean;
  findFirstKeywordIndex: (text: string) => number;
  findDateKeywordNode: (
    paragraph: HTMLParagraphElement,
    keyword: string,
  ) => { node: Text; index: number } | null;
  wrapDateKeyword: (
    node: Text,
    index: number,
    keyword: string,
    type: 'scheduled' | 'deadline' | 'closed' | 'started',
  ) => void;
}

/**
 * Resolves rendered reading-view elements back to their source lines: task
 * rows (via a revision-cached first-word index) and metadata paragraphs (via
 * the section-scoped upward search that decides whether a date line belongs
 * to a preceding task). Owned by ReaderViewFormatter.
 */
export class ReaderTaskLocator {
  // Per-source-path first-word index, rebuilt when the task revision changes.
  // Avoids scanning every vault task for every rendered row.
  private readerTaskIndex: {
    path: string;
    revision: number;
    byFirstWord: Map<string, Task[]>;
  } | null = null;

  constructor(private deps: ReaderTaskLocatorDeps) {}

  findTaskLineForElement(
    item: HTMLElement,
    sourcePath: string,
    context: MarkdownPostProcessorContext,
  ): number {
    const renderedText = (item.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!renderedText) return -1;

    const section = context.getSectionInfo?.(item);
    const revision =
      typeof this.deps.getRevision === 'function'
        ? this.deps.getRevision()
        : this.deps.getTasks().length;
    if (
      !this.readerTaskIndex ||
      this.readerTaskIndex.path !== sourcePath ||
      this.readerTaskIndex.revision !== revision
    ) {
      const byFirstWord = new Map<string, Task[]>();
      for (const task of this.deps.getTasks()) {
        if (task.path !== sourcePath) continue;
        const first = (task.text ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .split(' ')[0]
          ?.toLowerCase();
        if (!first) continue;
        const list = byFirstWord.get(first) ?? [];
        list.push(task);
        byFirstWord.set(first, list);
      }
      this.readerTaskIndex = { path: sourcePath, revision, byFirstWord };
    }

    const candidates = new Set<Task>();
    for (const word of renderedText.toLowerCase().split(/\s+/)) {
      for (const task of this.readerTaskIndex.byFirstWord.get(word) ?? []) {
        candidates.add(task);
      }
    }

    let best: Task | null = null;
    let bestInSection: Task | null = null;
    for (const task of candidates) {
      const text = (task.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text || !renderedText.includes(text)) continue;
      if (!best || text.length > (best.text ?? '').length) best = task;
      if (
        section &&
        task.line >= section.lineStart &&
        task.line <= section.lineEnd &&
        (!bestInSection || text.length > (bestInSection.text ?? '').length)
      ) {
        bestInSection = task;
      }
    }
    return (bestInSection ?? best)?.line ?? -1;
  }

  findSourceLineForTaskElement(
    item: HTMLElement,
    lines: string[],
    parser: TaskParser | null,
  ): number {
    if (!parser) return -1;
    const renderedText = (item.textContent ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*CLOSED:.*$/im, '')
      .replace(/\s*SCHEDULED:.*$/im, '')
      .replace(/\s*DEADLINE:.*$/im, '')
      .replace(/\s*STARTED:.*$/im, '')
      .trim();
    if (!renderedText) return -1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!parser.testRegex.test(line)) continue;
      const normalized = line
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/\s*\^[a-zA-Z0-9-]+$/, '');
      if (normalized.endsWith(renderedText)) return i;
    }
    return -1;
  }

  computeMetadataLineScope(
    paragraph: HTMLElement,
    lines: string[],
    context: MarkdownPostProcessorContext,
  ): { metadataLineIdx: number; scopeStart: number } | null {
    let scopeStart = 0;
    let sectionLocalText: string | null = null;

    if (typeof context.getSectionInfo === 'function') {
      try {
        const section = context.getSectionInfo(paragraph);
        if (
          section &&
          typeof section.lineStart === 'number' &&
          typeof section.lineEnd === 'number'
        ) {
          scopeStart = Math.max(0, section.lineStart);
          sectionLocalText = lines
            .slice(scopeStart, section.lineEnd + 1)
            .join('\n');
        }
      } catch {
        // Drop through to a full-file search below.
        sectionLocalText = null;
      }
    }

    const firstLine = (paragraph.textContent || '')
      .trim()
      .split('\n')[0]
      ?.trim();
    if (!firstLine || firstLine.length < 3) {
      return null;
    }

    // Phase 1: section-bounded search. Only runs when getSectionInfo
    // returned a section with valid bounds (`sectionLocalText !== null`).
    // On close+reopen Obsidian often hands us a section whose bounds do
    // NOT contain the metadata paragraph because the heading task and
    // its metadata paragraph were chunked into separate post-processor
    // invocations — Phase 1 misses in that case and we fall through.
    // Phase 2 (below) is the unified full-file search that handles both
    // "no section available" and "section missed the metadata" cases.
    if (sectionLocalText !== null) {
      const sectionAttempt = this.tryLocateMetadataLine(
        firstLine,
        sectionLocalText,
        lines,
        scopeStart,
      );
      if (sectionAttempt) {
        return sectionAttempt;
      }
    }
    // Phase 2: full-file search (no section available, or section-bounded
    // search in Phase 1 returned null because the metadata text was
    // outside the section's bounds).
    return this.tryLocateMetadataLine(firstLine, null, lines, 0);
  }

  tryLocateMetadataLine(
    firstLine: string,
    sectionLocalText: string | null,
    lines: string[],
    scopeStart: number,
  ): { metadataLineIdx: number; scopeStart: number } | null {
    const searchHaystack = sectionLocalText ?? lines.join('\n');
    const localIdx = searchHaystack.lastIndexOf(firstLine);
    if (localIdx < 0) {
      return null;
    }
    const metadataLineIdx = sectionLocalText
      ? scopeStart +
        (sectionLocalText.substring(0, localIdx).match(/\n/g)?.length ?? 0)
      : (searchHaystack.substring(0, localIdx).match(/\n/g)?.length ?? 0);
    if (metadataLineIdx <= scopeStart) {
      return null;
    }
    return { metadataLineIdx, scopeStart };
  }

  isTaskSourceLine(line: string, parser: TaskParser): boolean {
    if (!line) {
      return false;
    }
    // TaskParser constructs testRegex and headingRegex without the `g`
    // flag, so .test() is stateless and we don't need to reset lastIndex.
    if (parser.testRegex && parser.testRegex.test(line)) {
      return true;
    }
    if (parser.headingRegex && parser.headingRegex.test(line)) {
      return true;
    }
    if (typeof parser.isHeadingTaskLine === 'function') {
      return parser.isHeadingTaskLine(line);
    }
    return false;
  }

  siblingHasTask(sibling: Element): boolean {
    return Boolean(
      sibling.querySelector('.todoseq-keyword-formatted') ||
      sibling.classList.contains('task-list-item') ||
      this.deps.containsTaskKeyword(sibling.textContent || ''),
    );
  }

  hasTaskInPreviousSiblings(paragraph: HTMLParagraphElement): boolean {
    // Phase 1: walk the paragraph's own previous-element-sibling chain.
    let sibling: Element | null = paragraph.previousElementSibling;
    while (sibling) {
      if (this.siblingHasTask(sibling)) {
        return true;
      }
      sibling = sibling.previousElementSibling;
    }

    // Phase 2: walk up the parent chain. At every level, walk back through
    // that ancestor's previous element siblings looking for a task
    // indicator. Catches the typical layout (`<el-h6>` and `<el-p>`
    // siblings inside the markdown section) as well as more deeply
    // nested wrappers like multiple section outline divs.
    let ancestor: HTMLElement | null = paragraph.parentElement;
    while (ancestor) {
      let prev: Element | null = ancestor.previousElementSibling;
      while (prev) {
        if (this.siblingHasTask(prev)) {
          return true;
        }
        prev = prev.previousElementSibling;
      }
      ancestor = ancestor.parentElement;
    }
    return false;
  }

  hasTaskBeforeDateInParagraph(paragraph: HTMLParagraphElement): boolean {
    const childNodes = Array.from(paragraph.childNodes);
    let dateLineFound = false;
    let textBeforeDate = '';

    for (const node of childNodes) {
      if (dateLineFound) break;

      if (node.nodeType === Node.TEXT_NODE) {
        const nodeText = node.textContent || '';
        const dateIndex = this.deps.findFirstKeywordIndex(nodeText);

        if (dateIndex >= 0) {
          textBeforeDate += nodeText.substring(0, dateIndex);
          dateLineFound = true;
        } else {
          textBeforeDate += nodeText;
        }
      } else if (node.nodeName === 'BR') {
        if (this.deps.containsTaskKeyword(textBeforeDate.trim())) {
          return true;
        }
        textBeforeDate = '';
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as HTMLElement;
        const elementText = element.textContent || '';
        const dateIndex = this.deps.findFirstKeywordIndex(elementText);

        if (dateIndex >= 0) {
          textBeforeDate += elementText.substring(0, dateIndex);
          dateLineFound = true;
        } else {
          textBeforeDate += elementText;
        }
      }
    }

    // Check any remaining text before the date line
    if (this.deps.containsTaskKeyword(textBeforeDate.trim())) {
      return true;
    }

    // If the paragraph only contains a date line (no task text before it),
    // check if the previous sibling is a task
    if (dateLineFound && textBeforeDate.trim() === '') {
      const prevSibling = paragraph.previousElementSibling;
      if (prevSibling) {
        const prevText = prevSibling.textContent || '';
        return this.deps.containsTaskKeyword(prevText);
      }
    }

    return false;
  }

  processDateKeywordsInParagraph(paragraph: HTMLParagraphElement): void {
    const dateKeywords = [
      { keyword: 'SCHEDULED:', type: 'scheduled' as const },
      { keyword: 'DEADLINE:', type: 'deadline' as const },
      { keyword: 'CLOSED:', type: 'closed' as const },
      { keyword: 'STARTED:', type: 'started' as const },
    ];

    const text = paragraph.textContent || '';

    for (const { keyword, type } of dateKeywords) {
      if (!text.includes(keyword)) continue;

      // Find the text node containing this keyword
      const result = this.deps.findDateKeywordNode(paragraph, keyword);
      if (!result) continue;

      const { node, index } = result;
      this.deps.wrapDateKeyword(node, index, keyword, type);
    }
  }
}
