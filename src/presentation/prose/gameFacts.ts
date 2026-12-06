// 事実のまとめ: what a finished game's box score says, worked out once per game. Prose that
// states a fact (先制, 継投, 終盤の逆転, 貯金) is chosen only when these facts hold, so a
// template's color never contradicts the line score.
import type { GameBoxScore } from '../../engine/boxScore';
import type { StandingRecord, TeamKey } from '../../engine/types';

export interface GameFacts {
  winnerKey: TeamKey | null;
  loserKey: TeamKey | null;
  /** The winner played at home (null for a tie). */
  winnerHome: boolean | null;
  innings: number;
  extraInnings: boolean;
  /** The winner scored the game's first run. */
  winnerScoredFirst: boolean;
  /** Times the lead passed from one club to the other (a tie in between included). */
  leadChanges: number;
  /** The most runs the winner trailed by at the end of any half inning. */
  maxDeficit: number;
  /** The inning in which that deficit was first reached, or null if the winner never trailed. */
  maxDeficitInning: number | null;
  /** The inning in which the winner went ahead for good, or null for a tie. */
  goAheadInning: number | null;
  /** The winner was behind, not level, when that half inning began: the lead was turned
   * round (ひっくり返した), not broken from a tie (勝ち越した). */
  goAheadFromBehind: boolean;
  /** The loser led at some point (the winner had a lead to come back from). */
  loserLed: boolean;
  /** The winner's runs in innings 1-3, 4-6 and 7 on. */
  winnerRuns: { early: number; middle: number; late: number };
  /** The winner's most runs in one inning. */
  biggestInning: number;
  /** Pitchers the winner used; one is a complete game. */
  winnerPitchers: number;
  /** The winner's starter went six innings or more and allowed three earned runs or fewer. */
  winnerStarterQuality: boolean;
  /** The winner's record after the game has more wins than losses, when known. */
  winnerAboveFive: boolean | null;
}

const phaseOf = (inning: number): 'early' | 'middle' | 'late' =>
  inning <= 3 ? 'early' : inning <= 6 ? 'middle' : 'late';

export function buildGameFacts(
  box: Pick<
    GameBoxScore,
    'homeKey' | 'awayKey' | 'homeScore' | 'awayScore' | 'innings' | 'pitcherLines' | 'tie'
  >,
  /** A club's record after the game, when known. */
  recordOf?: (teamKey: TeamKey) => Pick<StandingRecord, 'w' | 'l'> | null | undefined,
): GameFacts {
  const tie = box.tie || box.homeScore === box.awayScore;
  const winnerSide: 'home' | 'away' | null = tie
    ? null
    : box.homeScore > box.awayScore
      ? 'home'
      : 'away';
  const winnerKey =
    winnerSide === 'home' ? box.homeKey : winnerSide === 'away' ? box.awayKey : null;
  const loserKey = winnerSide === 'home' ? box.awayKey : winnerSide === 'away' ? box.homeKey : null;

  let home = 0;
  let away = 0;
  let firstScorer: 'home' | 'away' | null = null as 'home' | 'away' | null;
  // Who led after the previous half inning (null when level), and the last club to lead.
  let previous: 'home' | 'away' | null = null as 'home' | 'away' | null;
  let lastLeader: 'home' | 'away' | null = null as 'home' | 'away' | null;
  let leadChanges = 0;
  let maxDeficit = 0;
  let maxDeficitInning: number | null = null as number | null;
  let goAheadInning: number | null = null as number | null;
  let goAheadFromBehind = false;
  let loserLed = false;
  let biggestInning = 0;
  const winnerRuns = { early: 0, middle: 0, late: 0 };
  for (let index = 0; index < box.innings.length; index += 1) {
    const number = index + 1;
    for (const side of ['away', 'home'] as const) {
      const runs = box.innings[index]![side] ?? 0;
      if (runs > 0 && firstScorer === null) firstScorer = side;
      if (side === 'home') home += runs;
      else away += runs;
      if (side === winnerSide) {
        winnerRuns[phaseOf(number)] += runs;
        biggestInning = Math.max(biggestInning, runs);
      }
      const current = home > away ? 'home' : away > home ? 'away' : null;
      if (current !== null && lastLeader !== null && current !== lastLeader) leadChanges += 1;
      if (current !== null) lastLeader = current;
      if (current !== null && current === winnerSide && previous !== winnerSide) {
        goAheadInning = number;
        goAheadFromBehind = previous !== null;
      }
      if (current !== null && winnerSide !== null && current !== winnerSide) loserLed = true;
      previous = current;
      if (winnerSide) {
        const deficit = winnerSide === 'home' ? away - home : home - away;
        if (deficit > maxDeficit) {
          maxDeficit = deficit;
          maxDeficitInning = number;
        }
      }
    }
  }

  const winnerPitching = box.pitcherLines.filter((line) => line.teamKey === winnerKey);
  const starter = winnerPitching.find((line) => line.role === 'start') ?? winnerPitching[0];
  const record = winnerKey ? recordOf?.(winnerKey) : undefined;
  return {
    winnerKey,
    loserKey,
    winnerHome: winnerSide === null ? null : winnerSide === 'home',
    innings: box.innings.length,
    extraInnings: box.innings.length > 9,
    winnerScoredFirst: firstScorer !== null && firstScorer === winnerSide,
    leadChanges,
    maxDeficit,
    maxDeficitInning,
    goAheadInning,
    goAheadFromBehind,
    loserLed,
    winnerRuns,
    biggestInning,
    winnerPitchers: winnerPitching.length,
    winnerStarterQuality: Boolean(starter && starter.ip3 >= 18 && starter.er <= 3),
    winnerAboveFive: record ? record.w > record.l : null,
  };
}

/** A template with the facts it states: kept only when they hold. */
export type FactTemplate = string | readonly [text: string, holds: boolean];

/** The templates whose facts hold; a list always keeps its unconditional ones. */
export function applicable(templates: readonly FactTemplate[]): string[] {
  return templates.flatMap((template) =>
    typeof template === 'string' ? [template] : template[1] ? [template[0]] : [],
  );
}
