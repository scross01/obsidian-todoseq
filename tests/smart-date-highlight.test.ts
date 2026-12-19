/**
 * @jest-environment jsdom
 */

import {
  buildSmartDateDecorations,
  SmartDateHighlightPluginView,
  SmartDatePluginView,
} from '../src/view/editor-extensions/smart-date-extension';
import type { SmartDateProcessor } from '../src/services/smart-date-processor';
import type { ViewUpdate } from '@codemirror/view';
import { createBaseSettings } from './helpers/test-helper';

function buildMockView(opts: {
  lines: string[];
  cursorLine: number;
  cursorCol?: number;
}): any {
  const { lines, cursorLine, cursorCol = 0 } = opts;
  let offset = 0;
  const lineObjs = lines.map((text, i) => {
    const from = offset;
    const to = offset + text.length;
    offset = to + 1; // +1 for newline
    return { text, number: i + 1, from, to };
  });

  const totalLen = offset === 0 ? 0 : offset - 1;
  const cursorPos =
    cursorLine > 0 && cursorLine <= lineObjs.length
      ? lineObjs[cursorLine - 1].from + cursorCol
      : totalLen;

  return {
    state: {
      selection: {
        main: { head: cursorPos, from: cursorPos, to: cursorPos },
      },
      doc: {
        lineAt: jest.fn((pos: number) => {
          for (let i = lineObjs.length - 1; i >= 0; i--) {
            if (lineObjs[i].from <= pos) return lineObjs[i];
          }
          return lineObjs[0];
        }),
      },
    },
  };
}

function collectDecorations(
  decorations: any,
): Array<{ from: number; to: number; class?: string }> {
  const ranges: Array<{ from: number; to: number; class?: string }> = [];
  decorations.between(0, 10000, (from: number, to: number, value: any) => {
    ranges.push({
      from,
      to,
      class: value?.spec?.class ?? value?.value?.spec?.class,
    });
  });
  return ranges;
}

describe('buildSmartDateDecorations', () => {
  const referenceDate = new Date(2026, 4, 18, 12, 0, 0);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(referenceDate);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns no decorations when smart date recognition is disabled', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const settings = createBaseSettings({ enableSmartDateRecognition: false });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('returns no decorations when parser is null', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(view, settings, () => null);
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('returns no decorations on a non-task line', () => {
    const view = buildMockView({
      lines: ['Regular text today'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => false }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('returns no decoration when inline structured dates are already present', () => {
    const view = buildMockView({
      lines: ['TODO task today SCHEDULED: <2026-05-25>'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('creates a decoration for "today" on a task line', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(10); // "today" starts at index 10 in "TODO task today"
    expect(ranges[0].to).toBe(15);
    expect(ranges[0].class).toContain('todoseq-smart-date-highlight');
  });

  it('creates a decoration for "tomorrow" on a task line', () => {
    const view = buildMockView({
      lines: ['TODO Call John tomorrow'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(15); // "tomorrow" starts at index 15
    expect(ranges[0].to).toBe(23);
  });

  it('creates a decoration for "every Friday" on a task line', () => {
    const view = buildMockView({
      lines: ['TODO review every Friday'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(12); // "every Friday" starts at index 12
    expect(ranges[0].to).toBe(24);
  });

  it('highlights the full date expression including time ("at 4:00pm")', () => {
    const view = buildMockView({
      lines: ['TODO test 3 on Wednesday at 4:00pm'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    // "on Wednesday at 4:00pm" starts at index 12, length 22
    expect(ranges[0].from).toBe(12);
    expect(ranges[0].to).toBe(34);
    expect(ranges[0].class).toContain('todoseq-smart-date-highlight');
  });

  it('returns no decoration when no date is present', () => {
    const view = buildMockView({
      lines: ['TODO task without dates'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('returns no decoration when typing breaks the match', () => {
    const view = buildMockView({
      lines: ['TODO task todayXXX'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(0);
  });

  it('highlights only on the cursor line, not other task lines', () => {
    const view = buildMockView({
      lines: ['TODO first task tomorrow', 'TODO second task today'],
      cursorLine: 1, // cursor on first line
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(16); // "tomorrow" on line 1
  });

  it('switches highlight when cursor moves to another line with a date', () => {
    const view = buildMockView({
      lines: ['TODO first task tomorrow', 'TODO second task today'],
      cursorLine: 2,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    // line 1 length = 24, +1 newline = 25 offset; "today" starts at index 17 on line 2
    expect(ranges[0].from).toBe(25 + 17); // 42
    expect(ranges[0].to).toBe(42 + 5); // 47
  });

  it('highlights the last date when multiple date-like words exist in the line', () => {
    // Chrono correctly isolates "today" (the last date word) as the
    // matchedText, so highlighting is produced.
    const view = buildMockView({
      lines: ['TODO today task about today'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].from).toBe(22); // last "today" on the line
  });

  it('includes correct aria-label and data attribute', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges: Array<{ from: number; to: number; value: any }> = [];
    decorations.between(0, 10000, (from: number, to: number, value: any) => {
      ranges.push({ from, to, value });
    });
    expect(ranges[0].value.spec.attributes['data-smart-date-match']).toBe(
      'true',
    );
    expect(ranges[0].value.spec.attributes['aria-label']).toBe(
      'Natural date: today',
    );
  });

  it('highlights "scheduled Friday" including the connector word', () => {
    // "scheduled Friday" should be highlighted as a unit — the NLP parser
    // detects "Friday" as the date, but the connector "scheduled" immediately
    // precedes it in the original line, so rawExpression includes it.
    const view = buildMockView({
      lines: ['TODO test scheduled Friday'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    // "scheduled Friday" starts at index 10, length 16 (ends at index 25)
    expect(ranges[0].from).toBe(10);
    expect(ranges[0].to).toBe(26);
    expect(ranges[0].class).toContain('todoseq-smart-date-highlight');
  });

  it('highlights "due tomorrow" including the connector word', () => {
    const view = buildMockView({
      lines: ['TODO project due tomorrow'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    // "due tomorrow" starts at index 13 ("TODO project " = 13 chars), length 12
    expect(ranges[0].from).toBe(13);
    expect(ranges[0].to).toBe(25);
    expect(ranges[0].class).toContain('todoseq-smart-date-highlight');
  });

  it('highlights "deadline Friday" including the connector word', () => {
    const view = buildMockView({
      lines: ['TODO project deadline Friday'],
      cursorLine: 1,
    });
    const settings = createBaseSettings({ enableSmartDateRecognition: true });
    const decorations = buildSmartDateDecorations(
      view,
      settings,
      () => ({ isTaskLine: () => true }) as any,
    );
    const ranges = collectDecorations(decorations);
    expect(ranges).toHaveLength(1);
    // "deadline Friday" starts at index 13, length 15
    expect(ranges[0].from).toBe(13);
    expect(ranges[0].to).toBe(28);
    expect(ranges[0].class).toContain('todoseq-smart-date-highlight');
  });
});

describe('SmartDateHighlightPluginView', () => {
  const settings = createBaseSettings({ enableSmartDateRecognition: true });
  const getParser = () => ({ isTaskLine: () => true }) as any;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 4, 18, 12, 0, 0));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds decorations for the cursor line on construction', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const plugin = new SmartDateHighlightPluginView(view, settings, getParser);

    expect(collectDecorations(plugin.decorations)).toHaveLength(1);
  });

  it('rebuilds when selection moves to a line with a date', () => {
    const initialView = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const plugin = new SmartDateHighlightPluginView(
      initialView,
      settings,
      getParser,
    );
    expect(collectDecorations(plugin.decorations)).toHaveLength(0);

    const dateView = buildMockView({
      lines: ['TODO task today'],
      cursorLine: 1,
    });
    plugin.update({
      selectionSet: true,
      docChanged: false,
      view: dateView,
    } as unknown as ViewUpdate);

    expect(collectDecorations(plugin.decorations)).toHaveLength(1);
  });

  it('does not rebuild a doc change when cursor line number and text are unchanged', () => {
    const view = buildMockView({ lines: ['TODO task today'], cursorLine: 1 });
    const plugin = new SmartDateHighlightPluginView(view, settings, getParser);
    const initialDecorations = plugin.decorations;

    plugin.update({
      selectionSet: false,
      docChanged: true,
      view,
      startState: view.state,
      state: view.state,
    } as unknown as ViewUpdate);

    expect(plugin.decorations).toBe(initialDecorations);
  });

  it('rebuilds when the cursor line text changes', () => {
    const oldView = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const newView = buildMockView({
      lines: ['TODO task today'],
      cursorLine: 1,
    });
    const plugin = new SmartDateHighlightPluginView(
      oldView,
      settings,
      getParser,
    );
    expect(collectDecorations(plugin.decorations)).toHaveLength(0);

    plugin.update({
      selectionSet: false,
      docChanged: true,
      view: newView,
      startState: oldView.state,
      state: newView.state,
    } as unknown as ViewUpdate);

    expect(collectDecorations(plugin.decorations)).toHaveLength(1);
  });
});

describe('SmartDatePluginView', () => {
  let handleCursorLeave: jest.Mock;
  let handleEditorUpdate: jest.Mock;
  let processor: SmartDateProcessor;
  const enabledSettings = createBaseSettings({
    enableSmartDateRecognition: true,
  });
  const disabledSettings = createBaseSettings({
    enableSmartDateRecognition: false,
  });

  beforeEach(() => {
    handleCursorLeave = jest.fn();
    handleEditorUpdate = jest.fn();
    processor = {
      handleCursorLeave,
      handleEditorUpdate,
    } as unknown as SmartDateProcessor;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('records the initial cursor line', () => {
    const view = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const plugin = new SmartDatePluginView(view, processor, enabledSettings);

    expect((plugin as any).lastCursorLine).toBe(1);
  });

  it('handles a same-line document change without cursor leave', () => {
    const view = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const plugin = new SmartDatePluginView(view, processor, enabledSettings);

    plugin.update({ docChanged: true, view } as unknown as ViewUpdate);

    expect(handleCursorLeave).not.toHaveBeenCalled();
    expect(handleEditorUpdate).toHaveBeenCalledWith(
      view,
      expect.objectContaining({ docChanged: true }),
    );
  });

  it('reports the previous line when Enter moves the cursor during a doc change', () => {
    const initialView = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const plugin = new SmartDatePluginView(
      initialView,
      processor,
      enabledSettings,
    );
    const enterView = buildMockView({
      lines: ['TODO task', ''],
      cursorLine: 2,
    });

    plugin.update({
      docChanged: true,
      view: enterView,
    } as unknown as ViewUpdate);

    expect(handleCursorLeave).toHaveBeenCalledWith(enterView, 1);
    expect(handleEditorUpdate).toHaveBeenCalledTimes(1);
  });

  it('reports cursor leave for selection-only movement', () => {
    const initialView = buildMockView({
      lines: ['TODO task', 'TODO next'],
      cursorLine: 1,
    });
    const plugin = new SmartDatePluginView(
      initialView,
      processor,
      enabledSettings,
    );
    const nextLineView = buildMockView({
      lines: ['TODO task', 'TODO next'],
      cursorLine: 2,
    });

    plugin.update({
      docChanged: false,
      view: nextLineView,
    } as unknown as ViewUpdate);

    expect(handleCursorLeave).toHaveBeenCalledWith(nextLineView, 1);
    expect(handleEditorUpdate).not.toHaveBeenCalled();
  });

  it('does nothing when smart date recognition is disabled', () => {
    const view = buildMockView({ lines: ['TODO task'], cursorLine: 1 });
    const plugin = new SmartDatePluginView(view, processor, disabledSettings);

    plugin.update({ docChanged: true, view } as unknown as ViewUpdate);

    expect(handleCursorLeave).not.toHaveBeenCalled();
    expect(handleEditorUpdate).not.toHaveBeenCalled();
  });
});
