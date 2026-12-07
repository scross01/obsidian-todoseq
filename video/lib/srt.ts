/**
 * SRT subtitle writer.
 *
 * Captions are always derived from the same frames the picture uses, so the
 * sidecar cannot drift from the video. Wrapping is enforced rather than
 * trusted: a cue that needs a third line is a cue that is too long.
 */

import { assertFps, timecode } from './format';

export const MAX_LINE_LENGTH = 42;
export const MAX_LINES = 2;

export interface Cue {
  startFrame: number;
  endFrame: number;
  text: string;
}

export function wrapCueText(text: string): string[] {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    throw new Error('Cue text is empty');
  }
  const lines: string[] = [];
  let current = '';
  for (const word of trimmed.split(' ')) {
    if (word.length > MAX_LINE_LENGTH) {
      throw new Error(
        `Word "${word}" is longer than ${MAX_LINE_LENGTH} characters`,
      );
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= MAX_LINE_LENGTH) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  if (lines.length > MAX_LINES) {
    throw new Error(
      `Cue needs ${lines.length} lines; the limit is ${MAX_LINES}. Shorten it or split the cue.`,
    );
  }
  return lines;
}

export function toSrt(cues: readonly Cue[], fps: number): string {
  assertFps(fps);
  if (cues.length === 0) {
    return '';
  }
  const sorted = [...cues].sort((a, b) => a.startFrame - b.startFrame);
  let previousEnd = -1;
  const blocks = sorted.map((cue, index) => {
    if (!Number.isInteger(cue.startFrame) || !Number.isInteger(cue.endFrame)) {
      throw new Error(`Cue ${index + 1} has a non-integer frame boundary`);
    }
    if (cue.startFrame < 0) {
      throw new Error(`Cue ${index + 1} starts before frame 0`);
    }
    if (cue.endFrame <= cue.startFrame) {
      throw new Error(`Cue ${index + 1} ends at or before it starts`);
    }
    if (cue.startFrame < previousEnd) {
      throw new Error(`Cue ${index + 1} overlaps the previous cue`);
    }
    previousEnd = cue.endFrame;
    const body = wrapCueText(cue.text).join('\n');
    return `${index + 1}\n${timecode(cue.startFrame, fps)} --> ${timecode(cue.endFrame, fps)}\n${body}`;
  });
  return `${blocks.join('\n\n')}\n`;
}
