import type { Beat } from '../../video/lib/timeline';
import {
  beatAt,
  totalFrames,
  validateTimeline,
} from '../../video/lib/timeline';

const beats: Beat[] = [
  { id: 'a', title: 'A', kind: 'instrument', startFrame: 0, endFrame: 100 },
  { id: 'b', title: 'B', kind: 'evidence', startFrame: 100, endFrame: 200 },
];

const options = { totalFrames: 200, fps: 30 };

describe('validateTimeline', () => {
  it('accepts a contiguous timeline', () => {
    expect(validateTimeline(beats, options)).toEqual([]);
  });

  it('reports a gap', () => {
    const errors = validateTimeline(
      [beats[0], { ...beats[1], startFrame: 110 }],
      options,
    );
    expect(errors.join(' ')).toMatch(/expected 100/);
  });

  it('reports an overlap', () => {
    const errors = validateTimeline(
      [{ ...beats[0], endFrame: 120 }, beats[1]],
      options,
    );
    expect(errors.join(' ')).toMatch(/expected 120/);
  });

  it('reports a duplicate id', () => {
    const errors = validateTimeline(
      [beats[0], { ...beats[1], id: 'a' }],
      options,
    );
    expect(errors.join(' ')).toMatch(/duplicate beat id/);
  });

  it('reports a total that does not match the composition', () => {
    const errors = validateTimeline(beats, { totalFrames: 300, fps: 30 });
    expect(errors.join(' ')).toMatch(/ends at 200, expected 300/);
  });

  it('reports an empty timeline', () => {
    expect(validateTimeline([], options).join(' ')).toMatch(/no beats/);
  });

  it('reports a non-positive duration', () => {
    const errors = validateTimeline(
      [
        { ...beats[0], endFrame: 0 },
        { ...beats[1], startFrame: 0 },
      ],
      options,
    );
    expect(errors.join(' ')).toMatch(/non-positive duration/);
  });
});

describe('beat lookup', () => {
  it('finds the beat covering a frame', () => {
    expect(beatAt(beats, 0)?.id).toBe('a');
    expect(beatAt(beats, 100)?.id).toBe('b');
    expect(beatAt(beats, 200)).toBeUndefined();
  });

  it('totals the timeline', () => {
    expect(totalFrames(beats)).toBe(200);
    expect(totalFrames([])).toBe(0);
  });
});
