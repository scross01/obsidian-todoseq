/**
 * @jest-environment jsdom
 */

import { BaseDialog } from '../src/view/components/base-dialog';
import { BaseDropdown } from '../src/view/components/base-dropdown';
import {
  TaskContextMenu,
  TaskContextMenuCallbacks,
  TaskContextMenuConfig,
} from '../src/view/components/task-context-menu';
import { SavedSearchDialog } from '../src/view/components/saved-search-dialog';
import { installObsidianDomMocks } from './helpers/obsidian-dom-mock';
import { createBaseTask } from './helpers/test-helper';
import { App, Vault } from 'obsidian';

jest.mock('obsidian', () => ({
  Platform: { isMobile: false },
  Vault: class {},
  Notice: jest.fn(),
  setIcon: jest.fn(),
  setTooltip: jest.fn((el: HTMLElement, tooltip: string) => {
    el.setAttribute('title', tooltip);
  }),
  App: class {},
}));

let mockIsPhoneDevice = true;
jest.mock('../src/utils/mobile-utils', () => ({
  isPhoneDevice: () => mockIsPhoneDevice,
}));

let mockDailyNotesEnabled = false;
jest.mock('../src/utils/daily-note-utils', () => ({
  isDailyNotesPluginEnabled: () => Promise.resolve(mockDailyNotesEnabled),
}));

beforeAll(() => {
  installObsidianDomMocks();
});

/**
 * Install the minimal Obsidian-style DOM extensions on a second document's
 * realm (an iframe). Elements created in that document get these methods.
 */
interface SidebarElementMethods {
  addClass: (cls: string) => void;
  removeClass: (cls: string) => void;
  toggleClass: (cls: string, force?: boolean) => boolean;
  hasClass: (cls: string) => boolean;
  setText: (text: string) => void;
  appendText: (text: string) => void;
  setAttr: (key: string, value: string) => void;
  empty: () => void;
  createEl: <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    options?: {
      cls?: string | string[];
      attr?: Record<string, string>;
      text?: string;
      type?: string;
      value?: string;
      placeholder?: string;
      href?: string;
      [key: string]: unknown;
    },
  ) => HTMLElementTagNameMap[K];
  createDiv: (options?: {
    cls?: string | string[];
    attr?: Record<string, string>;
    text?: string;
  }) => HTMLDivElement;
  createSpan: (options?: {
    cls?: string | string[];
    attr?: Record<string, string>;
    text?: string;
  }) => HTMLSpanElement;
}

function installShimsInDoc(doc: Document): void {
  const w = doc.defaultView;
  if (!w) return;
  // Cross-realm prototype extension; the main realm's types do not cover it.
  const proto = w.HTMLElement
    .prototype as unknown as Partial<SidebarElementMethods>;

  proto.addClass = function (this: HTMLElement, cls: string): void {
    this.classList.add(cls);
  };
  proto.removeClass = function (this: HTMLElement, cls: string): void {
    this.classList.remove(cls);
  };
  proto.toggleClass = function (
    this: HTMLElement,
    cls: string,
    force?: boolean,
  ): boolean {
    if (force === undefined) {
      this.classList.toggle(cls);
      return this.classList.contains(cls);
    }
    this.classList.toggle(cls, force);
    return force;
  };
  proto.hasClass = function (this: HTMLElement, cls: string): boolean {
    return this.classList.contains(cls);
  };
  proto.setText = function (this: HTMLElement, text: string): void {
    this.textContent = text;
  };
  proto.appendText = function (this: HTMLElement, text: string): void {
    this.appendChild(this.ownerDocument.createTextNode(text));
  };
  proto.setAttr = function (
    this: HTMLElement,
    key: string,
    value: string,
  ): void {
    this.setAttribute(key, value);
  };
  proto.empty = function (this: HTMLElement): void {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
  };
  proto.createEl = function <K extends keyof HTMLElementTagNameMap>(
    this: HTMLElement,
    tag: K,
    options?: {
      cls?: string | string[];
      attr?: Record<string, string>;
      text?: string;
      type?: string;
      value?: string;
      placeholder?: string;
      href?: string;
      [key: string]: unknown;
    },
  ): HTMLElementTagNameMap[K] {
    const el = this.ownerDocument.createElement(tag);
    if (options?.cls) {
      if (Array.isArray(options.cls)) {
        for (const c of options.cls) {
          if (c) el.classList.add(c);
        }
      } else {
        el.className = options.cls;
      }
    }
    if (options?.attr) {
      for (const [key, value] of Object.entries(options.attr)) {
        el.setAttribute(key, value);
      }
    }
    if (options?.type && 'type' in el) {
      (el as HTMLInputElement).type = options.type;
    }
    if (options?.value && 'value' in el) {
      (el as HTMLInputElement).value = options.value;
    }
    if (options?.placeholder && 'placeholder' in el) {
      (el as HTMLInputElement).placeholder = options.placeholder;
    }
    if (options?.href && 'href' in el) {
      (el as HTMLAnchorElement).href = options.href;
    }
    if (options?.text) el.textContent = options.text;
    this.appendChild(el);
    return el;
  };
  proto.createDiv = function (options?: {
    cls?: string | string[];
    attr?: Record<string, string>;
    text?: string;
  }): HTMLDivElement {
    return this.createEl('div', options);
  };
  proto.createSpan = function (options?: {
    cls?: string | string[];
    attr?: Record<string, string>;
    text?: string;
  }): HTMLSpanElement {
    return this.createEl('span', options);
  };
}

class TestDialog extends BaseDialog {
  showIn(doc: Document): void {
    this.containerEl = doc.createElement('div');
    this.containerEl.className = 'test-dialog';
    doc.body.appendChild(this.containerEl);
    this.isShowing = true;
    this.positionDialog(10, 10, 200, 150);
    this.attachGlobalListeners();
  }

  hide(): void {
    this.isShowing = false;
    this.detachGlobalListeners();
    this.containerEl?.remove();
    this.containerEl = null;
  }

  isVisible(): boolean {
    return this.isShowing;
  }

  cleanup(): void {
    this.hide();
  }

  get el(): HTMLElement | null {
    return this.containerEl;
  }
}

class TestDropdown extends BaseDropdown {
  get container(): HTMLElement {
    return this.containerEl;
  }

  async renderDropdown(): Promise<void> {
    const item = this.containerEl.createDiv({ cls: 'search-suggest-item' });
    item.setText('suggestion');
  }

  handleSelection(value: string): void {
    void value;
  }
}

describe('cross-document dialogs (phone sidebar)', () => {
  let sidebar: HTMLIFrameElement;
  let sidebarDoc: Document;
  let sidebarWin: Window;

  beforeEach(() => {
    sidebar = document.createElement('iframe');
    document.body.appendChild(sidebar);
    sidebarDoc = sidebar.contentDocument!;
    sidebarWin = sidebar.contentWindow!;
    installShimsInDoc(sidebarDoc);
    // The note document stays active; the plugin chrome lives in the sidebar.
    window.activeDocument = document;
    globalThis.activeDocument = document;
    mockIsPhoneDevice = true;
    mockDailyNotesEnabled = false;
  });

  afterEach(() => {
    window.activeDocument = document;
    globalThis.activeDocument = document;
    sidebar.remove();
  });

  it('centres a dialog against its own window, not the main one', () => {
    Object.defineProperty(sidebarWin, 'innerWidth', {
      value: 390,
      configurable: true,
    });
    Object.defineProperty(sidebarWin, 'innerHeight', {
      value: 844,
      configurable: true,
    });

    const dialog = new TestDialog();
    dialog.showIn(sidebarDoc);

    expect(dialog.el!.style.left).toBe('95px'); // (390 - 200) / 2
    expect(dialog.el!.style.top).toBe('347px'); // (844 - 150) / 2
  });

  it('a scroll in the hosting window dismisses the dialog', () => {
    const dialog = new TestDialog();
    dialog.showIn(sidebarDoc);
    expect(dialog.isVisible()).toBe(true);

    sidebarWin.dispatchEvent(new sidebarWin.Event('scroll'));
    expect(dialog.isVisible()).toBe(false);
  });

  it('keys arrive through the hosting document, not the active one', () => {
    const dialog = new TestDialog();
    dialog.showIn(sidebarDoc);

    sidebarDoc.dispatchEvent(
      new sidebarWin.KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(dialog.isVisible()).toBe(false);

    dialog.showIn(sidebarDoc);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dialog.isVisible()).toBe(true);
  });

  it("BaseDropdown positions in its input's window", () => {
    const input = sidebarDoc.createElement('input');
    sidebarDoc.body.appendChild(input);
    Object.defineProperty(sidebarWin, 'scrollX', {
      value: 0,
      configurable: true,
    });
    Object.defineProperty(sidebarWin, 'scrollY', {
      value: 40,
      configurable: true,
    });

    const dd = new TestDropdown(input, new Vault());
    expect(dd.container.ownerDocument).toBe(sidebarDoc);

    dd.show();
    expect(dd.container.style.top).toBe('40px');

    Object.defineProperty(sidebarWin, 'scrollY', {
      value: 80,
      configurable: true,
    });
    sidebarWin.dispatchEvent(new sidebarWin.Event('scroll'));
    expect(dd.container.style.top).toBe('80px');
  });

  it('closing before deferred registration leaves no listeners', () => {
    jest.useFakeTimers();
    const dialog = new TestDialog();
    const clickSpy = jest.spyOn(document, 'addEventListener');

    dialog.showIn(document);
    dialog.hide();
    jest.runAllTimers();

    const clickAdds = clickSpy.mock.calls.filter((call) => call[0] === 'click');
    expect(clickAdds.length).toBe(0);

    clickSpy.mockRestore();
    jest.useRealTimers();
  });

  it('the context menu mounts and hands off within the originating document', async () => {
    const callbacks: TaskContextMenuCallbacks = {
      onGoToTask: jest.fn(),
      onCopyTask: jest.fn(),
      onCopyTaskToToday: jest.fn(),
      onMoveTaskToToday: jest.fn(),
      onMigrateTaskToToday: jest.fn(),
      onPriorityChange: jest.fn(),
      onScheduledDateChange: jest.fn(),
      onDeadlineDateChange: jest.fn(),
    };
    const config: TaskContextMenuConfig = { weekStartsOn: 'Monday' };
    const menu = new TaskContextMenu(callbacks, config, new App());
    const task = createBaseTask();

    await menu.show(task, { x: 20, y: 30 }, sidebarDoc);
    const inSidebar = sidebarDoc.querySelector('.todoseq-task-context-menu');
    expect(inSidebar).not.toBeNull();

    // A date picker opened from the sidebar-hosted menu stays in the sidebar.
    const deadlineRow = Array.from(
      sidebarDoc.querySelectorAll('.todoseq-task-context-menu *'),
    ).find((el) => el.textContent?.includes('Deadline')) as
      HTMLElement | undefined;
    expect(deadlineRow).toBeDefined();
    deadlineRow!.click();
    expect(sidebarDoc.querySelector('.todoseq-date-picker')).not.toBeNull();

    // Reopening in the active document replaces the old menu in the new host.
    await menu.show(task, { x: 40, y: 50 });
    expect(sidebarDoc.querySelector('.todoseq-task-context-menu')).toBeNull();
    expect(document.querySelector('.todoseq-task-context-menu')).not.toBeNull();

    menu.cleanup();
  });

  it('the saved-search dialog mounts into its host document', () => {
    const dialog = new SavedSearchDialog({
      onSave: jest.fn(),
      onCancel: jest.fn(),
    });

    dialog.open(sidebarDoc);

    expect(
      sidebarDoc.querySelector('.todoseq-saved-search-modal'),
    ).not.toBeNull();
    expect(
      sidebarDoc.querySelector('.todoseq-saved-search-backdrop'),
    ).not.toBeNull();
    expect(document.querySelector('.todoseq-saved-search-modal')).toBeNull();

    dialog.close();
  });
});
