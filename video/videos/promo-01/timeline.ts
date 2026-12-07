/**
 * Promo 01 — "Captured where you wrote it".
 *
 * 52 seconds at 30 fps, cut into eleven beats. The beat list is the single
 * source of truth for frame numbers: the composition, the stills and the SRT
 * all read from it, so a re-time is one edit here.
 *
 * The first and last beats carry deliberate holds: the hook opens on the empty
 * stage with a blinking caret for 24 frames before it types, and the end card
 * holds its full lockup before fading to stage.
 *
 * The order carries the argument: a line is written, the vault already holds
 * it, the line is captured in place, the note keeps it, and only then does the
 * consolidated list appear.
 */

import type { Beat } from '../../lib/timeline';
import { validateTimeline } from '../../lib/timeline';

export const PROMO_ID = 'Promo01';
export const PROMO_FPS = 30;
export const PROMO_TOTAL_FRAMES = 1554;

export const PROMO_BEATS: readonly Beat[] = [
  {
    id: 'hook',
    title: 'Hook',
    kind: 'instrument',
    startFrame: 0,
    endFrame: 114,
  },
  {
    id: 'vault',
    title: 'The vault',
    kind: 'instrument',
    startFrame: 114,
    endFrame: 264,
  },
  {
    id: 'capture',
    title: 'Capture',
    kind: 'instrument',
    startFrame: 264,
    endFrame: 414,
  },
  {
    id: 'token',
    title: 'The word',
    kind: 'instrument',
    startFrame: 414,
    endFrame: 534,
  },
  {
    id: 'context',
    title: 'In context',
    kind: 'instrument',
    startFrame: 534,
    endFrame: 684,
  },
  {
    id: 'collection',
    title: 'The collection',
    kind: 'instrument',
    startFrame: 684,
    endFrame: 864,
  },
  {
    id: 'dates',
    title: 'The dates',
    kind: 'instrument',
    startFrame: 864,
    endFrame: 1014,
  },
  {
    id: 'narrowing',
    title: 'The narrowing',
    kind: 'instrument',
    startFrame: 1014,
    endFrame: 1164,
  },
  {
    id: 'evidence',
    title: 'Frame arrives',
    kind: 'evidence',
    startFrame: 1164,
    endFrame: 1314,
  },
  {
    id: 'wordmark',
    title: 'Signature',
    kind: 'instrument',
    startFrame: 1314,
    endFrame: 1464,
  },
  {
    id: 'endcard',
    title: 'End card',
    kind: 'instrument',
    startFrame: 1464,
    endFrame: 1554,
  },
];

/** Frames chosen for the review stills. */
export const REVIEW_FRAMES = {
  vault: 180,
  capture: 330,
  collection: 760,
  evidence: 1200,
} as const;

const errors = validateTimeline(PROMO_BEATS, {
  totalFrames: PROMO_TOTAL_FRAMES,
  fps: PROMO_FPS,
});

if (errors.length > 0) {
  throw new Error(`Invalid promo timeline:\n${errors.join('\n')}`);
}
