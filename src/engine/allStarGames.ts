import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  ALL_STAR_LEAGUE_COLOR,
  ALL_STAR_LEAGUE_LABEL,
  ALL_STAR_LEAGUE_SHORT,
  ALL_STAR_LEAGUES,
  allStarPitcherScore,
  allStarVenues,
  selectAllStarMvp,
  selectAllStars,
  type AllStarGameRecord,
  type AllStarRecord,
  type AllStarSelection,
  type AllStarSelectionInput,
  type AllStarTeamRecord,
} from './allStar';
import { teamStrategyFor, type TeamStrategy } from './aiStrategy';
import { buildGameBoxScore, type BatterLine } from './boxScore';
import { assignDecisions, closeAppearance, openAppearance, simHalf } from './game';
import { buildPlayLog, type GamePlayLog } from './playLog';
import { seededRandom, withRandomSource } from './random';
import { aptitudeFor } from './ratings';
import { accumulateStatsAll } from './stats';
import { earnedRunAverage, onBasePercentage, ops, sluggingPercentage } from './statsFormat';
import type {
  AccumulatedStats,
  BatterStats,
  FieldPosition,
  GameState,
  League,
  PitcherStats,
  Player,
  PlayerStats,
  Side,
  Team,
  TeamKey,
  Teams,
} from './types';

/**
 * The two All-Star games themselves (selection and the record's types are in allStar.ts):
 * the regular engine's half-innings on copies of the selected players, with the starter for
 * two innings and a pitcher an inning after him, every reserve coming off the bench, nine
 * innings and no extra ones. They draw only from their own seeded stream.
 */

/** Nine innings, and a tie after them stands. */
const ALL_STAR_INNINGS = 9;

const batting = (line: PlayerStats | undefined): BatterStats | null =>
  line?.type === 'bat' ? line : null;
const pitching = (line: PlayerStats | undefined): PitcherStats | null =>
  line?.type === 'pit' ? line : null;

/** A copy of a selected player for the game: rested and on the bench, his club's real
 * player untouched. */
const forGame = (player: Player): Player => ({
  ...player,
  fatigue: 0,
  consecutivePitchingGames: 0,
  injuryDays: 0,
  activeRoster: true,
  _assignedPos: undefined,
  _isDH: undefined,
});

interface SideSetup {
  league: League;
  team: Team;
  /** Batting order: the fan-vote starter in each slot and who replaces him. */
  slots: Array<{ starter: Player; sub: Player | null; position: FieldPosition | 'DH' }>;
  /** The pitcher planned for each of the nine innings (an id repeated when he stays on). */
  pitchingPlan: string[];
  /** The plan's arms in order, to fall back on when a planned one has already pitched. */
  pitchingOrder: string[];
}

const placed = (player: Player, position: FieldPosition | 'DH'): Player =>
  position === 'DH'
    ? { ...player, _assignedPos: undefined, _isDH: true }
    : { ...player, _assignedPos: position, _isDH: undefined };

/** Fit players to positions, hardest first, each to the open spot he plays best. */
function assignPositions(
  players: Player[],
  positions: Array<FieldPosition | 'DH'>,
): Map<FieldPosition | 'DH', Player> {
  const order: Array<FieldPosition | 'DH'> = [
    '捕手',
    '遊撃手',
    '二塁手',
    '中堅手',
    '三塁手',
    '一塁手',
    '左翼手',
    '右翼手',
    'DH',
  ];
  const remaining = [...players];
  const result = new Map<FieldPosition | 'DH', Player>();
  for (const position of order) {
    if (!positions.includes(position) || !remaining.length) continue;
    const fit = (player: Player) =>
      position === 'DH' ? -(player.pos === '捕手' ? 1 : 0) : aptitudeFor(player, position);
    remaining.sort(
      (first, second) => fit(second) - fit(first) || first.id.localeCompare(second.id),
    );
    result.set(position, remaining.shift() as Player);
  }
  return result;
}

/** The starters' batting order from their first half: power fourth, the best bat third, the
 * best on-base hitter with speed first, contact second, then the rest by OPS. */
function battingOrder(players: Player[], stats: AccumulatedStats): Player[] {
  const value = (player: Player, kind: 'obp' | 'slg' | 'ops') => {
    const bat = batting(stats[player.id]);
    if (bat && bat.pa >= 50) {
      if (kind === 'obp') return onBasePercentage(bat) ?? 0;
      if (kind === 'slg') return sluggingPercentage(bat) ?? 0;
      return ops(bat) ?? 0;
    }
    const contact = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
    const obp = 0.25 + contact * 0.0012 + (player.p.dc ?? 50) * 0.0005;
    const slg = 0.3 + (player.p.pw ?? 50) * 0.0025;
    return kind === 'obp' ? obp : kind === 'slg' ? slg : obp + slg;
  };
  const speed = (player: Player) => (player.p.sp ?? 50) / 1000;
  const remaining = [...players];
  const take = (score: (player: Player) => number): Player | undefined => {
    remaining.sort(
      (first, second) => score(second) - score(first) || first.id.localeCompare(second.id),
    );
    return remaining.shift();
  };
  const cleanup = take((player) => value(player, 'slg'));
  const third = take((player) => value(player, 'ops'));
  const leadoff = take((player) => value(player, 'obp') + speed(player));
  const second = take((player) => value(player, 'obp'));
  const rest = [...remaining].sort(
    (first, second) =>
      value(second, 'ops') - value(first, 'ops') || first.id.localeCompare(second.id),
  );
  return [leadoff, second, third, cleanup, ...rest].filter(
    (player): player is Player => player !== undefined,
  );
}

/** Pitchers per game: the starter for two innings, then one inning each. */
function pitchingPlans(
  pitchers: Array<{ player: Player; score: number }>,
): Array<{ plan: string[]; order: string[] }> {
  const starters = pitchers
    .filter((entry) => entry.player.role === '先発')
    .sort(
      (first, second) =>
        second.score - first.score || first.player.id.localeCompare(second.player.id),
    );
  const relievers = pitchers
    .filter((entry) => entry.player.role !== '先発')
    .sort(
      (first, second) =>
        Number(second.player.role === 'クローザー') - Number(first.player.role === 'クローザー') ||
        second.score - first.score ||
        first.player.id.localeCompare(second.player.id),
    );
  const openers = [...starters, ...relievers].slice(0, 2).map((entry) => entry.player.id);
  const late = relievers
    .filter((entry) => !openers.includes(entry.player.id))
    .slice(0, 3)
    .map((entry) => entry.player.id);
  const middle = [...starters, ...relievers]
    .map((entry) => entry.player.id)
    .filter((id) => !openers.includes(id) && !late.includes(id));
  return [0, 1].map((game) => {
    // The middle innings alternate between the games, so everyone pitches once.
    const own = middle.filter((_, index) => index % 2 === game);
    const closing = game === 0 ? [late[2], late[1], late[0]] : [late[1], late[2], late[0]];
    const opener = openers[game] ?? openers[0] ?? middle[0] ?? '';
    const innings = [opener, opener, own[0], own[1], own[2], own[3], ...closing];
    // A slot with nobody left keeps the previous inning's pitcher on.
    const plan: string[] = [];
    for (let inning = 0; inning < ALL_STAR_INNINGS; inning += 1)
      plan.push(innings[inning] ?? plan[inning - 1] ?? opener);
    return { plan, order: [...new Set([...plan, ...own.slice(4)])] };
  });
}

function sideSetup(
  league: League,
  record: AllStarTeamRecord,
  teams: Teams,
  stats: AccumulatedStats,
  venue: TeamKey,
): SideSetup[] {
  const players = new Map<string, Player>();
  for (const team of Object.values(teams))
    for (const player of [...team.fielders, ...team.pitchers]) players.set(player.id, player);
  const resolved = record.roster
    .map((entry) => ({ entry, player: players.get(entry.playerId) }))
    .filter((item): item is { entry: AllStarSelection; player: Player } => Boolean(item.player));
  const fielders = resolved.filter((item) => !item.entry.isPitcher);
  const pitchers = resolved.filter((item) => item.entry.isPitcher);
  const starters = fielders.filter((item) => item.entry.kind === 'fan').map((item) => item.player);
  const reserves = fielders.filter((item) => item.entry.kind !== 'fan').map((item) => item.player);
  const positions: Array<FieldPosition | 'DH'> = [
    '捕手',
    '一塁手',
    '二塁手',
    '三塁手',
    '遊撃手',
    '左翼手',
    '中堅手',
    '右翼手',
    'DH',
  ];
  // The DH ballot's winner bats DH; everyone else takes the field.
  const dh = fielders.find((item) => item.entry.position === '指名打者')?.player;
  const fieldStarters = assignPositions(
    starters.filter((player) => player !== dh),
    positions.filter((position) => position !== 'DH'),
  );
  if (dh) fieldStarters.set('DH', dh);
  const subs = assignPositions(reserves, [...fieldStarters.keys()]);
  const order = battingOrder([...fieldStarters.values()], stats);
  const positionOf = new Map([...fieldStarters].map(([position, player]) => [player.id, position]));
  const slots = order.map((starter) => {
    const position = positionOf.get(starter.id) ?? 'DH';
    const sub = subs.get(position);
    return {
      starter: placed(forGame(starter), position),
      sub: sub ? placed(forGame(sub), position) : null,
      position,
    };
  });
  const staff = pitchers.map((item) => ({
    player: forGame(item.player),
    score: allStarPitcherScore(stats[item.player.id], item.player.role),
  }));
  const plans = pitchingPlans(staff);
  const key = (league === 'central' ? CENTRAL[0] : PACIFIC[0]) as TeamKey;
  const team: Team = {
    ...TINFO[key],
    n: `${ALL_STAR_LEAGUE_LABEL[league]}選抜`,
    ab: ALL_STAR_LEAGUE_SHORT[league],
    c: ALL_STAR_LEAGUE_COLOR[league],
    park: TINFO[venue].park,
    key,
    fielders: fielders.map((item) => forGame(item.player)),
    pitchers: staff.map((entry) => entry.player),
    rotSize: 6,
  };
  return plans.map(({ plan, order: pitchingOrder }) => ({
    league,
    team,
    slots,
    pitchingPlan: plan,
    pitchingOrder,
  }));
}

/** Managers who empty the bench: few bunts, the usual steals, the bullpen as planned. */
function allStarStrategy(teamKey: TeamKey): TeamStrategy {
  return {
    ...teamStrategyFor(teamKey),
    philosophy: 'balanced',
    lineupPhilosophy: 'traditional',
    buntAggression: 0.35,
    stealAggression: 1,
    bullpenAggression: 1,
  };
}

const plateAppearancesIn = (gameState: GameState, playerId: string): number =>
  gameState.atBatLog.filter(
    (entry) => entry.batterId === playerId && entry.result !== 'SB' && entry.result !== 'CS',
  ).length;

/** Before a side bats: a starter with two trips to the plate (from the fourth inning), or
 * any still in by the sixth, makes way for his replacement. */
function substitute(gameState: GameState, side: Side, setup: SideSetup, inning: number): void {
  if (inning < 3) return;
  setup.slots.forEach((slot, index) => {
    const current = gameState.lineups[side][index];
    if (!slot.sub || !current || current.id !== slot.starter.id) return;
    if (inning >= 5 || plateAppearancesIn(gameState, slot.starter.id) >= 2)
      gameState.lineups[side][index] = slot.sub;
  });
}

/** Before a side takes the field: the inning's planned pitcher comes in, or the next
 * planned one who has not pitched yet; with nobody left the pitcher stays on. */
function followPitchingPlan(
  gameState: GameState,
  side: Side,
  setup: SideSetup,
  inning: number,
): void {
  const current = gameState.curP[side];
  const planned = setup.pitchingPlan[inning];
  if (!planned || planned === current.id) return;
  const used = gameState.usedR[side];
  const upcoming = [...setup.pitchingPlan.slice(inning), ...setup.pitchingOrder];
  const nextId = upcoming.find((id) => !used.has(id));
  const next = nextId ? setup.team.pitchers.find((pitcher) => pitcher.id === nextId) : undefined;
  if (!next) return;
  const score = { ...gameState.score };
  gameState.changes.push({
    inning: inning + 1,
    isBot: side === 'away',
    pitcher: next.name,
    side,
  });
  closeAppearance(gameState, side, score);
  openAppearance(gameState, side, next, inning + 1, 0, 0, score);
  gameState.curP[side] = next;
  gameState.usedR[side].add(next.id);
  gameState.pc[side] = 0;
  gameState.managementLog?.push({
    teamKey: gameState.teams[side].key,
    inning: inning + 1,
    playIndex: 0,
    type: 'pitchingChange',
    playerId: next.id,
    playerName: next.name,
    attempted: true,
    scoreDifference: side === 'home' ? score.home - score.away : score.away - score.home,
    outs: 0,
    bases: [false, false, false],
    reason: 'オールスターの継投（1イニングずつ）',
    runsAtDecision: 0,
  });
}

function playGame(
  home: SideSetup,
  away: SideSetup,
  venue: TeamKey,
  stats: AccumulatedStats,
): GameState {
  const homeStarter = home.team.pitchers.find((pitcher) => pitcher.id === home.pitchingPlan[0]);
  const awayStarter = away.team.pitchers.find((pitcher) => pitcher.id === away.pitchingPlan[0]);
  if (!homeStarter || !awayStarter) throw new Error('An All-Star team has no pitcher.');
  const gameState: GameState = {
    stage: 'regular',
    teams: { home: home.team, away: away.team },
    lineups: {
      home: home.slots.map((slot) => slot.starter),
      away: away.slots.map((slot) => slot.starter),
    },
    park: TINFO[venue].park,
    matchupCounts: {},
    score: { home: 0, away: 0 },
    innings: [],
    atBatLog: [],
    changes: [],
    curP: { home: homeStarter, away: awayStarter },
    pc: { home: 0, away: 0 },
    batIdx: { home: 0, away: 0 },
    usedR: { home: new Set([homeStarter.id]), away: new Set([awayStarter.id]) },
    starterH: homeStarter,
    starterA: awayStarter,
    appearances: [],
    scoringSequence: [],
    managementLog: [],
    postGameEvents: { awakenings: [], injuries: [] },
  };
  openAppearance(gameState, 'home', homeStarter, 1, 0, 0);
  openAppearance(gameState, 'away', awayStarter, 1, 0, 0);
  const management = (fielding: SideSetup) => ({
    battingStrategy: allStarStrategy(fielding === home ? away.team.key : home.team.key),
    fieldingStrategy: allStarStrategy(fielding.team.key),
    // The planned ninth and eighth: the engine's late-inning closer rule then follows the plan.
    closerPriority: [fielding.pitchingPlan[8], fielding.pitchingPlan[7]].filter(
      (id): id is string => Boolean(id),
    ),
    bullpenPriority: fielding.pitchingOrder,
  });
  // Nine innings and no extra ones: a tie after nine stands.
  for (let inning = 0; inning < ALL_STAR_INNINGS; inning += 1) {
    const inningScore = { home: 0, away: 0 };
    substitute(gameState, 'away', away, inning);
    followPitchingPlan(gameState, 'home', home, inning);
    const top = simHalf(gameState, 'away', inning, stats, management(home));
    inningScore.away = top.runs;
    gameState.score.away += top.runs;
    gameState.atBatLog.push(...top.atBats);
    if (inning >= ALL_STAR_INNINGS - 1 && gameState.score.home > gameState.score.away) {
      gameState.innings.push(inningScore);
      break;
    }
    substitute(gameState, 'home', home, inning);
    followPitchingPlan(gameState, 'away', away, inning);
    const bottom = simHalf(gameState, 'home', inning, stats, management(away));
    inningScore.home = bottom.runs;
    gameState.score.home += bottom.runs;
    gameState.atBatLog.push(...bottom.atBats);
    gameState.innings.push(inningScore);
  }
  if (gameState.score.home === gameState.score.away) {
    gameState.winnerPitcherId = null;
    gameState.loserPitcherId = null;
    gameState.savePitcherId = null;
    gameState.holdPitcherIds = [];
    gameState.blownSavePitcherIds = [];
  } else {
    closeAppearance(gameState, 'home');
    closeAppearance(gameState, 'away');
    assignDecisions(gameState);
  }
  return gameState;
}

// ---------------------------------------------------------------------------------------
// The record of a game

const emptyBatterLine = (
  player: Player,
  teamKey: TeamKey,
  battingOrder: number,
  position: BatterLine['position'],
  season: BatterStats | null,
): BatterLine => ({
  playerId: player.id,
  name: player.name,
  teamKey,
  battingOrder,
  position,
  ab: 0,
  r: 0,
  h: 0,
  d: 0,
  t: 0,
  hr: 0,
  rbi: 0,
  bb: 0,
  hbp: 0,
  k: 0,
  sb: 0,
  cs: 0,
  sh: 0,
  sf: 0,
  gdp: 0,
  e: 0,
  seasonAvgAfter: season && season.ab > 0 ? season.h / season.ab : 0,
  seasonHrAfter: season?.hr ?? 0,
  seasonRbiAfter: season?.rbi ?? 0,
});

/** Batting lines for everyone who played, in batting-order slots (starter, then his
 * replacement). The 今季 columns stay at the first half: the game is not part of it. */
function batterLines(
  gameState: GameState,
  setups: Record<Side, SideSetup>,
  clubs: Map<string, TeamKey>,
  stats: AccumulatedStats,
): BatterLine[] {
  const game = accumulateStatsAll(gameState, {});
  const lines: BatterLine[] = [];
  for (const side of ['away', 'home'] as const) {
    const entered = new Set(gameState.lineups[side].map((player) => player.id));
    setups[side].slots.forEach((slot, index) => {
      const occupants = [slot.starter, ...(slot.sub && entered.has(slot.sub.id) ? [slot.sub] : [])];
      for (const player of occupants) {
        const line = emptyBatterLine(
          player,
          clubs.get(player.id) ?? setups[side].team.key,
          index + 1,
          player._isDH ? 'DH' : (player._assignedPos ?? player.pos ?? null),
          batting(stats[player.id]),
        );
        const played = batting(game[player.id]);
        if (played) {
          Object.assign(line, {
            ab: played.ab,
            r: played.r,
            h: played.h,
            d: played.d,
            t: played.t,
            hr: played.hr,
            rbi: played.rbi,
            bb: played.bb,
            hbp: played.hbp,
            k: played.k,
            sb: played.sb,
            cs: played.cs,
            sh: played.bnt,
            sf: played.sf,
            gdp: played.gdp,
            e: played.e,
          });
        }
        lines.push(line);
      }
    });
  }
  return lines;
}

const resultLabel = (rbi: number): string =>
  rbi >= 4 ? '満塁本塁打' : rbi > 1 ? `${rbi}ラン本塁打` : 'ソロ本塁打';

function highlights(gameState: GameState, clubs: Map<string, TeamKey>): string[] {
  return gameState.atBatLog
    .filter((entry) => entry.result === 'HR')
    .map((entry) => {
      const club = clubs.get(entry.batterId);
      return `${entry.inning}回${entry.isBot ? '裏' : '表'} ${entry.batter}${club ? `（${TINFO[club].press}）` : ''}の${resultLabel(entry.rbi)}`;
    });
}

function gameRecord(
  gameState: GameState,
  number: number,
  date: string,
  venue: TeamKey,
  setups: Record<Side, SideSetup>,
  clubs: Map<string, TeamKey>,
  stats: AccumulatedStats,
  year: number,
): AllStarGameRecord {
  // The box score's counts (innings, hits, errors, pitching lines); its 今季 columns and
  // headline are the season's and are replaced.
  const box = buildGameBoxScore(gameState, `all-star-${year}-${number}`, date, year, stats);
  const pitcherLines = box.pitcherLines.map((line) => {
    const season = pitching(stats[line.playerId]);
    return {
      ...line,
      teamKey: clubs.get(line.playerId) ?? line.teamKey,
      seasonWAfter: season?.w ?? 0,
      seasonLAfter: season?.l ?? 0,
      seasonSvAfter: season?.sv ?? 0,
      seasonHldAfter: season?.hld ?? 0,
      seasonEraAfter: season ? (earnedRunAverage(season) ?? 0) : 0,
    };
  });
  const decisionText = (label: string, playerId: string | null | undefined) => {
    const line = pitcherLines.find((candidate) => candidate.playerId === playerId);
    return line ? `${label}：${line.name}（${TINFO[line.teamKey].press}）` : null;
  };
  const record: AllStarGameRecord = {
    number,
    date,
    venue,
    home: setups.home.league,
    away: setups.away.league,
    homeScore: box.homeScore,
    awayScore: box.awayScore,
    homeHits: box.homeHits,
    awayHits: box.awayHits,
    homeErrors: box.homeErrors,
    awayErrors: box.awayErrors,
    innings: box.innings,
    decisions: {
      winnerId: gameState.winnerPitcherId ?? null,
      winnerText: decisionText('勝', gameState.winnerPitcherId),
      loserId: gameState.loserPitcherId ?? null,
      loserText: decisionText('敗', gameState.loserPitcherId),
      saveId: gameState.savePitcherId ?? null,
      saveText: decisionText('S', gameState.savePitcherId),
    },
    batterLines: batterLines(gameState, setups, clubs, stats),
    pitcherLines,
    highlights: highlights(gameState, clubs),
    mvp: null,
  };
  record.mvp = selectAllStarMvp(record);
  return record;
}

export interface AllStarInput extends AllStarSelectionInput {
  /** The games' own stream: the same world and year always play the same games. */
  seed: number;
  dates: [string, string];
  /** 8a: each game's play-by-play, to watch it (the record keeps only the box score). */
  onPlayLog?(log: GamePlayLog): void;
}

/**
 * Choose the teams and play both games. Selection is deterministic; the games draw only
 * from their own stream, and the main one is handed back where it was.
 */
export function playAllStar(input: AllStarInput): AllStarRecord {
  const leagues = selectAllStars(input);
  // Each player's club when he was selected, for his lines in the box score.
  const clubs = new Map<string, TeamKey>(
    ALL_STAR_LEAGUES.flatMap((league) =>
      leagues[league].roster.map((entry): [string, TeamKey] => [entry.playerId, entry.teamKey]),
    ),
  );
  const games = withRandomSource(seededRandom(input.seed), () =>
    allStarVenues(input.year).map(({ venue, home }, index) => {
      const away: League = home === 'central' ? 'pacific' : 'central';
      const homeSetup = sideSetup(home, leagues[home], input.teams, input.stats, venue)[index];
      const awaySetup = sideSetup(away, leagues[away], input.teams, input.stats, venue)[index];
      if (!homeSetup || !awaySetup) throw new Error('An All-Star team could not be set up.');
      const setups = { home: homeSetup, away: awaySetup };
      const gameState = playGame(homeSetup, awaySetup, venue, input.stats);
      if (input.onPlayLog) {
        const label = ({ team }: SideSetup) => ({ n: team.n, ab: team.ab, c: team.c });
        input.onPlayLog({
          ...buildPlayLog(
            `all-star-${input.year}-${index + 1}`,
            input.dates[index] ?? input.dates[0],
            gameState,
          ),
          teamLabels: {
            [homeSetup.team.key]: label(homeSetup),
            [awaySetup.team.key]: label(awaySetup),
          },
        });
      }
      return gameRecord(
        gameState,
        index + 1,
        input.dates[index] ?? input.dates[0],
        venue,
        setups,
        clubs,
        input.stats,
        input.year,
      );
    }),
  );
  return { year: input.year, leagues, games };
}
