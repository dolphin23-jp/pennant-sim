import { CENTRAL, TINFO } from '../data';
import type { PostseasonResults, SeriesGame, SeriesResult, TeamKey } from '../engine';

/** A club's line in one series: the Final Stage leader's advantage win counts as a win
 * (and as the opponent's loss), the way the series standings are reported. */
export interface SeriesRecord {
  wins: number;
  losses: number;
  ties: number;
}

export function seriesRecord(series: SeriesResult, team: TeamKey): SeriesRecord {
  const first = team === series.first;
  return {
    wins: first ? series.firstWins : series.secondWins,
    losses: first ? series.secondWins : series.firstWins,
    ties: series.games.filter((game) => game.winner === null).length,
  };
}

export function seriesRecordText(series: SeriesResult, team: TeamKey): string {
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

const opponentIn = (series: SeriesResult, team: TeamKey): TeamKey =>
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
    detail: `（日本シリーズ ${seriesRecordText(series, champion)} vs ${TINFO[opponentIn(series, champion)].ab}）`,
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
  const name = TINFO[team].ab;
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
    const opponent = firstStageOpponent ? `${TINFO[firstStageOpponent].ab}と` : '';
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
    `${TINFO[opponentIn(series, team)].ab}に${seriesRecordText(series, team)}`;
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
