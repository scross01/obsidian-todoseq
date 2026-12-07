import { existsSync, readFileSync } from 'node:fs';
import type { ClipEvidence, StillEvidence } from '../../video/lib/evidence';
import { resolveEvidence, validateEvidence } from '../../video/lib/evidence';
import { PROMO_EVIDENCE } from '../../video/videos/promo-01/evidence';

const still: StillEvidence = {
  kind: 'still',
  file: 'docs/assets/todoseq-screenshot-dark.png',
  width: 1024,
  height: 640,
  density: 1,
  holdSeconds: 6,
};

const clip: ClipEvidence = {
  kind: 'clip',
  file: 'video/assets/captures/promo-01/entry.mp4',
  width: 1920,
  height: 1080,
  fps: 30,
  inSeconds: 0.4,
  durationSeconds: 6,
  posterFrame: 12,
};

describe('evidence sources', () => {
  it('resolves a still to its hold', () => {
    expect(resolveEvidence(still, 30)).toEqual({
      durationInFrames: 180,
      kind: 'still',
    });
  });

  it('resolves a clip to its own duration', () => {
    expect(resolveEvidence(clip, 30)).toEqual({
      durationInFrames: 180,
      kind: 'clip',
    });
  });

  it('allows the committed docs assets as evidence', () => {
    expect(() => validateEvidence(still)).not.toThrow();
  });

  it('refuses an evidence file outside the allowed folders', () => {
    expect(() =>
      validateEvidence({ ...still, file: 'docs/screenshots/x.png' }),
    ).toThrow(/video\/assets\/captures/);
  });

  it('rejects a bad density', () => {
    expect(() => validateEvidence({ ...still, density: 3 as 1 })).toThrow(
      /density/,
    );
  });

  it('rejects a poster frame outside the clip', () => {
    expect(() => validateEvidence({ ...clip, posterFrame: 999 })).toThrow(
      /outside/,
    );
  });

  it('rejects an unsupported fps', () => {
    expect(() => validateEvidence({ ...clip, fps: 29.97 })).toThrow(
      /Unsupported fps/,
    );
  });

  it('rejects a still with no hold', () => {
    expect(() => validateEvidence({ ...still, holdSeconds: 0 })).toThrow(
      /positive/,
    );
  });

  it('rejects an unknown kind', () => {
    expect(() => validateEvidence({ kind: 'video' } as never)).toThrow(
      /Unknown evidence kind/,
    );
  });
});

describe('promo evidence source', () => {
  it('uses the committed docs capture rather than a copy', () => {
    expect(PROMO_EVIDENCE.kind).toBe('still');
    expect(PROMO_EVIDENCE.file).toBe('docs/assets/todoseq-screenshot-dark.png');
    expect(existsSync(PROMO_EVIDENCE.file)).toBe(true);
  });

  it('embeds the same file the evidence source names', () => {
    const embedder = readFileSync('video/scripts/embed-assets.mjs', 'utf8');
    expect(embedder).toContain(PROMO_EVIDENCE.file);
  });
});
