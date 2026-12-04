import type {
  AccumulatedStats,
  BatterLine,
  FormLevel,
  GameBoxScore,
  GamePlayLog,
  PitcherLine,
  TeamKey,
} from '../../engine';
import { averageText } from '../../engine/statsFormat';

/**
 * The starting lineups for the live viewer's pre-game card: both batting orders and the
 * starting pitchers, each with the season line as it stood before this game, so the card
 * gives nothing away about the game itself.
 */
export interface LineupBatter {
  order: number;
  playerId: string;
  name: string;
  /** One-character position as in a box score (指 for the DH); null when not recorded. */
  position: string | null;
  /** Season batting average before the game ('.---' without an at-bat), and home runs. */
  avg: string | null;
  hr: number | null;
  /** The form brought into the game, when the box score has it and it is not 普通. */
  form?: FormLevel;
}

export interface LineupPitcher {
  playerId: string;
  name: string;
  /** 「2勝1敗 防2.06」, 「今季初登板」, or null when the season is not known. */
  line: string | null;
  form?: FormLevel;
}

export interface TeamLineup {
  team: TeamKey;
  batters: LineupBatter[];
  starter: LineupPitcher | null;
}

export interface Lineups {
  away: TeamLineup;
  home: TeamLineup;
}

interface BattingSoFar {
  ab: number;
  h: number;
  hr: number;
}

interface PitchingSoFar {
  g: number;
  w: number;
  l: number;
  ip3: number;
  er: number;
}

/** Season totals before a game, player by player; null for a player with none. */
export interface SeasonBefore {
  batting(playerId: string): BattingSoFar | null;
  pitching(playerId: string): PitchingSoFar | null;
}

/**
 * The season as it stood before a game: `totals` (the season so far) less `played`, the box
 * scores of that game and of every later game of the season that has one. For the user's
 * latest game that is exact; for an older one an opponent's later games without a box
 * score stay in.
 */
export function seasonBeforeGame(
  totals: AccumulatedStats,
  played: readonly GameBoxScore[],
): SeasonBefore {
  return {
    batting(playerId) {
      const stats = totals[playerId];
      if (stats?.type !== 'bat') return null;
      const sofar = { ab: stats.ab, h: stats.h, hr: stats.hr };
      for (const box of played)
        for (const line of box.batterLines)
          if (line.playerId === playerId) {
            sofar.ab -= line.ab;
            sofar.h -= line.h;
            sofar.hr -= line.hr;
          }
      return { ab: Math.max(0, sofar.ab), h: Math.max(0, sofar.h), hr: Math.max(0, sofar.hr) };
    },
    pitching(playerId) {
      const stats = totals[playerId];
      if (stats?.type !== 'pit') return null;
      const sofar = { g: stats.g, w: stats.w, l: stats.l, ip3: stats.ip3, er: stats.er };
      for (const box of played)
        for (const line of box.pitcherLines)
          if (line.playerId === playerId) {
            sofar.g -= 1;
            sofar.w -= line.decision === 'W' ? 1 : 0;
            sofar.l -= line.decision === 'L' ? 1 : 0;
            sofar.ip3 -= line.ip3;
            sofar.er -= line.er;
          }
      return {
        g: Math.max(0, sofar.g),
        w: Math.max(0, sofar.w),
        l: Math.max(0, sofar.l),
        ip3: Math.max(0, sofar.ip3),
        er: Math.max(0, sofar.er),
      };
    },
  };
}

/** One-character positions, as in a newspaper box score. */
const POSITION_SHORT: Record<NonNullable<BatterLine['position']>, string> = {
  捕手: '捕',
  一塁手: '一',
  二塁手: '二',
  三塁手: '三',
  遊撃手: '遊',
  左翼手: '左',
  中堅手: '中',
  右翼手: '右',
  DH: '指',
};

/** 「2勝1敗 防2.06」 as the dashboard's probable starters read, or 「今季初登板」. */
export function pitchingLine(sofar: PitchingSoFar | null): string | null {
  if (!sofar) return null;
  if (sofar.g <= 0) return '今季初登板';
  const era = sofar.ip3 > 0 ? ((sofar.er * 27) / sofar.ip3).toFixed(2) : '-.--';
  return `${sofar.w}勝${sofar.l}敗 防${era}`;
}

function batterFrom(
  order: number,
  playerId: string,
  name: string,
  position: string | null,
  season: SeasonBefore | null,
  form?: FormLevel,
): LineupBatter {
  const sofar = season?.batting(playerId) ?? null;
  return {
    order,
    playerId,
    name,
    position,
    avg: sofar ? averageText(sofar.h, sofar.ab) : null,
    hr: sofar ? sofar.hr : null,
    ...(form ? { form } : {}),
  };
}

function starterFrom(
  playerId: string,
  name: string,
  season: SeasonBefore | null,
  form?: FormLevel,
): LineupPitcher {
  return {
    playerId,
    name,
    line: season ? pitchingLine(season.pitching(playerId)) : null,
    ...(form ? { form } : {}),
  };
}

function fromBox(box: GameBoxScore, team: TeamKey, season: SeasonBefore | null): TeamLineup {
  // The starting nine: substitutes are listed in the box score under the starter.
  const batters = box.batterLines
    .filter((line) => line.teamKey === team && !line.substitution)
    .sort((first, second) => first.battingOrder - second.battingOrder)
    .map((line) =>
      batterFrom(
        line.battingOrder,
        line.playerId,
        line.name,
        line.position ? POSITION_SHORT[line.position] : null,
        season,
        line.form,
      ),
    );
  const starter: PitcherLine | undefined =
    box.pitcherLines.find((line) => line.teamKey === team && line.role === 'start') ??
    box.pitcherLines.find((line) => line.teamKey === team);
  return {
    team,
    batters,
    starter: starter ? starterFrom(starter.playerId, starter.name, season, starter.form) : null,
  };
}

/** Without a box score: the order the batters first came up in, and the first pitcher. */
function fromLog(log: GamePlayLog, team: TeamKey, season: SeasonBefore | null): TeamLineup {
  const batters: LineupBatter[] = [];
  const seen = new Set<string>();
  let starter: LineupPitcher | null = null;
  for (const half of log.halves)
    for (const event of half.events) {
      if (!('play' in event)) continue;
      const { play } = event;
      if (half.battingTeam !== team) {
        starter ??= starterFrom(play.pitcherId ?? play.pitcher, play.pitcher, season);
        continue;
      }
      // Steals log the runner, who has batted already.
      if (play.result === 'SB' || play.result === 'CS') continue;
      const id = play.batterId || play.batter;
      if (seen.has(id) || batters.length >= 9) continue;
      seen.add(id);
      batters.push(batterFrom(batters.length + 1, id, play.batter, null, season));
    }
  return { team, batters, starter };
}

export function lineupsFor(
  log: GamePlayLog,
  box: GameBoxScore | null,
  season: SeasonBefore | null,
): Lineups {
  const forTeam = (team: TeamKey) =>
    box?.batterLines.some((line) => line.teamKey === team)
      ? fromBox(box, team, season)
      : fromLog(log, team, season);
  return { away: forTeam(log.awayKey), home: forTeam(log.homeKey) };
}

const SKIP_LINEUPS_KEY = 'pennant-sim:liveSkipLineups';
// Where the choice lives when storage is unavailable (private windows): this session only.
let sessionSkipLineups = false;

/** Whether the viewer goes straight to the first pitch, skipping the lineups card. */
export function readSkipLineups(): boolean {
  try {
    const stored = window.localStorage.getItem(SKIP_LINEUPS_KEY);
    return stored === null ? sessionSkipLineups : stored === '1';
  } catch {
    return sessionSkipLineups;
  }
}

export function storeSkipLineups(skip: boolean): void {
  sessionSkipLineups = skip;
  try {
    window.localStorage.setItem(SKIP_LINEUPS_KEY, skip ? '1' : '0');
  } catch {
    // Kept for this session only (see above).
  }
}
