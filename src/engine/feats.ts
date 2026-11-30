import type { BatterLine, GameBoxScore, PitcherLine } from './boxScore';
import type { TeamKey } from './types';

/**
 * Single-game feats (快挙): a no-hitter (ノーヒットノーラン), a perfect game, a cycle, and a
 * no-hitter shared by several pitchers. Judged from a finished game's box score alone, so
 * no random draw is involved and saved boxes can be judged again later.
 */
export type GameFeatType = 'perfectGame' | 'noHitter' | 'combinedNoHitter' | 'cycle';

export interface GameFeat {
  type: GameFeatType;
  /** The pitcher or the batter; for a combined no-hitter, the starter. */
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  opponentKey: TeamKey;
  /** A combined no-hitter's pitchers, in the order they pitched. */
  pitcherNames?: string[];
  /** A combined no-hitter in which nobody reached base. */
  perfect?: boolean;
}

export const GAME_FEAT_LABEL: Record<GameFeatType, string> = {
  perfectGame: '完全試合',
  noHitter: 'ノーヒットノーラン',
  combinedNoHitter: '継投ノーヒットノーラン',
  cycle: 'サイクル安打',
};

/** A combined no-hitter in which nobody reached base gets its own name. */
export const COMBINED_PERFECT_LABEL = '継投完全試合';

export function gameFeatLabel(feat: Pick<GameFeat, 'type' | 'perfect'>): string {
  return feat.type === 'combinedNoHitter' && feat.perfect
    ? COMBINED_PERFECT_LABEL
    : GAME_FEAT_LABEL[feat.type];
}

/** Nine innings of outs: a road pitcher whose club loses after eight innings has not
 * pitched a complete game in the official sense, whatever his line says. */
const FULL_GAME_OUTS = 27;

export type FeatBox = Pick<
  GameBoxScore,
  | 'homeKey'
  | 'awayKey'
  | 'homeScore'
  | 'awayScore'
  | 'homeErrors'
  | 'awayErrors'
  | 'batterLines'
  | 'pitcherLines'
>;

const sum = (lines: PitcherLine[], key: 'h' | 'bb' | 'hbp' | 'ip3'): number =>
  lines.reduce((total, line) => total + line[key], 0);

function pitchingFeat(box: FeatBox, side: 'home' | 'away'): GameFeat | null {
  const teamKey = side === 'home' ? box.homeKey : box.awayKey;
  const opponentKey = side === 'home' ? box.awayKey : box.homeKey;
  const lines = box.pitcherLines
    .filter((line) => line.teamKey === teamKey)
    .sort((first, second) => first.appearanceOrder - second.appearanceOrder);
  const runsAllowed = side === 'home' ? box.awayScore : box.homeScore;
  if (!lines.length || runsAllowed > 0) return null;
  if (sum(lines, 'ip3') < FULL_GAME_OUTS || sum(lines, 'h') > 0) return null;
  const errors = side === 'home' ? box.homeErrors : box.awayErrors;
  const perfect = sum(lines, 'bb') === 0 && sum(lines, 'hbp') === 0 && errors === 0;
  const starter = lines.find((line) => line.role === 'start') ?? lines[0]!;
  if (lines.length === 1)
    return {
      type: perfect ? 'perfectGame' : 'noHitter',
      playerId: starter.playerId,
      playerName: starter.name,
      teamKey,
      opponentKey,
    };
  return {
    type: 'combinedNoHitter',
    playerId: starter.playerId,
    playerName: starter.name,
    teamKey,
    opponentKey,
    pitcherNames: lines.map((line) => line.name),
    perfect,
  };
}

const isCycle = (line: BatterLine): boolean =>
  line.h - line.d - line.t - line.hr >= 1 && line.d >= 1 && line.t >= 1 && line.hr >= 1;

/**
 * Every feat in one game. A no-hitter needs nine innings of outs, no hit and no run
 * allowed; it is perfect when nobody reached base (no walk, hit batsman or error). A
 * cycle is at least one single, double, triple and home run by one batter.
 */
export function detectGameFeats(box: FeatBox): GameFeat[] {
  const feats: GameFeat[] = [];
  for (const side of ['away', 'home'] as const) {
    const feat = pitchingFeat(box, side);
    if (feat) feats.push(feat);
  }
  for (const line of box.batterLines)
    if (isCycle(line))
      feats.push({
        type: 'cycle',
        playerId: line.playerId,
        playerName: line.name,
        teamKey: line.teamKey,
        opponentKey: line.teamKey === box.homeKey ? box.awayKey : box.homeKey,
      });
  return feats;
}
