/**
 * @jest-environment jsdom
 */

import { isPhoneDevice } from '../src/utils/mobile-utils';

let mockIsPhone = false;
let mockIsMobile = false;

jest.mock('obsidian', () => ({
  Platform: {
    get isMobile() {
      return mockIsMobile;
    },
    get isPhone() {
      return mockIsPhone;
    },
  },
}));

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    writable: true,
    configurable: true,
  });
}

describe('isPhoneDevice', () => {
  beforeEach(() => {
    mockIsPhone = false;
    mockIsMobile = false;
    setViewportWidth(1024);
  });

  it('returns false on desktop regardless of viewport width', () => {
    setViewportWidth(375);
    expect(isPhoneDevice()).toBe(false);

    setViewportWidth(1920);
    expect(isPhoneDevice()).toBe(false);
  });

  it('returns false on a tablet', () => {
    mockIsMobile = true;
    setViewportWidth(1024);
    expect(isPhoneDevice()).toBe(false);
  });

  it('returns true on a phone', () => {
    mockIsMobile = true;
    mockIsPhone = true;
    setViewportWidth(375);
    expect(isPhoneDevice()).toBe(true);
  });

  it('returns true on a landscape phone (width is irrelevant)', () => {
    mockIsMobile = true;
    mockIsPhone = true;
    setViewportWidth(932);
    expect(isPhoneDevice()).toBe(true);
  });

  it('returns true on a folded Duo in phone mode', () => {
    mockIsMobile = true;
    mockIsPhone = true;
    setViewportWidth(800);
    expect(isPhoneDevice()).toBe(true);
  });

  it('returns false when an unfolded Duo switches to tablet mode', () => {
    mockIsMobile = true;
    mockIsPhone = false;
    setViewportWidth(800);
    expect(isPhoneDevice()).toBe(false);
  });
});
