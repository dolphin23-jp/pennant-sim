import { TINFO } from '../data';
import {
  allStarBreak,
  careerMilestonesWithinReach,
  leagueRace,
  magicLit,
  resolveStarterRotation,
  type AccumulatedStats,
  type Player,
  type RaceStatus,
  type ScheduleGame,
  type SkipDayView,
  type SkipStop,
  type Team,
} from '../engine';
import type { RuntimeState } from './runtime';

/**
 * 8a: 自動で止まる条件. A skip of a week, to the month's end or the rest of the season stops
 * at the end of the day one of these came true, so it is not passed over unseen. Each is
 * judged against where the skip started: what was already so when it started (a regular
 * already hurt, a magic number already lit) does not stop it again.
 */
export type SkipStopKind =
  'injury' | 'return' | 'tradeDeadline' | 'allStar' | 'magic' | 'race' | 'milestone';

export type SkipStopSettings = Record<SkipStopKind, boolean>;

export const SKIP_STOP_KINDS: readonly SkipStopKind[] = [
  'injury',
  'return',
  'tradeDeadline',
  'allStar',
  'magic',
  'race',
  'milestone',
];

export const SKIP_STOP_LABEL: Record<SkipStopKind, string> = {
  injury: '主力の故障（5試合以上）',
  return: '故障していた主力の復帰',
  tradeDeadline: 'トレード期限の7日前',
  allStar: 'オールスター休み',
  magic: 'マジック3以下',
  race: '優勝・CS進出の決定と消滅',
  milestone: '節目の記録まであと1試合',
};

export const DEFAULT_SKIP_STOPS: SkipStopSettings = {
  injury: true,
  return: true,
  tradeDeadline: true,
  allStar: true,
  magic: true,
  race: true,
  milestone: true,
};

/** An injury this long or longer to a regular stops a skip; a knock of a game or two does not. */
export const SKIP_STOP_INJURY_DAYS = 5;
/** How long before the trade deadline (7月31日) a skip stops. */
export const SKIP_STOP_DEADLINE_DAYS = 7;
/** The magic number at which a skip stops, so the clinching games can be watched. */
export const SKIP_STOP_MAGIC = 3;

export type SkipStopCheck = (day: SkipDayView) => SkipStop | null;

const monthDay = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;

const addDays = (date: string, days: number): string => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

/** The day before `nextDate` on which a game was played: the day the condition came true. */
const lastPlayedDate = (schedule: readonly ScheduleGame[], nextDate: string): string =>
  schedule.reduce(
    (last, game) => (game.played && game.date < nextDate && game.date > last ? game.date : last),
    '',
  ) || nextDate;

/** The club's regulars: the lineup's nine, the rotation and the first closer. */
function regularsOf(team: Team, lineup: readonly Player[], state: RuntimeState): Set<string> {
  const ids = new Set(lineup.map((player) => player.id));
  for (const starter of resolveStarterRotation(team, state.pitcherPlan.rotationOrder))
    ids.add(starter.id);
  const closer =
    state.pitcherPlan.closerPriority[0] ??
    team.pitchers.find((pitcher) => pitcher.role === 'クローザー')?.id;
  if (closer) ids.add(closer);
  return ids;
}

const injuryDaysOf = (team: Team, id: string): number | null => {
  const player = [...team.pitchers, ...team.fielders].find((each) => each.id === id);
  return player ? (player.injuryDays ?? 0) : null;
};

const raceStops = (
  before: RaceStatus | undefined,
  after: RaceStatus | undefined,
): Array<{ title: string; detail: string }> => {
  if (!after) return [];
  const turned = (key: keyof RaceStatus) => Boolean(after[key]) && !before?.[key];
  const stops: Array<{ title: string; detail: string }> = [];
  if (turned('clinchedPennant'))
    stops.push({
      title: 'リーグ優勝が決まりました',
      detail: 'ポストシーズンに向けて準備しましょう。',
    });
  else if (turned('clinchedClimax'))
    stops.push({ title: 'CS進出が決まりました', detail: '3位以内が確定しました。' });
  if (turned('eliminatedClimax'))
    stops.push({
      title: 'CS進出の可能性がなくなりました',
      detail: '残りの試合で来季への手がかりを探しましょう。',
    });
  else if (turned('eliminatedPennant'))
    stops.push({ title: '優勝の可能性がなくなりました', detail: 'CS進出を目指します。' });
  return stops;
};

/**
 * The check a skip from `state` asks at every day boundary, or null when no condition is
 * on. Reads only what the day hands in (the schedule, the rosters and the season's stats
 * as they now stand) beside the start, so a run in parts stops where one run would.
 */
export function createSkipStopCheck(
  state: RuntimeState,
  settings: SkipStopSettings,
  lineup: readonly Player[] = state.lineupPlan.length ? state.lineupPlan : state.lineup,
): SkipStopCheck | null {
  const team = state.playerTeam;
  if (!team || !state.teams || !SKIP_STOP_KINDS.some((kind) => settings[kind])) return null;
  const year = state.season.year;
  const startSchedule = state.season.schedule;
  const startDate = startSchedule.find((game) => !game.played)?.date;
  if (!startDate) return null;
  const startTeam = state.teams[team];
  const regulars = regularsOf(startTeam, lineup, state);
  // Regulars whose return is awaited: hurt when the run started, or hurt in it for
  // SKIP_STOP_INJURY_DAYS or more (a knock of a game or two is not news either way).
  const awaited = new Set([...regulars].filter((id) => (injuryDaysOf(startTeam, id) ?? 0) > 0));
  const deadline = `${year}-07-31`;
  const deadlineWarning = addDays(deadline, -SKIP_STOP_DEADLINE_DAYS);
  const allStar = allStarBreak(startSchedule);
  const startRace = leagueRace(startSchedule as ScheduleGame[], team)[team];
  const magicAt = (status: RaceStatus | undefined) =>
    magicLit(status) && status.magic > 0 && status.magic <= SKIP_STOP_MAGIC ? status.magic : null;
  const startMagic = magicAt(startRace);
  const favorites = new Set(state.favorites);
  const reachable = (season: AccumulatedStats, teams: SkipDayView['teams']) =>
    careerMilestonesWithinReach(
      teams,
      state.leagueCareerAccumulated,
      state.leagueAccumulated,
      season,
      team,
      favorites,
    );
  const startMilestones = settings.milestone
    ? new Set(reachable(state.leagueAccumulated, state.teams).map((entry) => entry.id))
    : new Set<string>();
  const name = (id: string, current: Team) =>
    [...current.pitchers, ...current.fielders].find((player) => player.id === id)?.name ?? '';

  return (day) => {
    const date = lastPlayedDate(day.schedule, day.nextDate);
    const current = day.teams[team];
    const stop = (kind: SkipStopKind, title: string, detail: string): SkipStop => ({
      kind,
      title,
      detail,
      date,
    });
    if (settings.injury || settings.return) {
      for (const id of regulars) {
        const days = injuryDaysOf(current, id);
        if (days === null) continue;
        if (days >= SKIP_STOP_INJURY_DAYS && !awaited.has(id)) {
          awaited.add(id);
          if (settings.injury)
            return stop(
              'injury',
              `${name(id, current)}が故障しました`,
              `復帰まであと${days}試合の見込みです。オーダーと投手起用を確かめましょう。`,
            );
        } else if (days <= 0 && awaited.has(id)) {
          awaited.delete(id);
          if (settings.return)
            return stop(
              'return',
              `${name(id, current)}が故障から復帰しました`,
              state.lineupAutoRestore !== false
                ? '自動でオーダーに戻しています。起用を確かめましょう。'
                : 'オーダーに戻すかどうかを決めましょう。',
            );
        }
      }
    }
    // The warning often falls in the All-Star break: one stop then says both.
    const deadlineNear =
      settings.tradeDeadline &&
      startDate < deadlineWarning &&
      day.nextDate >= deadlineWarning &&
      day.nextDate <= deadline;
    const deadlineLine = `トレード期限は${monthDay(deadline)}です。期限を過ぎると、今季はトレードができません。`;
    if (
      settings.allStar &&
      allStar &&
      startDate <= allStar.firstHalfEnd &&
      day.nextDate >= allStar.secondHalfStart
    )
      return stop(
        'allStar',
        'オールスター休みに入りました',
        `前半戦を終えました。オールスターのあと、後半戦は${monthDay(allStar.secondHalfStart)}から始まります。${deadlineNear ? deadlineLine : ''}`,
      );
    if (deadlineNear)
      return stop(
        'tradeDeadline',
        `トレード期限（${monthDay(deadline)}）が近づいています`,
        '期限を過ぎると、今季はトレードができません。補強するなら今のうちです。',
      );
    if (settings.magic || settings.race) {
      const race = leagueRace(day.schedule as ScheduleGame[], team)[team];
      if (settings.race) {
        const [first] = raceStops(startRace, race);
        if (first) return stop('race', first.title, first.detail);
      }
      const magic = magicAt(race);
      if (settings.magic && magic !== null && startMagic === null)
        return stop(
          'magic',
          `${TINFO[team].press}にマジック${magic}`,
          '優勝の瞬間を観戦するなら、ここから1試合ずつ進めましょう。',
        );
    }
    if (settings.milestone) {
      const [next] = reachable(day.seasonStats, day.teams).filter(
        (entry) => !startMilestones.has(entry.id),
      );
      if (next)
        return stop(
          'milestone',
          `${next.playerName}が${next.label}まであと${next.remaining}${next.unit}`,
          '次の試合で達成するかもしれません。観戦するなら1試合ずつ進めましょう。',
        );
    }
    return null;
  };
}
