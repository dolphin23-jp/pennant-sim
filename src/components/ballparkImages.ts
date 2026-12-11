import parkBaystars from '../assets/park-baystars.webp';
import parkBuffaloes from '../assets/park-buffaloes.webp';
import parkCarp from '../assets/park-carp.webp';
import parkDragons from '../assets/park-dragons.webp';
import parkEagles from '../assets/park-eagles.webp';
import parkFighters from '../assets/park-fighters.webp';
import parkGiants from '../assets/park-giants.webp';
import parkHawks from '../assets/park-hawks.webp';
import parkLions from '../assets/park-lions.webp';
import parkMarines from '../assets/park-marines.webp';
import parkSwallows from '../assets/park-swallows.webp';
import parkTigers from '../assets/park-tigers.webp';
import type { TeamKey } from '../engine/types';

/**
 * Every club's home park, one picture each (src/data/ballparks.ts describes them; the art's
 * origin is in docs/asset-credits.md). The live viewer, the dashboard's next-game card and
 * the club choice all show the park the game is played in.
 */
const BALLPARK_IMAGES: Record<TeamKey, string> = {
  giants: parkGiants,
  tigers: parkTigers,
  baystars: parkBaystars,
  dragons: parkDragons,
  carp: parkCarp,
  swallows: parkSwallows,
  hawks: parkHawks,
  eagles: parkEagles,
  marines: parkMarines,
  lions: parkLions,
  buffaloes: parkBuffaloes,
  fighters: parkFighters,
};

export const ballparkImageSrc = (homeKey: TeamKey): string => BALLPARK_IMAGES[homeKey];
