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

/** Hits in at-bats against right- and left-handers (pitchers for a batter, batters for a
 * pitcher). */
export interface SplitsSoFar {
  vsR: { ab: number; h: number };
  vsL: { ab: number; h: number };
}

/** The fuller batting line the at-bat card shows. */
export interface BatterSoFar extends BattingSoFar, SplitsSoFar {
  pa: number;
  d: number;
  t: number;
  rbi: number;
  bb: number;
  hbp: number;
  sf: number;
  k: number;
}

/** The fuller pitching line the at-bat card shows. */
export interface PitcherSoFar extends PitchingSoFar, SplitsSoFar {
  sv: number;
  hld: number;
  h: number;
  bb: number;
  hbp: number;
  k: number;
}

/** Season totals before a game, player by player; null for a player with none. */
export interface SeasonBefore {
  batting(playerId: string): BattingSoFar | null;
  pitching(playerId: string): PitchingSoFar | null;
  /** The same, with what the at-bat card adds (OPS, saves and holds, WHIP, splits). */
  batterLine(playerId: string): BatterSoFar | null;
  pitcherLine(playerId: string): PitcherSoFar | null;
}

/** Who throws and bats with which hand, for the splits taken off from play logs. */
export type HandOf = (playerId: string) => { th?: '右' | '左'; bat?: '右' | '左' | '両' } | null;

const NOT_AT_BAT = new Set(['BB', 'HBP', 'SH', 'SF', 'SB', 'CS']);
const HIT = new Set(['1B', '2B', '3B', 'HR']);

/** The splits the play logs of `later` add, batter and pitcher by id (as stats.ts counts
 * them: a switch hitter bats from the side opposite the pitcher's hand). */
function laterSplits(
  logs: readonly GamePlayLog[],
  handOf: HandOf,
): { batting: Map<string, SplitsSoFar>; pitching: Map<string, SplitsSoFar> } {
  const batting = new Map<string, SplitsSoFar>();
  const pitching = new Map<string, SplitsSoFar>();
  const add = (map: Map<string, SplitsSoFar>, id: string, side: '右' | '左', hit: boolean) => {
    const splits = map.get(id) ?? { vsR: { ab: 0, h: 0 }, vsL: { ab: 0, h: 0 } };
    const bucket = side === '左' ? splits.vsL : splits.vsR;
    bucket.ab += 1;
    if (hit) bucket.h += 1;
    map.set(id, splits);
  };
  for (const log of logs)
    for (const half of log.halves)
      for (const event of half.events) {
        if (!('play' in event)) continue;
        const { play } = event;
        if (NOT_AT_BAT.has(play.result) || !play.pitcherId) continue;
        const hit = HIT.has(play.result);
        const throws = handOf(play.pitcherId)?.th;
        const bats = handOf(play.batterId)?.bat;
        if (throws) add(batting, play.batterId, throws, hit);
        const side = bats === '両' ? (throws === '左' ? '右' : '左') : bats;
        if (side) add(pitching, play.pitcherId, side, hit);
      }
  return { batting, pitching };
}

const minusSplits = (total: SplitsSoFar, later: SplitsSoFar | undefined): SplitsSoFar => ({
  vsR: {
    ab: Math.max(0, total.vsR.ab - (later?.vsR.ab ?? 0)),
    h: Math.max(0, total.vsR.h - (later?.vsR.h ?? 0)),
  },
  vsL: {
    ab: Math.max(0, total.vsL.ab - (later?.vsL.ab ?? 0)),
    h: Math.max(0, total.vsL.h - (later?.vsL.h ?? 0)),
  },
});

/**
 * The season as it stood before a game: `totals` (the season so far) less `played`, the box
 * scores of that game and of every later game of the season that has one. For the user's
 * latest game that is exact; for an older one an opponent's later games without a box
 * score stay in.
 */
export function seasonBeforeGame(
  totals: AccumulatedStats,
  played: readonly GameBoxScore[],
  /** The play logs of those games that have one, for the splits (the box scores lack them). */
  later: { logs: readonly GamePlayLog[]; handOf: HandOf } = { logs: [], handOf: () => null },
): SeasonBefore {
  let splits: ReturnType<typeof laterSplits> | null = null;
  const splitsLater = () => (splits ??= laterSplits(later.logs, later.handOf));
  const clamp = <T extends object>(line: T): T =>
    Object.fromEntries(
      Object.entries(line).map(([key, value]) => [
        key,
        typeof value === 'number' ? Math.max(0, value) : value,
      ]),
    ) as T;
  return {
    batterLine(playerId) {
      const stats = totals[playerId];
      if (stats?.type !== 'bat') return null;
      const line = {
        pa: stats.pa,
        ab: stats.ab,
        h: stats.h,
        d: stats.d,
        t: stats.t,
        hr: stats.hr,
        rbi: stats.rbi,
        bb: stats.bb,
        hbp: stats.hbp ?? 0,
        sf: stats.sf,
        k: stats.k,
      };
      for (const box of played)
        for (const sub of box.batterLines)
          if (sub.playerId === playerId) {
            line.pa -= sub.ab + sub.bb + sub.hbp + sub.sh + sub.sf;
            line.ab -= sub.ab;
            line.h -= sub.h;
            line.d -= sub.d;
            line.t -= sub.t;
            line.hr -= sub.hr;
            line.rbi -= sub.rbi;
            line.bb -= sub.bb;
            line.hbp -= sub.hbp;
            line.sf -= sub.sf;
            line.k -= sub.k;
          }
      const total: SplitsSoFar = {
        vsR: { ab: stats.vsRAb ?? 0, h: stats.vsRH ?? 0 },
        vsL: { ab: stats.vsLAb ?? 0, h: stats.vsLH ?? 0 },
      };
      return { ...clamp(line), ...minusSplits(total, splitsLater().batting.get(playerId)) };
    },
    pitcherLine(playerId) {
      const stats = totals[playerId];
      if (stats?.type !== 'pit') return null;
      const line = {
        g: stats.g,
        w: stats.w,
        l: stats.l,
        sv: stats.sv,
        hld: stats.hld,
        ip3: stats.ip3,
        er: stats.er,
        h: stats.h,
        bb: stats.bb,
        hbp: stats.hbp ?? 0,
        k: stats.k,
      };
      for (const box of played)
        for (const sub of box.pitcherLines)
          if (sub.playerId === playerId) {
            line.g -= 1;
            line.w -= sub.decision === 'W' ? 1 : 0;
            line.l -= sub.decision === 'L' ? 1 : 0;
            line.sv -= sub.decision === 'S' ? 1 : 0;
            line.hld -= sub.decision === 'H' ? 1 : 0;
            line.ip3 -= sub.ip3;
            line.er -= sub.er;
            line.h -= sub.h;
            line.bb -= sub.bb;
            line.hbp -= sub.hbp;
            line.k -= sub.k;
          }
      const total: SplitsSoFar = {
        vsR: { ab: stats.vsRAb ?? 0, h: stats.vsRH ?? 0 },
        vsL: { ab: stats.vsLAb ?? 0, h: stats.vsLH ?? 0 },
      };
      return { ...clamp(line), ...minusSplits(total, splitsLater().pitching.get(playerId)) };
    },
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
export const POSITION_SHORT: Record<NonNullable<BatterLine['position']>, string> = {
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
