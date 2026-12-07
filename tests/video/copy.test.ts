import {
  assertCopyFits,
  assertVoice,
  BANNED_WORDS,
  CAPTIONS,
  COPY,
} from '../../video/lib/copy';

describe('copy guards', () => {
  it('accepts every approved line', () => {
    for (const line of [...Object.values(COPY), ...Object.values(CAPTIONS)]) {
      expect(() => assertVoice(line)).not.toThrow();
    }
  });

  it('rejects hype', () => {
    expect(() => assertVoice('A powerful way to track tasks')).toThrow(
      /powerful/,
    );
  });

  it('rejects exclamation marks', () => {
    expect(() => assertVoice('Ship it!')).toThrow(/exclamation/);
  });

  it('does not trip on a banned word inside a longer word', () => {
    expect(() => assertVoice('Adjust the schedule')).not.toThrow();
  });

  it('keeps every headline inside its measure', () => {
    expect(() => assertCopyFits(COPY.vault, 40)).not.toThrow();
    expect(() => assertCopyFits(COPY.capture, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.token, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.context, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.collection, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.dates, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.search, 30)).not.toThrow();
    expect(() => assertCopyFits(COPY.tagline, 60)).not.toThrow();
  });

  it('leads with capture in context, not task management', () => {
    expect(COPY.vault).toMatch(/notes/i);
    expect(COPY.context).toMatch(/note/i);
    expect(COPY.collection).toMatch(/vault/i);
    expect(COPY.capture).toMatch(/capture/i);
  });

  it('fails a line that overruns its measure', () => {
    expect(() => assertCopyFits(COPY.collection, 10)).toThrow(/limit is 10/);
  });

  it('lists no duplicate banned words', () => {
    expect(new Set(BANNED_WORDS).size).toBe(BANNED_WORDS.length);
  });
});
