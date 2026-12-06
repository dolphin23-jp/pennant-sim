import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  batterWar,
  calcOVR,
  displayOVR,
  effectiveBudget,
  fieldingContextFromPlayer,
  fieldingContextFromRecord,
  GRADE_LABEL,
  hasDomesticFreeAgency,
  MID_TERM_LABEL,
  pitcherWar,
  SEASON_HONOR_LABEL,
  seasonResultLabel,
  teamPayroll,
  yearsUntilFreeAgency,
  type ManagerGrade,
  type Player,
  type FieldingContext,
  type PlayerSeasonRecord,
  type PlayerStats,
  type TeamKey,
} from '../engine';
import { describeAutoAdvanceProspectArc } from '../presentation/prose';
import type { NarrativeEvent } from '../narrative/types';
import { AUTO_ADVANCE_LOW_TRUST, type AdvanceStopSettings } from './advanceStops';
import { postseasonReach, type RuntimeState } from './runtime';

export { AUTO_ADVANCE_LOW_TRUST };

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

/** 8b: one of the club's 主力 (its five best by OVR) as the next season starts. */
export interface AutoAdvanceCorePlayer {
  playerId: string;
  name: string;
  age: number;
  ovr: number;
  /** Next winter he can leave: his first FA rights arrive, or a multi-year deal ends. */
  expiring: boolean;
}

/** 8b: the year's business numbers. */
export interface AutoAdvanceBusiness {
  /** The owner's trust at the season's start and once the season was graded. */
  trustBefore: number | null;
  trustAfter: number;
  /** Next season's payroll and the budget it has to fit (万円). */
  payroll: number;
  budget: number;
  /** Where the payroll ranked in the league (1 = the highest). */
  payrollRank: number | null;
  /** 「3年以内にリーグ優勝（2027〜2029年・1年目）」 or the plan that ended:
   * 「生え抜きを主力に：達成（信頼度+8）」. */
  midTerm: string | null;
  core: AutoAdvanceCorePlayer[];
  /** The 主力's average age, to one decimal. */
  coreAge: number | null;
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
  /** 8b: trust, payroll and budget, the mid-term plan and the 主力's ages. */
  business?: AutoAdvanceBusiness;
  /** 8b: why おまかせ stopped after this year, when a stop condition did it. */
  stopReason?: string;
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
): { war: number; seasonLine: string; played?: false } {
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
  return { war: 0, seasonLine: '一軍出場なし（二軍鍛錬）', played: false };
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
    const { war, seasonLine, played } = rec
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
      played: played ?? true,
      war,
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

// ---------------------------------------------------------------------------------------
// 8b 経営の数字と止まる条件

const CORE_SIZE = 5;

/**
 * The club's 主力 as the next season starts: its five best by OVR, each marked when he can
 * leave next winter (his first FA rights arrive, or the last year of a multi-year deal; a
 * player already holding rights on a one-year renewal is not marked, or he would be every
 * winter). `before` is the roster a year earlier, to tell a multi-year deal from a renewal.
 */
export function clubCore(
  team: TeamKey,
  teams: RuntimeState['teams'],
  before?: RuntimeState['teams'],
): AutoAdvanceCorePlayer[] {
  const club = teams?.[team];
  if (!club) return [];
  const previous = new Map<string, Player>();
  if (before?.[team])
    for (const player of [...before[team].pitchers, ...before[team].fielders])
      previous.set(player.id, player);
  return [...club.pitchers, ...club.fielders]
    .map((player) => ({ player, ovr: displayOVR(player, player.isP ? undefined : player.pos) }))
    .sort((first, second) => second.ovr - first.ovr)
    .slice(0, CORE_SIZE)
    .map(({ player, ovr }) => {
      const lastYear = (player.contractYears ?? 0) === 1;
      const rightsArrive = !hasDomesticFreeAgency(player) && yearsUntilFreeAgency(player) === 1;
      const dealEnds =
        hasDomesticFreeAgency(player) && (previous.get(player.id)?.contractYears ?? 0) >= 2;
      return {
        playerId: player.id,
        name: player.name,
        age: player.age,
        ovr,
        expiring: lastYear && (rightsArrive || dealEnds),
      };
    });
}

function midTermLine(
  manager: RuntimeState['manager'],
  evaluation: RuntimeState['manager']['history'][number] | undefined,
  nextYear: number,
): string | null {
  const lines: string[] = [];
  const ended = evaluation?.midTerm;
  if (ended) {
    const trust = ended.trust ? `（信頼度${ended.trust > 0 ? '+' : ''}${ended.trust}）` : '';
    lines.push(
      `${MID_TERM_LABEL[ended.kind]}：${ended.result === 'achieved' ? '達成' : '未達'}${trust}`,
    );
  }
  // The plan running into next season (a new one is set with the coming season's goal).
  const plan = manager.midTerm;
  if (plan && !plan.result && plan.toYear >= nextYear) {
    const into = Math.max(plan.fromYear, nextYear) - plan.fromYear + 1;
    lines.push(
      `${ended ? '次の計画は' : ''}${MID_TERM_LABEL[plan.kind]}（${plan.fromYear}〜${plan.toYear}年・${into}年目へ）`,
    );
  }
  return lines.length ? lines.join('。') : null;
}

function businessOf(
  team: TeamKey,
  year: number,
  afterPostseason: YearState,
  afterYear: YearState,
  beforeTeams?: RuntimeState['teams'],
): AutoAdvanceBusiness | undefined {
  const club = afterYear.teams?.[team];
  if (!club || !afterYear.teams) return undefined;
  const evaluation =
    afterYear.manager.history.find((season) => season.year === year) ??
    afterPostseason.manager.history.find((season) => season.year === year);
  const core = clubCore(team, afterYear.teams, beforeTeams);
  return {
    trustBefore: evaluation?.trustBefore ?? null,
    trustAfter: evaluation?.trustAfter ?? afterYear.manager.trust,
    payroll: teamPayroll(club),
    budget: effectiveBudget(club),
    payrollRank: evaluation?.payrollRank ?? null,
    midTerm: midTermLine(afterYear.manager, evaluation, year + 1),
    core,
    coreAge: core.length
      ? Math.round((core.reduce((sum, player) => sum + player.age, 0) / core.length) * 10) / 10
      : null,
  };
}

/** Why おまかせ should stop after the year just closed, or null to go on. */
export function autoAdvanceStopReason(
  stops: AdvanceStopSettings,
  state: Pick<RuntimeState, 'playerTeam' | 'manager' | 'teams'>,
  beforeTeams?: RuntimeState['teams'],
): string | null {
  const reasons: string[] = [];
  if (stops.lowTrust && state.manager.trust < AUTO_ADVANCE_LOW_TRUST)
    reasons.push(
      `オーナーの信頼度が${state.manager.trust}まで下がりました（${AUTO_ADVANCE_LOW_TRUST}未満で停止）`,
    );
  if (stops.coreFreeAgency && state.playerTeam) {
    const leaving = clubCore(state.playerTeam, state.teams, beforeTeams).filter(
      (player) => player.expiring,
    );
    if (leaving.length)
      reasons.push(
        `主力の${leaving.map((player) => player.name).join('・')}が来オフに契約満了を迎えます`,
      );
  }
  return reasons.length ? reasons.join('。') : null;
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
  const business = businessOf(team, year, afterPostseason, afterYear, beforeYear?.teams);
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
    ...(business ? { business } : {}),
  };
}
