import { TINFO } from '../data';
import { MLB_CHALLENGE_LABEL } from '../engine';
import type { AccumulatedStats, Player, PlayerStats, SeasonHonorRecord, TeamKey } from '../engine';
import type { FieldPosition } from '../presentation/prose';
import {
  seasonEnvironment,
  seasonWinsAboveReplacement,
  type SeasonEnvironment,
} from '../engine/careerValue';
import type {
  DraftNarrativeEvent,
  NarrativeEventLedger,
  TransactionNarrativeEvent,
} from '../narrative/types';
import { buildHallOfFameCandidates, type HistorySource } from './history';

/**
 * ドラフト答え合わせ: every club's picks in one draft, with how their careers turned out.
 * Rebuilt from the saved facts each time (draft events, year-by-year records, honors and
 * the departed players); nothing here is stored and nothing draws a random number.
 */

export interface DraftReportSource extends HistorySource {
  /** The season being played, whose lines are not in yearlyStats until the year closes. */
  currentSeason?: { year: number; stats: AccumulatedStats };
}

export type DraftPickStatus = 'active' | 'retired' | 'released' | 'mlb' | 'unknown';

export const DRAFT_PICK_STATUS_LABEL: Record<DraftPickStatus, string> = {
  active: '現役',
  retired: '引退',
  released: '退団',
  mlb: MLB_CHALLENGE_LABEL,
  unknown: '記録なし',
};

export type DraftGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface DraftReportPick {
  playerId: string;
  playerName: string;
  /** The club that drafted him. */
  teamKey: TeamKey;
  round: number;
  origin: string | null;
  /** Role or position when he was drafted. */
  role: string | null;
  isPitcher: boolean;
  /** Where the pre-draft evaluation ranked him in the pool, when it was saved. */
  poolRank: number | null;
  poolSize: number | null;
  status: DraftPickStatus;
  /** The year he left the league (引退・退団・MLB), when the save recorded it. */
  exitYear: number | null;
  /** His club now, or the last one he played for. */
  currentTeamKey: TeamKey | null;
  /** First-team seasons in which he appeared. */
  seasons: number;
  /** League career line, or null before his first appearance. */
  careerLine: string | null;
  /** Wins above a replacement player, summed season by season (can be below zero). */
  value: number;
  /** Titles and honors, most prestigious first (e.g. "MVP2回", "首位打者1回"). */
  honors: string[];
  /** In the Hall: elected by the writers (8b), or a career before the books. */
  hallOfFame: boolean;
  /** 殿堂候補: retired with a Hall career, waiting out his five years or on the ballot. */
  hallOfFameCandidate: boolean;
  /** 下位指名から大成: a late or lowly rated pick with one of the best careers of the class. */
  lateRoundStar: boolean;
  /** His place by value in the whole class (1 = best). */
  classRank: number;
}

export interface DraftReportClub {
  teamKey: TeamKey;
  picks: DraftReportPick[];
  /** Career value of the class; a pick below zero counts as nothing, not as a debt. */
  total: number;
  grade: DraftGrade | null;
  /** Place among the clubs by total (1 = best). */
  rank: number;
}

export interface DraftReport {
  year: number;
  clubs: DraftReportClub[];
  /** The best careers of the class across every club. */
  leaders: DraftReportPick[];
  /** The last season the evaluation includes, and whether that season is still being played. */
  throughYear: number | null;
  inProgress: boolean;
  /** Seasons completed since the draft. */
  completedSeasons: number;
  /** Fewer than three completed seasons: the grades can still move a lot. */
  provisional: boolean;
  /** False until the class has played enough for a grade to mean anything. */
  graded: boolean;
}

/**
 * Club grade by its class value against a typical club's class in the same draft: the
 * average with the two best and two worst classes set aside, so one superstar does not
 * make every other club look poor. Nothing fixes how many clubs get each grade.
 */
const GRADE_STEPS: ReadonlyArray<readonly [DraftGrade, number]> = [
  ['S', 2.5],
  ['A', 1.5],
  ['B', 0.75],
  ['C', 0.35],
];
/** Below this typical class value (wins) the grades would only be noise. */
const MIN_TYPICAL_FOR_GRADES = 0.5;
/** Seasons after which a class is judged for good. */
const SETTLED_SEASONS = 3;
/** 下位指名: the fourth round or later, or a later-round pick the pool rated in its bottom
 * half. A first-round pick is never one, however the pool rated him. */
const LATE_ROUND = 4;
/** 大成: among the best quarter of the class, with an honor or about two regular seasons'
 * worth of wins. */
const STAR_MIN_VALUE = 4;
const STAR_CLASS_SHARE = 1 / 4;
const LEADER_COUNT = 5;

const TEAM_ORDER = Object.keys(TINFO) as TeamKey[];

const isTeamKey = (value: string | null | undefined): value is TeamKey =>
  Boolean(value && value in TINFO);

/** Every draft event, one per player and year, grouped by draft year. */
export function draftEventsByYear(
  ledger: NarrativeEventLedger,
): Map<number, DraftNarrativeEvent[]> {
  const byYear = new Map<number, Map<string, DraftNarrativeEvent>>();
  for (const events of Object.values(ledger))
    for (const event of events) {
      if (event.type !== 'draft') continue;
      const year = byYear.get(event.year) ?? new Map<string, DraftNarrativeEvent>();
      if (!year.has(event.playerId)) year.set(event.playerId, event);
      byYear.set(event.year, year);
    }
  return new Map([...byYear].map(([year, picks]) => [year, [...picks.values()]]));
}

/** Draft years with a saved record, newest first. */
export function draftReportYears(ledger: NarrativeEventLedger): number[] {
  return [...draftEventsByYear(ledger).keys()].sort((first, second) => second - first);
}

const average = (hits: number, atBats: number) =>
  (atBats > 0 ? hits / atBats : 0).toFixed(3).replace(/^0/, '');

/** "812試合 1021安打 98本 打率.281" / "180登板 61勝48敗 12セーブ 防御率3.21" */
export function draftCareerLine(stats: PlayerStats | undefined): string | null {
  if (!stats || stats.g <= 0) return null;
  if (stats.type === 'bat')
    return `${stats.g}試合 ${stats.h}安打 ${stats.hr}本 打率${average(stats.h, stats.ab)}`;
  return [
    `${stats.g}登板`,
    `${stats.w}勝${stats.l}敗`,
    stats.sv > 0 ? `${stats.sv}セーブ` : null,
    stats.hld > 0 ? `${stats.hld}ホールド` : null,
    `防御率${(stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : 0).toFixed(2)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Honors in the order a career summary names them. */
const HONOR_ORDER: ReadonlyArray<{ honorId: SeasonHonorRecord['honorId']; label: string }> = [
  { honorId: 'mvp', label: 'MVP' },
  { honorId: 'sawamura', label: '沢村賞' },
  { honorId: 'tripleCrown', label: '三冠王' },
  { honorId: 'pitchingTripleCrown', label: '投手三冠' },
  { honorId: 'rookieOfYear', label: '新人王' },
];
const LATER_HONORS: ReadonlyArray<{ honorId: SeasonHonorRecord['honorId']; label: string }> = [
  { honorId: 'bestNine', label: 'ベストナイン' },
  { honorId: 'goldenGlove', label: 'ゴールデングラブ' },
  { honorId: 'japanSeriesMvp', label: '日本シリーズMVP' },
  { honorId: 'climaxMvp', label: 'CSファイナルMVP' },
];

function honorLabels(
  honors: readonly SeasonHonorRecord[],
  titles: ReadonlyMap<string, number>,
): string[] {
  const count = (honorId: SeasonHonorRecord['honorId']) =>
    honors.filter((honor) => honor.honorId === honorId).length;
  const named = (list: typeof HONOR_ORDER) =>
    list.flatMap(({ honorId, label }) => {
      const times = count(honorId);
      if (!times) return [];
      return [honorId === 'rookieOfYear' ? label : `${label}${times}回`];
    });
  return [
    ...named(HONOR_ORDER),
    ...[...titles]
      .sort((first, second) => second[1] - first[1])
      .map(([label, times]) => `${label}${times}回`),
    ...named(LATER_HONORS),
  ];
}

interface PlayerIndex {
  active: Map<string, { player: Player; teamKey: TeamKey }>;
  retired: Map<string, Player>;
  overseas: Map<string, Player>;
}

function indexPlayers(source: DraftReportSource): PlayerIndex {
  const active = new Map<string, { player: Player; teamKey: TeamKey }>();
  for (const [teamKey, team] of Object.entries(source.teams ?? {}) as Array<
    [TeamKey, NonNullable<DraftReportSource['teams']>[TeamKey]]
  >)
    for (const player of [...team.pitchers, ...team.fielders])
      active.set(player.id, { player, teamKey });
  return {
    active,
    retired: new Map(source.retiredPlayers.map((player) => [player.id, player])),
    overseas: new Map(source.overseasPlayers.map((player) => [player.id, player])),
  };
}

/** The last time each player left the league: retired, released or moved to MLB. */
function exitEvents(ledger: NarrativeEventLedger): Map<string, TransactionNarrativeEvent> {
  const exits = new Map<string, TransactionNarrativeEvent>();
  for (const events of Object.values(ledger))
    for (const event of events)
      if (
        event.type === 'transaction' &&
        (event.transactionKind === 'retirement' || event.transactionKind === 'release') &&
        (exits.get(event.playerId)?.year ?? -Infinity) <= event.year
      )
        exits.set(event.playerId, event);
  return exits;
}

function pickStatus(
  playerId: string,
  index: PlayerIndex,
  exit: TransactionNarrativeEvent | undefined,
): Pick<DraftReportPick, 'status' | 'exitYear' | 'currentTeamKey'> {
  const active = index.active.get(playerId);
  if (active) return { status: 'active', exitYear: null, currentTeamKey: active.teamKey };
  const departed = index.overseas.get(playerId) ?? index.retired.get(playerId);
  const lastTeam = isTeamKey(departed?.tk)
    ? departed.tk
    : isTeamKey(exit?.fromTeamKey)
      ? exit.fromTeamKey
      : null;
  const exitYear = exit?.year ?? null;
  if (index.overseas.has(playerId)) return { status: 'mlb', exitYear, currentTeamKey: lastTeam };
  if (!departed && !exit) return { status: 'unknown', exitYear: null, currentTeamKey: null };
  // Left for MLB and no longer on the overseas list: his career ended abroad, in a year
  // the save does not know.
  if (exit?.transactionKind === 'release' && exit.exitReason === 'mlbTransfer')
    return { status: 'retired', exitYear: null, currentTeamKey: lastTeam };
  return {
    status: exit?.transactionKind === 'release' ? 'released' : 'retired',
    exitYear,
    currentTeamKey: lastTeam,
  };
}

/** The mean class value with the extremes (a sixth at each end) set aside. */
export function typicalClassValue(totals: readonly number[]): number {
  const sorted = [...totals].sort((first, second) => first - second);
  const trim = Math.floor(sorted.length / 6);
  const middle = sorted.slice(trim, sorted.length - trim);
  return middle.length ? middle.reduce((sum, total) => sum + total, 0) / middle.length : 0;
}

const PITCHER_ROLES = new Set(['先発', 'リリーフ', 'クローザー', '投手']);

/** One draft, every club's picks and how their careers turned out. */
export function buildDraftReport(source: DraftReportSource, year: number): DraftReport | null {
  const events = draftEventsByYear(source.narrativeEvents).get(year);
  if (!events?.length) return null;
  const index = indexPlayers(source);
  const exits = exitEvents(source.narrativeEvents);
  const drafted = new Set(events.map((event) => event.playerId));

  // Season-by-season value, each season against its own league.
  const value = new Map<string, number>();
  const seasons = new Map<string, number>();
  const credit = (playerId: string, wins: number, played: boolean) => {
    value.set(playerId, (value.get(playerId) ?? 0) + wins);
    if (played) seasons.set(playerId, (seasons.get(playerId) ?? 0) + 1);
  };
  const closedYears = Object.keys(source.yearlyStats)
    .map(Number)
    .filter((seasonYear) => seasonYear > year && source.yearlyStats[String(seasonYear)]?.length)
    .sort((first, second) => first - second);
  for (const seasonYear of closedYears) {
    const records = source.yearlyStats[String(seasonYear)];
    const environment = seasonEnvironment(records.map((record) => record.stats));
    for (const record of records)
      if (drafted.has(record.playerId))
        credit(
          record.playerId,
          seasonWinsAboveReplacement(record.stats, environment, record.position),
          record.stats.g > 0,
        );
  }
  const current = source.currentSeason;
  const currentLines =
    current && current.year > year && !source.yearlyStats[String(current.year)]?.length
      ? Object.entries(current.stats).filter(([, stats]) => stats.g > 0)
      : [];
  if (current && currentLines.length) {
    const environment: SeasonEnvironment = seasonEnvironment(
      currentLines.map(([, stats]) => stats),
    );
    for (const [playerId, stats] of currentLines) {
      if (!drafted.has(playerId)) continue;
      const player = index.active.get(playerId)?.player;
      const position = (player?._assignedPos ?? player?.pos) as FieldPosition | undefined;
      credit(playerId, seasonWinsAboveReplacement(stats, environment, position), true);
    }
  }

  const honorsBy = new Map<string, SeasonHonorRecord[]>();
  for (const honor of source.honorHistory)
    if (drafted.has(honor.playerId))
      honorsBy.set(honor.playerId, [...(honorsBy.get(honor.playerId) ?? []), honor]);
  const titlesBy = new Map<string, Map<string, number>>();
  for (const title of source.awardHistory) {
    if (!drafted.has(title.playerId)) continue;
    const titles = titlesBy.get(title.playerId) ?? new Map<string, number>();
    titles.set(title.titleLabel, (titles.get(title.titleLabel) ?? 0) + 1);
    titlesBy.set(title.playerId, titles);
  }
  const hallStatus = new Map(
    buildHallOfFameCandidates(source).map((candidate) => [candidate.playerId, candidate.status]),
  );

  const picks: DraftReportPick[] = events.map((event) => {
    const snapshot = event.prospectSnapshot;
    const player =
      index.active.get(event.playerId)?.player ??
      index.overseas.get(event.playerId) ??
      index.retired.get(event.playerId);
    const career = source.leagueCareerAccumulated[event.playerId];
    const role = snapshot?.role ?? (player ? (player.isP ? player.role : player.pos) : null);
    return {
      playerId: event.playerId,
      playerName: event.playerName,
      teamKey: event.teamKey,
      round: event.round,
      origin: event.origin ?? null,
      role: role ?? null,
      isPitcher:
        player?.isP ?? (career ? career.type === 'pit' : PITCHER_ROLES.has(snapshot?.role ?? '')),
      poolRank: snapshot?.poolRank ?? null,
      poolSize: snapshot?.poolSize ?? null,
      ...pickStatus(event.playerId, index, exits.get(event.playerId)),
      seasons: seasons.get(event.playerId) ?? 0,
      careerLine: draftCareerLine(career),
      value: value.get(event.playerId) ?? 0,
      honors: honorLabels(
        honorsBy.get(event.playerId) ?? [],
        titlesBy.get(event.playerId) ?? new Map(),
      ),
      hallOfFame: hallStatus.get(event.playerId) === 'inducted',
      hallOfFameCandidate: ['waiting', 'ballot'].includes(hallStatus.get(event.playerId) ?? ''),
      lateRoundStar: false,
      classRank: 0,
    };
  });

  const ranked = [...picks].sort(
    (first, second) =>
      second.value - first.value ||
      first.round - second.round ||
      first.playerId.localeCompare(second.playerId),
  );
  const starCutoff = Math.max(1, Math.ceil(picks.length * STAR_CLASS_SHARE));
  ranked.forEach((pick, position) => {
    pick.classRank = position + 1;
    const lowPick =
      pick.round >= LATE_ROUND ||
      (pick.round > 1 &&
        pick.poolRank !== null &&
        pick.poolSize !== null &&
        pick.poolRank > pick.poolSize / 2);
    const madeIt = pick.value >= STAR_MIN_VALUE || (pick.honors.length > 0 && pick.value > 0);
    pick.lateRoundStar = lowPick && madeIt && pick.classRank <= starCutoff;
  });

  const clubKeys = TEAM_ORDER.filter((teamKey) => picks.some((pick) => pick.teamKey === teamKey));
  const clubs = clubKeys.map((teamKey) => {
    const own = picks
      .filter((pick) => pick.teamKey === teamKey)
      .sort((first, second) => first.round - second.round);
    return {
      teamKey,
      picks: own,
      total: own.reduce((sum, pick) => sum + Math.max(0, pick.value), 0),
      grade: null as DraftGrade | null,
      rank: 0,
    };
  });
  const typical = typicalClassValue(clubs.map((club) => club.total));
  const graded = typical >= MIN_TYPICAL_FOR_GRADES;
  const best = (club: (typeof clubs)[number]) =>
    Math.max(0, ...club.picks.map((pick) => pick.value));
  clubs.sort(
    (first, second) =>
      second.total - first.total ||
      best(second) - best(first) ||
      TEAM_ORDER.indexOf(first.teamKey) - TEAM_ORDER.indexOf(second.teamKey),
  );
  clubs.forEach((club, position) => {
    club.rank = position + 1;
    if (!graded) return;
    const ratio = club.total / typical;
    club.grade = GRADE_STEPS.find(([, minimum]) => ratio >= minimum)?.[0] ?? 'D';
  });

  const inProgress = currentLines.length > 0;
  const lastClosed = closedYears.at(-1) ?? null;
  return {
    year,
    clubs,
    leaders: ranked.filter((pick) => pick.value > 0).slice(0, LEADER_COUNT),
    throughYear: inProgress && current ? current.year : lastClosed,
    inProgress,
    completedSeasons: closedYears.length,
    provisional: closedYears.length < SETTLED_SEASONS,
    graded,
  };
}

/**
 * The draft to open first: the newest one already graded; failing that, the newest whose
 * class has played since (closed, or under way now); failing that, the newest.
 */
export function defaultDraftReportYear(
  source: DraftReportSource,
  years: readonly number[],
): number | null {
  for (const year of years) if (buildDraftReport(source, year)?.graded) return year;
  const played = (stats: AccumulatedStats) => Object.values(stats).some((line) => line.g > 0);
  const seasonYears = [
    ...Object.keys(source.yearlyStats).map(Number),
    ...(source.currentSeason && played(source.currentSeason.stats)
      ? [source.currentSeason.year]
      : []),
  ];
  return (
    years.find((year) => seasonYears.some((seasonYear) => seasonYear > year)) ?? years[0] ?? null
  );
}
