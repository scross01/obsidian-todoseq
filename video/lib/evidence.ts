/**
 * The evidence seam.
 *
 * The promo's proof beat can be served by a committed still today and a real
 * 1080p recording tomorrow. Both are described by `EvidenceSource`, so swapping
 * them is a change to one object — no component knows which kind it is holding.
 */

import { assertFps } from './format';

export interface EvidenceBase {
  /** Repository-relative path, for provenance. */
  file: string;
  width: number;
  height: number;
  caption?: string;
}

export interface StillEvidence extends EvidenceBase {
  kind: 'still';
  /** Device pixel ratio the file was captured at: 1 or 2. */
  density: 1 | 2;
  holdSeconds: number;
}

export interface ClipEvidence extends EvidenceBase {
  kind: 'clip';
  fps: number;
  /** Seconds into the recording where the beat starts. */
  inSeconds: number;
  durationSeconds: number;
  /** Frame of the clip to show before playback starts. */
  posterFrame: number;
}

export type EvidenceSource = StillEvidence | ClipEvidence;

/**
 * Where an evidence source may live. The video keeps recordings of its own
 * under `video/assets/captures/`; a committed docs asset is used in place
 * rather than copied, so `docs/assets/` is allowed too and stays the single
 * source for that image.
 */
const ALLOWED_PREFIXES = ['video/assets/captures/', 'docs/assets/'] as const;

export function validateEvidence(source: EvidenceSource): void {
  if (source.kind !== 'still' && source.kind !== 'clip') {
    throw new Error(
      `Unknown evidence kind "${(source as { kind?: string }).kind}"`,
    );
  }
  if (!ALLOWED_PREFIXES.some((prefix) => source.file.startsWith(prefix))) {
    throw new Error(
      `Evidence file must live under ${ALLOWED_PREFIXES.join(' or ')}, received "${source.file}"`,
    );
  }
  if (
    !Number.isInteger(source.width) ||
    !Number.isInteger(source.height) ||
    source.width <= 0 ||
    source.height <= 0
  ) {
    throw new Error(
      `Evidence needs a positive integer width and height, received ${source.width}x${source.height}`,
    );
  }

  if (source.kind === 'still') {
    if (source.density !== 1 && source.density !== 2) {
      throw new Error(
        `Still density must be 1 or 2, received ${source.density}`,
      );
    }
    if (!(source.holdSeconds > 0)) {
      throw new Error(
        `Still holdSeconds must be positive, received ${source.holdSeconds}`,
      );
    }
    return;
  }

  if (source.kind === 'clip') {
    assertFps(source.fps);
    if (!(source.durationSeconds > 0)) {
      throw new Error(
        `Clip durationSeconds must be positive, received ${source.durationSeconds}`,
      );
    }
    if (!(source.inSeconds >= 0)) {
      throw new Error(
        `Clip inSeconds must be zero or more, received ${source.inSeconds}`,
      );
    }
    if (source.inSeconds + source.durationSeconds > 24 * 3600) {
      throw new Error(
        'Clip window is implausibly long; check inSeconds/durationSeconds',
      );
    }
    const frames = Math.round(source.durationSeconds * source.fps);
    if (!Number.isInteger(source.posterFrame) || source.posterFrame < 0) {
      throw new Error(
        `Clip posterFrame must be a non-negative integer, received ${source.posterFrame}`,
      );
    }
    if (source.posterFrame >= frames) {
      throw new Error(
        `Clip posterFrame ${source.posterFrame} is outside the ${frames}-frame window`,
      );
    }
  }
}

export interface ResolvedEvidence {
  durationInFrames: number;
  kind: EvidenceSource['kind'];
}

/**
 * How many frames of a composition this source fills. Stills hold for their
 * configured duration; clips fill their measured duration.
 */
export function resolveEvidence(
  source: EvidenceSource,
  fps: number,
): ResolvedEvidence {
  assertFps(fps);
  validateEvidence(source);
  const durationInFrames =
    source.kind === 'still'
      ? Math.round(source.holdSeconds * fps)
      : Math.round(source.durationSeconds * fps);
  if (durationInFrames < 1) {
    throw new Error('Evidence resolves to fewer than one frame');
  }
  return { durationInFrames, kind: source.kind };
}
