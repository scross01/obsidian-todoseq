import {
  APPROVED_COLORS,
  COLORS,
  HEIGHT,
  SAFE,
  TYPE,
  WIDTH,
  withAlpha,
} from '../../video/lib/tokens';

const DOCUMENTED = [
  '#1E1E23',
  '#ECECF1',
  '#B3B3C0',
  '#7C3AED',
  '#8B5CF6',
  '#2C2C33',
  '#FFFFFF',
];

describe('video design tokens', () => {
  it('uses only colours documented in docs/DESIGN.md', () => {
    const undocumented = Object.values(COLORS).filter(
      (colour) => !DOCUMENTED.includes(colour.toUpperCase()),
    );
    expect(undocumented).toEqual([]);
  });

  it('exposes exactly the documented set', () => {
    expect(new Set(APPROVED_COLORS)).toEqual(new Set(DOCUMENTED));
  });

  it('keeps the type scale descending', () => {
    const sizes = Object.values(TYPE).map((style) => style.size);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('leaves room for content inside the safe margin', () => {
    expect(SAFE * 2).toBeLessThan(WIDTH);
    expect(SAFE * 2).toBeLessThan(HEIGHT);
  });

  it('renders alpha against the hex it was given', () => {
    expect(withAlpha('#1E1E23', 0.5)).toBe('rgba(30, 30, 35, 0.5)');
    expect(withAlpha(COLORS.accent, 0)).toBe('rgba(124, 58, 237, 0)');
  });

  it('rejects a bad hex or alpha', () => {
    expect(() => withAlpha('purple', 0.5)).toThrow(/6-digit hex/);
    expect(() => withAlpha('#1E1E23', 2)).toThrow(/alpha/);
  });
});
