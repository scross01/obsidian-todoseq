/**
 * @jest-environment jsdom
 */

import {
  KEYBOARD_INSET_PROPERTY,
  TaskListKeyboardInset,
  keyboardOverlap,
  readKeyboardHeight,
} from '../src/view/task-list/task-list-keyboard-inset';

jest.mock('obsidian', () => ({
  Platform: { isMobile: true },
}));

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 50));

describe('keyboardOverlap', () => {
  it('reserves nothing while the keyboard is closed', () => {
    expect(keyboardOverlap(780, 800, 0)).toBe(0);
  });

  it('ignores insets too small to be a keyboard', () => {
    expect(keyboardOverlap(780, 800, 60)).toBe(0);
  });

  it('reserves the covered part of the panel', () => {
    // Visible bottom is 500; the panel ends at 780.
    expect(keyboardOverlap(780, 800, 300)).toBe(280);
  });

  it('reserves nothing when the panel already ends above the keyboard', () => {
    expect(keyboardOverlap(400, 800, 300)).toBe(0);
  });

  it('never reserves more than the keyboard itself', () => {
    expect(keyboardOverlap(900, 800, 300)).toBe(300);
  });

  it('does not subtract the keyboard twice when the window already shrank', () => {
    // The window is already 500 tall, i.e. it already ends above the keys.
    expect(keyboardOverlap(500, 500, 300, 800)).toBe(0);
  });

  it('reserves only the part a partial window resize left covered', () => {
    // Baseline 800, keyboard 300 -> visible bottom 500; window is at 700.
    expect(keyboardOverlap(650, 700, 300, 800)).toBe(150);
  });
});

describe('readKeyboardHeight', () => {
  let sidebar: HTMLIFrameElement;
  let sidebarDoc: Document;
  let sidebarWin: Window;

  beforeEach(() => {
    document.documentElement.style.removeProperty('--keyboard-height');
    document.body.style.removeProperty('--keyboard-height');
    sidebar = document.createElement('iframe');
    document.body.appendChild(sidebar);
    sidebarDoc = sidebar.contentDocument!;
    sidebarWin = sidebar.contentWindow!;
  });

  afterEach(() => {
    sidebar.remove();
    document.documentElement.style.removeProperty('--keyboard-height');
    document.body.style.removeProperty('--keyboard-height');
  });

  it('reads the inline variable from the hosting document root', () => {
    sidebarDoc.documentElement.style.setProperty('--keyboard-height', '320px');
    expect(readKeyboardHeight(sidebarDoc, sidebarWin)).toBe(320);
  });

  it('reads the inline variable from the body as well', () => {
    sidebarDoc.body.style.setProperty('--keyboard-height', '280px');
    expect(readKeyboardHeight(sidebarDoc, sidebarWin)).toBe(280);
  });

  it('finds the variable in the main document when the sidebar document has none', () => {
    // Obsidian 1.16 hosts the phone sidebar in its own document, while the
    // keyboard height can be published by the main app document.
    document.documentElement.style.setProperty('--keyboard-height', '300px');
    expect(readKeyboardHeight(sidebarDoc, sidebarWin)).toBe(300);
  });

  it('falls back to the visual viewport when no variable is published', () => {
    Object.defineProperty(sidebarWin, 'innerHeight', {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(sidebarWin, 'visualViewport', {
      value: { height: 500, offsetTop: 0 },
      configurable: true,
    });

    expect(readKeyboardHeight(sidebarDoc, sidebarWin)).toBe(300);
  });

  it('reports zero when nothing signals a keyboard', () => {
    expect(readKeyboardHeight(sidebarDoc, sidebarWin)).toBe(0);
  });
});

describe('TaskListKeyboardInset', () => {
  let sidebar: HTMLIFrameElement;
  let sidebarDoc: Document;
  let sidebarWin: Window;
  let panel: HTMLElement;
  const originalInnerHeight = window.innerHeight;

  beforeEach(() => {
    document.documentElement.style.removeProperty('--keyboard-height');
    Object.defineProperty(window, 'innerHeight', {
      value: 800,
      configurable: true,
    });
    sidebar = document.createElement('iframe');
    document.body.appendChild(sidebar);
    sidebarDoc = sidebar.contentDocument!;
    sidebarWin = sidebar.contentWindow!;
    Object.defineProperty(sidebarWin, 'innerHeight', {
      value: 800,
      configurable: true,
    });
    panel = sidebarDoc.createElement('div');
    sidebarDoc.body.appendChild(panel);
    panel.getBoundingClientRect = () =>
      ({ bottom: 780, top: 0, height: 780 }) as DOMRect;
  });

  afterEach(() => {
    sidebar.remove();
    document.documentElement.style.removeProperty('--keyboard-height');
    Object.defineProperty(window, 'innerHeight', {
      value: originalInnerHeight,
      configurable: true,
    });
  });

  it('reserves the measured overlap and clears it when the keyboard closes', async () => {
    document.documentElement.style.setProperty('--keyboard-height', '300px');

    const inset = new TaskListKeyboardInset(panel);
    inset.attach();
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('280px');

    document.documentElement.style.setProperty('--keyboard-height', '0px');
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('0px');
    inset.dispose();
  });

  it('reserves nothing when the panel already ends above the keyboard', async () => {
    panel.getBoundingClientRect = () =>
      ({ bottom: 400, top: 0, height: 400 }) as DOMRect;
    document.documentElement.style.setProperty('--keyboard-height', '300px');

    const inset = new TaskListKeyboardInset(panel);
    inset.attach();
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('0px');
    inset.dispose();
  });

  it('reserves nothing when the window itself already shrank for the keyboard', async () => {
    const inset = new TaskListKeyboardInset(panel);
    inset.attach();
    await flush();

    // The window shrinks for the keyboard after the view is open: the panel
    // now ends where the window does, so the keyboard must not be reserved
    // a second time.
    Object.defineProperty(sidebarWin, 'innerHeight', {
      value: 500,
      configurable: true,
    });
    panel.getBoundingClientRect = () =>
      ({ bottom: 500, top: 0, height: 500 }) as DOMRect;
    document.documentElement.style.setProperty('--keyboard-height', '300px');
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('0px');
    inset.dispose();
  });

  it('reserves the overlap in the top window when the sidebar is offset', async () => {
    // The sidebar iframe spans y=400..800 and the keyboard starts at 500, so
    // the panel's bottom (400 inside the frame) is 800 on screen: 300 covered.
    Object.defineProperty(sidebarWin, 'innerHeight', {
      value: 400,
      configurable: true,
    });
    sidebar.getBoundingClientRect = () =>
      ({ top: 400, bottom: 800, height: 400 }) as DOMRect;
    panel.getBoundingClientRect = () =>
      ({ bottom: 400, top: 0, height: 400 }) as DOMRect;
    document.documentElement.style.setProperty('--keyboard-height', '300px');

    const inset = new TaskListKeyboardInset(panel);
    inset.attach();
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('300px');
    inset.dispose();
  });

  it('removes the property and stops observing on dispose', async () => {
    document.documentElement.style.setProperty('--keyboard-height', '300px');

    const inset = new TaskListKeyboardInset(panel);
    inset.attach();
    await flush();
    inset.dispose();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('');

    document.documentElement.style.setProperty('--keyboard-height', '200px');
    await flush();

    expect(panel.style.getPropertyValue(KEYBOARD_INSET_PROPERTY)).toBe('');
  });
});
