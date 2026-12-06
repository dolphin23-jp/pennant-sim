import { CENTRAL, PACIFIC, TINFO } from '../data';
import type { BatterLine, GameDecisions, PitcherLine } from './boxScore';
import { seasonOpeningPopularity } from './popularity';
import { clamp, hashSeed } from './random';
import { addDays } from './season';
import { inningsText, ops } from './statsFormat';
import type {
  AccumulatedStats,
  BatterStats,
  FieldPosition,
  League,
  PitcherRole,
  PitcherStats,
  Player,
  PlayerStats,
  ScheduleGame,
  TeamKey,
  Teams,
} from './types';

/**
 * The All-Star game (オールスターゲーム): two games between the leagues in the mid-July break.
 *
 * The starting nine of each league are chosen by a fan vote that follows popularity; the
 * rest of the 31 are the players' and the manager's picks by first-half performance, with at
 * least one player from every club. Selection draws nothing at random. The games
 * (allStarGames.ts) are played with the regular engine on a stream of their own (seeded by
 * the world and the year) on copies of the players, so the season's random draws, rosters, fatigue and statistics are
 * exactly what they would have been without them. Nothing here enters season, career or
 * yearly records: the games keep their own small record.
 */

export const ALL_STAR_LEAGUES: readonly League[] = ['central', 'pacific'];
export const ALL_STAR_LEAGUE_LABEL: Record<League, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
};
export const ALL_STAR_LEAGUE_SHORT: Record<League, string> = { central: 'セ', pacific: 'パ' };
/** Colors for the two sides on a scoreboard (the leagues have no club color of their own). */
export const ALL_STAR_LEAGUE_COLOR: Record<League, string> = {
  central: '#2e7d32',
  pacific: '#1565c0',
};

/** Fan-vote ballots: the eight positions, the three outfielders together, and the DH. */
export const ALL_STAR_BALLOT_CATEGORIES = [
  '捕手',
  '一塁手',
  '二塁手',
  '三塁手',
  '遊撃手',
  '外野手',
  '指名打者',
] as const;
export type AllStarBallotCategory = (typeof ALL_STAR_BALLOT_CATEGORIES)[number];

export type AllStarSelectionKind = 'fan' | 'players' | 'manager';
export const ALL_STAR_SELECTION_LABEL: Record<AllStarSelectionKind, string> = {
  fan: 'ファン投票',
  players: '選手間投票',
  manager: '監督推薦',
};

/** Where a selected player was picked: his ballot, his position, or his pitching role. */
export type AllStarPosition = AllStarBallotCategory | FieldPosition | PitcherRole;

export interface AllStarBallotEntry {
  playerId: string;
  name: string;
  teamKey: TeamKey;
  votes: number;
}

export interface AllStarBallot {
  category: AllStarBallotCategory;
  /** How many of the leaders are elected (three outfielders, one everywhere else). */
  winners: number;
  /** The leaders, most votes first. */
  entries: AllStarBallotEntry[];
}

export interface AllStarSelection {
  playerId: string;
  name: string;
  /** His club when he was selected. */
  teamKey: TeamKey;
  kind: AllStarSelectionKind;
  position: AllStarPosition;
  isPitcher: boolean;
  /** Fan votes, for the fan-vote winners. */
  votes?: number;
}

export interface AllStarTeamRecord {
  ballot: AllStarBallot[];
  /** Fan-vote winners, then the players' and the manager's picks; fielders before pitchers. */
  roster: AllStarSelection[];
}

export interface AllStarMvp {
  playerId: string;
  name: string;
  teamKey: TeamKey;
  league: League;
  /** His line in the game, such as 「3打数2安打1本塁打3打点」. */
  summary: string;
}

export interface AllStarGameRecord {
  /** 1 or 2. */
  number: number;
  date: string;
  /** The club whose park hosted the game. */
  venue: TeamKey;
  home: League;
  away: League;
  homeScore: number;
  awayScore: number;
  homeHits: number;
  awayHits: number;
  homeErrors: number;
  awayErrors: number;
  innings: Array<{ home: number | null; away: number | null }>;
  decisions: GameDecisions;
  /** Every player who appeared; `teamKey` is his own club, so his league is his side. */
  batterLines: BatterLine[];
  pitcherLines: PitcherLine[];
  /** The home runs, in the order they were hit. */
  highlights: string[];
  mvp: AllStarMvp | null;
}

export interface AllStarRecord {
  year: number;
  leagues: Record<League, AllStarTeamRecord>;
  games: AllStarGameRecord[];
}

export const ALL_STAR_ROSTER = { fielders: 18, pitchers: 13 } as const;
/** The shortest midsummer gap in the calendar taken for the break. */
const MINIMUM_BREAK_DAYS = 4;

export const leagueOfTeam = (teamKey: TeamKey): League => TINFO[teamKey].lg;

export function allStarPositionLabel(position: AllStarPosition): string {
  if (position === 'リリーフ') return '中継ぎ';
  if (position === 'クローザー') return '抑え';
  return position;
}

// ---------------------------------------------------------------------------------------
// Calendar

export interface AllStarBreak {
  /** The last scheduled day of the first half and the first of the second. */
  firstHalfEnd: string;
  secondHalfStart: string;
  /** The two games, on the second and third days of the break. */
  gameDates: [string, string];
}

const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/**
 * The All-Star break of a season: the longest midsummer stretch with no game scheduled
 * (generateSchedule leaves nine days or more after 交流戦). Read from each game's original
 * date, so a rained-out game moved later never shifts it. Null for a calendar without one.
 */
export function allStarBreak(schedule: readonly ScheduleGame[]): AllStarBreak | null {
  const dates = [...new Set(schedule.map((game) => game.originalDate ?? game.date))].sort();
  let best: { from: string; to: string; days: number } | null = null;
  for (let index = 1; index < dates.length; index += 1) {
    const from = dates[index - 1] as string;
    const to = dates[index] as string;
    const month = Number(from.slice(5, 7));
    if (month < 6 || month > 8) continue;
    const days = dayNumber(to) - dayNumber(from) - 1;
    if (days >= MINIMUM_BREAK_DAYS && (!best || days > best.days)) best = { from, to, days };
  }
  if (!best) return null;
  return {
    firstHalfEnd: best.from,
    secondHalfStart: best.to,
    gameDates: [addDays(best.from, 2), addDays(best.from, 3)],
  };
}

/** Where the two games are played: the leagues take turns opening, and each league's parks
 * take turns hosting. The host league bats last. */
export function allStarVenues(year: number): Array<{ venue: TeamKey; home: League }> {
  const first: League = year % 2 === 0 ? 'central' : 'pacific';
  const second: League = first === 'central' ? 'pacific' : 'central';
  const turn = Math.floor(year / 2);
  const club = (league: League, offset: number): TeamKey =>
    (league === 'central' ? CENTRAL : PACIFIC)[(turn + offset) % 6] as TeamKey;
  return [
    { venue: club(first, 0), home: first },
    { venue: club(second, 3), home: second },
  ];
}

// ---------------------------------------------------------------------------------------
// Selection

const isHealthy = (player: Player): boolean => (player.injuryDays ?? 0) <= 0;
const batting = (line: PlayerStats | undefined): BatterStats | null =>
  line?.type === 'bat' ? line : null;
const pitching = (line: PlayerStats | undefined): PitcherStats | null =>
  line?.type === 'pit' ? line : null;
const unitHash = (text: string): number => (hashSeed(text) % 10_000) / 10_000;
const OUTFIELD: readonly FieldPosition[] = ['左翼手', '中堅手', '右翼手'];

/**
 * A fielder's fan votes: mostly his popularity (stars draw votes whatever their form), up
 * to 12% more or less for his first half at the plate, and a fixed spread of 3% from his id
 * and the year. No random draw: the same league gives the same count.
 */
export function allStarVotes(player: Player, line: PlayerStats | undefined, year: number): number {
  // The name the player brought into the season, however it was advanced; the first half's
  // own moments speak through the form below.
  const popularity = seasonOpeningPopularity(player, year);
  const bat = batting(line);
  const form = bat && bat.pa >= 30 ? clamp(((ops(bat) ?? 0.7) - 0.7) / 0.25, -1, 1) : 0;
  const spread = 0.97 + unitHash(`all-star-votes:${year}:${player.id}`) * 0.06;
  return Math.round(
    (popularity * popularity * 55 + popularity * 900 + 3000) * (1 + 0.12 * form) * spread,
  );
}

/** A hitter's first half: OPS regressed toward the league's on small samples, plus power
 * and speed. */
function batterScore(line: PlayerStats | undefined): number {
  const bat = batting(line);
  if (!bat || bat.pa <= 0) return 0;
  const value = ((ops(bat) ?? 0) * bat.pa + 0.66 * 120) / (bat.pa + 120);
  return value * 1000 + bat.hr * 2 + bat.sb;
}

/** A pitcher's first half: ERA regressed over twenty innings, plus wins, saves, holds and
 * strikeouts. */
export function allStarPitcherScore(
  line: PlayerStats | undefined,
  role: PitcherRole | undefined,
): number {
  const pit = pitching(line);
  if (!pit || pit.ip3 <= 0) return 0;
  const era = (pit.er * 27 + 3.6 * 60) / (pit.ip3 + 60);
  const base = (4.5 - era) * 30 + pit.k * 0.08;
  return role === '先発'
    ? base + pit.w * 2 + pit.ip3 * 0.05
    : base + pit.sv * 1.2 + pit.hld * 0.8 + pit.ip3 * 0.05;
}

interface Candidate {
  player: Player;
  teamKey: TeamKey;
  line: PlayerStats | undefined;
}

const byScoreThenId =
  <T extends Candidate>(score: (candidate: T) => number) =>
  (first: T, second: T): number =>
    score(second) - score(first) || first.player.id.localeCompare(second.player.id);

/** Everyone a league could pick: healthy players on its six rosters. */
function leagueCandidates(teams: Teams, stats: AccumulatedStats, league: League) {
  const fielders: Candidate[] = [];
  const pitchers: Candidate[] = [];
  for (const teamKey of league === 'central' ? CENTRAL : PACIFIC) {
    const team = teams[teamKey];
    if (!team) continue;
    for (const player of team.fielders)
      if (isHealthy(player)) fielders.push({ player, teamKey, line: stats[player.id] });
    for (const player of team.pitchers)
      if (isHealthy(player)) pitchers.push({ player, teamKey, line: stats[player.id] });
  }
  return { fielders, pitchers };
}

const plateAppearances = (candidate: Candidate): number => batting(candidate.line)?.pa ?? 0;
const outsPitched = (candidate: Candidate): number => pitching(candidate.line)?.ip3 ?? 0;

/** The candidates meeting the playing-time bar, or the whole group when nobody does. */
function withPlayingTime<T>(group: T[], qualifies: (candidate: T) => boolean): T[] {
  const qualified = group.filter(qualifies);
  return qualified.length ? qualified : group;
}

const inCategory = (candidate: Candidate, category: AllStarBallotCategory): boolean =>
  category === '外野手'
    ? OUTFIELD.includes(candidate.player.pos as FieldPosition)
    : category === '指名打者'
      ? true
      : candidate.player.pos === category;

export interface AllStarSelectionInput {
  year: number;
  teams: Teams;
  /** The season so far (the first half, at the break). */
  stats: AccumulatedStats;
  /** Games each club has played, for the playing-time bars. */
  teamGames: number;
}

/**
 * Each league's fan vote: the healthy regulars (plate appearances at least the club's games)
 * on each ballot, ranked by allStarVotes. The DH ballot is everyone not elected at his own
 * position. Ties go to the more popular player, then by id.
 */
export function allStarBallots(input: AllStarSelectionInput): Record<League, AllStarBallot[]> {
  const result = {} as Record<League, AllStarBallot[]>;
  for (const league of ALL_STAR_LEAGUES) {
    const { fielders } = leagueCandidates(input.teams, input.stats, league);
    const regulars = fielders.filter(
      (candidate) => plateAppearances(candidate) >= Math.max(20, input.teamGames),
    );
    const votes = new Map(
      fielders.map((candidate) => [
        candidate.player.id,
        allStarVotes(candidate.player, candidate.line, input.year),
      ]),
    );
    const order = byScoreThenId<Candidate>(
      (candidate) =>
        (votes.get(candidate.player.id) ?? 0) * 1000 +
        seasonOpeningPopularity(candidate.player, input.year) / 100,
    );
    const elected = new Set<string>();
    const ballots: AllStarBallot[] = [];
    for (const category of ALL_STAR_BALLOT_CATEGORIES) {
      const winners = category === '外野手' ? 3 : 1;
      const onBallot = (group: Candidate[]) =>
        group.filter(
          (candidate) => inCategory(candidate, category) && !elected.has(candidate.player.id),
        );
      const pool = onBallot(regulars).length ? onBallot(regulars) : onBallot(fielders);
      const ranked = [...pool].sort(order);
      ranked.slice(0, winners).forEach((candidate) => elected.add(candidate.player.id));
      ballots.push({
        category,
        winners,
        entries: ranked.slice(0, winners + 2).map((candidate) => ({
          playerId: candidate.player.id,
          name: candidate.player.name,
          teamKey: candidate.teamKey,
          votes: votes.get(candidate.player.id) ?? 0,
        })),
      });
    }
    result[league] = ballots;
  }
  return result;
}

/**
 * The two 31-man teams. The fan vote names the starting nine; the players pick the best
 * first half at each position (three outfielders) and three starters, three middle relievers
 * and a closer; the manager then gives every club without a player its best one and fills
 * the rest (one more fielder, the pitching staff) by performance.
 */
export function selectAllStars(input: AllStarSelectionInput): Record<League, AllStarTeamRecord> {
  const ballots = allStarBallots(input);
  const result = {} as Record<League, AllStarTeamRecord>;
  for (const league of ALL_STAR_LEAGUES) {
    const { fielders, pitchers } = leagueCandidates(input.teams, input.stats, league);
    const roster: AllStarSelection[] = [];
    const chosen = new Set<string>();
    const add = (
      candidate: Candidate,
      kind: AllStarSelectionKind,
      position: AllStarPosition,
      votes?: number,
    ) => {
      chosen.add(candidate.player.id);
      roster.push({
        playerId: candidate.player.id,
        name: candidate.player.name,
        teamKey: candidate.teamKey,
        kind,
        position,
        isPitcher: candidate.player.isP,
        ...(votes === undefined ? {} : { votes }),
      });
    };
    const byId = new Map(
      [...fielders, ...pitchers].map((candidate) => [candidate.player.id, candidate]),
    );
    for (const ballot of ballots[league])
      for (const entry of ballot.entries.slice(0, ballot.winners)) {
        const candidate = byId.get(entry.playerId);
        if (candidate) add(candidate, 'fan', ballot.category, entry.votes);
      }

    const hitterOrder = byScoreThenId<Candidate>((candidate) => batterScore(candidate.line));
    const pitcherOrder = byScoreThenId<Candidate>((candidate) =>
      allStarPitcherScore(candidate.line, candidate.player.role),
    );
    const hitters = (positions: readonly FieldPosition[] | null) =>
      withPlayingTime(
        fielders.filter(
          (candidate) =>
            !chosen.has(candidate.player.id) &&
            (!positions || positions.includes(candidate.player.pos as FieldPosition)),
        ),
        (candidate) => plateAppearances(candidate) >= input.teamGames * 0.6,
      ).sort(hitterOrder);
    const arms = (roles: readonly PitcherRole[] | null) =>
      withPlayingTime(
        pitchers.filter(
          (candidate) =>
            !chosen.has(candidate.player.id) &&
            (!roles || roles.includes(candidate.player.role as PitcherRole)),
        ),
        (candidate) =>
          outsPitched(candidate) >=
          input.teamGames * (candidate.player.role === '先発' ? 1.2 : 0.3),
      ).sort(pitcherOrder);

    // 選手間投票: the best first half at each position and in each pitching role.
    for (const position of ['捕手', '一塁手', '二塁手', '三塁手', '遊撃手'] as const) {
      const pick = hitters([position])[0];
      if (pick) add(pick, 'players', position);
    }
    for (const pick of hitters(OUTFIELD).slice(0, 3))
      add(pick, 'players', pick.player.pos as FieldPosition);
    for (const [role, count] of [
      ['先発', 3],
      ['リリーフ', 3],
      ['クローザー', 1],
    ] as const)
      for (const pick of arms([role]).slice(0, count)) add(pick, 'players', role);

    // 監督推薦: every club represented, then the rest of the 31 by performance.
    const counts = () => ({
      fielders: roster.filter((entry) => !entry.isPitcher).length,
      pitchers: roster.filter((entry) => entry.isPitcher).length,
    });
    const position = (candidate: Candidate): AllStarPosition =>
      candidate.player.isP
        ? ((candidate.player.role ?? 'リリーフ') as PitcherRole)
        : ((candidate.player.pos ?? '左翼手') as FieldPosition);
    for (const teamKey of league === 'central' ? CENTRAL : PACIFIC) {
      if (roster.some((entry) => entry.teamKey === teamKey)) continue;
      const room = counts();
      const hitterPool = hitters(null);
      const armPool = arms(null);
      const hitter = hitterPool.findIndex((candidate) => candidate.teamKey === teamKey);
      const arm = armPool.findIndex((candidate) => candidate.teamKey === teamKey);
      const hitterRank = hitter < 0 ? Infinity : hitter / Math.max(1, hitterPool.length);
      const armRank = arm < 0 ? Infinity : arm / Math.max(1, armPool.length);
      const hitterRoom = room.fielders < ALL_STAR_ROSTER.fielders;
      const armRoom = room.pitchers < ALL_STAR_ROSTER.pitchers;
      const takeHitter =
        hitter >= 0 && hitterRoom && (!armRoom || arm < 0 || hitterRank <= armRank);
      const pick = takeHitter ? hitterPool[hitter] : armRoom && arm >= 0 ? armPool[arm] : null;
      if (pick) add(pick, 'manager', position(pick));
    }
    while (counts().fielders < ALL_STAR_ROSTER.fielders) {
      const pick = hitters(null)[0];
      if (!pick) break;
      add(pick, 'manager', position(pick));
    }
    while (counts().pitchers < ALL_STAR_ROSTER.pitchers) {
      const pick = arms(null)[0];
      if (!pick) break;
      add(pick, 'manager', position(pick));
    }
    result[league] = {
      ballot: ballots[league],
      roster: [
        ...roster.filter((entry) => !entry.isPitcher),
        ...roster.filter((entry) => entry.isPitcher),
      ],
    };
  }
  return result;
}

// ---------------------------------------------------------------------------------------
// The MVP

interface MvpCandidate {
  playerId: string;
  name: string;
  teamKey: TeamKey;
  score: number;
  rbi: number;
  bases: number;
  order: number;
  summary: string;
}

/** The game's best performance: bases, runs and runs driven in for a hitter; innings,
 * strikeouts and earned runs for a pitcher (the series MVPs' measure). From the winning
 * side when there is one; ties go to more runs driven in, then more bases, then the
 * earlier spot in the order, then by id. */
export function selectAllStarMvp(
  game: Pick<
    AllStarGameRecord,
    'batterLines' | 'pitcherLines' | 'homeScore' | 'awayScore' | 'home' | 'away'
  >,
): AllStarMvp | null {
  const winner =
    game.homeScore > game.awayScore
      ? game.home
      : game.awayScore > game.homeScore
        ? game.away
        : null;
  const candidates = new Map<string, MvpCandidate>();
  for (const line of game.batterLines) {
    if (winner && leagueOfTeam(line.teamKey) !== winner) continue;
    const bases = line.h + line.d + line.t * 2 + line.hr * 3;
    const parts = [
      `${line.ab}打数${line.h}安打`,
      line.hr ? `${line.hr}本塁打` : '',
      line.rbi ? `${line.rbi}打点` : '',
    ];
    const current = candidates.get(line.playerId);
    candidates.set(line.playerId, {
      playerId: line.playerId,
      name: line.name,
      teamKey: line.teamKey,
      score:
        (current?.score ?? 0) + bases + line.rbi + line.r + 0.5 * (line.bb + line.hbp + line.sb),
      rbi: (current?.rbi ?? 0) + line.rbi,
      bases: (current?.bases ?? 0) + bases,
      order: Math.min(current?.order ?? Infinity, line.battingOrder),
      summary: parts.join(''),
    });
  }
  game.pitcherLines.forEach((line, index) => {
    if (winner && leagueOfTeam(line.teamKey) !== winner) return;
    const score =
      1.5 * (line.ip3 / 3) +
      0.5 * line.k -
      2 * line.er +
      (line.decision === 'W' ? 2 : 0) +
      (line.decision === 'S' ? 1.5 : 0);
    candidates.set(line.playerId, {
      playerId: line.playerId,
      name: line.name,
      teamKey: line.teamKey,
      score,
      rbi: 0,
      bases: 0,
      order: 10 + index,
      summary: `${inningsText(line.ip3)}回${line.r ? `${line.r}失点` : '無失点'}${line.k ? `${line.k}奪三振` : ''}`,
    });
  });
  const best = [...candidates.values()].sort(
    (first, second) =>
      second.score - first.score ||
      second.rbi - first.rbi ||
      second.bases - first.bases ||
      first.order - second.order ||
      first.playerId.localeCompare(second.playerId),
  )[0];
  return best
    ? {
        playerId: best.playerId,
        name: best.name,
        teamKey: best.teamKey,
        league: leagueOfTeam(best.teamKey),
        summary: best.summary,
      }
    : null;
}

/** The stream an All-Star game draws from, apart from the season's. */
export const allStarSeed = (worldId: string, year: number): number =>
  hashSeed(`all-star:${worldId}:${year}`);

/** Who was selected and who won an MVP in a year, for the season's popularity update. */
export function allStarHonorees(
  history: readonly AllStarRecord[],
  year: number,
): { selected: string[]; mvps: string[] } | undefined {
  const record = history.find((entry) => entry.year === year);
  if (!record) return undefined;
  return {
    selected: ALL_STAR_LEAGUES.flatMap((league) =>
      record.leagues[league].roster.map((entry) => entry.playerId),
    ),
    mvps: record.games.flatMap((game) => (game.mvp ? [game.mvp.playerId] : [])),
  };
}

/** A player's All-Star history: selections and MVPs, most recent first. */
export function allStarCareer(
  history: readonly AllStarRecord[],
  playerId: string,
): { years: number[]; mvps: Array<{ year: number; game: number }> } {
  const years: number[] = [];
  const mvps: Array<{ year: number; game: number }> = [];
  for (const record of [...history].sort((first, second) => second.year - first.year)) {
    if (
      ALL_STAR_LEAGUES.some((league) =>
        record.leagues[league].roster.some((entry) => entry.playerId === playerId),
      )
    )
      years.push(record.year);
    for (const game of record.games)
      if (game.mvp?.playerId === playerId) mvps.push({ year: record.year, game: game.number });
  }
  return { years, mvps };
}
