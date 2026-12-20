import { setTooltip } from 'obsidian';
import type { TaskParser } from '../../parser/task-parser';
import { PRIORITY_TOKEN_REGEX } from '../../utils/patterns';
import { getPriorityLevelName } from '../../utils/task-format';
import type { TodoTrackerSettings } from '../../settings/settings-types';

/** Cached regex for priority tokens with global flag. */
const PRIORITY_TOKEN_REGEX_GLOBAL = new RegExp(
  PRIORITY_TOKEN_REGEX.source,
  'g',
);

/**
 * Formatter-owned capabilities the priority-pill pass still needs from the
 * reader pipeline: current settings, quote/callout context, the task parser
 * and the text-node walker.
 */
export interface ReaderPriorityPillsDeps {
  getSettings: () => TodoTrackerSettings;
  isInQuoteOrCalloutBlock: (element: HTMLElement) => boolean;
  getTaskParser: () => TaskParser | null;
  getTextNodes: (element: HTMLElement) => Node[];
}

/**
 * Renders [#A]/[#B]/[#C] priority tokens as styled pills in reading view.
 * Owned by ReaderViewFormatter, which delegates its pipeline entry point.
 */
export class ReaderPriorityPills {
  constructor(private deps: ReaderPriorityPillsDeps) {}

  processPriorityPills(element: HTMLElement): void {
    // Skip if formatting is disabled
    if (!this.deps.getSettings().formatTaskKeywords) {
      return;
    }

    // Check if we should skip quote/callout blocks
    const includeCalloutBlocks =
      this.deps.getSettings()?.includeCalloutBlocks ?? true;

    // Find all task list items
    const taskItems = element.querySelectorAll('.task-list-item');

    taskItems.forEach((taskItem) => {
      // Skip if element is inside an embedded task list container
      if (taskItem.closest('.todoseq-embedded-task-list-container')) {
        return;
      }

      // Skip if quote/callout blocks are disabled and this element is inside one
      if (
        !includeCalloutBlocks &&
        taskItem instanceof HTMLElement &&
        this.deps.isInQuoteOrCalloutBlock(taskItem)
      ) {
        return;
      }

      if (!(taskItem instanceof HTMLElement)) {
        return;
      }

      // Process priority tokens in this task item
      this.processPriorityPillsInElement(taskItem);
    });

    // Also process regular list items that might have tasks
    const listItems = element.querySelectorAll('li:not(.task-list-item)');

    listItems.forEach((listItem) => {
      // Skip if element is inside an embedded task list container
      if (listItem.closest('.todoseq-embedded-task-list-container')) {
        return;
      }

      // Skip if quote/callout blocks are disabled and this element is inside one
      if (
        !includeCalloutBlocks &&
        listItem instanceof HTMLElement &&
        this.deps.isInQuoteOrCalloutBlock(listItem)
      ) {
        return;
      }

      if (!(listItem instanceof HTMLElement)) {
        return;
      }

      // Process priority tokens in this list item
      this.processPriorityPillsInElement(listItem);
    });

    // Process paragraphs that might contain tasks
    const paragraphs = element.querySelectorAll('p');

    paragraphs.forEach((paragraph) => {
      // Skip if element is inside an embedded task list container
      if (paragraph.closest('.todoseq-embedded-task-list-container')) {
        return;
      }

      // Skip if quote/callout blocks are disabled and this paragraph is inside one
      if (
        !includeCalloutBlocks &&
        paragraph instanceof HTMLElement &&
        this.deps.isInQuoteOrCalloutBlock(paragraph)
      ) {
        return;
      }

      if (!(paragraph instanceof HTMLElement)) {
        return;
      }

      // Only process priority pills in lines that contain task keywords
      // This matches the editor behavior which checks isTaskLine() before processing
      const taskParser = this.deps.getTaskParser();
      if (
        taskParser &&
        !taskParser.testRegex.test(paragraph.textContent || '') &&
        !(
          taskParser.isHeadingTaskLine &&
          taskParser.isHeadingTaskLine(paragraph.textContent || '')
        )
      ) {
        return;
      }

      // Process priority tokens in this paragraph
      this.processPriorityPillsInElement(paragraph);
    });

    // Process heading elements that might contain tasks
    const headings = element.querySelectorAll('h1, h2, h3, h4, h5, h6');

    headings.forEach((heading) => {
      // Skip if element is inside an embedded task list container
      if (heading.closest('.todoseq-embedded-task-list-container')) {
        return;
      }

      // Skip if quote/callout blocks are disabled and this heading is inside one
      if (
        !includeCalloutBlocks &&
        heading instanceof HTMLElement &&
        this.deps.isInQuoteOrCalloutBlock(heading)
      ) {
        return;
      }

      if (!(heading instanceof HTMLElement)) {
        return;
      }

      // Only process priority pills in lines that contain task keywords
      const taskParser = this.deps.getTaskParser();
      if (
        taskParser &&
        !taskParser.testRegex.test(heading.textContent || '') &&
        !(
          taskParser.isHeadingTaskLine &&
          taskParser.isHeadingTaskLine(heading.textContent || '')
        )
      ) {
        return;
      }

      // Process priority tokens in this heading
      this.processPriorityPillsInElement(heading);
    });

    // Process table cells with task keywords
    const tableCells = element.querySelectorAll('td');
    tableCells.forEach((cell) => {
      if (!(cell instanceof HTMLElement)) return;
      this.processPriorityPillsInElement(cell);
    });
  }

  processPriorityPillsInElement(element: HTMLElement): void {
    // First, handle tag links that Obsidian has already rendered (e.g., [<a class="tag">#A</a>])
    this.processPriorityTagLinks(element);

    // Get all text nodes in the element
    const textNodes = this.deps.getTextNodes(element);

    // Process each text node for priority tokens
    // We need to process in reverse order to avoid offset issues when replacing
    for (let i = textNodes.length - 1; i >= 0; i--) {
      const textNode = textNodes[i];
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE) {
        continue;
      }

      this.processPriorityPillsInTextNode(textNode);
    }
  }

  processPriorityTagLinks(element: HTMLElement): void {
    // Find all anchor tags with class "tag" that might be priority tokens
    const tagLinks = element.querySelectorAll('a.tag');

    tagLinks.forEach((tagLink) => {
      if (!(tagLink instanceof HTMLElement)) {
        return;
      }

      // Get the href and text content
      const href = tagLink.getAttribute('href') || '';
      const text = tagLink.textContent || '';

      // Check if this is a priority tag (#A, #B, or #C)
      const priorityMatch = href.match(/^#([ABC])$/);
      if (!priorityMatch) {
        return;
      }

      const letter = priorityMatch[1];

      // Verify the text content matches
      if (text !== `#${letter}`) {
        return;
      }

      // Check if this tag link is wrapped in brackets [ ]
      const parentNode = tagLink.parentNode;
      if (!parentNode) {
        return;
      }

      // Get the previous and next siblings
      const prevSibling = tagLink.previousSibling;
      const nextSibling = tagLink.nextSibling;

      // Check if previous sibling is a text node ending with '['
      let hasOpeningBracket = false;
      let bracketTextNode: Text | null = null;

      if (prevSibling && prevSibling.nodeType === Node.TEXT_NODE) {
        const prevText = prevSibling.textContent || '';
        if (prevText.endsWith('[')) {
          hasOpeningBracket = true;
          bracketTextNode = prevSibling as Text;
        }
      }

      // Check if next sibling is a text node starting with ']'
      let hasClosingBracket = false;
      let closingBracketTextNode: Text | null = null;

      if (nextSibling && nextSibling.nodeType === Node.TEXT_NODE) {
        const nextText = nextSibling.textContent || '';
        if (nextText.startsWith(']')) {
          hasClosingBracket = true;
          closingBracketTextNode = nextSibling as Text;
        }
      }

      // Only process if both brackets are present
      if (!hasOpeningBracket || !hasClosingBracket) {
        return;
      }

      // Create the priority pill
      const pill = this.createPriorityPill(letter);

      // Handle the opening bracket text node - remove the '['
      if (bracketTextNode) {
        const prevText = bracketTextNode.textContent || '';
        const newText = prevText.slice(0, -1);
        if (newText.length === 0) {
          // Remove the entire text node if it only contained '['
          parentNode.removeChild(bracketTextNode);
        } else {
          bracketTextNode.textContent = newText;
        }
      }

      // Handle the closing bracket text node - remove the ']'
      if (closingBracketTextNode) {
        const nextText = closingBracketTextNode.textContent || '';
        const newText = nextText.slice(1);
        if (newText.length === 0) {
          // Remove the entire text node if it only contained ']'
          parentNode.removeChild(closingBracketTextNode);
        } else {
          closingBracketTextNode.textContent = newText;
        }
      }

      // Replace the tag link with the priority pill
      parentNode.replaceChild(pill, tagLink);
    });
  }

  processPriorityPillsInTextNode(textNode: Node): void {
    const text = textNode.textContent || '';

    // Use cached regex with global flag to find all matches
    const regex = PRIORITY_TOKEN_REGEX_GLOBAL;
    let match: RegExpExecArray | null;

    // Collect all matches first (since we'll be modifying the DOM)
    const matches: Array<{
      index: number;
      leadingSpace: string;
      letter: string;
      trailingSpace: string;
      fullMatch: string;
    }> = [];

    while ((match = regex.exec(text)) !== null) {
      matches.push({
        index: match.index,
        leadingSpace: match[1] || '',
        letter: match[2],
        trailingSpace: match[3] || '',
        fullMatch: match[0],
      });
    }

    // If no matches, nothing to do
    if (matches.length === 0) {
      return;
    }

    // Process matches in reverse order to maintain correct offsets
    let currentNode = textNode;

    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      const tokenStart = m.index;
      const tokenEnd = tokenStart + m.fullMatch.length;

      // The actual [#A] part (without surrounding whitespace)
      const pillStart = tokenStart + m.leadingSpace.length;
      const pillEnd = tokenEnd - m.trailingSpace.length;

      // Create the priority pill
      const pill = this.createPriorityPill(m.letter);

      // Get the current text content
      const currentText = currentNode.textContent || '';

      // Split the text node
      const beforeText = currentText.substring(0, pillStart);
      const afterText = currentText.substring(pillEnd);

      // Create new text nodes
      const beforeNode = window.activeDocument.createTextNode(beforeText);
      const afterNode = window.activeDocument.createTextNode(afterText);

      // Replace the current node with before + pill + after
      const parentNode = currentNode.parentNode;
      if (parentNode) {
        parentNode.insertBefore(afterNode, currentNode);
        parentNode.insertBefore(pill, afterNode);
        parentNode.insertBefore(beforeNode, pill);
        parentNode.removeChild(currentNode);

        // Update current node reference for next iteration
        currentNode = afterNode;
      }
    }
  }

  createPriorityPill(letter: string): HTMLSpanElement {
    // Map priority letter to CSS class
    const priorityClass =
      letter === 'A'
        ? 'priority-high'
        : letter === 'B'
          ? 'priority-med'
          : 'priority-low';
    const priorityName = getPriorityLevelName(letter);

    const span = createSpan({
      cls: `todoseq-priority-badge ${priorityClass}`,
      attr: {
        'data-priority': letter,
        'aria-label': `Priority ${letter}`,
        role: 'badge',
      },
    });
    setTooltip(span, `Priority ${priorityName}`);

    span.textContent = letter;

    return span;
  }
}
