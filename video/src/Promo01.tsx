import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill,
  Sequence,
  cancelRender,
  continueRender,
  delayRender,
} from 'remotion';
import { COLORS } from '../lib/tokens';
import { PROMO_BEATS } from '../videos/promo-01/timeline';
import { FONT_FACES } from './assets.generated';
import {
  Capture,
  Collection,
  Context,
  Dates,
  EndCard,
  Evidence,
  Hook,
  Narrowing,
  Token,
  Vault,
  Wordmark,
} from './beats';

const BEAT_COMPONENTS: Record<string, React.ComponentType> = {
  hook: Hook,
  vault: Vault,
  capture: Capture,
  token: Token,
  context: Context,
  collection: Collection,
  dates: Dates,
  narrowing: Narrowing,
  evidence: Evidence,
  wordmark: Wordmark,
  endcard: EndCard,
};

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Fonts are embedded in the bundle and handed to the browser as ArrayBuffers,
 * so no font is ever fetched over the network and the render cannot quietly
 * fall back to a system face. If a face fails, the render fails.
 */
function useBrandFonts(): void {
  const [handle] = useState(() => delayRender('Loading brand fonts'));

  useEffect(() => {
    Promise.all(
      FONT_FACES.map(async ({ family, weight, base64 }) => {
        const face = new FontFace(family, base64ToBytes(base64).buffer, {
          weight: String(weight),
          display: 'block',
        });
        await face.load();
        document.fonts.add(face);
      }),
    )
      .then(() => continueRender(handle))
      .catch((error: unknown) =>
        cancelRender(
          new Error(
            `Typography failed to load: ${
              error instanceof Error ? error.message : String(error)
            }`,
          ),
        ),
      );
  }, [handle]);
}

export function Promo01() {
  useBrandFonts();

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.stage }}>
      {PROMO_BEATS.map((beat) => {
        const Component = BEAT_COMPONENTS[beat.id];
        if (!Component) {
          throw new Error(`No component registered for beat "${beat.id}"`);
        }
        return (
          <Sequence
            key={beat.id}
            from={beat.startFrame}
            durationInFrames={beat.endFrame - beat.startFrame}
            name={beat.title}
          >
            <Component />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
