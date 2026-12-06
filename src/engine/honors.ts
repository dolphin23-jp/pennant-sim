import { CENTRAL, PACIFIC } from '../data';
import { selectSeasonTitles, type AwardLeague, type SeasonTitleId } from './awards';
import type { GameBoxScore } from './boxScore';
import {
  batterRunsAboveAverage,
  pitcherRunsAboveAverage,
  seasonEnvironment,
  seasonRunsAboveReplacement,
  type SeasonEnvironment,
} from './careerValue';
import { isForeignPlayer } from './foreign';
import { aptitudeFor } from './ratings';
import { fieldingGames } from './stats';
import { inningsText } from './statsFormat';
import type {
  AccumulatedStats,
  BatterStats,
  DraftOrigin,
  FieldPosition,
  PitcherStats,
  Player,
  StandingRecord,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from './types';

/** Season honors voted on after the season, kept apart from the statistical titles. */
export type SeasonHonorId =
  | 'mvp'
  | 'rookieOfYear'
  | 'bestNine'
  | 'goldenGlove'
  | 'tripleCrown'
  | 'pitchingTripleCrown'
  | 'sawamura'
  | 'japanSeriesMvp'
  | 'climaxMvp';

/** Chosen from the regular season when the year is closed (selectSeasonHonors). */
export const REGULAR_SEASON_HONOR_IDS: readonly SeasonHonorId[] = [
  'mvp',
  'rookieOfYear',
  'bestNine',
  'goldenGlove',
  'tripleCrown',
  'pitchingTripleCrown',
  'sawamura',
];

/** Chosen when the postseason ends (selectPostseasonHonors), before the year is closed. */
export const POSTSEASON_HONOR_IDS: readonly SeasonHonorId[] = ['japanSeriesMvp', 'climaxMvp'];

export interface SeasonHonorRecord {
  year: number;
  league: AwardLeague;
  honorId: SeasonHonorId;
  /** Best Nine / Golden Glove position ('外野手' for the three outfield places). */
  position?: string;
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  /** Short factual line, e.g. ".315 32本 98打点" or "15勝5敗 防御率2.10". */
  summary: string;
}

export const SEASON_HONOR_LABEL: Record<SeasonHonorId, string> = {
  mvp: 'MVP',
  rookieOfYear: '新人王',
  bestNine: 'ベストナイン',
  goldenGlove: 'ゴールデングラブ賞',
  tripleCrown: '三冠王',
  pitchingTripleCrown: '投手三冠',
  sawamura: '沢村賞',
  japanSeriesMvp: '日本シリーズMVP',
  climaxMvp: 'CSファイナルMVP',
};

const LEAGUES: Record<AwardLeague, readonly TeamKey[]> = { central: CENTRAL, pacific: PACIFIC };

const INFIELD: FieldPosition[] = ['捕手', '一塁手', '二塁手', '三塁手', '遊撃手'];
const OUTFIELD: FieldPosition[] = ['左翼手', '中堅手', '右翼手'];

const rate = (numerator: number, denominator: number) =>
  denominator > 0 ? numerator / denominator : 0;

function batterLine(stats: BatterStats): string {
  return `${rate(stats.h, stats.ab).toFixed(3).replace(/^0/, '')} ${stats.hr}本 ${stats.rbi}打点`;
}

function pitcherLine(stats: PitcherStats): string {
  const era = rate(stats.er * 27, stats.ip3).toFixed(2);
  if (stats.sv >= 20) return `${stats.sv}セーブ 防御率${era}`;
  if (stats.gs < 10 && stats.hld >= 20) return `${stats.hld}ホールド 防御率${era}`;
  return `${stats.w}勝${stats.l}敗 防御率${era}`;
}

/** A season's line as the honors show it: ".315 32本 98打点", "15勝5敗 防御率2.10". */
export const seasonStatLine = (stats: BatterStats | PitcherStats): string =>
  stats.type === 'bat' ? batterLine(stats) : pitcherLine(stats);

/** Runs above an average player, roughly: on-base and slugging over playing time, plus
 * the scarcity of the position he plays. */
export function batterValue(player: Player, stats: BatterStats): number {
  return batterRunsAboveAverage(stats, player.pos as FieldPosition);
}

/** Runs saved against an average pitcher, with a little credit for high-leverage work. */
export function pitcherValue(stats: PitcherStats): number {
  return pitcherRunsAboveAverage(stats);
}

interface Candidate {
  player: Player;
  teamKey: TeamKey;
  stats: BatterStats | PitcherStats;
}

function leagueCandidates(
  teams: Teams,
  league: AwardLeague,
  accumulated: AccumulatedStats,
): Candidate[] {
  return LEAGUES[league].flatMap((teamKey) =>
    [...teams[teamKey].fielders, ...teams[teamKey].pitchers].flatMap((player) => {
      const stats = accumulated[player.id];
      if (!stats) return [];
      if (player.isP ? stats.type !== 'pit' : stats.type !== 'bat') return [];
      return [{ player, teamKey, stats }];
    }),
  );
}

const valueOf = (candidate: Candidate) =>
  candidate.stats.type === 'bat'
    ? batterValue(candidate.player, candidate.stats)
    : pitcherValue(candidate.stats);

/**
 * How much more a pitcher's runs count toward the MVP and the 新人王 for his innings: up to
 * `maximumLift` more, in full from `fullInnings`.
 */
export const MVP_INNINGS_WEIGHT = { maximumLift: 0.7, fullInnings: 180 } as const;

/**
 * The measure of the MVP and the 新人王, the honors where hitters and pitchers stand
 * against each other (7a): runs over a replacement-level player against the league's own
 * season (seasonRunsAboveReplacement), a pitcher's weighted up by his innings
 * (MVP_INNINGS_WEIGHT). Against an average player alone an ace could never keep up with a
 * slugger (358 of 360 MVPs were hitters), and over the replacement level the best pitcher
 * is still worth about half the best hitter: the innings weight stands for what the voters
 * see in a starter who carries a staff, so about a third of the MVPs are pitchers, as in
 * NPB.
 */
export function crossValue(
  player: Player,
  stats: BatterStats | PitcherStats,
  environment: Readonly<SeasonEnvironment>,
): number {
  if (stats.type === 'bat')
    return seasonRunsAboveReplacement(stats, environment, player.pos as FieldPosition);
  const innings = stats.ip3 / 3;
  const lift =
    MVP_INNINGS_WEIGHT.maximumLift * Math.min(1, innings / MVP_INNINGS_WEIGHT.fullInnings);
  return seasonRunsAboveReplacement(stats, environment) * (1 + lift);
}

/** 8a: one of a club's standouts in its season summary. */
export interface ClubStandout {
  playerId: string;
  playerName: string;
  age: number;
  isPitcher: boolean;
  /** ".315 32本 98打点" */
  summary: string;
  /** The MVP's measure: runs over replacement against the league's season. */
  value: number;
}

/**
 * 8a: the club's most valuable player of the season by the MVP's own measure (crossValue
 * against its league's season), and its best young player beside (`youngAge` or under, with
 * a positive value), for the season summary. Null when nobody has played.
 */
export function clubSeasonStandouts(
  teams: Teams,
  teamKey: TeamKey,
  accumulated: AccumulatedStats,
  youngAge = 24,
): { mvp: ClubStandout | null; rising: ClubStandout | null } {
  const league: AwardLeague = CENTRAL.includes(teamKey) ? 'central' : 'pacific';
  const candidates = leagueCandidates(teams, league, accumulated);
  const environment = seasonEnvironment(candidates.map((candidate) => candidate.stats));
  const own = candidates
    .filter((candidate) => candidate.teamKey === teamKey)
    .map((candidate): ClubStandout => ({
      playerId: candidate.player.id,
      playerName: candidate.player.name,
      age: candidate.player.age,
      isPitcher: candidate.stats.type === 'pit',
      summary: seasonStatLine(candidate.stats),
      value: crossValue(candidate.player, candidate.stats, environment),
    }))
    .sort((first, second) => second.value - first.value);
  const mvp = own[0] ?? null;
  const rising =
    own.find((standout) => standout !== mvp && standout.age <= youngAge && standout.value > 0) ??
    null;
  return { mvp, rising };
}

const lineOf = (candidate: Candidate) =>
  candidate.stats.type === 'bat' ? batterLine(candidate.stats) : pitcherLine(candidate.stats);

type AwardPlace = FieldPosition | '外野手' | '指名打者';

/**
 * Where a hitter played this season, as the Best Nine and Golden Glove count it: the infield
 * position, or the outfield (左翼・中堅・右翼 together), where he played in at least half his
 * club's games (NPB's rule for the Golden Glove), else 指名打者 if he was the DH that often;
 * null if he played nowhere that much. A line without games by position (kept from before
 * they were counted, for most of the season) falls back on his registered position.
 */
export function awardPlace(player: Player, stats: BatterStats, games: number): AwardPlace | null {
  const byPlace: Array<[AwardPlace, number]> = [
    ...INFIELD.map((position): [AwardPlace, number] => [position, fieldingGames(stats, position)]),
    ['外野手', OUTFIELD.reduce((total, position) => total + fieldingGames(stats, position), 0)],
    ['指名打者', stats.gDH ?? 0],
  ];
  const counted = byPlace.reduce((total, [, count]) => total + count, 0);
  if (counted < stats.g * 0.5) {
    const registered = player.pos as FieldPosition;
    return OUTFIELD.includes(registered)
      ? '外野手'
      : INFIELD.includes(registered)
        ? registered
        : null;
  }
  const [place, count] = byPlace.reduce((most, entry) => (entry[1] > most[1] ? entry : most));
  return count >= games / 2 ? place : null;
}

/** The outfield spot a hitter played most (his registered one without games by position). */
const mainOutfieldSpot = (player: Player, stats: BatterStats): FieldPosition =>
  OUTFIELD.reduce(
    (most, position) =>
      fieldingGames(stats, position) > fieldingGames(stats, most) ? position : most,
    OUTFIELD.includes(player.pos as FieldPosition) ? (player.pos as FieldPosition) : '中堅手',
  );

/** NPB's 新人王 limits: 一軍 play before the season (innings in thirds, plate appearances),
 * and the seasons since his first registration, this one included. */
const ROOKIE_LIMITS = { innings3: 90, plateAppearances: 60, seasons: 5 } as const;
/** The oldest each entry route is drafted at (draft.ts): an estimate that errs towards the
 * player when his first season was not kept. */
const LATEST_ENTRY_AGE: Record<DraftOrigin, number> = { 高卒: 19, 大卒: 22, 社会人: 25 };

/** The first season a player was on a club's roster: kept for promotions and the fictional
 * history's players, a draftee's professional entry (preProHistory), otherwise estimated from
 * his age and how he entered (`year` is the season he is in). */
export function registeredYearOf(player: Player, year: number): number {
  if (player.registeredYear != null) return player.registeredYear;
  const entryYear = player.preProHistory?.entryYear ?? 0;
  if (entryYear > 0) return entryYear;
  if (player.rookieSeason) return year;
  const entryAge = LATEST_ENTRY_AGE[player.draftOrigin ?? '大卒'];
  return year - Math.max(0, player.age - entryAge);
}

/** Each player's 一軍 plate appearances and innings (in thirds) before `year`, over every
 * season kept, the fictional history's included. `registeredSince` gives a player's
 * registration year where it is known: seasons before it belong to someone else (a player remade as a
 * rookie in debug mode keeps the old records under the same id). */
export function priorTopTeamPlay(
  history: YearlyPlayerRecords | undefined,
  year: number,
  registeredSince?: ReadonlyMap<string, number>,
): Map<string, { pa: number; ip3: number }> {
  const totals = new Map<string, { pa: number; ip3: number }>();
  for (const [season, records] of Object.entries(history ?? {})) {
    if (Number(season) >= year) continue;
    for (const record of records) {
      if (Number(season) < (registeredSince?.get(record.playerId) ?? -Infinity)) continue;
      const total = totals.get(record.playerId) ?? { pa: 0, ip3: 0 };
      if (record.stats.type === 'bat') total.pa += record.stats.pa;
      else total.ip3 += record.stats.ip3;
      totals.set(record.playerId, total);
    }
  }
  return totals;
}

/**
 * NPB's rules for the 新人王: within five seasons of his first registration, at most 30
 * innings (a pitcher) or 60 plate appearances (a batter) in the 一軍 before this season,
 * and no professional career abroad (foreign players, players back from MLB). Before, any
 * player without service years could win it, one with 564 games behind him included.
 */
export function rookieEligible(
  player: Player,
  year: number,
  prior: ReadonlyMap<string, { pa: number; ip3: number }>,
): boolean {
  if (isForeignPlayer(player) || player.mlbSeasons != null || player.note === 'メジャー帰り')
    return false;
  if (year - registeredYearOf(player, year) >= ROOKIE_LIMITS.seasons) return false;
  const before = prior.get(player.id);
  return player.isP
    ? (before?.ip3 ?? 0) <= ROOKIE_LIMITS.innings3
    : (before?.pa ?? 0) <= ROOKIE_LIMITS.plateAppearances;
}

const qualifiedBatter = (candidate: Candidate, games: number) =>
  candidate.stats.type === 'bat' && candidate.stats.pa >= games * 3.1;
const qualifiedPitcher = (candidate: Candidate, games: number) =>
  candidate.stats.type === 'pit' &&
  (candidate.stats.ip3 >= games * 3 || candidate.stats.sv >= 25 || candidate.stats.hld >= 30);

function record(
  year: number,
  league: AwardLeague,
  honorId: SeasonHonorId,
  candidate: Candidate,
  position?: string,
): SeasonHonorRecord {
  return {
    year,
    league,
    honorId,
    ...(position ? { position } : {}),
    playerId: candidate.player.id,
    playerName: candidate.player.name,
    teamKey: candidate.teamKey,
    summary: lineOf(candidate),
  };
}

const best = <T>(items: T[], score: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>(
    (top, item) => (top === undefined || score(item) > score(top) ? item : top),
    undefined,
  );

/**
 * The season's honors for both leagues, from the finished season's statistics.
 *
 * - MVP: the most valuable regular (crossValue), with a lift for the pennant winner's players.
 * - 新人王: the most valuable player (crossValue) eligible under NPB's rules (rookieEligible),
 *   if he was worth more than a replacement-level player.
 * - ベストナイン: the most valuable qualified hitter at each place he played (awardPlace:
 *   three outfielders and a DH) and the most valuable pitcher.
 * - ゴールデングラブ賞: the best fielder at each position among players who played most of
 *   the season there, and among pitchers with a full season of innings.
 * - 三冠王・投手三冠, and 沢村賞 (one for both leagues, or none): see below.
 *
 * `completeGames` counts each pitcher's complete games this season, from the box scores.
 */
export function selectSeasonHonors(
  year: number,
  teams: Teams,
  accumulated: AccumulatedStats,
  standings: Record<TeamKey, StandingRecord>,
  completeGames: Readonly<Record<string, number>> = {},
  /** Past seasons' records, for the 新人王's earlier 一軍 play (none: no earlier play). */
  history?: YearlyPlayerRecords,
): SeasonHonorRecord[] {
  return [
    ...selectVotedHonors(year, teams, accumulated, standings, history),
    ...selectCrowns(year, teams, accumulated, standings),
    ...(() => {
      const winner = selectSawamura(year, teams, accumulated, completeGames);
      return winner ? [winner] : [];
    })(),
  ];
}

function selectVotedHonors(
  year: number,
  teams: Teams,
  accumulated: AccumulatedStats,
  standings: Record<TeamKey, StandingRecord>,
  history: YearlyPlayerRecords | undefined,
): SeasonHonorRecord[] {
  const honors: SeasonHonorRecord[] = [];
  const registeredSince = new Map(
    Object.values(teams).flatMap((team) =>
      [...team.pitchers, ...team.fielders].flatMap((player) =>
        player.registeredYear != null ? [[player.id, player.registeredYear] as const] : [],
      ),
    ),
  );
  const prior = priorTopTeamPlay(history, year, registeredSince);
  for (const league of ['central', 'pacific'] as const) {
    const candidates = leagueCandidates(teams, league, accumulated);
    const games = Math.max(1, ...LEAGUES[league].map((teamKey) => standings[teamKey]?.g ?? 0));
    const pennant = best([...LEAGUES[league]], (teamKey) => {
      const standing = standings[teamKey];
      return standing ? rate(standing.w, standing.w + standing.l) : 0;
    });
    const regulars = candidates.filter(
      (candidate) => qualifiedBatter(candidate, games) || qualifiedPitcher(candidate, games),
    );
    const environment = seasonEnvironment(candidates.map((candidate) => candidate.stats));
    const voted = (candidate: Candidate) =>
      crossValue(candidate.player, candidate.stats, environment);
    const mvp = best(
      regulars,
      (candidate) => voted(candidate) * (candidate.teamKey === pennant ? 1.15 : 1),
    );
    if (mvp) honors.push(record(year, league, 'mvp', mvp));

    const rookie = best(
      candidates.filter(
        (candidate) =>
          rookieEligible(candidate.player, year, prior) &&
          (candidate.stats.type === 'bat'
            ? candidate.stats.pa >= 150
            : candidate.stats.ip3 >= 120 || candidate.stats.g >= 30),
      ),
      voted,
    );
    if (rookie && voted(rookie) > 0) honors.push(record(year, league, 'rookieOfYear', rookie));

    // Each hitter at the place he played (awardPlace), not his registered position: a
    // shortstop who also served as the DH is no outfielder.
    const placeOf = new Map(
      candidates.flatMap((candidate) => {
        if (candidate.stats.type !== 'bat') return [];
        const place = awardPlace(candidate.player, candidate.stats, games);
        return place ? [[candidate.player.id, place] as const] : [];
      }),
    );
    const at = (pool: Candidate[], place: AwardPlace) =>
      pool.filter((candidate) => placeOf.get(candidate.player.id) === place);
    const hitters = candidates.filter((candidate) => qualifiedBatter(candidate, games * 0.75));
    const taken = new Set<string>();
    const pick = (pool: Candidate[], score: (candidate: Candidate) => number, count = 1) => {
      const chosen = [...pool]
        .filter((candidate) => !taken.has(candidate.player.id))
        .sort((first, second) => score(second) - score(first))
        .slice(0, count);
      for (const candidate of chosen) taken.add(candidate.player.id);
      return chosen;
    };
    const pitchers = candidates.filter((candidate) => qualifiedPitcher(candidate, games));
    for (const candidate of pick(pitchers, valueOf))
      honors.push(record(year, league, 'bestNine', candidate, '投手'));
    for (const position of INFIELD)
      for (const candidate of pick(at(hitters, position), valueOf))
        honors.push(record(year, league, 'bestNine', candidate, position));
    for (const candidate of pick(at(hitters, '外野手'), valueOf, 3))
      honors.push(record(year, league, 'bestNine', candidate, '外野手'));
    // Every club plays with a DH, so the Best Nine has one, as the Pacific League's does.
    for (const candidate of pick(at(hitters, '指名打者'), valueOf))
      honors.push(record(year, league, 'bestNine', candidate, '指名打者'));

    // The Golden Glove asks for no batting title: half the club's games in the field there.
    taken.clear();
    const fielders = candidates.filter((candidate) => candidate.stats.type === 'bat');
    const fielding = (candidate: Candidate, position: FieldPosition) =>
      (candidate.player.p.df ?? 50) * (aptitudeFor(candidate.player, position) / 100) +
      (candidate.player.p.arm ?? 50) * 0.2;
    for (const candidate of pick(pitchers, (candidate) => candidate.player.p.fld ?? 50))
      honors.push(record(year, league, 'goldenGlove', candidate, '投手'));
    for (const position of INFIELD)
      for (const candidate of pick(at(fielders, position), (candidate) =>
        fielding(candidate, position),
      ))
        honors.push(record(year, league, 'goldenGlove', candidate, position));
    for (const candidate of pick(
      at(fielders, '外野手'),
      (candidate) =>
        fielding(candidate, mainOutfieldSpot(candidate.player, candidate.stats as BatterStats)),
      3,
    ))
      honors.push(record(year, league, 'goldenGlove', candidate, '外野手'));
  }
  return honors;
}

// ---------------------------------------------------------------------------------------
// 三冠王・投手三冠

const CROWNS: Array<{ honorId: SeasonHonorId; titles: SeasonTitleId[] }> = [
  { honorId: 'tripleCrown', titles: ['battingAverage', 'homeRuns', 'runsBattedIn'] },
  { honorId: 'pitchingTripleCrown', titles: ['wins', 'earnedRunAverage', 'strikeouts'] },
];

const crownLine = (stats: BatterStats | PitcherStats): string =>
  stats.type === 'bat'
    ? batterLine(stats)
    : `${stats.w}勝 防御率${rate(stats.er * 27, stats.ip3).toFixed(2)} ${stats.k}奪三振`;

/** 三冠王 (batting average, home runs and RBI) and 投手三冠 (wins, ERA and strikeouts):
 * one player holding all three titles of his league, a shared title included. */
export function selectCrowns(
  year: number,
  teams: Teams,
  accumulated: AccumulatedStats,
  standings: Record<TeamKey, StandingRecord>,
): SeasonHonorRecord[] {
  const titles = selectSeasonTitles(
    year,
    teams,
    accumulated,
    Object.fromEntries(
      Object.entries(standings).map(([teamKey, standing]) => [teamKey, standing.g]),
    ),
  );
  const honors: SeasonHonorRecord[] = [];
  for (const league of ['central', 'pacific'] as const)
    for (const crown of CROWNS) {
      const holders = crown.titles.map(
        (titleId) =>
          new Set(
            titles
              .filter((title) => title.league === league && title.titleId === titleId)
              .map((title) => title.playerId),
          ),
      );
      for (const candidate of leagueCandidates(teams, league, accumulated))
        if (holders.every((set) => set.has(candidate.player.id)))
          honors.push({
            ...record(year, league, crown.honorId, candidate),
            summary: crownLine(candidate.stats),
          });
    }
  return honors;
}

// ---------------------------------------------------------------------------------------
// 沢村賞

/**
 * 沢村賞's selection criteria, scaled to this league: with six-man rotations an ace makes
 * about 24 starts and 160-195 innings, so NPB's 15 wins / 200 innings / 10 complete games
 * would leave the award empty every year. Measured over 40 settled seasons, with complete
 * games counted as official ones (the eight-inning road loss included; 45 a season, the
 * leader about 5): 13 wins, 170 strikeouts, 175 innings and 3 complete games are each met
 * by four to six of the 65 starters with 20 starts, .650 and a 2.50 ERA by ten to thirteen.
 * About three starters a season meet four; the winners met four, five or six in equal shares
 * and the award was vacant once in 40 seasons. With each starter's complete games redrawn
 * for 35 to 47 a season it still has a winner in 95-97% of seasons. Four complete games
 * would be met by only about two starters a season and leave the award to the other bars.
 */
export const SAWAMURA_CRITERIA: ReadonlyArray<{
  label: string;
  met(stats: PitcherStats, completeGames: number): boolean;
}> = [
  { label: '13勝', met: (stats) => stats.w >= 13 },
  { label: '勝率.650', met: (stats) => rate(stats.w, stats.w + stats.l) >= 0.65 },
  { label: '170奪三振', met: (stats) => stats.k >= 170 },
  { label: '防御率2.50', met: (stats) => stats.ip3 > 0 && rate(stats.er * 27, stats.ip3) <= 2.5 },
  { label: '175投球回', met: (stats) => stats.ip3 >= 175 * 3 },
  { label: '3完投', met: (_stats, completeGames) => completeGames >= 3 },
];

/** Criteria a winner must meet; with none meeting them, the award goes to nobody. */
export const SAWAMURA_REQUIRED = 4;
/** Only a season in the rotation counts. */
export const SAWAMURA_MIN_STARTS = 20;

export const SAWAMURA_RULE_TEXT = `先発${SAWAMURA_MIN_STARTS}試合以上の投手から、${SAWAMURA_CRITERIA.map(
  (criterion) => criterion.label,
).join(
  '・',
)}の${SAWAMURA_CRITERIA.length}項目のうち${SAWAMURA_REQUIRED}項目以上を満たした投手を両リーグで1人選びます。満たす投手がいなければ該当者なしです。`;

export const sawamuraCriteriaMet = (stats: PitcherStats, completeGames = 0): number =>
  SAWAMURA_CRITERIA.filter((criterion) => criterion.met(stats, completeGames)).length;

/** The starter who meets the most criteria (runs saved breaks a tie), or null when nobody
 * meets SAWAMURA_REQUIRED of them. */
export function selectSawamura(
  year: number,
  teams: Teams,
  accumulated: AccumulatedStats,
  completeGames: Readonly<Record<string, number>> = {},
): SeasonHonorRecord | null {
  const starters = (['central', 'pacific'] as const).flatMap((league) =>
    leagueCandidates(teams, league, accumulated)
      .filter(
        (candidate): candidate is Candidate & { stats: PitcherStats } =>
          candidate.stats.type === 'pit' && candidate.stats.gs >= SAWAMURA_MIN_STARTS,
      )
      .map((candidate) => ({
        candidate,
        league,
        met: sawamuraCriteriaMet(candidate.stats, completeGames[candidate.player.id] ?? 0),
      })),
  );
  const winner = best(
    starters.filter((entry) => entry.met >= SAWAMURA_REQUIRED),
    (entry) => entry.met * 1000 + pitcherValue(entry.candidate.stats),
  );
  if (!winner) return null;
  const stats = winner.candidate.stats;
  return {
    ...record(year, winner.league, 'sawamura', winner.candidate),
    summary: `${stats.w}勝${stats.l}敗 防御率${rate(stats.er * 27, stats.ip3).toFixed(2)} ${stats.k}奪三振（基準${SAWAMURA_CRITERIA.length}項目中${winner.met}項目）`,
  };
}

/** Each pitcher's complete games in a regular season: the starter pitched his club's whole
 * game with nobody else, however many outs that took (an eight-inning road loss counts, as
 * an official 完投 does). Every such game's box score is kept (it is notable). */
export function completeGamesByPitcher(
  boxes: Iterable<GameBoxScore>,
  year: number,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const box of boxes) {
    if (box.seasonYear !== year || box.gameId.startsWith('postseason:')) continue;
    for (const teamKey of [box.homeKey, box.awayKey]) {
      const lines = box.pitcherLines.filter((line) => line.teamKey === teamKey);
      const only = lines.length === 1 ? lines[0]! : null;
      if (only && only.role === 'start') counts[only.playerId] = (counts[only.playerId] ?? 0) + 1;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------------------
// 日本シリーズMVP・CSファイナルMVP

interface SeriesLine {
  playerId: string;
  name: string;
  teamKey: TeamKey;
  games: number;
  ab: number;
  h: number;
  totalBases: number;
  hr: number;
  rbi: number;
  r: number;
  walks: number;
  sb: number;
  ip3: number;
  k: number;
  er: number;
  w: number;
  sv: number;
}

const leagueOf = (teamKey: TeamKey): AwardLeague =>
  (CENTRAL as readonly TeamKey[]).includes(teamKey) ? 'central' : 'pacific';

/** A series' contribution: bases, runs driven in and scored for a hitter; innings,
 * strikeouts, earned runs against, wins and saves for a pitcher. */
const seriesScore = (line: SeriesLine): number =>
  line.totalBases +
  line.rbi +
  line.r +
  0.5 * (line.walks + line.sb) +
  1.5 * (line.ip3 / 3) +
  0.5 * line.k -
  2 * line.er +
  2 * line.w +
  1.5 * line.sv;

function seriesSummary(line: SeriesLine): string {
  if (line.ip3 > 0 && line.ab === 0) {
    const era = rate(line.er * 27, line.ip3).toFixed(2);
    const decisions = [line.w ? `${line.w}勝` : '', line.sv ? `${line.sv}セーブ` : '']
      .filter(Boolean)
      .join(' ');
    return `${line.games}登板 ${decisions ? `${decisions} ` : ''}${inningsText(line.ip3)}回 防御率${era}`;
  }
  return `${line.games}試合 打率${rate(line.h, line.ab).toFixed(3).replace(/^0/, '')} ${line.hr}本 ${line.rbi}打点`;
}

function seriesMvp(boxes: GameBoxScore[], winner: TeamKey): SeriesLine | null {
  const lines = new Map<string, SeriesLine>();
  const lineFor = (playerId: string, name: string): SeriesLine => {
    let line = lines.get(playerId);
    if (!line) {
      line = {
        playerId,
        name,
        teamKey: winner,
        games: 0,
        ab: 0,
        h: 0,
        totalBases: 0,
        hr: 0,
        rbi: 0,
        r: 0,
        walks: 0,
        sb: 0,
        ip3: 0,
        k: 0,
        er: 0,
        w: 0,
        sv: 0,
      };
      lines.set(playerId, line);
    }
    return line;
  };
  for (const box of boxes) {
    const played = new Set<string>();
    for (const batter of box.batterLines) {
      if (batter.teamKey !== winner) continue;
      const line = lineFor(batter.playerId, batter.name);
      played.add(batter.playerId);
      line.ab += batter.ab;
      line.h += batter.h;
      line.totalBases += batter.h + batter.d + batter.t * 2 + batter.hr * 3;
      line.hr += batter.hr;
      line.rbi += batter.rbi;
      line.r += batter.r;
      line.walks += batter.bb + batter.hbp;
      line.sb += batter.sb;
    }
    for (const pitcher of box.pitcherLines) {
      if (pitcher.teamKey !== winner) continue;
      const line = lineFor(pitcher.playerId, pitcher.name);
      played.add(pitcher.playerId);
      line.ip3 += pitcher.ip3;
      line.k += pitcher.k;
      line.er += pitcher.er;
      if (pitcher.decision === 'W') line.w += 1;
      if (pitcher.decision === 'S') line.sv += 1;
    }
    for (const playerId of played) lines.get(playerId)!.games += 1;
  }
  return best([...lines.values()], seriesScore) ?? null;
}

/** A finished series' MVP from the winner's box-score lines, for display while the series
 * is shown; selectPostseasonHonors records the same choice. */
export function selectSeriesMvp(
  boxes: readonly GameBoxScore[],
  winner: TeamKey,
): Pick<SeasonHonorRecord, 'playerId' | 'playerName' | 'teamKey' | 'summary'> | null {
  const line = seriesMvp(
    [...boxes].sort((first, second) => first.date.localeCompare(second.date)),
    winner,
  );
  return line
    ? {
        playerId: line.playerId,
        playerName: line.name,
        teamKey: winner,
        summary: seriesSummary(line),
      }
    : null;
}

/**
 * 日本シリーズMVP from the champion, and each league's CSファイナルMVP from the club the
 * Final Stage sent to the Japan Series: the player who did the most in that series, from
 * its box scores. Series are told apart by their game ids (`postseason:<start>:<a>:<b>:<n>`).
 */
export function selectPostseasonHonors(
  year: number,
  boxes: Iterable<GameBoxScore>,
  champion: TeamKey,
  runnerUp: TeamKey,
): SeasonHonorRecord[] {
  const series = new Map<string, { start: string; teams: Set<TeamKey>; boxes: GameBoxScore[] }>();
  for (const box of boxes) {
    const parts = box.gameId.split(':');
    if (parts[0] !== 'postseason' || parts.length < 5) continue;
    const key = parts.slice(0, -1).join(':');
    const entry = series.get(key) ?? { start: parts[1]!, teams: new Set<TeamKey>(), boxes: [] };
    entry.teams.add(box.homeKey).add(box.awayKey);
    entry.boxes.push(box);
    series.set(key, entry);
  }
  const ordered = [...series.values()].sort((first, second) =>
    first.start.localeCompare(second.start),
  );
  const honors: SeasonHonorRecord[] = [];
  const push = (honorId: SeasonHonorId, games: GameBoxScore[], winner: TeamKey) => {
    const mvp = selectSeriesMvp(games, winner);
    if (mvp) honors.push({ year, league: leagueOf(winner), honorId, ...mvp });
  };
  for (const league of ['central', 'pacific'] as const) {
    const final = ordered
      .filter((entry) => [...entry.teams].every((teamKey) => leagueOf(teamKey) === league))
      .at(-1);
    const finalist = [champion, runnerUp].find((teamKey) => final?.teams.has(teamKey));
    if (final && finalist) push('climaxMvp', final.boxes, finalist);
  }
  const japanSeries = ordered.find(
    (entry) => entry.teams.has(champion) && entry.teams.has(runnerUp) && entry.teams.size === 2,
  );
  if (japanSeries && leagueOf(champion) !== leagueOf(runnerUp))
    push('japanSeriesMvp', japanSeries.boxes, champion);
  return honors;
}
