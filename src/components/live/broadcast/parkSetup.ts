import type { BallparkSpec } from '../../../data/ballparks';
import type { ParkLight } from '../liveStage';
import { parseColor } from './colors';
import { fenceProfile } from './fieldGeometry';
import { groundColors } from './parkPaint';
import type { ParkSetup } from './parkScene';
import { stadiumShape } from './stadium';

/** Everything the park needs to be built for a game: the home park, both sides' colours and
 * the light of the inning (null under a closed dome). */
export function parkSetup(
  spec: BallparkSpec,
  homeColor: string,
  awayColor: string,
  light: ParkLight | null,
  seed: string,
): ParkSetup {
  const fence = fenceProfile(spec);
  const { grass, dirt } = groundColors(spec.archetype, spec.grassColor, spec.dirtColor);
  return {
    archetype: spec.archetype,
    fence,
    shape: stadiumShape(spec.archetype, fence),
    grass,
    dirt,
    fenceColor: parseColor(spec.fenceColor, [30, 90, 60]),
    home: parseColor(homeColor, [200, 60, 40]),
    away: parseColor(awayColor, [40, 80, 200]),
    sky: light ?? 'indoor',
    seed,
  };
}
