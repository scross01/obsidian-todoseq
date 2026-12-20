import { setTooltip } from 'obsidian';
import {
  TAG_PATTERN,
  WIKI_LINK_REGEX,
  MD_LINK_REGEX,
  URL_REGEX,
} from '../../utils/patterns';

/** Surface-specific CSS classes for the two span kinds this renderer emits. */
export interface TaskTextLinkClasses {
  link: string;
  tag: string;
}

interface LinkPattern {
  type: 'wiki' | 'md' | 'url' | 'tag';
  regex: RegExp;
}

/**
 * Private copies compiled once: the scan advances `lastIndex`, and the
 * exported pattern objects are used by search filters, which must not depend
 * on what was rendered. Allocating a fresh RegExp per task row is the thing
 * this module exists to avoid.
 */
const LINK_PATTERNS: LinkPattern[] = [
  { type: 'wiki', regex: new RegExp(WIKI_LINK_REGEX) },
  { type: 'md', regex: new RegExp(MD_LINK_REGEX) },
  { type: 'url', regex: new RegExp(URL_REGEX) },
  { type: 'tag', regex: new RegExp(TAG_PATTERN) },
];

/**
 * Render task text, converting wiki links, markdown links, URLs and tags into
 * span elements. The caller owns the surface-specific class names; the scan
 * state lives here so an exported pattern is never mutated.
 */
export function renderTaskTextWithLinks(
  parent: HTMLElement,
  text: string,
  classes: TaskTextLinkClasses,
): void {
  let i = 0;
  while (i < text.length) {
    let nextMatch: {
      type: 'wiki' | 'md' | 'url' | 'tag';
      match: RegExpExecArray;
    } | null = null;

    for (const pattern of LINK_PATTERNS) {
      pattern.regex.lastIndex = i;
      const match = pattern.regex.exec(text);
      if (match) {
        if (!nextMatch || match.index < nextMatch.match.index) {
          nextMatch = { type: pattern.type, match };
        }
      }
    }

    if (!nextMatch) {
      parent.appendText(text.slice(i));
      break;
    }

    if (nextMatch.match.index > i) {
      parent.appendText(text.slice(i, nextMatch.match.index));
    }

    if (nextMatch.type === 'tag') {
      const span = parent.createSpan({ cls: classes.tag });
      const tagName = nextMatch.match[0];
      span.setText(tagName);
      setTooltip(span, tagName);
    } else {
      const span = parent.createSpan({ cls: classes.link });

      if (nextMatch.type === 'wiki') {
        const target = nextMatch.match[1];
        const alias = nextMatch.match[2];
        span.setText(alias ?? target);
        setTooltip(span, target);
      } else if (nextMatch.type === 'md') {
        const label = nextMatch.match[1];
        const url = nextMatch.match[2];
        span.setText(label);
        setTooltip(span, url);
      } else {
        const url = nextMatch.match[0];
        span.setText(url);
        setTooltip(span, url);
      }
    }

    i = nextMatch.match.index + nextMatch.match[0].length;
  }
}
