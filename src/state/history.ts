import type {
  AccumulatedStats,
  PlayerStats,
  SeasonHonorId,
  SeasonHonorRecord,
  SeasonTitleId,
  SeasonTitleRecord,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from '../engine';
import { TINFO } from '../data';
import { clamp, hashSeed, mlbCareerStats, nichibeiCareerStats, seededRandom } from '../engine';
import type { NarrativeEventLedger, SeasonReviewNarrativeEvent } from '../narrative/types';
import type { Player } from '../engine';
import type { ChampionRecord, Notice } from './storage';

/** The facts the history views are built from; all of them are already in the save. */
export interface HistorySource {
  teams: Teams | null;
  retiredPlayers: Player[];
  /** Players in MLB: departed, but their careers are not over. */
  overseasPlayers: Player[];
  leagueCareerAccumulated: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  honorHistory: SeasonHonorRecord[];
  narrativeEvents: NarrativeEventLedger;
}

const counting = (stats: PlayerStats | undefined, key: string): number => {
  const value = stats ? (stats as unknown as Record<string, unknown>)[key] : undefined;
  return typeof value === 'number' ? value : 0;
};

// ---------------------------------------------------------------------------------------
// 殿堂 (Hall of Fame)

export interface HallOfFameEntry {
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  /** Last club, when known. */
  teamKey: TeamKey | null;
  /** The year he left the league, when the save recorded it. */
  retiredYear: number | null;
  careerLine: string;
  /** Why he is in: 名球会 thresholds, MVPs, titles. */
  reasons: string[];
  score: number;
  /** 8b: the vote that elected him; null for a career that ended before the books. */
  vote: HallOfFameVote | null;
  /** The career the plaque is written from. */
  profile: HallOfFameProfile;
}

/** 8b 殿堂の記者投票: one winter's vote for one candidate. */
export interface HallOfFameVote {
  year: number;
  /** 1 for his first year on the ballot. */
  ballot: number;
  /** Share of the writers' votes, to 0.1%. */
  percent: number;
}

/** What the record books hold of a career, for the plaque (8b: written from these). */
export interface HallOfFameProfile {
  /** The career line (日米通算 when he played in MLB). */
  stats: PlayerStats;
  /** His MLB seasons in the majors, when he had any. */
  mlb: PlayerStats | null;
  /** Every club he played for in the books, in order. */
  clubs: TeamKey[];
  /** Seasons in the books (NPB). */
  seasons: number;
  titles: Partial<Record<SeasonTitleId, number>>;
  honors: Partial<Record<SeasonHonorId, number>>;
  /** His special abilities' ids. */
  specials: string[];
  /** A position player's position; a pitcher's role. */
  position: string | null;
}

/** Where a candidate stands with the writers. */
export type HallOfFameStatus = 'inducted' | 'ballot' | 'waiting' | 'dropped';

export interface HallOfFameCandidate extends HallOfFameEntry {
  status: HallOfFameStatus;
  /** The first winter he can be voted on (5 years after he retired). */
  eligibleYear: number | null;
  /** Every vote held on him so far, oldest first. */
  votes: HallOfFameVote[];
}

/**
 * 8b 殿堂: a retired player whose career makes him a candidate goes on the writers' ballot in
 * the fifth winter after he retired, and stays on it for up to 15 votes; 75% elects him.
 */
export const HALL_OF_FAME_VOTE = {
  waitYears: 5,
  ballotYears: 15,
  threshold: 75,
  /** The share a candidate starts with (at a score of 150: a bare 名球会 mark), and how
   * it rises with the career: 3000 hits or 500 home runs go in on the first ballot. */
  firstBallotBase: 25,
  firstBallotPerScore: 0.45,
  /** How a candidate gains year by year (more for a stronger case), and the swing. */
  growthFrom: 130,
  growthPerScore: 0.08,
  growthRange: [0.5, 8] as const,
  swing: 8,
} as const;

/** The share of the writers' votes a candidate draws in his `ballot`-th year: it starts
 * from the strength of his career, grows as the writers come round to him, and swings a
 * little from year to year. Sealed by the player and the year, so it never changes. */
export function hallOfFameVotePercent(
  score: number,
  ballot: number,
  playerId: string,
  year: number,
): number {
  const rule = HALL_OF_FAME_VOTE;
  const first = rule.firstBallotBase + (score - 150) * rule.firstBallotPerScore;
  const growth = clamp((score - rule.growthFrom) * rule.growthPerScore, ...rule.growthRange);
  const swing = (seededRandom(hashSeed(`hof-vote:${playerId}:${year}`))() - 0.5) * rule.swing;
  return Math.round(clamp(first + growth * (ballot - 1) + swing, 1, 98) * 10) / 10;
}

/** A career's weight with the writers: a 名球会 mark counts 100, and what lies beyond it
 * (3000 hits, 500 home runs, 250 wins) counts double. */
function hallOfFameCareerScore(stats: PlayerStats): number {
  const beyond = (key: string, mark: number, per: number) =>
    Math.max(0, counting(stats, key) - mark) / per;
  return stats.type === 'bat'
    ? counting(stats, 'h') / 20 +
        beyond('h', 2000, 10) +
        counting(stats, 'hr') / 4 +
        beyond('hr', 400, 2)
    : counting(stats, 'w') / 2 +
        beyond('w', 200, 1) +
        counting(stats, 'sv') / 3 +
        beyond('sv', 250, 1.5) +
        counting(stats, 'k') / 30 +
        beyond('k', 2500, 15);
}

/** The votes held on a candidate up to `lastVoteYear`, stopping at the one that elects him. */
function hallOfFameVotes(
  score: number,
  playerId: string,
  eligibleYear: number,
  lastVoteYear: number | null,
): HallOfFameVote[] {
  const votes: HallOfFameVote[] = [];
  if (lastVoteYear == null) return votes;
  for (let ballot = 1; ballot <= HALL_OF_FAME_VOTE.ballotYears; ballot += 1) {
    const year = eligibleYear + ballot - 1;
    if (year > lastVoteYear) break;
    const percent = hallOfFameVotePercent(score, ballot, playerId, year);
    votes.push({ year, ballot, percent });
    if (percent >= HALL_OF_FAME_VOTE.threshold) break;
  }
  return votes;
}

/** 名球会 thresholds, and further marks that alone make a Hall of Fame career. */
const CAREER_MARKS: Array<{ key: string; kind: 'bat' | 'pit'; value: number; label: string }> = [
  { key: 'h', kind: 'bat', value: 2000, label: '通算2000安打' },
  { key: 'hr', kind: 'bat', value: 400, label: '通算400本塁打' },
  { key: 'w', kind: 'pit', value: 200, label: '通算200勝' },
  { key: 'sv', kind: 'pit', value: 250, label: '通算250セーブ' },
  { key: 'k', kind: 'pit', value: 2500, label: '通算2500奪三振' },
];

/** Honors that alone earn a place (a crown, two 沢村賞) and count toward the order. */
const CROWN_MARKS: Array<{
  honorId: SeasonHonorRecord['honorId'];
  label: string;
  qualifies: number;
  score: number;
}> = [
  { honorId: 'tripleCrown', label: '三冠王', qualifies: 1, score: 40 },
  { honorId: 'pitchingTripleCrown', label: '投手三冠', qualifies: 1, score: 35 },
  { honorId: 'sawamura', label: '沢村賞', qualifies: 2, score: 20 },
  { honorId: 'japanSeriesMvp', label: '日本シリーズMVP', qualifies: Infinity, score: 8 },
];

function careerLine(stats: PlayerStats): string {
  if (stats.type === 'bat')
    return `${stats.g}試合 ${stats.h}安打 ${stats.hr}本塁打 打率${(stats.ab
      ? stats.h / stats.ab
      : 0
    )
      .toFixed(3)
      .replace(/^0/, '')}`;
  return `${stats.g}登板 ${stats.w}勝 ${stats.sv}セーブ 防御率${(stats.ip3
    ? (stats.er * 27) / stats.ip3
    : 0
  ).toFixed(2)}`;
}

/** The last season each player has a line in the books. */
function lastRecordedYears(yearlyStats: YearlyPlayerRecords): Map<string, number> {
  const years = new Map<string, number>();
  for (const [key, records] of Object.entries(yearlyStats)) {
    const year = Number(key);
    if (!Number.isFinite(year)) continue;
    for (const record of records)
      if ((years.get(record.playerId) ?? -Infinity) < year) years.set(record.playerId, year);
  }
  return years;
}

/** The clubs each player played for in the books, in order, and his seasons there. */
function recordedClubs(
  yearlyStats: YearlyPlayerRecords,
): Map<string, { clubs: TeamKey[]; seasons: number }> {
  const clubs = new Map<string, { clubs: TeamKey[]; seasons: Set<number> }>();
  const years = Object.keys(yearlyStats)
    .map(Number)
    .filter(Number.isFinite)
    .sort((first, second) => first - second);
  for (const year of years)
    for (const record of yearlyStats[String(year)] ?? []) {
      const entry = clubs.get(record.playerId) ?? { clubs: [], seasons: new Set<number>() };
      if (record.teamKey in TINFO && !entry.clubs.includes(record.teamKey))
        entry.clubs.push(record.teamKey);
      entry.seasons.add(year);
      clubs.set(record.playerId, entry);
    }
  return new Map(
    [...clubs].map(([id, entry]) => [id, { clubs: entry.clubs, seasons: entry.seasons.size }]),
  );
}

/** The latest winter whose vote has been held: the last season played to its end. */
export function latestHallOfFameVoteYear(source: Pick<HistorySource, 'championHistory'>) {
  return source.championHistory.length
    ? Math.max(...source.championHistory.map((record) => record.year))
    : null;
}

function retirementYears(ledger: NarrativeEventLedger): Map<string, number> {
  const years = new Map<string, number>();
  for (const events of Object.values(ledger))
    for (const event of events)
      if (
        event.type === 'transaction' &&
        (event.transactionKind === 'retirement' || event.transactionKind === 'release')
      )
        years.set(event.playerId, event.year);
  return years;
}

/**
 * Every retired player whose career makes him a candidate (a 名球会 mark, two MVPs, a crown,
 * or a long career decorated with titles and honors), and where he stands with the writers
 * (8b): waiting out the five years, on the ballot, elected, or off it after 15 votes. A career
 * that ended before the books (no retirement on record) is in without a vote. Recomputed from
 * the record books, never stored.
 */
export function buildHallOfFameCandidates(source: HistorySource): HallOfFameCandidate[] {
  const retired = retirementYears(source.narrativeEvents);
  const lastRecorded = lastRecordedYears(source.yearlyStats);
  const careers = recordedClubs(source.yearlyStats);
  const lastVoteYear = latestHallOfFameVoteYear(source);
  const mvps = new Map<string, number>();
  const honors = new Map<string, number>();
  const crowns = new Map<string, Partial<Record<SeasonHonorRecord['honorId'], number>>>();
  const honorCounts = new Map<string, Partial<Record<SeasonHonorId, number>>>();
  for (const honor of source.honorHistory) {
    const counts = honorCounts.get(honor.playerId) ?? {};
    counts[honor.honorId] = (counts[honor.honorId] ?? 0) + 1;
    honorCounts.set(honor.playerId, counts);
    if (honor.honorId === 'mvp') mvps.set(honor.playerId, (mvps.get(honor.playerId) ?? 0) + 1);
    if (honor.honorId === 'bestNine')
      honors.set(honor.playerId, (honors.get(honor.playerId) ?? 0) + 1);
    if (CROWN_MARKS.some((mark) => mark.honorId === honor.honorId)) {
      const counts = crowns.get(honor.playerId) ?? {};
      counts[honor.honorId] = (counts[honor.honorId] ?? 0) + 1;
      crowns.set(honor.playerId, counts);
    }
  }
  const titles = new Map<string, number>();
  const titleCounts = new Map<string, Partial<Record<SeasonTitleId, number>>>();
  for (const title of source.awardHistory) {
    titles.set(title.playerId, (titles.get(title.playerId) ?? 0) + 1);
    const counts = titleCounts.get(title.playerId) ?? {};
    counts[title.titleId] = (counts[title.titleId] ?? 0) + 1;
    titleCounts.set(title.playerId, counts);
  }

  const entries: HallOfFameCandidate[] = [];
  const seen = new Set<string>(source.overseasPlayers.map((player) => player.id));
  for (const player of source.retiredPlayers) {
    if (seen.has(player.id)) continue;
    seen.add(player.id);
    const npb = source.leagueCareerAccumulated[player.id];
    // 7d: 名球会 counts a career's MLB seasons as well (日米通算); a mark reached only with
    // them says so.
    const stats = nichibeiCareerStats(npb, player);
    if (!stats) continue;
    const reasons = CAREER_MARKS.filter(
      (mark) => stats.type === mark.kind && counting(stats, mark.key) >= mark.value,
    ).map((mark) =>
      npb && counting(npb, mark.key) >= mark.value ? mark.label : `日米${mark.label}`,
    );
    const mvp = mvps.get(player.id) ?? 0;
    const titleCount = titles.get(player.id) ?? 0;
    const bestNine = honors.get(player.id) ?? 0;
    const crownCounts = crowns.get(player.id) ?? {};
    let crownScore = 0;
    for (const mark of CROWN_MARKS) {
      const count = crownCounts[mark.honorId] ?? 0;
      if (count >= mark.qualifies) reasons.push(`${mark.label}${count}回`);
      crownScore += count * mark.score;
    }
    if (mvp >= 2) reasons.push(`MVP ${mvp}回`);
    if (!reasons.length && titleCount + bestNine >= 8 && stats.g >= 1000)
      reasons.push(`タイトル${titleCount}回・ベストナイン${bestNine}回`);
    if (!reasons.length) continue;
    const careerScore = hallOfFameCareerScore(stats);
    const score = careerScore + mvp * 30 + titleCount * 5 + bestNine * 3 + crownScore;
    // He retired in the last of: the winter the league recorded it, his last season in the
    // books, his last season in MLB.
    const known = [
      retired.get(player.id),
      lastRecorded.get(player.id),
      player.mlbRetiredYear,
    ].filter((year): year is number => typeof year === 'number' && Number.isFinite(year));
    const retiredYear = known.length ? Math.max(...known) : null;
    const eligibleYear = retiredYear == null ? null : retiredYear + HALL_OF_FAME_VOTE.waitYears;
    const votes =
      eligibleYear == null ? [] : hallOfFameVotes(score, player.id, eligibleYear, lastVoteYear);
    const elected = votes.find((vote) => vote.percent >= HALL_OF_FAME_VOTE.threshold) ?? null;
    const status: HallOfFameStatus =
      eligibleYear == null || elected
        ? 'inducted'
        : votes.length >= HALL_OF_FAME_VOTE.ballotYears
          ? 'dropped'
          : votes.length
            ? 'ballot'
            : 'waiting';
    const career = careers.get(player.id);
    const mlb = mlbCareerStats(player) ?? null;
    entries.push({
      playerId: player.id,
      playerName: player.name,
      isPitcher: player.isP,
      teamKey: player.tk in TINFO ? (player.tk as TeamKey) : null,
      retiredYear,
      careerLine: `${stats === npb ? '' : '日米通算 '}${careerLine(stats)}`,
      reasons: [
        ...reasons,
        ...(mvp && mvp < 2 ? [`MVP ${mvp}回`] : []),
        ...(titleCount && !reasons.some((reason) => reason.startsWith('タイトル'))
          ? [`タイトル${titleCount}回`]
          : []),
        ...CROWN_MARKS.filter(
          (mark) =>
            (crownCounts[mark.honorId] ?? 0) > 0 &&
            (crownCounts[mark.honorId] ?? 0) < mark.qualifies,
        ).map((mark) => `${mark.label}${crownCounts[mark.honorId]}回`),
      ],
      score,
      vote: elected,
      profile: {
        stats,
        mlb: mlb && mlb.type === stats.type ? mlb : null,
        clubs: career?.clubs.length
          ? career.clubs
          : player.tk in TINFO
            ? [player.tk as TeamKey]
            : [],
        seasons: career?.seasons ?? 0,
        titles: titleCounts.get(player.id) ?? {},
        honors: honorCounts.get(player.id) ?? {},
        specials: (player.specials ?? []).map((special) => special.id),
        position: player.isP ? (player.role ?? null) : (player.pos ?? null),
      },
      status,
      eligibleYear,
      votes,
    });
  }
  return entries.sort((first, second) => second.score - first.score);
}

/** The candidates by where they stand: the Hall (the latest elected first), the latest
 * winter's vote (highest share first), those waiting out their five years (soonest first)
 * and those the writers passed over (best share first). */
export function splitHallOfFame(
  candidates: readonly HallOfFameCandidate[],
  lastVoteYear: number | null,
): {
  inducted: HallOfFameCandidate[];
  latestVote: Array<{ candidate: HallOfFameCandidate; vote: HallOfFameVote }>;
  waiting: HallOfFameCandidate[];
  dropped: HallOfFameCandidate[];
} {
  const best = (candidate: HallOfFameCandidate) =>
    Math.max(0, ...candidate.votes.map((vote) => vote.percent));
  return {
    inducted: candidates
      .filter((candidate) => candidate.status === 'inducted')
      .sort(
        (first, second) =>
          (second.vote?.year ?? -Infinity) - (first.vote?.year ?? -Infinity) ||
          second.score - first.score,
      ),
    latestVote: candidates
      .flatMap((candidate) => {
        const vote = candidate.votes.at(-1);
        return vote && vote.year === lastVoteYear ? [{ candidate, vote }] : [];
      })
      .sort((first, second) => second.vote.percent - first.vote.percent),
    waiting: candidates
      .filter((candidate) => candidate.status === 'waiting')
      .sort(
        (first, second) =>
          (first.eligibleYear ?? 0) - (second.eligibleYear ?? 0) || second.score - first.score,
      ),
    dropped: candidates
      .filter((candidate) => candidate.status === 'dropped')
      .sort((first, second) => best(second) - best(first)),
  };
}

/** The Hall: the candidates the writers elected (and the careers before the books), the
 * latest elected first. */
export function buildHallOfFame(source: HistorySource): HallOfFameEntry[] {
  return splitHallOfFame(buildHallOfFameCandidates(source), latestHallOfFameVoteYear(source))
    .inducted;
}

/** 8b: the winter's vote announced when the season ends: who was elected, or that nobody
 * was (with the closest). Nothing in a winter with nobody on the ballot. */
export function createHallOfFameVoteNotices(
  source: HistorySource,
  year: number,
  playerTeam: TeamKey,
): Notice[] {
  const { latestVote } = splitHallOfFame(buildHallOfFameCandidates(source), year);
  if (!latestVote.length) return [];
  const date = `${year}年オフ`;
  const share = (vote: HallOfFameVote) =>
    `得票率${vote.percent.toFixed(1)}%（資格${vote.ballot}年目）`;
  const elected = latestVote.filter(({ vote }) => vote.percent >= HALL_OF_FAME_VOTE.threshold);
  if (!elected.length) {
    const closest = latestVote[0]!;
    return [
      {
        id: `hall-of-fame:${year}:none`,
        title: '【殿堂】今年の選出者なし',
        body: `${year}年の記者投票は、得票率${HALL_OF_FAME_VOTE.threshold}%に届いた候補がいませんでした。最多は${closest.candidate.playerName}の${share(closest.vote)}です。`,
        tone: 'info',
        date,
        kind: 'achievement',
      },
    ];
  }
  return elected.map(({ candidate, vote }) => ({
    id: `hall-of-fame:${year}:${candidate.playerId}`,
    title: `【殿堂入り】${candidate.playerName}`,
    body: `${candidate.teamKey ? `${TINFO[candidate.teamKey].press}の` : ''}${candidate.playerName}が、${share(vote)}で野球殿堂入り。${candidate.careerLine}`,
    tone: candidate.teamKey === playerTeam ? 'good' : 'info',
    date,
    kind: 'achievement',
    playerId: candidate.playerId,
    ...(candidate.teamKey ? { teamKey: candidate.teamKey } : {}),
  }));
}

// ---------------------------------------------------------------------------------------
// 球団史 (franchise history)

export interface FranchiseSeason {
  year: number;
  rank: number | null;
  wins: number | null;
  losses: number | null;
  draws: number | null;
  /** Won the Japan Series. */
  champion: boolean;
  /** Played in the Japan Series and lost. */
  runnerUp: boolean;
}

export interface FranchiseLeader {
  playerId: string;
  playerName: string;
  value: number;
}

export interface FranchiseHistory {
  teamKey: TeamKey;
  seasons: FranchiseSeason[];
  pennants: number;
  championships: number;
  leaders: Array<{ label: string; entries: FranchiseLeader[] }>;
  honors: SeasonHonorRecord[];
  titles: SeasonTitleRecord[];
}

const FRANCHISE_LEADERS: Array<{ key: string; kind: 'bat' | 'pit'; label: string }> = [
  { key: 'h', kind: 'bat', label: '安打' },
  { key: 'hr', kind: 'bat', label: '本塁打' },
  { key: 'sb', kind: 'bat', label: '盗塁' },
  { key: 'w', kind: 'pit', label: '勝利' },
  { key: 'sv', kind: 'pit', label: 'セーブ' },
  { key: 'k', kind: 'pit', label: '奪三振' },
];

/** The honors a club's history lists next to its titles. */
const FRANCHISE_HONOR_IDS: ReadonlyArray<SeasonHonorRecord['honorId']> = [
  'mvp',
  'tripleCrown',
  'pitchingTripleCrown',
  'sawamura',
  'japanSeriesMvp',
];

/**
 * A club's story: every season it finished (rank from the season reviews, Japan Series
 * from the champion records), and club career leaders summed from the year-by-year
 * records while players wore its uniform.
 */
export function buildFranchiseHistory(source: HistorySource, teamKey: TeamKey): FranchiseHistory {
  const reviews = new Map<number, SeasonReviewNarrativeEvent>();
  for (const events of Object.values(source.narrativeEvents))
    for (const event of events)
      if (event.type === 'seasonReview' && event.teamKey === teamKey)
        reviews.set(event.year, event);
  const years = new Set<number>([
    ...reviews.keys(),
    ...source.championHistory
      .filter((record) => record.champion === teamKey || record.runnerUp === teamKey)
      .map((record) => record.year),
  ]);
  const seasons = [...years]
    .sort((a, b) => b - a)
    .map((year) => {
      const review = reviews.get(year);
      const champion = source.championHistory.find((record) => record.year === year);
      return {
        year,
        rank: review?.rank ?? null,
        wins: review?.wins ?? null,
        losses: review?.losses ?? null,
        draws: review?.draws ?? null,
        champion: champion?.champion === teamKey,
        runnerUp: champion?.runnerUp === teamKey,
      };
    });

  const totals = new Map<string, { name: string; stats: Record<string, number> }>();
  for (const records of Object.values(source.yearlyStats))
    for (const record of records) {
      if (record.teamKey !== teamKey) continue;
      const entry = totals.get(record.playerId) ?? { name: record.playerName, stats: {} };
      for (const leader of FRANCHISE_LEADERS)
        if (record.stats.type === leader.kind)
          entry.stats[leader.key] =
            (entry.stats[leader.key] ?? 0) + counting(record.stats, leader.key);
      totals.set(record.playerId, entry);
    }
  const leaders = FRANCHISE_LEADERS.map((leader) => ({
    label: leader.label,
    entries: [...totals.entries()]
      .map(([playerId, entry]) => ({
        playerId,
        playerName: entry.name,
        value: entry.stats[leader.key] ?? 0,
      }))
      .filter((entry) => entry.value > 0)
      .sort((first, second) => second.value - first.value)
      .slice(0, 5),
  })).filter((leader) => leader.entries.length);

  return {
    teamKey,
    seasons,
    // A pennant is a first-place finish, or a Japan Series appearance in a generated year.
    pennants: seasons.filter(
      (season) =>
        season.rank === 1 || (season.rank === null && (season.champion || season.runnerUp)),
    ).length,
    championships: seasons.filter((season) => season.champion).length,
    leaders,
    honors: source.honorHistory
      .filter((honor) => honor.teamKey === teamKey && FRANCHISE_HONOR_IDS.includes(honor.honorId))
      .sort((a, b) => b.year - a.year),
    titles: source.awardHistory
      .filter((title) => title.teamKey === teamKey)
      .sort((a, b) => b.year - a.year),
  };
}

// ---------------------------------------------------------------------------------------
// 記録ウォッチ (record watch)

export interface RecordWatchEntry {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  label: string;
  current: number;
  target: number;
  remaining: number;
}

/** Career marks worth watching, and how close a player must be for it to be news. */
const WATCHED_MARKS: Array<{
  key: string;
  kind: 'bat' | 'pit';
  label: string;
  marks: number[];
  window: number;
}> = [
  { key: 'h', kind: 'bat', label: '通算安打', marks: [1000, 1500, 2000, 2500, 3000], window: 120 },
  { key: 'hr', kind: 'bat', label: '通算本塁打', marks: [200, 300, 400, 500, 600], window: 30 },
  { key: 'sb', kind: 'bat', label: '通算盗塁', marks: [300, 500, 700, 900], window: 30 },
  { key: 'w', kind: 'pit', label: '通算勝利', marks: [100, 150, 200, 250, 300], window: 12 },
  { key: 'sv', kind: 'pit', label: '通算セーブ', marks: [100, 200, 250, 300, 400], window: 25 },
  {
    key: 'k',
    kind: 'pit',
    label: '通算奪三振',
    marks: [1000, 1500, 2000, 2500, 3000],
    window: 120,
  },
];

/** Active players within reach of a round career number, closest first. */
export function buildRecordWatch(source: HistorySource, limit = 12): RecordWatchEntry[] {
  if (!source.teams) return [];
  const entries: RecordWatchEntry[] = [];
  for (const [teamKey, team] of Object.entries(source.teams) as Array<[TeamKey, Teams[TeamKey]]>)
    for (const player of [...team.pitchers, ...team.fielders]) {
      const stats = source.leagueCareerAccumulated[player.id];
      if (!stats) continue;
      for (const watched of WATCHED_MARKS) {
        if (stats.type !== watched.kind) continue;
        const current = counting(stats, watched.key);
        const target = watched.marks.find((mark) => mark > current);
        if (target === undefined || target - current > watched.window) continue;
        entries.push({
          playerId: player.id,
          playerName: player.name,
          teamKey,
          label: watched.label,
          current,
          target,
          remaining: target - current,
        });
      }
    }
  const closeness = (entry: RecordWatchEntry) => entry.remaining / entry.target;
  return entries.sort((first, second) => closeness(first) - closeness(second)).slice(0, limit);
}
