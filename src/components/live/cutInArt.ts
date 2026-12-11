import cutClutch from '../../assets/cut-clutch.webp';
import cutFinal from '../../assets/cut-final.webp';
import cutHomerun from '../../assets/cut-homerun.webp';
import cutStrikeout from '../../assets/cut-strikeout.webp';
import cutWalkoff from '../../assets/cut-walkoff.webp';
import featNoHitter from '../../assets/feat-nohitter.webp';
import type { LiveBannerInfo } from './useLivePlayback';

/**
 * The picture behind each banner of the live viewer (docs/asset-credits.md): a ball into
 * the fireworks for a home run, the pile at the plate for a walk-off, a slide into home for
 * a tie or a lead change, the field emptying at the end, and a ball into the glove for a
 * strikeout or a double play that ends the inning; the battery running to each other for a
 * no-hitter or a perfect game.
 */
const CUT_IN_ART: Record<LiveBannerInfo['tone'], string> = {
  hr: cutHomerun,
  walkoff: cutWalkoff,
  clutch: cutClutch,
  final: cutFinal,
  out: cutStrikeout,
  feat: featNoHitter,
};

export function cutInArtSrc(tone: LiveBannerInfo['tone']): string {
  return CUT_IN_ART[tone];
}
