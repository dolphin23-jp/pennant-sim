import parkClassicTurf from '../../assets/park-classic-turf.webp';
import parkCoastalNight from '../../assets/park-coastal-night.webp';
import parkDome from '../../assets/park-dome.webp';
import parkGlassRoof from '../../assets/park-glass-roof.webp';
import type { BallparkArchetype } from '../../data/ballparks';

const BALLPARK_IMAGES: Record<BallparkArchetype, string> = {
  dome: parkDome,
  glassRoof: parkGlassRoof,
  coastalNight: parkCoastalNight,
  classicTurf: parkClassicTurf,
};

export const ballparkImageSrc = (archetype: BallparkArchetype): string =>
  BALLPARK_IMAGES[archetype];
