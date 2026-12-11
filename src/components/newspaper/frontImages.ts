import celebration from '../../assets/celebration-night.webp';
import noHitter from '../../assets/news-nohitter.webp';
import pennantToss from '../../assets/news-pennant-toss.webp';
import walkoff from '../../assets/news-walkoff.webp';
import scoreboard from '../../assets/scoreboard-night.webp';
import trophy from '../../assets/hall-of-fame-trophy.webp';
import stadium from '../../assets/stadium-lights.webp';
import type { FrontImage } from './newspaperLayout';

/** Photos for the front page: illustrations of made-up ballparks and dramatic silhouettes (docs/asset-credits.md). */
const FRONT_IMAGES: Record<FrontImage, string> = {
  celebration,
  pennantToss,
  noHitter,
  walkoff,
  trophy,
  stadium,
  scoreboard,
};

export const frontImageSrc = (image: FrontImage): string => FRONT_IMAGES[image];
