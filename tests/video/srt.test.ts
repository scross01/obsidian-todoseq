import { MAX_LINE_LENGTH, toSrt, wrapCueText } from '../../video/lib/srt';

describe('wrapCueText', () => {
  it('wraps at the line limit', () => {
    expect(wrapCueText('Every task is already a line in your notes.')).toEqual([
      'Every task is already a line in your',
      'notes.',
    ]);
  });

  it('leaves a short line alone', () => {
    expect(wrapCueText('State lives in the keyword.')).toEqual([
      'State lives in the keyword.',
    ]);
  });

  it('refuses a third line', () => {
    expect(() =>
      wrapCueText(
        'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen',
      ),
    ).toThrow(/limit is 2/);
  });

  it('refuses an over-long word', () => {
    expect(() => wrapCueText('a'.repeat(MAX_LINE_LENGTH + 1))).toThrow(
      /longer than/,
    );
  });
});

describe('toSrt', () => {
  it('writes numbered cues with timecodes', () => {
    const srt = toSrt(
      [
        {
          startFrame: 0,
          endFrame: 78,
          text: 'Every task is already a line in your notes.',
        },
        { startFrame: 210, endFrame: 360, text: 'State lives in the keyword.' },
      ],
      30,
    );

    expect(srt).toBe(
      [
        '1',
        '00:00:00,000 --> 00:00:02,600',
        'Every task is already a line in your',
        'notes.',
        '',
        '2',
        '00:00:07,000 --> 00:00:12,000',
        'State lives in the keyword.',
        '',
      ].join('\n'),
    );
  });

  it('sorts cues by start frame', () => {
    const srt = toSrt(
      [
        { startFrame: 90, endFrame: 150, text: 'Second' },
        { startFrame: 0, endFrame: 60, text: 'First' },
      ],
      30,
    );
    expect(srt.startsWith('1\n00:00:00,000')).toBe(true);
  });

  it('rejects overlapping cues', () => {
    expect(() =>
      toSrt(
        [
          { startFrame: 0, endFrame: 100, text: 'One' },
          { startFrame: 90, endFrame: 150, text: 'Two' },
        ],
        30,
      ),
    ).toThrow(/overlaps/);
  });

  it('returns an empty string when there are no cues', () => {
    expect(toSrt([], 30)).toBe('');
  });
});
