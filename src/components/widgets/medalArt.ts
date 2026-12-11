import medalBatting from '../../assets/medal-batting.webp';
import medalChallenge from '../../assets/medal-challenge.webp';
import medalLegend from '../../assets/medal-legend.webp';
import medalPitching from '../../assets/medal-pitching.webp';
import medalTeam from '../../assets/medal-team.webp';
import type { BadgeCategory } from '../../state/collection';

/**
 * One struck medal per badge category (docs/asset-credits.md): a pennant for the club's
 * honours, crossed bats for hitting and fielding, a winged ball for pitching, a laurel
 * crown for the golden-club and development feats, and a star for the challenges. The
 * badge's rarity tints it (silver, emerald) and a locked badge shows it in shadow.
 */
const MEDAL_ART: Record<BadgeCategory, string> = {
  team: medalTeam,
  batting: medalBatting,
  pitching: medalPitching,
  legend: medalLegend,
  challenge: medalChallenge,
};

export function medalArtSrc(category: BadgeCategory): string {
  return MEDAL_ART[category];
}
