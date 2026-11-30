import type { GameBoxScore } from './boxScore';
import { detectGameFeats, gameFeatLabel, type GameFeatType } from './feats';
import type {
  AccumulatedStats,
  BatterStats,
  PitcherStats,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from './types';

export type AchievementKind = 'milestone' | 'seasonRecord' | 'careerRecord' | 'feat';

/** How each kind is named wherever it is shown: notices, articles, the record books. */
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
}

function buildPlayerInfo(teams: Teams): Map<string, PlayerInfo> {
  const info = new Map<string, PlayerInfo>();
  for (const [teamKey, team] of Object.entries(teams) as Array<[TeamKey, Teams[TeamKey]]>) {
    for (const player of [...team.fielders, ...team.pitchers]) {
      info.set(player.id, { name: player.name, teamKey });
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
): AchievementEvent[] {
  const events: AchievementEvent[] = [];
  for (const [playerId, afterStats] of Object.entries(after)) {
    const info = playerInfo.get(playerId);
    if (!info) continue;
    for (const definition of MILESTONE_DEFINITIONS) {
      if (afterStats.type !== definition.kind) continue;
      const beforeValue = metricValue(definition, before[playerId]),
        afterValue = metricValue(definition, afterStats);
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
          metricLabel: definition.label,
          value: threshold,
          year,
          date,
        });
      }
    }
  }
  return events;
}

/** The best single-season total anyone has ever recorded for this metric, across every
 * completed season in `yearlyStats` - the real "single-season record" a current player's
 * in-progress season is measured against. Comparing against current-season contemporaries
 * instead (as an earlier version of this function did) meant that on a brand-new save,
 * with nobody on record for anything yet, nearly every regular player would trivially
 * "break the record" simply by clearing the season floor - see the flood of ~270 false
 * positives caught by live verification of a single fresh season. Comparing against
 * completed-season history keeps this rare and meaningful, and correctly yields nothing
 * to celebrate in the very first season of a new save, when no history exists yet.
 */
function bestSingleSeasonValue(
  definition: CountingMetricDefinition,
  yearlyStats: YearlyPlayerRecords,
): { value: number; holderName: string } | null {
  let best: { value: number; holderName: string } | null = null;
  for (const records of Object.values(yearlyStats)) {
    for (const record of records) {
      if (record.stats.type !== definition.kind) continue;
      const value = metricValue(definition, record.stats);
      if (!best || value > best.value) best = { value, holderName: record.playerName };
    }
  }
  return best;
}

function detectSeasonRecords(
  before: AccumulatedStats,
  after: AccumulatedStats,
  playerInfo: Map<string, PlayerInfo>,
  yearlyStats: YearlyPlayerRecords,
  year: number,
  date: string,
): AchievementEvent[] {
  const events: AchievementEvent[] = [];
  for (const [playerId, afterStats] of Object.entries(after)) {
    const info = playerInfo.get(playerId);
    if (!info) continue;
    for (const definition of RECORD_METRICS) {
      if (afterStats.type !== definition.kind) continue;
      const afterValue = metricValue(definition, afterStats);
      const floor = SEASON_RECORD_FLOOR[definition.key as string] ?? Infinity;
      if (afterValue < floor) continue;
      const rival = bestSingleSeasonValue(definition, yearlyStats);
      if (!rival) continue;
      const beforeValue = metricValue(definition, before[playerId]);
      if (beforeValue > rival.value || afterValue <= rival.value) continue;
      events.push({
        id: `seasonRecord:${year}:${playerId}:${definition.key}`,
        kind: 'seasonRecord',
        playerId,
        playerName: info.name,
        teamKey: info.teamKey,
        metricLabel: definition.label,
        value: afterValue,
        previousValue: rival.value,
        previousHolderName: rival.holderName,
        year,
        date,
      });
    }
  }
  return events;
}

/** Career totals through the end of the last completed season, per player - the frozen
 * baseline career-record detection compares this year's in-progress totals against. */
function careerBaselines(
  yearlyStats: YearlyPlayerRecords,
): Map<string, { value: Partial<Record<string, number>>; name: string }> {
  const totals = new Map<string, { value: Partial<Record<string, number>>; name: string }>();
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
  return totals;
}

function detectCareerRecords(
  after: AccumulatedStats,
  playerInfo: Map<string, PlayerInfo>,
  yearlyStats: YearlyPlayerRecords,
  year: number,
  date: string,
): AchievementEvent[] {
  const baselines = careerBaselines(yearlyStats);
  const events: AchievementEvent[] = [];
  for (const [playerId, afterStats] of Object.entries(after)) {
    const info = playerInfo.get(playerId);
    if (!info) continue;
    const selfBaseline = baselines.get(playerId);
    for (const definition of RECORD_METRICS) {
      if (afterStats.type !== definition.kind) continue;
      const afterValue = metricValue(definition, afterStats);
      const floor = CAREER_RECORD_FLOOR[definition.key as string] ?? Infinity;
      if (afterValue < floor) continue;
      const beforeValue = selfBaseline?.value[definition.key as string] ?? 0;
      let rivalValue = 0,
        rivalName: string | null = null;
      for (const [otherId, other] of baselines) {
        if (otherId === playerId) continue;
        const value = other.value[definition.key as string] ?? 0;
        if (value > rivalValue) {
          rivalValue = value;
          rivalName = other.name;
        }
      }
      if (beforeValue > rivalValue || afterValue <= rivalValue) continue;
      events.push({
        id: `careerRecord:${playerId}:${definition.key}:${rivalValue}`,
        kind: 'careerRecord',
        playerId,
        playerName: info.name,
        teamKey: info.teamKey,
        metricLabel: definition.label,
        value: afterValue,
        previousValue: rivalValue > 0 ? rivalValue : null,
        previousHolderName: rivalName,
        year,
        date,
      });
    }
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
}): AchievementEvent[] {
  const playerInfo = buildPlayerInfo(input.teams);
  return [
    ...detectCareerMilestones(
      input.beforeCareerStats,
      input.afterCareerStats,
      playerInfo,
      input.year,
      input.date,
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

const featGroup = (feat: Pick<AchievementFeat, 'type' | 'postseason'>): string =>
  `${feat.type}:${feat.postseason ? 'post' : 'regular'}`;

/**
 * Feats in a batch of finished games, numbered against every feat already in `history`
 * (史上○人目). The regular season and the postseason keep separate counts.
 */
export function detectFeatAchievements(
  boxes: readonly GameBoxScore[],
  history: readonly AchievementEvent[],
): AchievementEvent[] {
  const seenIds = new Set(history.map((event) => event.id));
  const tallies = new Map<string, { occurrences: number; players: Set<string> }>();
  const tally = (group: string) => {
    let entry = tallies.get(group);
    if (!entry) {
      entry = { occurrences: 0, players: new Set() };
      tallies.set(group, entry);
    }
    return entry;
  };
  for (const event of history) {
    if (event.kind !== 'feat' || !event.feat) continue;
    const entry = tally(featGroup(event.feat));
    entry.occurrences += 1;
    entry.players.add(event.playerId);
  }
  const ordered = [...boxes].sort(
    (first, second) =>
      first.date.localeCompare(second.date) || first.gameId.localeCompare(second.gameId),
  );
  const events: AchievementEvent[] = [];
  for (const box of ordered) {
    const postseason = isPostseasonGameId(box.gameId);
    for (const feat of detectGameFeats(box)) {
      const id = `feat:${box.gameId}:${feat.playerId}:${feat.type}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const entry = tally(featGroup({ type: feat.type, postseason }));
      entry.occurrences += 1;
      entry.players.add(feat.playerId);
      const playerCount = feat.type === 'combinedNoHitter' ? entry.occurrences : entry.players.size;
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
        year: box.seasonYear,
        date: box.date,
        feat: {
          type: feat.type,
          gameId: box.gameId,
          opponentKey: feat.opponentKey,
          postseason,
          occurrence: entry.occurrences,
          playerCount,
          ...(feat.pitcherNames ? { pitcherNames: feat.pitcherNames } : {}),
        },
      });
    }
  }
  return events;
}

/** 「史上3人目」, 「史上3人目（4度目）」 when someone did it twice, or 「史上2度目」 for a
 * combined no-hitter, which belongs to no single player. */
export function featOrdinalText(feat: AchievementFeat): string {
  const prefix = feat.postseason ? 'ポストシーズン史上' : '史上';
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

/**
 * A single-season record is detected the day it is broken; this keeps that year's entry at
 * the player's running total, so the year's review shows how far he took it.
 */
export function refreshSeasonRecordValues(
  history: AchievementEvent[],
  year: number,
  seasonStats: AccumulatedStats,
  date: string,
): AchievementEvent[] {
  let changed = false;
  const next = history.map((event) => {
    if (event.kind !== 'seasonRecord' || event.year !== year) return event;
    const definition = RECORD_METRICS.find((metric) => metric.label === event.metricLabel);
    if (!definition) return event;
    const value = metricValue(definition, seasonStats[event.playerId]);
    if (value <= event.value) return event;
    changed = true;
    return { ...event, value, date };
  });
  return changed ? next : history;
}
