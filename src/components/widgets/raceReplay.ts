import { TINFO } from '../../data';
import { clinchDate, pennantRace, type ScheduleGame, type TeamKey } from '../../engine';

/**
 * 順位の推移を再生 (RaceReplay): the season so far replayed day by day as a ladder of the
 * league's six clubs, pausing with a caption on the days that told the story. Everything
 * here is pure, so the frames and the key days can be tested without a browser.
 */

export interface ReplayRecord {
  w: number;
  l: number;
  d: number;
}

export interface ReplayFrame {
  /** The day with games (YYYY-MM-DD) this frame stands after. */
  date: string;
  /** The league's clubs from first to last after that day's games. */
  order: TeamKey[];
  /** Games behind the club in first (0 for it; below 0 only for a club with a lower win
   * percentage but more wins and fewer losses, as a standings table can show). */
  gamesBehind: Record<TeamKey, number>;
  records: Record<TeamKey, ReplayRecord>;
}

const pct = ({ w, l }: ReplayRecord) => (w + l > 0 ? w / (w + l) : 0);

/**
 * The league's standings at the end of each day with games, in order. Clubs level on win
 * percentage keep the order they had the day before (on the first day, the league's own
 * order, as the standings table does), so a tie never shuffles the ladder.
 */
export function raceReplayFrames(
  schedule: readonly ScheduleGame[],
  league: readonly TeamKey[],
): ReplayFrame[] {
  const records = Object.fromEntries(league.map((team) => [team, { w: 0, l: 0, d: 0 }])) as Record<
    TeamKey,
    ReplayRecord
  >;
  const played = schedule
    .filter(
      (game) => game.played && (league.includes(game.homeKey) || league.includes(game.awayKey)),
    )
    .sort((first, second) => first.date.localeCompare(second.date));
  const frames: ReplayFrame[] = [];
  let order = [...league];
  for (let index = 0; index < played.length; index += 1) {
    const game = played[index]!;
    const homeScore = game.hs ?? 0;
    const awayScore = game.as ?? 0;
    const home = records[game.homeKey];
    const away = records[game.awayKey];
    if (homeScore === awayScore) {
      if (home) home.d += 1;
      if (away) away.d += 1;
    } else {
      const homeWon = homeScore > awayScore;
      if (home) home[homeWon ? 'w' : 'l'] += 1;
      if (away) away[homeWon ? 'l' : 'w'] += 1;
    }
    if (played[index + 1]?.date === game.date) continue;
    const before = order;
    order = [...before].sort(
      (first, second) =>
        pct(records[second]) - pct(records[first]) ||
        before.indexOf(first) - before.indexOf(second),
    );
    const top = records[order[0]!];
    frames.push({
      date: game.date,
      order,
      gamesBehind: Object.fromEntries(
        league.map((team) => [team, (top.w - records[team].w + records[team].l - top.l) / 2]),
      ) as Record<TeamKey, number>,
      records: Object.fromEntries(league.map((team) => [team, { ...records[team] }])) as Record<
        TeamKey,
        ReplayRecord
      >,
    });
  }
  return frames;
}

export type ReplayKeyKind = 'leaderChange' | 'ownFirst' | 'ownLost' | 'clinch' | 'final';

export interface ReplayKeyDay {
  /** The frame the replay pauses on. */
  index: number;
  kind: ReplayKeyKind;
  /** The club the caption is about: the new leader, or the champion. */
  team: TeamKey;
  caption: string;
}

/** Changes at the top in the first days with games are the opening's shuffle, not a story. */
export const REPLAY_OPENING_DAYS = 10;
/** A new leader among the other clubs is called out only if it then holds first this many
 * days with games (or to the latest day): a one-day leader is noise. */
export const REPLAY_REIGN_DAYS = 3;
/** Pauses at least this many days with games apart, so the replay keeps moving. */
export const REPLAY_PAUSE_SPACING = 3;
/** At most this many pauses before the clinch and the latest day. */
export const REPLAY_MAX_PAUSES = 7;

/** The club that has clinched the pennant and the day it did, or null. */
export function replayClinch(
  schedule: ScheduleGame[],
  league: readonly TeamKey[],
): { team: TeamKey; date: string } | null {
  const race = pennantRace(schedule, league);
  const team = league.find((key) => race[key]?.clinchedPennant);
  if (!team) return null;
  const date = clinchDate(schedule, league, team);
  return date ? { team, date } : null;
}

const monthDay = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;

/**
 * The days the replay stops on, in order: the top changing hands after the opening days
 * (every change that involves the user's club, others only if the new leader holds on),
 * the clinch, and the latest day (the final standings once the season is `complete`). The
 * clinch and the latest day always stay; the rest keep REPLAY_PAUSE_SPACING apart, the
 * user's club first, then the earlier day, up to REPLAY_MAX_PAUSES.
 */
export function raceReplayKeyDays(
  frames: readonly ReplayFrame[],
  {
    ownTeam,
    clinch = null,
    complete = false,
  }: {
    ownTeam: TeamKey;
    clinch?: { team: TeamKey; date: string } | null;
    complete?: boolean;
  },
): ReplayKeyDay[] {
  if (!frames.length) return [];
  const own = TINFO[ownTeam].press;
  const fixed: ReplayKeyDay[] = [];
  const last = frames.length - 1;
  const clinchIndex = clinch ? frames.findIndex((frame) => frame.date === clinch.date) : -1;
  if (clinch && clinchIndex >= 0)
    fixed.push({
      index: clinchIndex,
      kind: 'clinch',
      team: clinch.team,
      caption:
        clinch.team === ownTeam
          ? `${own}、リーグ優勝決定！`
          : `${TINFO[clinch.team].press}がリーグ優勝を決める`,
    });
  if (clinchIndex !== last)
    fixed.push({
      index: last,
      kind: 'final',
      team: frames[last]!.order[0]!,
      caption: complete ? '最終順位' : `${monthDay(frames[last]!.date)}時点の順位`,
    });

  const candidates: ReplayKeyDay[] = [];
  // The leader the story last settled on: a club that borrows first for a day and gives it
  // back changes nothing, so the old leader's return is no 首位交代 either.
  let settled = frames[Math.min(REPLAY_OPENING_DAYS, frames.length) - 1]!.order[0]!;
  for (let index = Math.max(1, REPLAY_OPENING_DAYS); index < frames.length; index += 1) {
    const leader = frames[index]!.order[0]!;
    const before = frames[index - 1]!.order[0]!;
    if (leader === before) continue;
    if (leader === ownTeam) {
      candidates.push({
        index,
        kind: 'ownFirst',
        team: leader,
        caption: `${own}、首位浮上！`,
      });
      settled = leader;
    } else if (before === ownTeam) {
      candidates.push({
        index,
        kind: 'ownLost',
        team: leader,
        caption: `${own}、首位陥落。${TINFO[leader].press}が首位に`,
      });
      settled = leader;
    } else if (leader !== settled) {
      let reign = 1;
      while (frames[index + reign]?.order[0] === leader) reign += 1;
      if (reign >= REPLAY_REIGN_DAYS || index + reign === frames.length) {
        candidates.push({
          index,
          kind: 'leaderChange',
          team: leader,
          caption: `首位交代：${TINFO[leader].press}が首位に`,
        });
        settled = leader;
      }
    }
  }
  const clear = (index: number, taken: readonly ReplayKeyDay[]) =>
    taken.every((day) => Math.abs(day.index - index) >= REPLAY_PAUSE_SPACING);
  const chosen: ReplayKeyDay[] = [];
  const ownClub = (day: ReplayKeyDay) => Number(day.kind !== 'leaderChange');
  const ranked = [...candidates].sort(
    (first, second) => ownClub(second) - ownClub(first) || first.index - second.index,
  );
  for (const day of ranked) {
    if (chosen.length >= REPLAY_MAX_PAUSES) break;
    if (clear(day.index, [...fixed, ...chosen])) chosen.push(day);
  }
  return [...chosen, ...fixed].sort((first, second) => first.index - second.index);
}

/** The whole replay aims at about this long, pauses included. */
export const REPLAY_TARGET_MS = 24_000;
/** How long a caption holds the replay on its day. */
export const REPLAY_PAUSE_MS = 1_700;
/** A day never passes faster or slower than this. */
export const REPLAY_STEP_MIN_MS = 60;
export const REPLAY_STEP_MAX_MS = 420;

/**
 * How long each day stays on screen: what is left of REPLAY_TARGET_MS after the pauses,
 * spread over the days (a short season so far plays shorter than the target).
 */
export function replayStepMs(frameCount: number, pauseCount: number): number {
  const moving = REPLAY_TARGET_MS - pauseCount * REPLAY_PAUSE_MS;
  const step = moving / Math.max(1, frameCount - 1);
  return Math.round(Math.min(REPLAY_STEP_MAX_MS, Math.max(REPLAY_STEP_MIN_MS, step)));
}

/** The whole replay's running time, for a season of `frameCount` days and these pauses. */
export function replayDurationMs(frameCount: number, pauseCount: number): number {
  return (
    Math.max(0, frameCount - 1) * replayStepMs(frameCount, pauseCount) +
    pauseCount * REPLAY_PAUSE_MS
  );
}

/** 「首位」 for the leader, 「2.5差」 for the rest. */
export const replayGamesBehind = (frame: ReplayFrame, team: TeamKey) =>
  frame.order[0] === team ? '首位' : `${frame.gamesBehind[team]!.toFixed(1)}差`;

/** The frame read out in words, for a screen reader: 「6月14日：1位 巨人、2位 阪神 1.5差、…」. */
export function replayFrameText(frame: ReplayFrame): string {
  return `${monthDay(frame.date)}：${frame.order
    .map(
      (team, rank) =>
        `${rank + 1}位 ${TINFO[team].ab}${rank ? ` ${frame.gamesBehind[team]!.toFixed(1)}差` : ''}`,
    )
    .join('、')}`;
}

export { monthDay as replayDate };
