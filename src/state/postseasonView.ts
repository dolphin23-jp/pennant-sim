import { CENTRAL, TINFO } from '../data';
import {
  nextPostseasonDate,
  postseasonGameDate,
  postseasonResults,
  type PostseasonResults,
  type PostseasonSeries,
  type PostseasonSeriesId,
  type PostseasonState,
  type SeriesGame,
  type SeriesResult,
  type TeamKey,
} from '../engine';

/** The part of a series the record lines read: a finished one or one still being played. */
type SeriesLine = Pick<SeriesResult, 'first' | 'firstWins' | 'secondWins' | 'games'>;

/** A club's line in one series: the Final Stage leader's advantage win counts as a win
 * (and as the opponent's loss), the way the series standings are reported. */
export interface SeriesRecord {
  wins: number;
  losses: number;
  ties: number;
}

export function seriesRecord(series: SeriesLine, team: TeamKey): SeriesRecord {
  const first = team === series.first;
  return {
    wins: first ? series.firstWins : series.secondWins,
    losses: first ? series.secondWins : series.firstWins,
    ties: series.games.filter((game) => game.winner === null).length,
  };
}

export function seriesRecordText(series: SeriesLine, team: TeamKey): string {
  const record = seriesRecord(series, team);
  return `${record.wins}勝${record.losses}敗${record.ties ? `${record.ties}分` : ''}`;
}

export type GameOutcome = 'win' | 'loss' | 'tie';

/** The game from one club's side, or null when it did not play in it. */
export function gameOutcomeFor(game: SeriesGame, team: TeamKey | null): GameOutcome | null {
  if (!team || (game.home !== team && game.away !== team)) return null;
  if (game.winner === null) return 'tie';
  return game.winner === team ? 'win' : 'loss';
}

export const GAME_OUTCOME_MARK: Record<GameOutcome, string> = { win: '○', loss: '●', tie: '△' };
export const GAME_OUTCOME_LABEL: Record<GameOutcome, string> = {
  win: '勝ち',
  loss: '負け',
  tie: '引き分け',
};

const opponentIn = (series: Pick<SeriesResult, 'first' | 'second'>, team: TeamKey): TeamKey =>
  team === series.first ? series.second : series.first;

/** A line and the record behind it, kept apart so a narrow screen breaks before the
 * record instead of inside it. */
export interface LeadLine {
  headline: string;
  detail?: string;
}

/** The header lead once the postseason is over: the champion and its Japan Series,
 * 「日本一：阪神タイガース」「（日本シリーズ 4勝1敗 vs 楽天）」. */
export function championLead(results: PostseasonResults): LeadLine {
  const series = results.japanSeries;
  const champion = series.winner;
  return {
    headline: `日本一：${TINFO[champion].n}`,
    detail: `（日本シリーズ ${seriesRecordText(series, champion)} vs ${TINFO[opponentIn(series, champion)].press}）`,
  };
}

export type PostseasonFateTone = 'champion' | 'advanced' | 'eliminated' | 'out' | 'waiting';

/** 「巨人：CSファーストステージ敗退」「（広島に1勝2敗）」 */
export interface PostseasonFate extends LeadLine {
  tone: PostseasonFateTone;
}

/**
 * How the user's club fares in October, as one line: where it starts before the games,
 * and how far it went after them. `rank` is its regular-season place in its league and
 * `firstStageOpponent` the club it meets in the First Stage (2nd and 3rd place only).
 */
export function ownPostseasonFate(
  results: PostseasonResults | null,
  team: TeamKey,
  rank: number,
  firstStageOpponent: TeamKey | null = null,
): PostseasonFate {
  const name = TINFO[team].press;
  if (rank > 3)
    return {
      tone: 'out',
      headline: `${name}：レギュラーシーズン${rank}位`,
      detail: '（ポストシーズン進出ならず）',
    };
  if (!results) {
    if (rank === 1)
      return {
        tone: 'waiting',
        headline: `${name}：リーグ優勝。CSファイナルステージから登場します`,
        detail: '（1勝のアドバンテージ）',
      };
    const opponent = firstStageOpponent ? `${TINFO[firstStageOpponent].press}と` : '';
    return {
      tone: 'waiting',
      headline: `${name}：レギュラーシーズン${rank}位。CSファーストステージで${opponent}対戦します`,
    };
  }
  const central = CENTRAL.includes(team);
  const firstStage = central ? results.centralFirst : results.pacificFirst;
  const finalStage = central ? results.centralFinal : results.pacificFinal;
  const japan = results.japanSeries;
  const against = (series: SeriesResult) =>
    `${TINFO[opponentIn(series, team)].press}に${seriesRecordText(series, team)}`;
  const played = (series: SeriesResult) => series.first === team || series.second === team;
  if (japan.winner === team) {
    // The header lead already names the champion; this line tells the road there.
    const road = [
      played(firstStage) && `CSファースト ${seriesRecordText(firstStage, team)}`,
      `CSファイナル ${seriesRecordText(finalStage, team)}`,
      `日本シリーズ ${seriesRecordText(japan, team)}`,
    ].filter(Boolean);
    return { tone: 'champion', headline: `${name}：日本一`, detail: `（${road.join('・')}）` };
  }
  if (japan.first === team || japan.second === team)
    return {
      tone: 'advanced',
      headline: `${name}：日本シリーズ敗退`,
      detail: `（${against(japan)}）`,
    };
  if (finalStage.first === team || finalStage.second === team)
    return {
      tone: 'eliminated',
      headline: `${name}：CSファイナルステージ敗退`,
      detail: `（${against(finalStage)}、アドバンテージ1勝を含む）`,
    };
  return {
    tone: 'eliminated',
    headline: `${name}：CSファーストステージ敗退`,
    detail: `（${against(firstStage)}）`,
  };
}

export const SERIES_LABEL: Record<PostseasonSeriesId, string> = {
  centralFirst: 'CSファーストステージ',
  pacificFirst: 'CSファーストステージ',
  centralFinal: 'CSファイナルステージ',
  pacificFinal: 'CSファイナルステージ',
  japanSeries: '日本シリーズ',
};

/** 「10月11日」 */
export function japaneseDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
}

/** The header lead while October is being played: the next day's round and game. */
export function nextDayLead(state: PostseasonState): LeadLine | null {
  const date = nextPostseasonDate(state);
  if (!date) return null;
  const series = (Object.values(state.series) as PostseasonSeries[]).find(
    (entry) => !entry.finished && postseasonGameDate(entry, entry.games.length) === date,
  );
  if (!series) return null;
  return {
    headline: `${SERIES_LABEL[series.id]} 第${series.games.length + 1}戦`,
    detail: `（${japaneseDate(date)}）`,
  };
}

const CLUB_ROUTE: Record<'central' | 'pacific', PostseasonSeriesId[]> = {
  central: ['centralFirst', 'centralFinal', 'japanSeries'],
  pacific: ['pacificFirst', 'pacificFinal', 'japanSeries'],
};

/**
 * The user's line while October is being played: the round in progress and its record
 * so far, a round won and the next one waiting, or where the club went out. Once the
 * Japan Series is over it is ownPostseasonFate's line.
 */
export function ownPostseasonProgress(
  state: PostseasonState,
  team: TeamKey,
  rank: number,
  firstStageOpponent: TeamKey | null = null,
): PostseasonFate {
  const results = postseasonResults(state);
  if (results || rank > 3) return ownPostseasonFate(results, team, rank, firstStageOpponent);
  const name = TINFO[team].press;
  const route = CLUB_ROUTE[CENTRAL.includes(team) ? 'central' : 'pacific'].slice(
    rank === 1 ? 1 : 0,
  );
  let last: PostseasonSeries | null = null;
  for (const id of route) {
    const series = state.series[id];
    if (!series || (series.first !== team && series.second !== team)) break;
    last = series;
    if (!series.finished || series.winner !== team) break;
  }
  if (!last) return ownPostseasonFate(null, team, rank, firstStageOpponent);
  const label = SERIES_LABEL[last.id];
  const opponent = TINFO[opponentIn(last, team)].press;
  const record = seriesRecordText(last, team);
  if (last.finished && last.winner !== team)
    return {
      tone: 'eliminated',
      headline: `${name}：${label}敗退`,
      detail: `（${opponent}に${record}${last.advantage ? '、アドバンテージ1勝を含む' : ''}）`,
    };
  if (last.finished) {
    const next = route[route.indexOf(last.id) + 1];
    return {
      tone: 'advanced',
      headline: `${name}：${label}突破${next ? `。${SERIES_LABEL[next]}へ` : ''}`,
      detail: `（${opponent}に${record}）`,
    };
  }
  const advantage = last.advantage ? '、アドバンテージ1勝を含む' : '';
  if (!last.games.length) {
    if (last.id === route[0] && rank > 1)
      return ownPostseasonFate(null, team, rank, firstStageOpponent);
    if (rank === 1 && last.id === route[0])
      return {
        tone: 'waiting',
        headline: `${name}：リーグ優勝。${label}で${opponent}と対戦します`,
        detail: '（1勝のアドバンテージ）',
      };
    return { tone: 'advanced', headline: `${name}：${label}進出`, detail: `（${opponent}と対戦）` };
  }
  return {
    tone: 'waiting',
    headline: `${name}：${label} ${record}`,
    detail: `（${opponent}と対戦中${advantage}）`,
  };
}
