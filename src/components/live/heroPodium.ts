import type { GameBoxScore, Player, TeamKey } from '../../engine';
import { buildHeroInterview, type HeroInterview } from '../../presentation/prose';

/**
 * お立ち台 after a win: the game's hero (the newspaper's hero interview, chosen from the
 * winners' box score), their uniform number, and what made the night: a walk-off or a
 * shutout. Shown in the live viewer's end panel when the user's club won, or when the
 * game was not the user's own (an All-Star Game, another club's game).
 */
export interface HeroPodium {
  hero: HeroInterview;
  /** The hero's uniform number, when known. */
  number: number | null;
  /** The game ended on the winners' walk-off. */
  walkoff: boolean;
  /** The losers did not score. */
  shutout: boolean;
}

export function heroPodiumFor(
  box: GameBoxScore | null,
  ownTeam: TeamKey | null,
  players?: ReadonlyMap<string, Player>,
): HeroPodium | null {
  if (!box || box.tie) return null;
  const hero = buildHeroInterview(box, players);
  if (!hero) return null;
  const ownGame = ownTeam !== null && (box.homeKey === ownTeam || box.awayKey === ownTeam);
  // The other club's hero is not the user's to celebrate.
  if (ownGame && hero.teamKey !== ownTeam) return null;
  const winner = box.homeScore > box.awayScore ? box.homeKey : box.awayKey;
  const loserRuns = Math.min(box.homeScore, box.awayScore);
  const walkoff = box.notableEvents.some(
    (event) => (event.type === 'walkoff' || event.type === 'walkoffHr') && event.teamKey === winner,
  );
  const number = players?.get(hero.heroId)?.jerseyNumber;
  return {
    hero,
    number: typeof number === 'number' && Number.isFinite(number) ? number : null,
    walkoff,
    shutout: loserRuns === 0,
  };
}
