import React from 'react';
import { Composition, registerRoot } from 'remotion';
import { HEIGHT, WIDTH } from '../lib/tokens';
import {
  PROMO_FPS,
  PROMO_ID,
  PROMO_TOTAL_FRAMES,
} from '../videos/promo-01/timeline';
import { Promo01 } from './Promo01';

function Root() {
  return (
    <Composition
      id={PROMO_ID}
      component={Promo01}
      durationInFrames={PROMO_TOTAL_FRAMES}
      fps={PROMO_FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
}

registerRoot(Root);
