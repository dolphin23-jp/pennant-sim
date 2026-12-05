import type {
  AccumulatedStats,
  AtBatLogEntry,
  BatterStats,
  FieldPosition,
  GameState,
  PitcherStats,
  PlayerStats,
  Side,
  Team,
  TeamKey,
} from './types';

/** The season line's field for games played at each position (BatterStats.gC …). */
export const FIELDING_GAMES_KEY = {
  捕手: 'gC',
  一塁手: 'g1B',
  二塁手: 'g2B',
  三塁手: 'g3B',
  遊撃手: 'gSS',
  左翼手: 'gLF',
  中堅手: 'gCF',
  右翼手: 'gRF',
} as const satisfies Record<FieldPosition, keyof BatterStats>;

const isFieldPosition = (value: unknown): value is FieldPosition =>
  typeof value === 'string' && value in FIELDING_GAMES_KEY;

/** Games a batter played at `position` (0 for lines from before they were counted). */
export const fieldingGames = (stats: BatterStats | undefined, position: FieldPosition): number =>
  stats?.[FIELDING_GAMES_KEY[position]] ?? 0;

type PositionGamesKey = (typeof FIELDING_GAMES_KEY)[FieldPosition] | 'gDH';

/**
 * Where each player of one side played in one game: each starter at his position or as the
 * DH (the pitcher aside), each substitute where he played. A player who played two
 * positions counts at both, once each.
 */
function positionAppearances(
  game: GameState,
  side: Side,
): Array<{ id: string; name: string; key: PositionGamesKey }> {
  const seen = new Set<string>();
  const appearances: Array<{ id: string; name: string; key: PositionGamesKey }> = [];
  const add = (id: string, name: string, position: unknown) => {
    const key =
      position === 'DH' ? 'gDH' : isFieldPosition(position) ? FIELDING_GAMES_KEY[position] : null;
    if (!key || seen.has(`${id}:${key}`)) return;
    seen.add(`${id}:${key}`);
    appearances.push({ id, name, key });
  };
  for (const starter of game.startingLineups?.[side] ?? game.lineups?.[side] ?? [])
    add(starter.id, starter.name, starter._isDH ? 'DH' : (starter._assignedPos ?? starter.pos));
  for (const substitution of game.substitutions ?? [])
    if (substitution.side === side)
      add(substitution.inId, substitution.inName, substitution.position);
  return appearances;
}

function countPositionGames(
  game: GameState,
  sides: readonly Side[],
  ensureBatter: (id: string, name: string) => BatterStats,
): void {
  for (const side of sides)
    for (const { id, name, key } of positionAppearances(game, side)) {
      const line = ensureBatter(id, name);
      if (line.type === 'bat') line[key] = (line[key] ?? 0) + 1;
    }
}
export const createBatterStats = (name: string): BatterStats => ({
  type: 'bat',
  name,
  g: 0,
  pa: 0,
  ab: 0,
  h: 0,
  s: 0,
  d: 0,
  t: 0,
  hr: 0,
  bb: 0,
  k: 0,
  rbi: 0,
  sb: 0,
  cs: 0,
  bnt: 0,
  sf: 0,
  r: 0,
  hbp: 0,
  gdp: 0,
  e: 0,
  vsRAb: 0,
  vsRH: 0,
  vsRHr: 0,
  vsLAb: 0,
  vsLH: 0,
  vsLHr: 0,
  rispAb: 0,
  rispH: 0,
  rispHr: 0,
  rispRbi: 0,
});
export const createPitcherStats = (name: string): PitcherStats => ({
  type: 'pit',
  name,
  g: 0,
  gs: 0,
  w: 0,
  l: 0,
  sv: 0,
  hld: 0,
  bs: 0,
  ip3: 0,
  h: 0,
  bb: 0,
  k: 0,
  er: 0,
  pc: 0,
  r: 0,
  hbp: 0,
  hr: 0,
  bf: 0,
  e: 0,
  rw: 0,
  vsRAb: 0,
  vsRH: 0,
  vsRHr: 0,
  vsLAb: 0,
  vsLH: 0,
  vsLHr: 0,
  rispAb: 0,
  rispH: 0,
  rispHr: 0,
});
// Walks, hit-by-pitches and sacrifices are plate appearances but not at-bats.
const NON_AT_BAT_RESULTS = new Set(['BB', 'HBP', 'SH', 'SF']);

function applyBattingEvent(stats: BatterStats, entry: AtBatLogEntry): void {
  const running = entry.result === 'SB' || entry.result === 'CS';
  const isAb = !running && !NON_AT_BAT_RESULTS.has(entry.result);
  const isHit = ['1B', '2B', '3B', 'HR'].includes(entry.result);
  const isHr = entry.result === 'HR';
  const isRisp = Boolean(entry.basesBefore?.[1] || entry.basesBefore?.[2]);
  if (!running) stats.pa += 1;
  if (isAb) stats.ab += 1;
  if (entry.result === 'SH') stats.bnt += 1;
  if (entry.result === 'SF') stats.sf += 1;
  if (entry.result === 'BB') stats.bb += 1;
  if (isHit) {
    stats.h += 1;
    if (entry.result === '1B') stats.s += 1;
    if (entry.result === '2B') stats.d += 1;
    if (entry.result === '3B') stats.t += 1;
    if (isHr) stats.hr += 1;
  }
  if (entry.result === 'K') stats.k += 1;
  if (entry.result === 'SB') stats.sb += 1;
  if (entry.result === 'CS') stats.cs += 1;
  if (entry.result === 'HBP') stats.hbp += 1;
  if (entry.result === 'DP') stats.gdp += 1;
  const rbi = entry.rbi || 0;
  stats.rbi += rbi;
  if (!running && isRisp && rbi > 0) {
    stats.rispRbi = (stats.rispRbi ?? 0) + rbi;
  }
  if (isAb) {
    if (entry.pHand === '左') {
      stats.vsLAb = (stats.vsLAb ?? 0) + 1;
      if (isHit) stats.vsLH = (stats.vsLH ?? 0) + 1;
      if (isHr) stats.vsLHr = (stats.vsLHr ?? 0) + 1;
    } else if (entry.pHand === '右') {
      stats.vsRAb = (stats.vsRAb ?? 0) + 1;
      if (isHit) stats.vsRH = (stats.vsRH ?? 0) + 1;
      if (isHr) stats.vsRHr = (stats.vsRHr ?? 0) + 1;
    }
    if (isRisp) {
      stats.rispAb = (stats.rispAb ?? 0) + 1;
      if (isHit) stats.rispH = (stats.rispH ?? 0) + 1;
      if (isHr) stats.rispHr = (stats.rispHr ?? 0) + 1;
    }
  }
}
// Every out the defence records counts toward innings pitched, including sacrifices and
// runners thrown out stealing. A double play is gated to fewer than two outs upstream,
// so its two outs can never overrun the inning.
const SINGLE_OUT_RESULTS = new Set(['K', 'GO', 'FO', 'SH', 'SF', 'CS']);

function applyPitchingEvent(stats: PitcherStats, entry: AtBatLogEntry): void {
  // Steal attempts are baserunning events logged against the pitcher, not pitches, so
  // they must not inflate the pitch count.
  const running = entry.result === 'SB' || entry.result === 'CS';
  const isAb = !running && !NON_AT_BAT_RESULTS.has(entry.result);
  const isHit = ['1B', '2B', '3B', 'HR'].includes(entry.result);
  const isHr = entry.result === 'HR';
  const isRisp = Boolean(entry.basesBefore?.[1] || entry.basesBefore?.[2]);
  if (!running) {
    stats.pc += entry.pc || 3;
    stats.bf += 1;
  }
  if (isHit) stats.h += 1;
  if (isHr) stats.hr += 1;
  if (entry.result === 'BB') stats.bb += 1;
  if (entry.result === 'HBP') stats.hbp += 1;
  if (SINGLE_OUT_RESULTS.has(entry.result)) stats.ip3 += 1;
  else if (entry.result === 'DP') stats.ip3 += 2;
  if (entry.result === 'K') stats.k += 1;
  if (isAb) {
    const batSide = entry.bHand === '両' ? (entry.pHand === '左' ? '右' : '左') : entry.bHand;
    if (batSide === '左') {
      stats.vsLAb = (stats.vsLAb ?? 0) + 1;
      if (isHit) stats.vsLH = (stats.vsLH ?? 0) + 1;
      if (isHr) stats.vsLHr = (stats.vsLHr ?? 0) + 1;
    } else if (batSide === '右') {
      stats.vsRAb = (stats.vsRAb ?? 0) + 1;
      if (isHit) stats.vsRH = (stats.vsRH ?? 0) + 1;
      if (isHr) stats.vsRHr = (stats.vsRHr ?? 0) + 1;
    }
    if (isRisp) {
      stats.rispAb = (stats.rispAb ?? 0) + 1;
      if (isHit) stats.rispH = (stats.rispH ?? 0) + 1;
      if (isHr) stats.rispHr = (stats.rispHr ?? 0) + 1;
    }
  }
  // Runs are charged from `runsScored`, which knows the responsible pitcher and whether an
  // error made the run unearned. Entries without it predate that accounting, so they fall
  // back to the historical RBI-proportional approximation.
  if (!entry.runsScored) stats.er += Math.round((entry.rbi || 0) * 0.88);
}

/** Charge runs and earned runs to the pitcher responsible for each runner. */
function applyScoredRuns(
  entry: AtBatLogEntry,
  ensurePitcher: (id: string, name: string) => PitcherStats,
): void {
  for (const run of entry.runsScored ?? []) {
    const pitcher = ensurePitcher(run.chargedPitcherId, '');
    pitcher.r += 1;
    if (run.earned) pitcher.er += 1;
  }
}
/**
 * Charge an error to the fielder's existing line, batting or pitching: a pitcher's own
 * misplay goes on his pitching line, which saves from before pitcher errors were counted
 * lack the field for. Only a fielder with no line yet gets a new batting line.
 */
export function chargeError(stats: AccumulatedStats, fielderId: string): void {
  const line = (stats[fielderId] ??= createBatterStats(''));
  line.e = (line.e ?? 0) + 1;
}
/**
 * Add one game's stats to `target` in place: its map and the lines in it. Returns the id of
 * every line the game touched, in the order first touched. Only for a map the caller owns
 * (a run's own totals); `accumulateStatsAll` leaves the map it is given as it was.
 */
export function accumulateStatsInto(gameResult: GameState, target: AccumulatedStats): Set<string> {
  const next = target;
  const touched = new Set<string>();
  // A line first opened without a name (a run scored or an error charged before the
  // player's own plate appearance) takes his name as soon as one is known.
  const ensureBatter = (id: string, name: string): BatterStats => {
    touched.add(id);
    if (!next[id]) next[id] = createBatterStats(name);
    else if (!next[id].name && name) next[id] = { ...next[id], name };
    return next[id] as BatterStats;
  };
  const ensurePitcher = (id: string, name: string): PitcherStats => {
    touched.add(id);
    if (!next[id]) next[id] = createPitcherStats(name);
    else if (!next[id].name && name) next[id] = { ...next[id], name };
    return next[id] as PitcherStats;
  };
  for (const entry of gameResult.atBatLog) {
    applyBattingEvent(ensureBatter(entry.batterId, entry.batter), entry);
    applyPitchingEvent(ensurePitcher(entry.pitcherId, entry.pitcher), entry);
    applyScoredRuns(entry, ensurePitcher);
    for (const run of entry.runsScored ?? []) ensureBatter(run.runnerId, '').r += 1;
    if (entry.errorFielderId) {
      touched.add(entry.errorFielderId);
      chargeError(next, entry.errorFielderId);
    }
  }
  const pitchersSeen = new Set<string>();
  for (const entry of gameResult.atBatLog) {
    if (!pitchersSeen.has(entry.pitcherId)) {
      ensurePitcher(entry.pitcherId, entry.pitcher).g += 1;
      pitchersSeen.add(entry.pitcherId);
    }
  }
  const battersSeen = new Set<string>();
  for (const entry of gameResult.atBatLog) {
    if (!battersSeen.has(entry.batterId) && entry.result !== 'SB' && entry.result !== 'CS') {
      ensureBatter(entry.batterId, entry.batter).g += 1;
      battersSeen.add(entry.batterId);
    }
  }
  // A pinch runner or defensive replacement who never came to the plate played the game.
  for (const substitution of gameResult.substitutions ?? [])
    if (!battersSeen.has(substitution.inId)) {
      ensureBatter(substitution.inId, substitution.inName).g += 1;
      battersSeen.add(substitution.inId);
    }
  countPositionGames(gameResult, ['home', 'away'], ensureBatter);
  if (gameResult.starterH) ensurePitcher(gameResult.starterH.id, gameResult.starterH.name).gs += 1;
  if (gameResult.starterA) ensurePitcher(gameResult.starterA.id, gameResult.starterA.name).gs += 1;
  if (gameResult.winnerPitcherId) {
    const winLine = ensurePitcher(
      gameResult.winnerPitcherId,
      next[gameResult.winnerPitcherId]?.name || '',
    );
    winLine.w += 1;
    const isStarter =
      gameResult.winnerPitcherId === gameResult.starterH?.id ||
      gameResult.winnerPitcherId === gameResult.starterA?.id;
    if (!isStarter) winLine.rw = (winLine.rw ?? 0) + 1;
  }
  if (gameResult.loserPitcherId)
    ensurePitcher(gameResult.loserPitcherId, next[gameResult.loserPitcherId]?.name || '').l += 1;
  if (gameResult.savePitcherId)
    ensurePitcher(gameResult.savePitcherId, next[gameResult.savePitcherId]?.name || '').sv += 1;
  for (const id of gameResult.holdPitcherIds ?? [])
    ensurePitcher(id, next[id]?.name || '').hld += 1;
  for (const id of gameResult.blownSavePitcherIds ?? [])
    ensurePitcher(id, next[id]?.name || '').bs += 1;
  return touched;
}
export function accumulateStatsAll(
  gameResult: GameState,
  previous: AccumulatedStats,
): AccumulatedStats {
  const next: AccumulatedStats = { ...previous };
  accumulateStatsInto(gameResult, next);
  return next;
}
export function accumulateStats(
  gameResult: GameState,
  playerTeam: TeamKey,
  previous: AccumulatedStats,
): AccumulatedStats {
  const next: AccumulatedStats = { ...previous };
  // A line first opened without a name (a run scored or an error charged before the
  // player's own plate appearance) takes his name as soon as one is known.
  const ensureBatter = (id: string, name: string): BatterStats => {
    if (!next[id]) next[id] = createBatterStats(name);
    else if (!next[id].name && name) next[id] = { ...next[id], name };
    return next[id] as BatterStats;
  };
  const ensurePitcher = (id: string, name: string): PitcherStats => {
    if (!next[id]) next[id] = createPitcherStats(name);
    else if (!next[id].name && name) next[id] = { ...next[id], name };
    return next[id] as PitcherStats;
  };
  const teamPlayerIds = new Set<string>();
  for (const entry of gameResult.atBatLog) {
    if (entry.bSide === playerTeam) teamPlayerIds.add(entry.batterId);
    if (entry.pSide === playerTeam) teamPlayerIds.add(entry.pitcherId);
  }
  for (const entry of gameResult.atBatLog) {
    if (entry.bSide === playerTeam)
      applyBattingEvent(ensureBatter(entry.batterId, entry.batter), entry);
    if (entry.pSide === playerTeam)
      applyPitchingEvent(ensurePitcher(entry.pitcherId, entry.pitcher), entry);
    if (entry.pSide === playerTeam) applyScoredRuns(entry, ensurePitcher);
    if (entry.bSide === playerTeam)
      for (const run of entry.runsScored ?? []) ensureBatter(run.runnerId, '').r += 1;
    // The fielder charged with an error is on the defensive side of the play.
    if (entry.pSide === playerTeam && entry.errorFielderId) chargeError(next, entry.errorFielderId);
  }
  const pitchersSeen = new Set<string>(),
    battersSeen = new Set<string>();
  for (const entry of gameResult.atBatLog) {
    if (entry.pSide === playerTeam && !pitchersSeen.has(entry.pitcherId)) {
      ensurePitcher(entry.pitcherId, entry.pitcher).g += 1;
      pitchersSeen.add(entry.pitcherId);
    }
    if (
      entry.bSide === playerTeam &&
      !battersSeen.has(entry.batterId) &&
      entry.result !== 'SB' &&
      entry.result !== 'CS'
    ) {
      ensureBatter(entry.batterId, entry.batter).g += 1;
      battersSeen.add(entry.batterId);
    }
  }
  const playerSide =
    gameResult.teams?.home.key === playerTeam
      ? 'home'
      : gameResult.teams?.away.key === playerTeam
        ? 'away'
        : null;
  for (const substitution of gameResult.substitutions ?? [])
    if (substitution.side === playerSide && !battersSeen.has(substitution.inId)) {
      ensureBatter(substitution.inId, substitution.inName).g += 1;
      battersSeen.add(substitution.inId);
    }
  if (playerSide) countPositionGames(gameResult, [playerSide], ensureBatter);
  if (gameResult.starterH?.tk === playerTeam && next[gameResult.starterH.id])
    (next[gameResult.starterH.id] as PitcherStats).gs += 1;
  if (gameResult.starterA?.tk === playerTeam && next[gameResult.starterA.id])
    (next[gameResult.starterA.id] as PitcherStats).gs += 1;
  if (
    gameResult.winnerPitcherId &&
    next[gameResult.winnerPitcherId] &&
    (gameResult.starterH?.tk === playerTeam || gameResult.starterA?.tk === playerTeam)
  ) {
    const winLine = next[gameResult.winnerPitcherId] as PitcherStats;
    winLine.w += 1;
    const isStarter =
      gameResult.winnerPitcherId === gameResult.starterH?.id ||
      gameResult.winnerPitcherId === gameResult.starterA?.id;
    if (!isStarter) winLine.rw = (winLine.rw ?? 0) + 1;
  }
  if (gameResult.loserPitcherId && next[gameResult.loserPitcherId])
    (next[gameResult.loserPitcherId] as PitcherStats).l += 1;
  if (gameResult.savePitcherId && next[gameResult.savePitcherId])
    (next[gameResult.savePitcherId] as PitcherStats).sv += 1;
  for (const id of gameResult.holdPitcherIds ?? [])
    if (next[id]) (next[id] as PitcherStats).hld += 1;
  for (const id of gameResult.blownSavePitcherIds ?? [])
    if (next[id]) (next[id] as PitcherStats).bs += 1;
  return next;
}
/**
 * One player's line plus more of the same: the numbers added, a known name kept. A new
 * object every time; neither line given is changed.
 */
export function mergeStatLine(base: PlayerStats | undefined, addition: PlayerStats): PlayerStats {
  if (!base) return { ...addition } as PlayerStats;
  const target = { ...base } as unknown as Record<string, number | string>;
  for (const [key, value] of Object.entries(addition)) {
    if (key !== 'type' && key !== 'name' && typeof value === 'number') {
      target[key] = (typeof target[key] === 'number' ? target[key] : 0) + value;
    }
  }
  // Keep a known name; a line opened without one (see accumulateStats) never erases it.
  if (!target.name && addition.name) target.name = addition.name;
  return target as unknown as PlayerStats;
}

export function mergeStatMaps(
  base: AccumulatedStats,
  addition: AccumulatedStats,
): AccumulatedStats {
  // Every merged line is a copy (mergeStatLine): callers that reuse `base` across many
  // merges (e.g. per-game season snapshots in a skip batch) never see it change.
  const output: AccumulatedStats = { ...base };
  for (const [id, stats] of Object.entries(addition)) output[id] = mergeStatLine(output[id], stats);
  return output;
}

/**
 * "The season so far" while a run of games is played: `before` (the season up to the run)
 * plus every game of the run, kept current one game at a time. After each `add`, `season`
 * equals `mergeStatMaps(before, run)` value for value, but costs only the players in that
 * game instead of a copy of the whole league before every game.
 */
export interface RunningSeasonStats {
  /** The run's own totals (what `accumulateStatsAll` would have built game by game). */
  readonly run: AccumulatedStats;
  /** The season so far, live: read it during a game; take `snapshot()` to keep it. */
  readonly season: AccumulatedStats;
  add(gameResult: GameState): void;
  /** A copy that later games leave as it is (its lines are never changed, only replaced). */
  snapshot(): AccumulatedStats;
}

export function createRunningSeasonStats(before: AccumulatedStats): RunningSeasonStats {
  const run: AccumulatedStats = {};
  const season: AccumulatedStats = { ...before };
  return {
    run,
    season,
    add(gameResult) {
      for (const id of accumulateStatsInto(gameResult, run))
        season[id] = mergeStatLine(before[id], run[id] as PlayerStats);
    },
    snapshot: () => ({ ...season }),
  };
}

export interface TeamStatLine {
  avg: number;
  hr: number;
  sb: number;
  era: number;
  k: number;
}

/** Team-level batting/pitching totals for a standings or team-report view, built by
 * summing every rostered player's individual accumulated stats. */
export function aggregateTeamStats(team: Team, statsSource: AccumulatedStats): TeamStatLine {
  let ab = 0,
    h = 0,
    hr = 0,
    sb = 0;
  for (const player of team.fielders) {
    const stats = statsSource[player.id];
    if (stats?.type === 'bat') {
      ab += stats.ab;
      h += stats.h;
      hr += stats.hr;
      sb += stats.sb;
    }
  }
  let ip3 = 0,
    er = 0,
    k = 0;
  for (const player of team.pitchers) {
    const stats = statsSource[player.id];
    if (stats?.type === 'pit') {
      ip3 += stats.ip3;
      er += stats.er;
      k += stats.k;
    }
  }
  return {
    avg: ab > 0 ? h / ab : 0,
    hr,
    sb,
    era: ip3 > 0 ? (er * 27) / ip3 : 0,
    k,
  };
}
