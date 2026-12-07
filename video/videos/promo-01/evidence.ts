/**
 * The promo's proof beat source.
 *
 * Today: the committed docs capture, at its native 1024×640, held for the five
 * seconds of the evidence beat. It is embedded straight from `docs/assets/`
 * rather than copied into the video tree, so the docs image stays the single
 * source and a docs regeneration reaches the film on the next render.
 *
 * When the real recording lands, replace this object with:
 *
 *   {
 *     kind: 'clip',
 *     file: 'video/assets/captures/promo-01/entry.mp4',
 *     width: 1920, height: 1080,
 *     fps: 30, inSeconds: 0.4, durationSeconds: 5, posterFrame: 12,
 *   }
 *
 * and commit the file. Nothing in the composition changes.
 */

import type { EvidenceSource } from '../../lib/evidence';

export const PROMO_EVIDENCE: EvidenceSource = {
  kind: 'still',
  file: 'docs/assets/todoseq-screenshot-dark.png',
  width: 1024,
  height: 640,
  density: 1,
  holdSeconds: 5,
  caption: 'Recorded in Obsidian',
};
