/**
 * Beat timeline.
 *
 * A video is a contiguous run of beats in frames. The validator is the only
 * thing that decides whether a timeline is legal, and the composition calls it
 * at module load so a bad edit fails the render instead of producing a video
 * with a two-frame hole in it.
 */

export type BeatKind = 'instrument' | 'evidence';

export interface Beat {
  id: string;
  title: string;
  kind: BeatKind;
  /** Inclusive first frame. */
  startFrame: number;
  /** Exclusive last frame. */
  endFrame: number;
}

export interface TimelineOptions {
  totalFrames: number;
  fps: number;
}

export function validateTimeline(
  beats: readonly Beat[],
  options: TimelineOptions,
): string[] {
  const errors: string[] = [];

  if (!Number.isInteger(options.fps) || options.fps <= 0) {
    errors.push(`fps must be a positive integer, received ${options.fps}`);
  }
  if (!Number.isInteger(options.totalFrames) || options.totalFrames <= 0) {
    errors.push(
      `totalFrames must be a positive integer, received ${options.totalFrames}`,
    );
  }
  if (beats.length === 0) {
    errors.push('timeline has no beats');
    return errors;
  }

  const seen = new Set<string>();
  let expectedStart = 0;

  beats.forEach((beat, index) => {
    const name = beat.id || `beat ${index}`;
    if (!beat.id) {
      errors.push(`beat ${index} has no id`);
    }
    if (seen.has(beat.id)) {
      errors.push(`duplicate beat id "${beat.id}"`);
    }
    seen.add(beat.id);
    if (!beat.title) {
      errors.push(`beat "${name}" has no title`);
    }
    if (
      !Number.isInteger(beat.startFrame) ||
      !Number.isInteger(beat.endFrame)
    ) {
      errors.push(`beat "${name}" has a non-integer frame boundary`);
      return;
    }
    if (beat.startFrame !== expectedStart) {
      errors.push(
        `beat "${name}" starts at ${beat.startFrame}, expected ${expectedStart} (gap or overlap)`,
      );
    }
    if (beat.endFrame <= beat.startFrame) {
      errors.push(`beat "${name}" has a non-positive duration`);
    }
    expectedStart = beat.endFrame;
  });

  const last = beats[beats.length - 1];
  if (expectedStart !== options.totalFrames) {
    errors.push(
      `timeline ends at ${expectedStart}, expected ${options.totalFrames}`,
    );
  }
  if (last && last.endFrame < 0) {
    errors.push(`beat "${last.id}" ends before frame 0`);
  }

  return errors;
}

export function beatAt(
  beats: readonly Beat[],
  frame: number,
): Beat | undefined {
  return beats.find(
    (beat) => frame >= beat.startFrame && frame < beat.endFrame,
  );
}

export function totalFrames(beats: readonly Beat[]): number {
  const last = beats[beats.length - 1];
  return last ? last.endFrame : 0;
}
