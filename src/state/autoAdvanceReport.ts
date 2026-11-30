import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  GRADE_LABEL,
  SEASON_HONOR_LABEL,
  seasonResultLabel,
  type ManagerGrade,
  type TeamKey,
} from '../engine';
import type { NarrativeEvent } from '../narrative/types';
import { postseasonReach, type RuntimeState } from './runtime';

/** One kind of roster move in a year handed to the CPU, with everyone it concerned. */
export interface AutoAdvanceMove {
  label: string;
  names: string[];
}

/** What a year of おまかせ進行 meant for the user's club. */
export interface AutoAdvanceYear {
  year: number;
  team: TeamKey;
  rank: number | null;
  record: { w: number; l: number; d: number } | null;
  /** The club's league in its final order. */
  leagueOrder: TeamKey[];
  /** 「リーグ優勝・CSファイナル敗退」「3位・日本一」 */
  result: string;
  champion: TeamKey | null;
  /** The club won its league / the Japan Series (each has a 号外). */
  pennant: boolean;
  japanSeries: boolean;
  grade: { grade: ManagerGrade; label: string } | null;
  /** Titles and honors the club's players won, e.g. 「首位打者 佐藤 輝明（.312）」. */
  honors: string[];
  moves: AutoAdvanceMove[];
}

type YearState = Pick<
  RuntimeState,
  | 'playerTeam'
  | 'standings'
  | 'championHistory'
  | 'manager'
  | 'postseason'
  | 'season'
  | 'awardHistory'
  | 'honorHistory'
  | 'narrativeEvents'
>;

const MOVE_ORDER = [
  'FA加入',
  'FA流出',
  '新外国人',
  'トレード',
  '人的補償で加入',
  '人的補償で移籍',
  'ドラフト1位',
  'MLB移籍',
  '引退',
  '退団',
] as const;

/** The club's roster moves of a winter, from the year's ledger, one line per kind. */
export function clubMoves(events: readonly NarrativeEvent[], team: TeamKey): AutoAdvanceMove[] {
  const moves = new Map<string, string[]>();
  const add = (label: string, name: string) =>
    moves.set(label, [...(moves.get(label) ?? []), name]);
  const ab = (key: TeamKey | null | undefined) => (key ? TINFO[key].ab : null);
  for (const event of events) {
    if (event.type === 'draft') {
      if (event.teamKey === team && event.round === 1) add('ドラフト1位', event.playerName);
      continue;
    }
    if (event.type !== 'transaction') continue;
    const { fromTeamKey: from, toTeamKey: to, playerName: name } = event;
    switch (event.transactionKind) {
      case 'faSigning':
        if (to === team && from !== team) add('FA加入', from ? `${name}（${ab(from)}から）` : name);
        else if (from === team && to && to !== team) add('FA流出', `${name}（${ab(to)}へ）`);
        break;
      case 'foreignSigning':
        if (to === team) add('新外国人', event.returnFromMlb ? `${name}（MLBから復帰）` : name);
        break;
      case 'trade': {
        const movements = event.movements ?? [];
        const incoming = movements.filter((move) => move.toTeamKey === team);
        const outgoing = movements.filter((move) => move.fromTeamKey === team);
        if (!incoming.length && !outgoing.length) break;
        const partner = movements.find((move) => move.fromTeamKey !== team)?.fromTeamKey;
        add(
          'トレード',
          `${ab(partner) ?? ''}と ${incoming.map((move) => move.playerName).join('・') || 'なし'} ⇄ ${outgoing.map((move) => move.playerName).join('・') || 'なし'}`,
        );
        break;
      }
      case 'compensation':
        if (to === team) add('人的補償で加入', `${name}（${ab(from)}から）`);
        else if (from === team) add('人的補償で移籍', `${name}（${ab(to)}へ）`);
        break;
      case 'retirement':
        if (from === team) add('引退', event.ageAtExit ? `${name}（${event.ageAtExit}歳）` : name);
        break;
      case 'release':
        if (from === team) add(event.exitReason === 'mlbTransfer' ? 'MLB移籍' : '退団', name);
        break;
    }
  }
  return MOVE_ORDER.filter((label) => moves.has(label)).map((label) => ({
    label,
    names: moves.get(label)!,
  }));
}

/**
 * A finished year from the user's side: where the club finished, how far October went,
 * the owner's grade, its players' titles and the winter's moves. `afterPostseason` is the
 * state once the champion is known (the regular season's standings are still there),
 * `afterYear` the state once the offseason has closed the year.
 */
export function summarizeAutoYear(
  afterPostseason: YearState,
  afterYear: YearState,
  year: number,
): AutoAdvanceYear | null {
  const team = afterPostseason.playerTeam;
  if (!team) return null;
  const standing = afterPostseason.standings[team];
  const rank = standing?.rank ?? null;
  const record = afterPostseason.championHistory.find((entry) => entry.year === year) ?? null;
  const evaluation = afterPostseason.manager.history.find((season) => season.year === year);
  const reach =
    evaluation?.postseason ??
    (record && rank
      ? postseasonReach(afterPostseason, team, record.champion, record.runnerUp ?? team, rank)
      : null);
  const result =
    rank && reach ? seasonResultLabel({ finalRank: rank, postseason: reach }) : `${rank ?? '-'}位`;
  const honors = [
    ...afterYear.awardHistory
      .filter((title) => title.year === year && title.teamKey === team)
      .map((title) => `${title.titleLabel} ${title.playerName}（${title.displayValue}）`),
    ...afterYear.honorHistory
      .filter((honor) => honor.year === year && honor.teamKey === team)
      .map(
        (honor) =>
          `${SEASON_HONOR_LABEL[honor.honorId]}${honor.position ? `（${honor.position}）` : ''} ${honor.playerName}`,
      ),
  ];
  const standings = afterPostseason.standings;
  return {
    year,
    team,
    rank,
    record: standing ? { w: standing.w, l: standing.l, d: standing.d } : null,
    leagueOrder: [...(CENTRAL.includes(team) ? CENTRAL : PACIFIC)].sort(
      (first, second) => (standings[first]?.rank ?? 99) - (standings[second]?.rank ?? 99),
    ),
    result,
    champion: record?.champion ?? null,
    pennant: rank === 1,
    japanSeries: record?.champion === team,
    grade: evaluation ? { grade: evaluation.grade, label: GRADE_LABEL[evaluation.grade] } : null,
    honors,
    moves: clubMoves(afterYear.narrativeEvents[String(year)] ?? [], team),
  };
}
