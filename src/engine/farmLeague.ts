// 二軍戦 (ファーム): every club's farm team plays on most of the days its first team does,
// against the farm team of the same day's opponent. Each plate appearance is the first
// team's own (simAB and advBases) on a stream of its own, seeded by the world, the date and
// the clubs: a farm game never moves the season's draws, and it plays the same whichever way
// the season is advanced. Its totals are the club's 二軍成績, kept for the season: they feed
// growth, the CPU's call-ups and a returning player's rehab (リハビリ登板).
import { FARM_BALANCE, FIELD_POSITIONS } from '../data';
import { advBases, simAB } from './atBat';
import { clamp, hashSeed, random, seededRandom, withRandomSource } from './random';
import { calcOVR, effectiveOVR, hasPositionAptitude } from './ratings';
import type { BaseState, ParkFactors, Player, Team, TeamKey, Teams } from './types';

export interface FarmBattingLine {
  type: 'bat';
  g: number;
  pa: number;
  ab: number;
  h: number;
  /** Doubles and triples. */
  d: number;
  t: number;
  hr: number;
  r: number;
  rbi: number;
  bb: number;
  hbp: number;
  k: number;
  sb: number;
  sf: number;
}

export interface FarmPitchingLine {
  type: 'pit';
  g: number;
  gs: number;
  w: number;
  l: number;
  sv: number;
  ip3: number;
  /** Batters faced. */
  bf: number;
  h: number;
  hr: number;
  bb: number;
  k: number;
  r: number;
  er: number;
  /** The last farm outing and the last farm start: the farm rotation rests its arms. */
  last?: string;
  lastStart?: string;
}

export type FarmLine = FarmBattingLine | FarmPitchingLine;
/** A season's 二軍成績, by player id. */
export type FarmStats = Record<string, FarmLine>;

/** The season's farm games so far. */
export interface FarmLedger {
  /** The last date whose farm games have been played (null before the first). */
  through: string | null;
  stats: FarmStats;
}

export const emptyFarmLedger = (): FarmLedger => ({ through: null, stats: {} });

/** A copy a run can write into without touching the state it came from. */
export const copyFarmLedger = (ledger: FarmLedger | null | undefined): FarmLedger =>
  ledger ? { through: ledger.through, stats: { ...ledger.stats } } : emptyFarmLedger();

const NEUTRAL_PARK: ParkFactors = { homeRun: 1, hit: 1 };

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Healthy and in the farm: the players a farm team can field today. */
export const inFarm = (player: Player): boolean =>
  player.activeRoster === false && (player.injuryDays ?? 0) <= 0;

const youthBonus = (player: Player) =>
  player.age <= 22
    ? FARM_BALANCE.youthBonus.age22
    : player.age <= 25
      ? FARM_BALANCE.youthBonus.age25
      : 0;

const emptyBatting = (): FarmBattingLine => ({
  type: 'bat',
  g: 0,
  pa: 0,
  ab: 0,
  h: 0,
  d: 0,
  t: 0,
  hr: 0,
  r: 0,
  rbi: 0,
  bb: 0,
  hbp: 0,
  k: 0,
  sb: 0,
  sf: 0,
});

const emptyPitching = (): FarmPitchingLine => ({
  type: 'pit',
  g: 0,
  gs: 0,
  w: 0,
  l: 0,
  sv: 0,
  ip3: 0,
  bf: 0,
  h: 0,
  hr: 0,
  bb: 0,
  k: 0,
  r: 0,
  er: 0,
});

/** The farm nine: a catcher, then the best of the rest by rank, each given a place. */
function farmNine(team: Team): Player[] {
  const pool = team.fielders.filter(inFarm);
  if (pool.length < FARM_BALANCE.minimumFielders) return [];
  const rank = new Map(
    pool.map((player) => [
      player.id,
      effectiveOVR(player, player.pos) +
        youthBonus(player) +
        random() * FARM_BALANCE.playingTimeSpread +
        ((player.rehabGames ?? 0) > 0 ? 100 : 0),
    ]),
  );
  const ranked = [...pool].sort((a, b) => rank.get(b.id)! - rank.get(a.id)!);
  const catcher = ranked.find((player) => hasPositionAptitude(player, '捕手'));
  const chosen = [...(catcher ? [catcher] : []), ...ranked.filter((player) => player !== catcher)]
    .slice(0, 9)
    .map((player) => ({ ...player }) as Player);
  const open = new Set(chosen);
  if (catcher) {
    chosen[0]!._assignedPos = '捕手';
    open.delete(chosen[0]!);
  }
  for (const position of FIELD_POSITIONS) {
    if (position === '捕手' && catcher) continue;
    let best: Player | null = null;
    for (const player of open)
      if (!best || effectiveOVR(player, position) > effectiveOVR(best, position)) best = player;
    if (!best) break;
    best._assignedPos = position;
    open.delete(best);
  }
  for (const player of open) player._isDH = true;
  const batting = (player: Player) =>
    ((player.p.cf ?? 50) + (player.p.cb ?? 50)) * 0.25 +
    (player.p.pw ?? 50) * 0.3 +
    (player.p.dc ?? 50) * 0.2;
  return chosen.sort((a, b) => batting(b) - batting(a));
}

/** The farm's arms for the day: the starter first, then the bullpen in the order used. */
function farmStaff(team: Team, stats: FarmStats, date: string): Player[] {
  const pool = team.pitchers.filter(inFarm);
  if (pool.length < FARM_BALANCE.minimumPitchers) return [];
  const line = (player: Player) => {
    const entry = stats[player.id];
    return entry?.type === 'pit' ? entry : undefined;
  };
  const restedFor = (player: Player, days: number, start = false) => {
    const last = start ? line(player)?.lastStart : line(player)?.last;
    return !last || daysBetween(last, date) >= days;
  };
  const rehab = (player: Player) => (player.rehabGames ?? 0) > 0;
  const lastStart = (player: Player) => line(player)?.lastStart ?? '';
  const startable = (players: Player[]) =>
    [...players].sort(
      (a, b) =>
        Number(rehab(b) && b.role === '先発') - Number(rehab(a) && a.role === '先発') ||
        lastStart(a).localeCompare(lastStart(b)) ||
        calcOVR(b) + youthBonus(b) - (calcOVR(a) + youthBonus(a)),
    );
  const fresh = pool.filter((player) => restedFor(player, FARM_BALANCE.outingRestDays));
  const starter =
    startable(
      fresh.filter(
        (player) => player.role === '先発' && restedFor(player, FARM_BALANCE.starterRestDays, true),
      ),
    )[0] ??
    startable(fresh)[0] ??
    [...pool].sort((a, b) => (line(a)?.last ?? '').localeCompare(line(b)?.last ?? ''))[0]!;
  // The bullpen: those who did not pitch yesterday, rehab arms first, then by a draw that
  // leans to the young.
  const order = new Map(
    pool.map((player) => [
      player.id,
      (rehab(player) ? 100 : 0) +
        (restedFor(player, 2) ? 10 : 0) +
        youthBonus(player) +
        random() * FARM_BALANCE.playingTimeSpread,
    ]),
  );
  const bullpen = pool
    .filter((player) => player !== starter && restedFor(player, 1))
    .sort((a, b) => order.get(b.id)! - order.get(a.id)!);
  return [starter, ...bullpen];
}

interface Side {
  key: TeamKey;
  lineup: Player[];
  staff: Player[];
  /** Index into staff of the pitcher on the mound. */
  pitcherIndex: number;
  pitches: number;
  /** The starter's pitch limit for the day. */
  limit: number;
  batterIndex: number;
  runs: number;
  catcherLead: number;
  /** Per arm used: outs recorded, and the lead when he came in. */
  outs: Map<string, number>;
  enteredLead: Map<string, number>;
}

interface GameLines {
  batting: Map<string, FarmBattingLine>;
  pitching: Map<string, FarmPitchingLine>;
}

const batLine = (lines: GameLines, id: string) => {
  let entry = lines.batting.get(id);
  if (!entry) lines.batting.set(id, (entry = emptyBatting()));
  return entry;
};

const pitLine = (lines: GameLines, id: string) => {
  let entry = lines.pitching.get(id);
  if (!entry) lines.pitching.set(id, (entry = emptyPitching()));
  return entry;
};

function openSide(team: Team, stats: FarmStats, date: string): Side | null {
  const lineup = farmNine(team);
  const staff = lineup.length ? farmStaff(team, stats, date) : [];
  if (!lineup.length || !staff.length) return null;
  const starter = staff[0]!;
  const pitches = FARM_BALANCE.starterPitches;
  const catcher = lineup.find((player) => player._assignedPos === '捕手');
  return {
    key: team.key,
    lineup,
    staff,
    pitcherIndex: 0,
    pitches: 0,
    limit:
      (starter.rehabGames ?? 0) > 0
        ? pitches.rehab
        : Math.min(pitches.maximum, pitches.base + (starter.p.stam ?? 50) * pitches.perStamina),
    batterIndex: 0,
    runs: 0,
    catcherLead: catcher ? (catcher.p.ld ?? 50) : 50,
    outs: new Map(),
    enteredLead: new Map([[starter.id, 0]]),
  };
}

const pitcherOf = (side: Side) => side.staff[side.pitcherIndex]!;

/** The next arm when the one on the mound is done: the closer for a close ninth. */
function changePitcher(side: Side, inning: number, lead: number) {
  const used = new Set(side.staff.slice(0, side.pitcherIndex + 1).map((player) => player.id));
  const left = side.staff.filter((player) => !used.has(player.id));
  if (!left.length) return;
  const closer =
    inning >= 9 && lead >= 1 && lead <= 3
      ? left.find((player) => player.role === 'クローザー')
      : undefined;
  const next = closer ?? left[0]!;
  const nextIndex = side.staff.indexOf(next);
  // Keep the order: the chosen arm takes the next place in the staff.
  side.staff.splice(nextIndex, 1);
  side.staff.splice(side.pitcherIndex + 1, 0, next);
  side.pitcherIndex += 1;
  side.pitches = 0;
  side.enteredLead.set(next.id, lead);
}

function playHalf(
  batting: Side,
  fielding: Side,
  inning: number,
  isBottom: boolean,
  lines: GameLines,
  decisions: { winner: Map<TeamKey, Player>; loser: Map<TeamKey, Player> },
  homeKey: TeamKey,
  year: number,
) {
  const leadOf = (side: Side) => {
    const other = side === batting ? fielding : batting;
    return side.runs - other.runs;
  };
  // A reliever who finished an inning gives way at the next.
  const current = pitcherOf(fielding);
  if (fielding.pitcherIndex > 0 && (fielding.outs.get(current.id) ?? 0) >= 3)
    changePitcher(fielding, inning, leadOf(fielding));
  let outs = 0;
  let bases: BaseState = [false, false, false];
  const fieldingNine = fielding.lineup;
  while (outs < 3) {
    if (isBottom && inning >= 9 && batting.runs > fielding.runs) return;
    const limit = fielding.pitcherIndex === 0 ? fielding.limit : FARM_BALANCE.relieverPitches;
    if (fielding.pitches >= limit) changePitcher(fielding, inning, leadOf(fielding));
    const arm = pitcherOf(fielding);
    const armLine = pitLine(lines, arm.id);
    // A steal of second by a quick runner.
    const runner = bases[0];
    const steal = FARM_BALANCE.steal;
    if (typeof runner === 'object' && !bases[1]) {
      const speed = runner.p.sp ?? 50;
      if (speed >= steal.minimumSpeed && random() < (speed - 55) / steal.attemptScale) {
        if (random() < steal.baseSuccess + (speed - steal.minimumSpeed) / 100) {
          batLine(lines, runner.id).sb += 1;
          bases = [false, runner, bases[2]];
        } else {
          bases = [false, bases[1], bases[2]];
          outs += 1;
          armLine.ip3 += 1;
          fielding.outs.set(arm.id, (fielding.outs.get(arm.id) ?? 0) + 1);
          continue;
        }
      }
    }
    const batter = batting.lineup[batting.batterIndex % batting.lineup.length]!;
    batting.batterIndex += 1;
    const stamina = clamp(
      100 - (fielding.pitches / Math.max(1, (arm.p.stam ?? 50) * 1.5)) * 100,
      20,
      100,
    );
    const outcome = simAB(
      arm,
      batter,
      {
        pStam: stamina,
        isPinch: Boolean(bases[1] || bases[2]),
        isLead: outs === 0 && !bases[0] && !bases[1] && !bases[2],
        outs,
        bases,
        fieldingLineup: fieldingNine,
        highLeverage: false,
        year,
      },
      fielding.catcherLead,
      0,
      0,
      NEUTRAL_PARK,
      0,
    );
    fielding.pitches += outcome.pc;
    const result = outcome.result;
    const leadBefore = Math.sign(batting.runs - fielding.runs);
    let runs = 0;
    let rbi = 0;
    let outsMade = 0;
    let scorers: Player[] = [];
    let sacrificeFly = false;
    if (result === 'K') outsMade = 1;
    else {
      const advanced = advBases(
        bases,
        result,
        batter,
        outs,
        outcome.battedBall,
        result === 'GO' ? outcome.forceOutAt : undefined,
      );
      bases = advanced.bases;
      runs = advanced.runs;
      scorers = advanced.scorers;
      if (result === 'GO' || result === 'SH') outsMade = 1;
      else if (result === 'FO') {
        outsMade = 1;
        sacrificeFly = runs > 0;
      } else if (result === 'DP') outsMade = 2;
      rbi = result === 'E' || result === 'DP' ? 0 : runs;
    }
    outsMade = Math.min(outsMade, 3 - outs);
    outs += outsMade;
    const line = batLine(lines, batter.id);
    line.pa += 1;
    armLine.bf += 1;
    armLine.ip3 += outsMade;
    fielding.outs.set(arm.id, (fielding.outs.get(arm.id) ?? 0) + outsMade);
    if (result === 'BB') {
      line.bb += 1;
      armLine.bb += 1;
    } else if (result === 'HBP') line.hbp += 1;
    else if (sacrificeFly) line.sf += 1;
    else line.ab += 1;
    if (result === 'K') {
      line.k += 1;
      armLine.k += 1;
    }
    if (result === '1B' || result === '2B' || result === '3B' || result === 'HR') {
      line.h += 1;
      armLine.h += 1;
      if (result === '2B') line.d += 1;
      if (result === '3B') line.t += 1;
      if (result === 'HR') {
        line.hr += 1;
        armLine.hr += 1;
      }
    }
    line.rbi += rbi;
    for (const scorer of scorers) batLine(lines, scorer.id).r += 1;
    if (runs > 0) {
      batting.runs += runs;
      armLine.r += runs;
      if (result !== 'E') armLine.er += runs;
      const leadAfter = Math.sign(batting.runs - fielding.runs);
      if (leadAfter > 0 && leadBefore <= 0) {
        decisions.winner.set(batting.key, pitcherOf(batting));
        decisions.loser.set(fielding.key, arm);
      }
    }
    // A walk-off ends the game at once.
    if (isBottom && inning >= 9 && batting.key === homeKey && batting.runs > fielding.runs) return;
  }
}

/**
 * One farm game between the farm teams of `homeKey` and `awayKey`, on the current random
 * stream (playFarmDay hands it one of its own). Null when either club cannot field one.
 */
function playFarmGame(
  teams: Teams,
  homeKey: TeamKey,
  awayKey: TeamKey,
  stats: FarmStats,
  date: string,
): GameLines | null {
  const home = openSide(teams[homeKey], stats, date);
  const away = home ? openSide(teams[awayKey], stats, date) : null;
  if (!home || !away) return null;
  const lines: GameLines = { batting: new Map(), pitching: new Map() };
  const decisions = { winner: new Map<TeamKey, Player>(), loser: new Map<TeamKey, Player>() };
  const year = Number(date.slice(0, 4));
  let inning = 1;
  for (; inning <= FARM_BALANCE.maxInnings; inning += 1) {
    playHalf(away, home, inning, false, lines, decisions, homeKey, year);
    if (inning >= 9 && home.runs > away.runs) break;
    playHalf(home, away, inning, true, lines, decisions, homeKey, year);
    if (inning >= 9 && home.runs !== away.runs) break;
  }
  // Appearances: every one of the nine, every arm used.
  for (const side of [home, away]) {
    for (const player of side.lineup) batLine(lines, player.id).g += 1;
    side.staff.slice(0, side.pitcherIndex + 1).forEach((player, index) => {
      const line = pitLine(lines, player.id);
      line.g += 1;
      line.last = date;
      if (index === 0) {
        line.gs += 1;
        line.lastStart = date;
      }
    });
  }
  // The decisions: the pitcher of record when the winners took the lead for good, the one
  // who gave it up, and a save for a reliever who closed out a lead of three or less.
  if (home.runs !== away.runs) {
    const [winners, losers] = home.runs > away.runs ? [home, away] : [away, home];
    let winner = decisions.winner.get(winners.key) ?? winners.staff[0]!;
    const starter = winners.staff[0]!;
    if (winner === starter && (winners.outs.get(starter.id) ?? 0) < 15 && winners.pitcherIndex > 0)
      winner = winners.staff[1]!;
    pitLine(lines, winner.id).w += 1;
    const loser = decisions.loser.get(losers.key) ?? losers.staff[0]!;
    pitLine(lines, loser.id).l += 1;
    const finisher = pitcherOf(winners);
    const entered = winners.enteredLead.get(finisher.id) ?? 0;
    if (
      finisher !== winner &&
      winners.pitcherIndex > 0 &&
      entered >= 1 &&
      entered <= 3 &&
      (winners.outs.get(finisher.id) ?? 0) >= 3
    )
      pitLine(lines, finisher.id).sv += 1;
  }
  return lines;
}

function addBatting(into: FarmBattingLine, line: FarmBattingLine): FarmBattingLine {
  return {
    type: 'bat',
    g: into.g + line.g,
    pa: into.pa + line.pa,
    ab: into.ab + line.ab,
    h: into.h + line.h,
    d: into.d + line.d,
    t: into.t + line.t,
    hr: into.hr + line.hr,
    r: into.r + line.r,
    rbi: into.rbi + line.rbi,
    bb: into.bb + line.bb,
    hbp: into.hbp + line.hbp,
    k: into.k + line.k,
    sb: into.sb + line.sb,
    sf: into.sf + line.sf,
  };
}

function addPitching(into: FarmPitchingLine, line: FarmPitchingLine): FarmPitchingLine {
  return {
    type: 'pit',
    g: into.g + line.g,
    gs: into.gs + line.gs,
    w: into.w + line.w,
    l: into.l + line.l,
    sv: into.sv + line.sv,
    ip3: into.ip3 + line.ip3,
    bf: into.bf + line.bf,
    h: into.h + line.h,
    hr: into.hr + line.hr,
    bb: into.bb + line.bb,
    k: into.k + line.k,
    r: into.r + line.r,
    er: into.er + line.er,
    ...((line.last ?? into.last) ? { last: line.last ?? into.last } : {}),
    ...((line.lastStart ?? into.lastStart) ? { lastStart: line.lastStart ?? into.lastStart } : {}),
  };
}

/** Whether the farm teams of a day's game play: most days, as the farm calendar is shorter. */
const farmGameSeed = (worldId: string, date: string, homeKey: TeamKey, awayKey: TeamKey) =>
  hashSeed(`farm:${worldId}:${date}:${homeKey}:${awayKey}`);

/**
 * The farm games of `date`, one for each first-team game that day: the ledger takes the
 * lines, and a player in rehab has a game fewer to play. Writes `ledger` and the entries of
 * `teams` in place, as the season loop does with its games. A date already played (on or
 * before `ledger.through`) is left alone, so every way of advancing plays it once.
 */
export function playFarmDay(
  teams: Teams,
  games: ReadonlyArray<{ homeKey: TeamKey; awayKey: TeamKey }>,
  ledger: FarmLedger,
  date: string,
  worldId = '',
): void {
  if (ledger.through && date <= ledger.through) return;
  ledger.through = date;
  const appeared = new Set<string>();
  for (const game of games) {
    const stream = seededRandom(farmGameSeed(worldId, date, game.homeKey, game.awayKey));
    if (stream() >= FARM_BALANCE.playShare) continue;
    const lines = withRandomSource(stream, () =>
      playFarmGame(teams, game.homeKey, game.awayKey, ledger.stats, date),
    );
    if (!lines) continue;
    for (const [id, line] of lines.batting) {
      const before = ledger.stats[id];
      ledger.stats[id] = addBatting(before?.type === 'bat' ? before : emptyBatting(), line);
      if (line.g) appeared.add(id);
    }
    for (const [id, line] of lines.pitching) {
      const before = ledger.stats[id];
      ledger.stats[id] = addPitching(before?.type === 'pit' ? before : emptyPitching(), line);
      if (line.g) appeared.add(id);
    }
  }
  // A game of rehab played.
  for (const key of Object.keys(teams) as TeamKey[]) {
    const team = teams[key];
    const rehabbed = (player: Player) => (player.rehabGames ?? 0) > 0 && appeared.has(player.id);
    if (!team.pitchers.some(rehabbed) && !team.fielders.some(rehabbed)) continue;
    const step = (player: Player): Player => {
      if (!rehabbed(player)) return player;
      const left = (player.rehabGames ?? 0) - 1;
      if (left > 0) return { ...player, rehabGames: left };
      const { rehabGames: _done, ...rest } = player;
      void _done;
      return rest;
    };
    teams[key] = { ...team, pitchers: team.pitchers.map(step), fielders: team.fielders.map(step) };
  }
}

/** The rehab a healed injury calls for, when the player heals in the farm. */
export const rehabGamesFor = (severity: Player['injurySeverity']): number =>
  severity ? FARM_BALANCE.rehabGames[severity] : 0;

/**
 * 昇格スコア for the CPU's call-ups: how much a player's farm line moves his rank for a
 * 一軍 place (0 below the sample FARM_BALANCE.form asks for).
 */
export function farmFormBonus(line: FarmLine | undefined): number {
  const form = FARM_BALANCE.form;
  if (!line) return 0;
  if (line.type === 'bat') {
    if (line.pa < form.minimumPa) return 0;
    const obp = (line.h + line.bb + line.hbp) / Math.max(1, line.ab + line.bb + line.hbp + line.sf);
    const slg = (line.h + line.d + line.t * 2 + line.hr * 3) / Math.max(1, line.ab);
    return clamp((obp + slg - 0.7) * form.opsScale, form.minimum, form.maximum);
  }
  if (line.ip3 < form.minimumOuts) return 0;
  const era = (line.er * 27) / line.ip3;
  return clamp((3.5 - era) * form.eraScale, form.minimum, form.maximum);
}
