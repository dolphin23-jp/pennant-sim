import {
  CLIMAX_SERIES_SPOTS,
  clubSeasonStandouts,
  raceReachedDate,
  type AchievementEvent,
  type ClubStandout,
  type ManagerSeason,
  type PostseasonSeriesId,
  type PostseasonState,
  type TeamKey,
} from '../engine';
import {
  buildNextSeasonLine,
  buildOwnerVerdictQuote,
  buildSeasonEndOwnerQuote,
  type SeasonOctober,
} from '../presentation/prose';
import type { RuntimeState } from './runtime';
import { seasonEndSummary } from './seasonEnd';

/**
 * 8a: シーズンの総括. Shown when the club's regular season is over (the season-end card) and
 * again when October ends for it (the postseason screen): the goal against the result and the
 * owner's word on it, the club's MVP, the season's moments, and a line to next season.
 */
export interface SeasonRecap {
  year: number;
  team: TeamKey;
  rank: number;
  record: { w: number; l: number; d: number };
  place: string;
  goal: { label: string; met: boolean } | null;
  october: SeasonOctober;
  /** 「CSファーストステージ敗退」「日本一」, once October is decided for the club. */
  octoberLabel: string | null;
  ownerQuote: string;
  /** The season's grade, once the Japan Series has decided it. */
  evaluation: ManagerSeason | null;
  mvp: ClubStandout | null;
  rising: ClubStandout | null;
  highlights: Array<{ date: string; text: string }>;
  nextSeason: string;
}

const STAGE_OF: Record<PostseasonSeriesId, 'firstStage' | 'final' | 'japanSeries'> = {
  centralFirst: 'firstStage',
  pacificFirst: 'firstStage',
  centralFinal: 'final',
  pacificFinal: 'final',
  japanSeries: 'japanSeries',
};

const OCTOBER_LABEL: Record<NonNullable<SeasonOctober>, string> = {
  none: 'CS進出ならず',
  firstStage: 'CSファーストステージ敗退',
  final: 'CSファイナルステージ敗退',
  japanSeries: '日本シリーズ敗退',
  champion: '日本一',
};

/** How far October took the club (SeasonOctober); null while it is to play or under way. */
export function clubOctober(
  state: Pick<RuntimeState, 'postseason' | 'championHistory'>,
  year: number,
  team: TeamKey,
  rank: number,
): SeasonOctober {
  if (rank > CLIMAX_SERIES_SPOTS) return 'none';
  const crowned = state.championHistory.find((record) => record.year === year);
  if (crowned?.champion === team) return 'champion';
  const postseason: PostseasonState | null =
    state.postseason?.year === year ? state.postseason : null;
  if (!postseason) return crowned?.runnerUp === team ? 'japanSeries' : null;
  for (const series of Object.values(postseason.series)) {
    if (!series || (series.first !== team && series.second !== team)) continue;
    if (series.finished && series.winner && series.winner !== team) return STAGE_OF[series.id];
    if (series.id === 'japanSeries' && series.finished && series.winner === team) return 'champion';
  }
  return null;
}

const monthDay = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;

const ACHIEVEMENT_ORDER: Record<AchievementEvent['kind'], number> = {
  feat: 0,
  careerRecord: 1,
  seasonRecord: 2,
  milestone: 3,
};

function achievementLine(event: AchievementEvent): string {
  if (event.kind === 'feat')
    return event.feat?.type === 'combinedNoHitter'
      ? `${event.metricLabel}達成`
      : `${event.playerName} ${event.metricLabel}達成`;
  if (event.kind === 'seasonRecord')
    return `${event.playerName} ${event.metricLabel}${event.value}（シーズン最多）`;
  if (event.kind === 'careerRecord')
    return `${event.playerName} 通算${event.metricLabel}${event.value}（歴代最多）`;
  return `${event.playerName} ${event.metricLabel}${event.value}到達`;
}

/** The season's moments for the summary: the clinch, the club's feats and records, its
 * 月間MVPs, oldest first, at most `limit`. */
function seasonHighlights(
  state: Pick<RuntimeState, 'season' | 'achievementHistory' | 'monthlyMvpHistory'>,
  team: TeamKey,
  limit: number,
): Array<{ date: string; text: string }> {
  const year = state.season.year;
  const schedule = state.season.schedule;
  const picked: Array<{ date: string; text: string; weight: number }> = [];
  const pennant = raceReachedDate(schedule, team, (status) => status.clinchedPennant);
  const climax = pennant
    ? null
    : raceReachedDate(schedule, team, (status) => status.clinchedClimax);
  if (pennant) picked.push({ date: pennant, text: 'リーグ優勝が決まる', weight: -1 });
  else if (climax) picked.push({ date: climax, text: 'CS進出が決まる', weight: -1 });
  const seen = new Set<string>();
  for (const event of state.achievementHistory) {
    if (event.year !== year || event.teamKey !== team || event.feat?.postseason) continue;
    const text = achievementLine(event);
    if (seen.has(text)) continue;
    seen.add(text);
    picked.push({ date: event.date, text, weight: ACHIEVEMENT_ORDER[event.kind] });
  }
  for (const record of state.monthlyMvpHistory ?? []) {
    if (record.year !== year || record.teamKey !== team) continue;
    const last = schedule
      .filter((game) => game.played)
      .map((game) => game.date)
      .filter((date) =>
        record.period === '3・4月'
          ? date < `${year}-05-01`
          : record.period === '9・10月'
            ? date >= `${year}-09-01`
            : Number(date.slice(5, 7)) === Number(record.period.replace('月', '')),
      )
      .sort()
      .at(-1);
    picked.push({
      date: last ?? `${year}-10-31`,
      text: `${record.playerName} ${record.period}の月間MVP`,
      weight: 4,
    });
  }
  return picked
    .sort((first, second) => first.weight - second.weight || first.date.localeCompare(second.date))
    .slice(0, limit)
    .sort((first, second) => first.date.localeCompare(second.date))
    .map(({ date, text }) => ({ date: monthDay(date), text }));
}

/** The summary once the club's regular season is over; null before. */
export function buildSeasonRecap(
  state: Pick<
    RuntimeState,
    | 'season'
    | 'playerTeam'
    | 'standings'
    | 'manager'
    | 'teams'
    | 'leagueAccumulated'
    | 'postseason'
    | 'championHistory'
    | 'achievementHistory'
    | 'monthlyMvpHistory'
  >,
  highlightLimit = 5,
): SeasonRecap | null {
  const summary = seasonEndSummary(state);
  if (!summary || !state.teams) return null;
  const { year, team, rank, goal, evaluation } = summary;
  const october = clubOctober(state, year, team, rank);
  const { mvp, rising } = clubSeasonStandouts(state.teams, team, state.leagueAccumulated);
  return {
    year,
    team,
    rank,
    record: summary.record,
    place: summary.place,
    goal,
    october,
    octoberLabel: october ? OCTOBER_LABEL[october] : null,
    ownerQuote: evaluation
      ? buildOwnerVerdictQuote(evaluation, state.manager.trust, team)
      : buildSeasonEndOwnerQuote({
          year,
          teamKey: team,
          rank,
          goal,
          october,
          trust: state.manager.trust,
        }),
    evaluation,
    mvp,
    rising,
    highlights: seasonHighlights(state, team, highlightLimit),
    nextSeason: buildNextSeasonLine({
      year,
      teamKey: team,
      goalMet: goal?.met ?? null,
      october,
      rising: rising ? { name: rising.playerName, age: rising.age } : null,
    }),
  };
}
