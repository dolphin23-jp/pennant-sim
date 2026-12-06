import { dateWhenReached } from './achievementDates';
import type { GameBoxScore } from './boxScore';
import { TINFO } from '../data';
import { mlbMilestoneValue } from './mlb';
import {
  COMBINED_PERFECT_LABEL,
  detectGameFeats,
  gameFeatLabel,
  type GameFeat,
  type GameFeatType,
} from './feats';
import type {
  AccumulatedStats,
  BatterStats,
  PitcherStats,
  Player,
  PlayerStats,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from './types';

export type AchievementKind = 'milestone' | 'seasonRecord' | 'careerRecord' | 'feat';

/** How each kind is named wherever it is shown: notices, articles, the record books. */
/** 7d: a milestone's label when the count takes in MLB seasons (日米通算安打). */
export const NICHIBEI_PREFIX = '日米通算';

export const ACHIEVEMENT_KIND_LABEL: Record<AchievementKind, string> = {
  milestone: 'メモリアル',
  // The best single season anyone in the league has had.
  seasonRecord: 'シーズン最多記録',
  // Career totals are compared across every club, so this is the league's record.
  careerRecord: 'リーグ通算最多記録',
  feat: '快挙',
};

/** A single-game feat's place in history. */
export interface AchievementFeat {
  type: GameFeatType;
  gameId: string;
  opponentKey: TeamKey;
  /** Climax Series and Japan Series feats are counted apart from the regular season's. */
  postseason: boolean;
  /** Times the feat has been achieved, this one included. */
  occurrence: number;
  /** Different players who have achieved it, this one's player included. */
  playerCount: number;
  /** A combined no-hitter's pitchers, in order. */
  pitcherNames?: string[];
  /** The last time a feat of this kind was done, if ever. */
  previous?: AchievementFeatPrevious;
}

/** Who did a feat last, and when: for 「○年の△△以来」. */
export interface AchievementFeatPrevious {
  playerName: string;
  teamKey: TeamKey;
  year: number;
  date: string;
}

export interface AchievementEvent {
  id: string;
  kind: AchievementKind;
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  metricLabel: string;
  value: number;
  /** Only set for record-breaking events (not plain milestones). */
  previousValue?: number | null;
  previousHolderName?: string | null;
  year: number;
  date: string;
  /** Only on feats (kind 'feat'). */
  feat?: AchievementFeat;
}

interface CountingMetricDefinition {
  key: keyof BatterStats | keyof PitcherStats;
  kind: 'bat' | 'pit';
  label: string;
}

const BATTER_RECORD_METRICS: CountingMetricDefinition[] = [
  { key: 'hr', kind: 'bat', label: '本塁打' },
  { key: 'h', kind: 'bat', label: '安打' },
  { key: 'rbi', kind: 'bat', label: '打点' },
  { key: 'sb', kind: 'bat', label: '盗塁' },
];
const PITCHER_RECORD_METRICS: CountingMetricDefinition[] = [
  { key: 'w', kind: 'pit', label: '勝利' },
  { key: 'k', kind: 'pit', label: '奪三振' },
  { key: 'sv', kind: 'pit', label: 'セーブ' },
  { key: 'hld', kind: 'pit', label: 'ホールド' },
];
const RECORD_METRICS: CountingMetricDefinition[] = [
  ...BATTER_RECORD_METRICS,
  ...PITCHER_RECORD_METRICS,
];

// Below these, a "record" is too trivial to be worth a celebration (a rookie's 3rd
// career hit is not a record, even if literally nobody else has 3 hits yet in a
// freshly-started game).
const SEASON_RECORD_FLOOR: Partial<Record<string, number>> = {
  hr: 20,
  h: 100,
  rbi: 50,
  sb: 20,
  w: 10,
  k: 100,
  sv: 15,
  hld: 15,
};
const CAREER_RECORD_FLOOR: Partial<Record<string, number>> = {
  hr: 100,
  h: 500,
  rbi: 300,
  sb: 100,
  w: 50,
  k: 500,
  sv: 80,
  hld: 80,
};

interface MilestoneDefinition {
  key: keyof BatterStats | keyof PitcherStats;
  kind: 'bat' | 'pit';
  label: string;
  start: number;
  step: number;
}

// 2000本以降の1000本ごと、200勝以降の100勝ごと、250セーブ以降の150セーブごと、
// 250ホールド以降の150ホールドごと、300盗塁以降の200盗塁ごと。
const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  { key: 'h', kind: 'bat', label: '通算安打', start: 2000, step: 1000 },
  { key: 'w', kind: 'pit', label: '通算勝利', start: 200, step: 100 },
  { key: 'sv', kind: 'pit', label: '通算セーブ', start: 250, step: 150 },
  { key: 'hld', kind: 'pit', label: '通算ホールド', start: 250, step: 150 },
  { key: 'sb', kind: 'bat', label: '通算盗塁', start: 300, step: 200 },
];

function metricValue(
  definition: { key: keyof BatterStats | keyof PitcherStats; kind: 'bat' | 'pit' },
  stats: BatterStats | PitcherStats | undefined,
): number {
  if (!stats || stats.type !== definition.kind) return 0;
  const value = (stats as unknown as Record<string, unknown>)[definition.key];
  return typeof value === 'number' ? value : 0;
}

/** Every threshold strictly greater than `before` and at most `after`, e.g. crossing
 * from 1950 to 3200 hits with start=2000/step=1000 yields [2000, 3000]. */
function crossedThresholds(before: number, after: number, start: number, step: number): number[] {
  if (after < start) return [];
  const thresholds: number[] = [];
  let threshold = start;
  while (threshold <= after) {
    if (threshold > before) thresholds.push(threshold);
    threshold += step;
  }
  return thresholds;
}

interface PlayerInfo {
  name: string;
  teamKey: TeamKey;
  /** The player, for the MLB seasons (日米通算 milestones). */
  player: Player;
}

function buildPlayerInfo(teams: Teams): Map<string, PlayerInfo> {
  const info = new Map<string, PlayerInfo>();
  for (const [teamKey, team] of Object.entries(teams) as Array<[TeamKey, Teams[TeamKey]]>) {
    for (const player of [...team.fielders, ...team.pitchers]) {
      info.set(player.id, { name: player.name, teamKey, player });
    }
  }
  return info;
}

function detectCareerMilestones(
  before: AccumulatedStats,
  after: AccumulatedStats,
  playerInfo: Map<string, PlayerInfo>,
  year: number,
  date: string,
  boxes: readonly GameBoxScore[] = [],
): AchievementEvent[] {
  const events: AchievementEvent[] = [];
  for (const [playerId, afterStats] of Object.entries(after)) {
    const info = playerInfo.get(playerId);
    if (!info) continue;
    for (const definition of MILESTONE_DEFINITIONS) {
      if (afterStats.type !== definition.kind) continue;
      // 7d: a player back from MLB counts the seasons there too (日米通算), as 名球会 does.
      const read = (stats: PlayerStats) => metricValue(definition, stats);
      const mlbValue = mlbMilestoneValue(info.player, definition.kind, read),
        beforeValue = metricValue(definition, before[playerId]) + mlbValue,
        afterValue = metricValue(definition, afterStats) + mlbValue;
      for (const threshold of crossedThresholds(
        beforeValue,
        afterValue,
        definition.start,
        definition.step,
      )) {
        events.push({
          id: `milestone:${playerId}:${definition.key}:${threshold}`,
          kind: 'milestone',
          playerId,
          playerName: info.name,
          teamKey: info.teamKey,
          metricLabel:
            mlbValue > 0
              ? `${NICHIBEI_PREFIX}${definition.label.replace(/^通算/, '')}`
              : definition.label,
          value: threshold,
          year,
          // The game it happened in, when the advance's games are at hand.
          date:
            dateWhenReached(boxes, playerId, before[playerId], read, threshold - mlbValue) ?? date,
        });
      }
    }
  }
  return events;
}

/**
 * A total a record is measured against: one player's running total, or (`playerId` null) the
 * best completed season, which no player's current season can be.
 */
interface RecordMark {
  playerId: string | null;
  holderName: string;
  value: number;
}

/** The two highest marks of one metric, so the best mark other than a given player's is one
 * lookup. Equal marks stay tied: the second keeps the first's value. */
interface MarkLeaders {
  first: RecordMark | null;
  second: RecordMark | null;
}

function leadersOf(marks: Iterable<RecordMark>): MarkLeaders {
  const leaders: MarkLeaders = { first: null, second: null };
  for (const mark of marks) {
    if (!leaders.first || mark.value > leaders.first.value) {
      leaders.second = leaders.first;
      leaders.first = mark;
    } else if (!leaders.second || mark.value > leaders.second.value) {
      leaders.second = mark;
    }
  }
  return leaders;
}

/** The best mark that is not this player's own. */
const bestOtherThan = (leaders: MarkLeaders, playerId: string): RecordMark | null =>
  leaders.first && leaders.first.playerId !== playerId ? leaders.first : leaders.second;

/**
 * The player, if any, who took a record in this batch of games: alone at the top afterwards,
 * ahead of every other mark (the other players' live totals included), and not ahead of the
 * best other mark before the batch, so he passed it now. Only one player can lead, so two
 * players passing an old mark in the same season, or a challenger passing an active
 * leader's total from last winter, make no record. `previous` is the record he took: the
 * mark that led before the batch, at its holder's total now (an active holder may have
 * added to it in the same games).
 */
function newRecordHolder(
  before: MarkLeaders,
  after: MarkLeaders,
  valueOf: (playerId: string, when: 'before' | 'after') => number,
): { playerId: string; value: number; previous: RecordMark | null } | null {
  const leader = after.first;
  if (!leader?.playerId) return null;
  const rival = bestOtherThan(after, leader.playerId);
  if (rival && leader.value <= rival.value) return null;
  const holder = bestOtherThan(before, leader.playerId);
  if (valueOf(leader.playerId, 'before') > (holder?.value ?? 0)) return null;
  const previous =
    holder?.playerId != null ? { ...holder, value: valueOf(holder.playerId, 'after') } : holder;
  return { playerId: leader.playerId, value: leader.value, previous };
}

/** Every player's running total of one metric. */
function* runningMarks(
  definition: CountingMetricDefinition,
  stats: AccumulatedStats,
): Generator<RecordMark> {
  for (const [playerId, line] of Object.entries(stats))
    if (line.type === definition.kind)
      yield { playerId, holderName: line.name, value: metricValue(definition, line) };
}

const completedSeasonBestCache = new WeakMap<
  YearlyPlayerRecords,
  Map<string, { value: number; holderName: string }>
>();

/** The best single-season total anyone has ever recorded for this metric, across every
 * completed season in `yearlyStats` - the real "single-season record" a current player's
 * in-progress season is measured against. Comparing against current-season contemporaries
 * instead (as an earlier version of this function did) meant that on a brand-new save,
 * with nobody on record for anything yet, nearly every regular player would trivially
 * "break the record" simply by clearing the season floor - see the flood of ~270 false
 * positives caught by live verification of a single fresh season. Comparing against
 * completed-season history keeps this rare and meaningful, and correctly yields nothing
 * to celebrate in the very first season of a new save, when no history exists yet. The
 * current season's other totals are an extra bar on top of this one (detectSeasonRecords).
 */
function bestSingleSeasonValue(
  definition: CountingMetricDefinition,
  yearlyStats: YearlyPlayerRecords,
): { value: number; holderName: string } | null {
  let bests = completedSeasonBestCache.get(yearlyStats);
  if (!bests) {
    bests = new Map();
    for (const records of Object.values(yearlyStats)) {
      for (const record of records) {
        for (const metric of RECORD_METRICS) {
          if (record.stats.type !== metric.kind) continue;
          const value = metricValue(metric, record.stats);
          const best = bests.get(metric.key as string);
          if (!best || value > best.value)
            bests.set(metric.key as string, { value, holderName: record.playerName });
        }
      }
    }
    completedSeasonBestCache.set(yearlyStats, bests);
  }
  return bests.get(definition.key as string) ?? null;
}

/**
 * Single-season records, against the best completed season and every other player's season
 * so far: two players passing the old record in the same season make one record, the
 * leader's. A season record still needs history (nothing is a record in a save's first year).
 */
function detectSeasonRecords(
  before: AccumulatedStats,
  after: AccumulatedStats,
  playerInfo: Map<string, PlayerInfo>,
  yearlyStats: YearlyPlayerRecords,
  year: number,
  date: string,
): AchievementEvent[] {
  const events: AchievementEvent[] = [];
  for (const definition of RECORD_METRICS) {
    const completed = bestSingleSeasonValue(definition, yearlyStats);
    if (!completed) continue;
    const history: RecordMark = { playerId: null, ...completed };
    const holder = newRecordHolder(
      leadersOf([history, ...runningMarks(definition, before)]),
      leadersOf([history, ...runningMarks(definition, after)]),
      (playerId, when) => metricValue(definition, (when === 'before' ? before : after)[playerId]),
    );
    const info = holder && playerInfo.get(holder.playerId);
    if (!holder || !info) continue;
    if (holder.value < (SEASON_RECORD_FLOOR[definition.key as string] ?? Infinity)) continue;
    events.push({
      id: `seasonRecord:${year}:${holder.playerId}:${definition.key}`,
      kind: 'seasonRecord',
      playerId: holder.playerId,
      playerName: info.name,
      teamKey: info.teamKey,
      metricLabel: definition.label,
      value: holder.value,
      previousValue: holder.previous?.value ?? null,
      previousHolderName: holder.previous?.holderName ?? null,
      year,
      date,
    });
  }
  return events;
}

type CareerBaselines = Map<string, { value: Partial<Record<string, number>>; name: string }>;

const careerBaselineCache = new WeakMap<YearlyPlayerRecords, CareerBaselines>();

/** Career totals through the end of the last completed season, per player: the totals of
 * players who are no longer playing, and a floor under everyone else's running total. */
function careerBaselines(yearlyStats: YearlyPlayerRecords): CareerBaselines {
  const cached = careerBaselineCache.get(yearlyStats);
  if (cached) return cached;
  const totals: CareerBaselines = new Map();
  for (const records of Object.values(yearlyStats)) {
    for (const record of records) {
      const entry = totals.get(record.playerId) ?? { value: {}, name: record.playerName };
      for (const definition of RECORD_METRICS) {
        if (record.stats.type !== definition.kind) continue;
        const current = entry.value[definition.key as string] ?? 0;
        entry.value[definition.key as string] = current + metricValue(definition, record.stats);
      }
      entry.name = record.playerName;
      totals.set(record.playerId, entry);
    }
  }
  careerBaselineCache.set(yearlyStats, totals);
  return totals;
}

/** Every player's career total of one metric: the larger of his completed seasons' sum and
 * his running total, so a retired legend and an active leader both count. */
function* careerMarks(
  definition: CountingMetricDefinition,
  baselines: CareerBaselines,
  stats: AccumulatedStats,
): Generator<RecordMark> {
  const key = definition.key as string;
  for (const [playerId, baseline] of baselines)
    yield {
      playerId,
      holderName: baseline.name,
      value: Math.max(baseline.value[key] ?? 0, metricValue(definition, stats[playerId])),
    };
  for (const mark of runningMarks(definition, stats))
    if (mark.playerId && !baselines.has(mark.playerId)) yield mark;
}

/**
 * League career records, against every other player's career total as it stands: the
 * completed seasons of players no longer playing and the running totals of those still
 * playing. A challenger who passes an active leader's total from last winter has not passed
 * the leader; only the player who takes the lead sets a record.
 */
function detectCareerRecords(
  before: AccumulatedStats,
  after: AccumulatedStats,
  playerInfo: Map<string, PlayerInfo>,
  yearlyStats: YearlyPlayerRecords,
  year: number,
  date: string,
): AchievementEvent[] {
  const baselines = careerBaselines(yearlyStats);
  const events: AchievementEvent[] = [];
  for (const definition of RECORD_METRICS) {
    const key = definition.key as string;
    const holder = newRecordHolder(
      leadersOf(careerMarks(definition, baselines, before)),
      leadersOf(careerMarks(definition, baselines, after)),
      (playerId, when) =>
        Math.max(
          baselines.get(playerId)?.value[key] ?? 0,
          metricValue(definition, (when === 'before' ? before : after)[playerId]),
        ),
    );
    const info = holder && playerInfo.get(holder.playerId);
    if (!holder || !info) continue;
    const value = metricValue(definition, after[holder.playerId]);
    if (value < (CAREER_RECORD_FLOOR[key] ?? Infinity)) continue;
    const previousValue = holder.previous?.value ?? 0;
    events.push({
      id: `careerRecord:${holder.playerId}:${key}:${previousValue}`,
      kind: 'careerRecord',
      playerId: holder.playerId,
      playerName: info.name,
      teamKey: info.teamKey,
      metricLabel: definition.label,
      value,
      previousValue: previousValue > 0 ? previousValue : null,
      previousHolderName: previousValue > 0 ? (holder.previous?.holderName ?? null) : null,
      year,
      date,
    });
  }
  return events;
}

export function detectAchievements(input: {
  year: number;
  date: string;
  teams: Teams;
  beforeSeasonStats: AccumulatedStats;
  afterSeasonStats: AccumulatedStats;
  beforeCareerStats: AccumulatedStats;
  afterCareerStats: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
  /** Every game the advance played, in order: milestones are dated to the game they came
   * in rather than to the advance's last day. */
  boxes?: readonly GameBoxScore[];
}): AchievementEvent[] {
  const playerInfo = buildPlayerInfo(input.teams);
  return [
    ...detectCareerMilestones(
      input.beforeCareerStats,
      input.afterCareerStats,
      playerInfo,
      input.year,
      input.date,
      input.boxes,
    ),
    ...detectSeasonRecords(
      input.beforeSeasonStats,
      input.afterSeasonStats,
      playerInfo,
      input.yearlyStats,
      input.year,
      input.date,
    ),
    ...detectCareerRecords(
      input.beforeCareerStats,
      input.afterCareerStats,
      playerInfo,
      input.yearlyStats,
      input.year,
      input.date,
    ),
  ];
}

// ---------------------------------------------------------------------------------------
// 快挙 (single-game feats)

export const isPostseasonGameId = (gameId: string): boolean => gameId.startsWith('postseason:');

/** A combined no-hitter in which nobody reached base (継投完全試合). Its label says so, in
 * saves of every age (gameFeatLabel). */
export const isCombinedPerfectGame = (event: Pick<AchievementEvent, 'feat' | 'metricLabel'>) =>
  event.feat?.type === 'combinedNoHitter' && event.metricLabel === COMBINED_PERFECT_LABEL;

/** Feats are numbered by kind: a 継投完全試合 apart from the other combined no-hitters, and
 * the postseason apart from the regular season. */
const featGroup = (type: GameFeatType, postseason: boolean, perfect: boolean): string =>
  `${type}${type === 'combinedNoHitter' && perfect ? ':perfect' : ''}:${postseason ? 'post' : 'regular'}`;

/** The feats already on record, tallied by group: how often, by whom, and the latest. */
type FeatTally = Map<
  string,
  { occurrences: number; players: Set<string>; latest: AchievementFeatPrevious | null }
>;

function tallyFeats(history: readonly AchievementEvent[]): FeatTally {
  const tallies: FeatTally = new Map();
  const ordered = history
    .filter((event) => event.kind === 'feat' && event.feat)
    .sort((first, second) => first.date.localeCompare(second.date));
  for (const event of ordered) {
    const feat = event.feat!;
    recordFeat(tallies, featGroup(feat.type, feat.postseason, isCombinedPerfectGame(event)), {
      playerId: event.playerId,
      playerName: feat.pitcherNames?.join('→') ?? event.playerName,
      teamKey: event.teamKey,
      year: event.year,
      date: event.date,
    });
  }
  return tallies;
}

/** Counts one more feat in its group and returns its place in history, with the one before. */
function recordFeat(
  tallies: FeatTally,
  group: string,
  holder: AchievementFeatPrevious & { playerId: string },
) {
  let entry = tallies.get(group);
  if (!entry) {
    entry = { occurrences: 0, players: new Set(), latest: null };
    tallies.set(group, entry);
  }
  const previous = entry.latest;
  entry.occurrences += 1;
  entry.players.add(holder.playerId);
  entry.latest = {
    playerName: holder.playerName,
    teamKey: holder.teamKey,
    year: holder.year,
    date: holder.date,
  };
  return { occurrences: entry.occurrences, players: entry.players.size, previous };
}

/** One game's feat, as the history numbers it. */
export interface FeatOccasion {
  feat: GameFeat;
  gameId: string;
  date: string;
  year: number;
  postseason: boolean;
}

/** Number feats in date order against every feat already in `history` (史上○人目), each
 * with the one of its kind before it. Feats already in `history` (by id) are skipped. */
export function numberFeats(
  occasions: readonly FeatOccasion[],
  history: readonly AchievementEvent[],
): AchievementEvent[] {
  const seenIds = new Set(history.map((event) => event.id));
  const tallies = tallyFeats(history);
  const ordered = [...occasions].sort(
    (first, second) =>
      first.date.localeCompare(second.date) || first.gameId.localeCompare(second.gameId),
  );
  const events: AchievementEvent[] = [];
  for (const { feat, gameId, date, year, postseason } of ordered) {
    const id = `feat:${gameId}:${feat.playerId}:${feat.type}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const place = recordFeat(tallies, featGroup(feat.type, postseason, feat.perfect === true), {
      playerId: feat.playerId,
      playerName: feat.pitcherNames?.join('→') ?? feat.playerName,
      teamKey: feat.teamKey,
      year,
      date,
    });
    const playerCount = feat.type === 'combinedNoHitter' ? place.occurrences : place.players;
    events.push({
      id,
      kind: 'feat',
      playerId: feat.playerId,
      playerName: feat.playerName,
      teamKey: feat.teamKey,
      metricLabel: gameFeatLabel(feat),
      value: playerCount,
      previousValue: null,
      previousHolderName: null,
      year,
      date,
      feat: {
        type: feat.type,
        gameId,
        opponentKey: feat.opponentKey,
        postseason,
        occurrence: place.occurrences,
        playerCount,
        ...(feat.pitcherNames ? { pitcherNames: feat.pitcherNames } : {}),
        ...(place.previous ? { previous: place.previous } : {}),
      },
    });
  }
  return events;
}

/**
 * Feats in a batch of finished games, numbered against every feat already in `history`
 * (史上○人目). The regular season and the postseason keep separate counts, and so does the
 * 継投完全試合. History holds this save's games and, in a game begun since 架空史 had feats,
 * the ones its generated seasons recorded (createFictionalLeagueHistory).
 */
export function detectFeatAchievements(
  boxes: readonly GameBoxScore[],
  history: readonly AchievementEvent[],
): AchievementEvent[] {
  return numberFeats(
    boxes.flatMap((box) =>
      detectGameFeats(box).map((feat) => ({
        feat,
        gameId: box.gameId,
        date: box.date,
        year: box.seasonYear,
        postseason: isPostseasonGameId(box.gameId),
      })),
    ),
    history,
  );
}

/** 「2019年の山田（巨人）以来7年ぶり」: the last time the feat was done, or null. One earlier
 * the same season reads 「今季6月3日の山田（巨人）以来」. */
export function featPreviousText(feat: AchievementFeat, year: number): string | null {
  const previous = feat.previous;
  if (!previous) return null;
  const club = TINFO[previous.teamKey]?.ab ?? '';
  const who = `${previous.playerName}${club ? `（${club}）` : ''}`;
  const gap = year - previous.year;
  if (gap > 0) return `${previous.year}年の${who}以来${gap}年ぶり`;
  const [, month, day] = previous.date.split('-').map(Number);
  return `今季${month}月${day}日の${who}以来`;
}

/** 「史上初」 the first time, then 「史上3人目」, 「史上3人目（4度目）」 when someone did it
 * twice, or 「史上2度目」 for a combined no-hitter, which belongs to no single player. 史上
 * counts this save's games (detectFeatAchievements). */
export function featOrdinalText(feat: AchievementFeat): string {
  const prefix = feat.postseason ? 'ポストシーズン史上' : '史上';
  if (feat.occurrence === 1) return `${prefix}初`;
  if (feat.type === 'combinedNoHitter') return `${prefix}${feat.occurrence}度目`;
  return feat.occurrence === feat.playerCount
    ? `${prefix}${feat.playerCount}人目`
    : `${prefix}${feat.playerCount}人目（${feat.occurrence}度目）`;
}

/** The figure shown after an achievement's name: the value, or a feat's place in history. */
export function achievementValueText(event: AchievementEvent): string {
  if (event.kind === 'feat') return event.feat ? featOrdinalText(event.feat) : '';
  return String(event.value);
}

// ---------------------------------------------------------------------------------------
// One entry per record

/** A record is one entry per player, metric, kind and year, however often it is extended;
 * every other achievement is its own event. */
function achievementKey(event: AchievementEvent): string {
  return event.kind === 'seasonRecord' || event.kind === 'careerRecord'
    ? `${event.kind}:${event.year}:${event.playerId}:${event.metricLabel}`
    : event.id;
}

/**
 * Adds a batch of detected achievements to the history. A record already in it is updated
 * in place to the latest value and date, keeping the record it originally broke (従来の記録);
 * duplicates already in the history (older saves appended every detection) are folded the
 * same way. `added` holds only what is new, for notices and popularity.
 */
export function mergeAchievements(
  history: readonly AchievementEvent[],
  incoming: readonly AchievementEvent[] = [],
): { history: AchievementEvent[]; added: AchievementEvent[] } {
  const merged: AchievementEvent[] = [];
  const index = new Map<string, number>();
  const added: AchievementEvent[] = [];
  const fold = (event: AchievementEvent, isNew: boolean) => {
    const key = achievementKey(event);
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, merged.length);
      merged.push(event);
      if (isNew) added.push(event);
      return;
    }
    const existing = merged[at]!;
    if (existing.value === event.value && existing.date === event.date) return;
    merged[at] = { ...existing, value: event.value, date: event.date };
  };
  for (const event of history) fold(event, false);
  for (const event of incoming) fold(event, true);
  return { history: merged, added };
}

/** One entry per record, for histories saved before records were merged. */
export const dedupeAchievements = (events: readonly AchievementEvent[]): AchievementEvent[] =>
  mergeAchievements(events).history;

/** Moves this year's entries of one record kind to their holders' running totals while they
 * still hold the record: once another player's total passes his, the entry keeps the mark
 * he held, and the player who passed him has an entry of his own. */
function refreshRecordEntries(
  kind: 'seasonRecord' | 'careerRecord',
  history: AchievementEvent[],
  year: number,
  stats: AccumulatedStats,
  date: string,
): AchievementEvent[] {
  const leaders = new Map<string, MarkLeaders>();
  let changed = false;
  const next = history.map((event) => {
    if (event.kind !== kind || event.year !== year) return event;
    const definition = RECORD_METRICS.find((metric) => metric.label === event.metricLabel);
    if (!definition) return event;
    const value = metricValue(definition, stats[event.playerId]);
    if (value <= event.value) return event;
    const key = definition.key as string;
    if (!leaders.has(key)) leaders.set(key, leadersOf(runningMarks(definition, stats)));
    const rival = bestOtherThan(leaders.get(key)!, event.playerId);
    if (rival && value <= rival.value) return event;
    changed = true;
    return { ...event, value, date };
  });
  return changed ? next : history;
}

/**
 * A single-season record is detected the day it is broken; this keeps that year's entry at
 * the player's running total, so the year's review shows how far he took it (as long as he
 * still leads the season: completed seasons are behind him already).
 */
export const refreshSeasonRecordValues = (
  history: AchievementEvent[],
  year: number,
  seasonStats: AccumulatedStats,
  date: string,
): AchievementEvent[] => refreshRecordEntries('seasonRecord', history, year, seasonStats, date);

/** The same for this year's league career records, against everyone's career totals. */
export const refreshCareerRecordValues = (
  history: AchievementEvent[],
  year: number,
  careerStats: AccumulatedStats,
  date: string,
): AchievementEvent[] => refreshRecordEntries('careerRecord', history, year, careerStats, date);
