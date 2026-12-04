import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  batterWar,
  calcOVR,
  displayOVR,
  fieldingContextFromPlayer,
  fieldingContextFromRecord,
  GRADE_LABEL,
  pitcherWar,
  SEASON_HONOR_LABEL,
  seasonResultLabel,
  type ManagerGrade,
  type Player,
  type FieldingContext,
  type PlayerSeasonRecord,
  type PlayerStats,
  type TeamKey,
} from '../engine';
import { describeAutoAdvanceProspectArc } from '../presentation/prose';
import type { NarrativeEvent } from '../narrative/types';
import { postseasonReach, type RuntimeState } from './runtime';

/** One kind of roster move in a year handed to the CPU, with everyone it concerned. */
export interface AutoAdvanceMove {
  label: string;
  names: string[];
}

/** One followed favorite or young club prospect tracked across an auto-advanced year (#8). */
export interface AutoAdvanceWatchedPlayer {
  playerId: string;
  name: string;
  age: number;
  isPitcher: boolean;
  isFavorite: boolean;
  ovrBefore: number;
  ovrAfter: number;
  deltaOvr: number;
  war: number;
  seasonLine: string;
  prose: string;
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
  /** Tracked 推し選手 & U24 club prospects (#8). */
  watchedPlayers?: AutoAdvanceWatchedPlayer[];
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
> &
  Partial<Pick<RuntimeState, 'teams' | 'yearlyStats' | 'favorites' | 'leagueAccumulated'>>;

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
  const ab = (key: TeamKey | null | undefined) => (key ? TINFO[key].press : null);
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

/** One season in a line, with its WAR: 「120試 .285 18本 64点 WAR 3.1」「45登 3勝2敗 12S 防2.10 WAR 1.4」. */
function seasonLineOf(
  stats: PlayerStats | undefined,
  isPitcher: boolean,
  fielding: FieldingContext,
): { war: number; seasonLine: string } {
  if (stats && !isPitcher && stats.type === 'bat' && stats.g > 0) {
    const war = batterWar(stats, fielding);
    const avg = stats.ab > 0 ? (stats.h / stats.ab).toFixed(3).replace(/^0/, '') : '.000';
    return {
      war,
      seasonLine: `${stats.g}試 ${avg} ${stats.hr}本 ${stats.rbi}点 WAR ${war.toFixed(1)}`,
    };
  }
  if (stats && isPitcher && stats.type === 'pit' && stats.g > 0) {
    const war = pitcherWar(stats);
    const era = stats.ip3 > 0 ? ((stats.er * 27) / stats.ip3).toFixed(2) : '0.00';
    return {
      war,
      seasonLine: `${stats.g}登 ${stats.w}勝${stats.l}敗${stats.sv > 0 ? ` ${stats.sv}S` : ''} 防${era} WAR ${war.toFixed(1)}`,
    };
  }
  return { war: 0, seasonLine: '一軍出場なし（二軍鍛錬）' };
}

function buildWatchedPlayers(
  team: TeamKey,
  year: number,
  afterYear: YearState,
  beforeYear?: { teams?: RuntimeState['teams']; favorites?: readonly string[] },
): AutoAdvanceWatchedPlayer[] {
  if (!afterYear.teams) return [];
  const favSet = new Set(afterYear.favorites ?? beforeYear?.favorites ?? []);
  const beforeMap = new Map<string, Player>();
  if (beforeYear?.teams) {
    for (const t of Object.values(beforeYear.teams)) {
      for (const p of [...t.pitchers, ...t.fielders]) beforeMap.set(p.id, p);
    }
  }
  const afterMap = new Map<string, Player>();
  for (const t of Object.values(afterYear.teams)) {
    for (const p of [...t.pitchers, ...t.fielders]) afterMap.set(p.id, p);
  }
  const recMap = new Map<string, PlayerSeasonRecord>();
  for (const rec of afterYear.yearlyStats?.[String(year)] ?? []) {
    recMap.set(rec.playerId, rec);
  }

  const candidates: Player[] = [];
  const seen = new Set<string>();
  for (const favId of favSet) {
    const p = afterMap.get(favId);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      candidates.push(p);
    }
  }
  const club = afterYear.teams[team];
  if (club) {
    const young = [...club.fielders, ...club.pitchers]
      .filter((p) => !seen.has(p.id) && p.age <= 25)
      .sort((a, b) => {
        const bPrev = beforeMap.get(b.id);
        const aPrev = beforeMap.get(a.id);
        const bDelta = bPrev
          ? displayOVR(b, b.isP ? undefined : b.pos) -
            displayOVR(bPrev, bPrev.isP ? undefined : bPrev.pos)
          : 0;
        const aDelta = aPrev
          ? displayOVR(a, a.isP ? undefined : a.pos) -
            displayOVR(aPrev, aPrev.isP ? undefined : aPrev.pos)
          : 0;
        return (
          bDelta - aDelta ||
          calcOVR(b, b.isP ? undefined : b.pos) - calcOVR(a, a.isP ? undefined : a.pos)
        );
      });
    for (const p of young.slice(0, Math.max(0, 5 - candidates.length))) {
      seen.add(p.id);
      candidates.push(p);
    }
  }

  return candidates.slice(0, 5).map((afterP) => {
    const beforeP = beforeMap.get(afterP.id);
    const rec = recMap.get(afterP.id);
    // The overall OVR, as every list shows it.
    const ovrAfter = displayOVR(afterP, afterP.isP ? undefined : afterP.pos);
    const ovrBefore = beforeP
      ? displayOVR(beforeP, beforeP.isP ? undefined : beforeP.pos)
      : rec
        ? rec.ovr
        : ovrAfter;
    const deltaOvr = ovrAfter - ovrBefore;

    // A year stopped before its winter (a dismissal) has no season records yet: the
    // season's running totals stand in for them.
    const live =
      !rec && afterYear.season.year === year ? afterYear.leagueAccumulated?.[afterP.id] : undefined;
    const { war, seasonLine } = rec
      ? seasonLineOf(rec.stats, rec.isPitcher, fieldingContextFromRecord(rec))
      : seasonLineOf(live, afterP.isP, fieldingContextFromPlayer(afterP));
    const displayAge = rec?.age ?? Math.max(18, afterP.age - 1);
    const prose = describeAutoAdvanceProspectArc({
      playerId: afterP.id,
      year,
      age: displayAge,
      ovrBefore,
      ovrAfter,
      seasonLine,
    });
    return {
      playerId: afterP.id,
      name: afterP.name,
      age: displayAge,
      isPitcher: afterP.isP,
      isFavorite: favSet.has(afterP.id),
      ovrBefore,
      ovrAfter,
      deltaOvr,
      war,
      seasonLine,
      prose,
    };
  });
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
  beforeYear?: { teams?: RuntimeState['teams']; favorites?: readonly string[] },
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
  const watchedPlayers = buildWatchedPlayers(team, year, afterYear, beforeYear);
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
    ...(watchedPlayers.length > 0 ? { watchedPlayers } : {}),
  };
}
