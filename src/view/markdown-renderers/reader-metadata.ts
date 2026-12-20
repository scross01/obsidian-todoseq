import { setIcon } from 'obsidian';

/** One text-node piece of a rendered source line inside a block. */
export interface RenderedPropertyLinePart {
  node: Text;
  /** Offset of this piece within the text node. */
  nodeStart: number;
  /** Offset of this piece within the rendered line. */
  offset: number;
  text: string;
}

export interface RenderedPropertyLine {
  text: string;
  parts: RenderedPropertyLinePart[];
  /** The <br> that introduced this line, or null for the first/newline split. */
  breakBefore: HTMLBRElement | null;
}

/**
 * Reader-mode metadata presentation: the properties-disclosure toggle, the
 * rendered-line splitter and text-range wrapper used by drawer styling, and
 * the DESCRIPTION line wrapper. Owned by ReaderViewFormatter, which delegates
 * the helpers its post-processor still calls.
 */
export class ReaderMetadataDisclosure {
  addPropertiesDisclosure(root: HTMLElement, drawerId: string): void {
    const header = root.querySelector<HTMLElement>(
      `[data-properties-drawer="${drawerId}"][data-properties-role="start"]`,
    );
    if (!header) return;

    const button = createEl('button', {
      cls: 'todoseq-properties-toggle collapse-icon',
      attr: {
        type: 'button',
        'aria-expanded': 'true',
        'aria-label': 'Collapse task properties',
        'data-properties-drawer': drawerId,
      },
    });
    setIcon(button, 'right-triangle');

    const body = Array.from(
      root.querySelectorAll<HTMLElement>(
        `[data-properties-body="${drawerId}"]`,
      ),
    );

    button.addEventListener('click', (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const expanded = button.getAttribute('aria-expanded') !== 'false';
      const next = !expanded;

      body.forEach((element) => {
        element.hidden = !next;
      });
      button.setAttribute('aria-expanded', String(next));
      button.setAttribute(
        'aria-label',
        next ? 'Collapse task properties' : 'Expand task properties',
      );
      button.toggleClass('is-collapsed', !next);
    });

    const host = header.parentElement;
    if (host?.matches('p, li, td')) {
      host.classList.add('todoseq-properties-host');
    }

    header.before(button);
  }
  collectRenderedLines(block: HTMLElement): RenderedPropertyLine[] {
    const lines: RenderedPropertyLine[] = [];
    let current: RenderedPropertyLine = {
      text: '',
      parts: [],
      breakBefore: null,
    };
    const flush = (breakBefore: HTMLBRElement | null = null): void => {
      lines.push(current);
      current = { text: '', parts: [], breakBefore };
    };

    const walk = (parent: Node): void => {
      parent.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const nodeText = child.textContent ?? '';
          const pieces = nodeText.split('\n');
          let nodeStart = 0;
          pieces.forEach((piece, index) => {
            if (index > 0) flush(null);
            if (piece) {
              current.parts.push({
                node: child as Text,
                nodeStart,
                offset: current.text.length,
                text: piece,
              });
              current.text += piece;
            }
            nodeStart += piece.length + (index < pieces.length - 1 ? 1 : 0);
          });
        } else if (child.nodeName === 'BR') {
          flush(child as HTMLBRElement);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          walk(child);
        }
      });
    };

    walk(block);
    flush();
    return lines;
  }
  wrapTextRange(
    node: Text,
    from: number,
    to: number,
    cls: string,
    attrs: Record<string, string>,
  ): void {
    const text = node.textContent ?? '';
    const parent = node.parentNode;
    if (!parent) return;

    if (from <= 0 && to >= text.length) {
      const span = createSpan({ cls, attr: attrs });
      span.textContent = text;
      parent.replaceChild(span, node);
      return;
    }

    const before = text.slice(0, from);
    const middle = text.slice(from, to);
    const after = text.slice(to);
    if (!middle) return;

    const span = createSpan({ cls, attr: attrs });
    span.textContent = middle;
    if (after) {
      parent.insertBefore(
        node.ownerDocument.createTextNode(after),
        node.nextSibling,
      );
    }
    parent.insertBefore(span, node.nextSibling);
    if (before) node.textContent = before;
    else parent.removeChild(node);
  }
  wrapDescriptionLine(
    paragraph: HTMLParagraphElement,
    keywordNode: Text,
    keywordIndex: number,
  ): void {
    const nodeText = keywordNode.textContent || '';
    const beforeText = nodeText.substring(0, keywordIndex);

    const descContainer = createSpan({
      cls: 'todoseq-task-description',
      attr: {
        'data-description-line': 'true',
        role: 'note',
      },
    });

    // Add text before DESCRIPTION:
    if (beforeText) {
      keywordNode.parentNode?.insertBefore(
        window.activeDocument.createTextNode(beforeText),
        keywordNode,
      );
    }

    // Add the keyword
    descContainer.createSpan({
      cls: 'todoseq-description-keyword',
      text: 'DESCRIPTION:',
    });

    // Add text after DESCRIPTION: on the same node
    const afterKeywordText = nodeText.substring(
      keywordIndex + 'DESCRIPTION:'.length,
    );
    if (afterKeywordText) {
      descContainer.appendChild(
        window.activeDocument.createTextNode(afterKeywordText),
      );
    }

    // Collect and move all subsequent sibling nodes into the container
    let nextSibling = keywordNode.nextSibling;
    while (nextSibling) {
      const sibling = nextSibling;
      nextSibling = sibling.nextSibling;
      descContainer.appendChild(sibling);
    }

    // Replace the original keyword node with our container
    keywordNode.parentNode?.replaceChild(descContainer, keywordNode);
  }
}
