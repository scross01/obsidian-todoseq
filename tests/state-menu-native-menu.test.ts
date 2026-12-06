import { StateMenuBuilder } from '../src/view/components/state-menu-builder';
import type TodoTracker from '../src/main';

let mockIsMobile = false;
let mockSetUseNativeMenuCalls: boolean[] = [];

jest.mock('obsidian', () => ({
  Platform: {
    get isMobile() {
      return mockIsMobile;
    },
  },
  Menu: class {
    setUseNativeMenu(value: boolean) {
      mockSetUseNativeMenuCalls.push(value);
      return this;
    }
    addItem(callback: (item: Record<string, unknown>) => void) {
      callback({
        setTitle: () => undefined,
        setDisabled: () => undefined,
        onClick: () => undefined,
      });
      return this;
    }
    addSeparator() {
      return this;
    }
    showAtPosition() {
      return this;
    }
  },
}));

function makeBuilder(): StateMenuBuilder {
  const plugin = {
    vaultScanner: {
      getKeywordManager: () => ({
        getKeywordsForGroup: (group: string) =>
          group === 'activeKeywords' ? ['TODO', 'NEXT'] : [],
      }),
    },
  } as unknown as TodoTracker;
  return new StateMenuBuilder(plugin);
}

describe('StateMenuBuilder native menu policy', () => {
  beforeEach(() => {
    mockIsMobile = false;
    mockSetUseNativeMenuCalls = [];
  });

  it('forces a DOM menu on desktop', () => {
    makeBuilder().buildStateMenu('TODO', () => undefined);
    expect(mockSetUseNativeMenuCalls).toEqual([false]);
  });

  it('leaves the menu native on mobile', () => {
    mockIsMobile = true;
    makeBuilder().buildStateMenu('TODO', () => undefined);
    expect(mockSetUseNativeMenuCalls).toEqual([]);
  });
});
