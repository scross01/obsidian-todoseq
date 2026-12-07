/**
 * Frame and timecode arithmetic.
 *
 * Every conversion the pipeline does goes through here so the timeline, the
 * subtitles and the capture score cannot disagree by a rounding rule.
 */

const VALID_FPS = [24, 25, 30, 50, 60] as const;

export function assertFps(fps: number): void {
  if (
    !Number.isInteger(fps) ||
    !(VALID_FPS as readonly number[]).includes(fps)
  ) {
    throw new Error(
      `Unsupported fps ${fps}; expected one of ${VALID_FPS.join(', ')}`,
    );
  }
}

function assertFrame(frame: number, name: string): void {
  if (!Number.isInteger(frame) || frame < 0) {
    throw new Error(
      `${name} must be a non-negative integer, received ${frame}`,
    );
  }
}

export function msToFrames(ms: number, fps: number): number {
  assertFps(fps);
  if (!Number.isFinite(ms) || ms < 0) {
    throw new Error(`ms must be a non-negative number, received ${ms}`);
  }
  return Math.round((ms / 1000) * fps);
}

export function framesToMs(frame: number, fps: number): number {
  assertFps(fps);
  assertFrame(frame, 'frame');
  return Math.round((frame / fps) * 1000);
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** SRT timestamp: `HH:MM:SS,mmm`. */
export function timecode(frame: number, fps: number): string {
  const totalMs = framesToMs(frame, fps);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor(totalMs / 60_000) % 60;
  const seconds = Math.floor(totalMs / 1000) % 60;
  const millis = totalMs % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}
