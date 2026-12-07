/**
 * Video design tokens.
 *
 * Every colour below is a documented value from the dark half of
 * `docs/DESIGN.md`. `tests/video/tokens.test.ts` fails if a new colour literal
 * is added here, which is what stops the video drifting away from the written
 * brand one convenient hex at a time.
 */

export const COLORS = {
  /** Docs `surface-dark`: the stage every Instrument scene sits on. */
  stage: '#1E1E23',
  /** Docs `ink-dark`: headlines and task text. */
  ink: '#ECECF1',
  /** Docs `ink-muted-dark`: captions, meta, file paths. */
  muted: '#B3B3C0',
  /** Docs `accent-dark`: keyword state, rules, emphasis. */
  accent: '#7C3AED',
  /** Docs `accent-hover-dark`: the brighter accent for one-off highlights. */
  accentBright: '#8B5CF6',
  /** Docs `line-dark`: hairlines, borders, row separators. */
  line: '#2C2C33',
  /** Docs `accent-ink-dark`: text placed on a filled accent. */
  onAccent: '#FFFFFF',
} as const;

/** The exact set of hex values the docs design system allows for this video. */
export const APPROVED_COLORS: readonly string[] = Object.values(COLORS);

/** Elevation is always black-alpha so it stays theme-neutral. */
export const SHADOW = 'rgba(0, 0, 0, 0.45)';

export interface TypeStyle {
  readonly size: number;
  readonly weight: 400 | 500 | 600 | 700;
  readonly lineHeight: number;
  readonly tracking: string;
  readonly family: 'Inter' | 'Mono';
}

/**
 * Fixed 1080p type scale. Sizes descend so the hierarchy is checkable in a
 * test rather than argued about in review.
 */
export const TYPE = {
  display: {
    size: 92,
    weight: 700,
    lineHeight: 1.05,
    tracking: '-0.025em',
    family: 'Inter',
  },
  headline: {
    size: 56,
    weight: 700,
    lineHeight: 1.15,
    tracking: '-0.015em',
    family: 'Inter',
  },
  lead: {
    size: 38,
    weight: 400,
    lineHeight: 1.35,
    tracking: '-0.005em',
    family: 'Inter',
  },
  monoLarge: {
    size: 34,
    weight: 600,
    lineHeight: 1.3,
    tracking: '0.02em',
    family: 'Mono',
  },
  body: {
    size: 30,
    weight: 400,
    lineHeight: 1.5,
    tracking: '0',
    family: 'Inter',
  },
  mono: {
    size: 26,
    weight: 600,
    lineHeight: 1.4,
    tracking: '0.02em',
    family: 'Mono',
  },
  caption: {
    size: 22,
    weight: 400,
    lineHeight: 1.4,
    tracking: '0.01em',
    family: 'Inter',
  },
} as const satisfies Record<string, TypeStyle>;

export const WIDTH = 1920;
export const HEIGHT = 1080;
export const FPS = 30;

/** One grid unit: hairline spacing on the stage. */
export const GRID_STEP = 120;

/** Margin kept clear on every edge. */
export const SAFE = 96;

/**
 * Convert a documented hex to an rgba() string at a given alpha.
 *
 * Used for washes, hairlines and gradient stops so scenes never need a second
 * colour literal for the same ink.
 */
export function withAlpha(hex: string, alpha: number): string {
  if (alpha < 0 || alpha > 1) {
    throw new Error(`alpha must be between 0 and 1, received ${alpha}`);
  }
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`expected a 6-digit hex colour, received ${hex}`);
  }
  const value = Number.parseInt(match[1], 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
