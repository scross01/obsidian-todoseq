import {
  assertFps,
  framesToMs,
  msToFrames,
  timecode,
} from '../../video/lib/format';

describe('frame arithmetic', () => {
  it('converts milliseconds to frames at the composition rate', () => {
    expect(msToFrames(45_000, 30)).toBe(1350);
    expect(msToFrames(0, 30)).toBe(0);
    expect(msToFrames(16, 30)).toBe(0);
  });

  it('rounds to the nearest frame', () => {
    expect(msToFrames(17, 30)).toBe(1);
  });

  it('converts frames back to milliseconds', () => {
    expect(framesToMs(1, 30)).toBe(33);
    expect(framesToMs(1350, 30)).toBe(45_000);
  });

  it('formats SRT timecodes', () => {
    expect(timecode(0, 30)).toBe('00:00:00,000');
    expect(timecode(95, 30)).toBe('00:00:03,167');
    expect(timecode(1350, 30)).toBe('00:00:45,000');
  });

  it('rejects unsupported frame rates', () => {
    expect(() => assertFps(29.97)).toThrow(/Unsupported fps/);
    expect(() => msToFrames(100, 23)).toThrow(/Unsupported fps/);
  });

  it('rejects negative input', () => {
    expect(() => msToFrames(-1, 30)).toThrow(/non-negative/);
    expect(() => framesToMs(-1, 30)).toThrow(/non-negative/);
  });
});
