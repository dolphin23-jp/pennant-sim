import {
  battingAverage,
  earnedRunAverage,
  inningsText,
  ops,
  pitcherAvailability,
  whip,
} from '../../engine';
import type {
  AccumulatedStats,
  PitcherAvailability,
  Player,
  ScheduleGame,
  TeamKey,
} from '../../engine';

/**
 * One-line summaries shared by the season's editors and rosters (野手編成, 投手編成,
 * 一軍・二軍, 球団情報), so the same player reads the same everywhere.
 */

const rate = (value: number | null, empty: string): string =>
  value === null ? empty : value.toFixed(3).replace(/^0\./, '.');

const era = (value: number | null): string => (value === null ? '-.--' : value.toFixed(2));

/** 「右投左打」「右投」「両打」: only what is known, never 「-投」. */
export function handText(player: Pick<Player, 'hand'>): string {
  const throws = player.hand?.th;
  const bats = player.hand?.bat;
  return `${throws ? `${throws}投` : ''}${bats ? `${bats}打` : ''}`;
}

/** 「.293 2本 17打点 ・ OPS .776 ・ 6盗塁」, or 「今季出場なし」. */
export function batterSeasonText(player: Player, accumulated: AccumulatedStats): string {
  const stats = accumulated[player.id];
  if (!stats || stats.type !== 'bat' || stats.pa <= 0) return '今季出場なし';
  return [
    `${rate(battingAverage(stats), '.---')} ${stats.hr}本 ${stats.rbi}打点`,
    `OPS ${rate(ops(stats), '.---')}`,
    ...(stats.sb > 0 ? [`${stats.sb}盗塁`] : []),
  ].join(' ・ ');
}

/** 「9登板 4勝4敗 ・ 防3.12 ・ 57.2回」 for a starter, or 「今季登板なし」. */
export function starterSeasonText(player: Player, accumulated: AccumulatedStats): string {
  const stats = accumulated[player.id];
  if (!stats || stats.type !== 'pit' || stats.g <= 0) return '今季登板なし';
  return [
    `${stats.g}登板 ${stats.w}勝${stats.l}敗`,
    `防${era(earnedRunAverage(stats))}`,
    `${inningsText(stats.ip3)}回`,
  ].join(' ・ ');
}

/** 「16登板 2S 1H ・ 防2.45 ・ WHIP 1.27」 for a reliever, or 「今季登板なし」. */
export function relieverSeasonText(player: Player, accumulated: AccumulatedStats): string {
  const stats = accumulated[player.id];
  if (!stats || stats.type !== 'pit' || stats.g <= 0) return '今季登板なし';
  const decisions = [
    stats.w || stats.l ? `${stats.w}勝${stats.l}敗` : '',
    stats.sv ? `${stats.sv}S` : '',
    stats.hld ? `${stats.hld}H` : '',
  ].filter(Boolean);
  const walksHits = whip(stats);
  return [
    [`${stats.g}登板`, ...decisions].join(' '),
    `防${era(earnedRunAverage(stats))}`,
    `WHIP ${walksHits === null ? '-.--' : walksHits.toFixed(2)}`,
  ].join(' ・ ');
}

/** The shortest season line, for dense cards: 「.257 6本 21打点」「4勝2敗 防3.50」「12登板 防2.10」. */
export function compactSeasonText(player: Player, accumulated: AccumulatedStats): string {
  const stats = accumulated[player.id];
  if (!stats) return '今季出場なし';
  if (stats.type === 'bat')
    return stats.pa > 0
      ? `${rate(battingAverage(stats), '.---')} ${stats.hr}本 ${stats.rbi}打点`
      : '今季出場なし';
  if (stats.g <= 0) return '今季登板なし';
  return player.role === '先発' || stats.gs * 2 >= stats.g
    ? `${stats.w}勝${stats.l}敗 防${era(earnedRunAverage(stats))}`
    : `${stats.g}登板 防${era(earnedRunAverage(stats))}${stats.sv ? ` ${stats.sv}S` : ''}${stats.hld ? ` ${stats.hld}H` : ''}`;
}

const DAY_MS = 86_400_000;

/** 「前回 5/28（中4日）」: a pitcher's last game this season and the days of rest between it
 * and the next one. */
export function lastStartText(player: Player, nextDate: string | null): string | null {
  const last = player.lastPitchedOn;
  if (!last || !nextDate || last.slice(0, 4) !== nextDate.slice(0, 4)) return null;
  const day = `${Number(last.slice(5, 7))}/${Number(last.slice(8, 10))}`;
  const rest =
    Math.round((Date.parse(`${nextDate}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / DAY_MS) -
    1;
  return rest >= 0 && rest <= 14 ? `前回 ${day}（中${rest}日）` : `前回 ${day}`;
}

/** The user's next scheduled game, the day an availability is projected to. */
export function nextGameDate(schedule: readonly ScheduleGame[], teamKey: TeamKey): string | null {
  return (
    schedule.find((game) => !game.played && (game.homeKey === teamKey || game.awayKey === teamKey))
      ?.date ?? null
  );
}

export const AVAILABILITY_LABEL: Record<PitcherAvailability['status'], string> = {
  ready: '登板可',
  tired: '疲労',
  rest: '休養',
};

/** What the availability badge says on hover: the fatigue going into the next game, and
 * why a pitcher sits it out. */
export function availabilityDetail(availability: PitcherAvailability): string {
  if (availability.reason === 'injury') return '故障中';
  if (availability.reason === 'streak')
    return `次戦は登板回避（${availability.consecutive + 1}連投になるため・疲労${availability.fatigue}）`;
  if (availability.reason === 'fatigue') return `次戦は登板回避（疲労${availability.fatigue}）`;
  return `次戦時点の疲労 ${availability.fatigue}`;
}

/** 「 ・ 次戦の疲労 23」 after a reliever's OVR, or nothing when there is no next game. */
export function nextGameFatigueText(player: Player, date: string | null): string {
  const availability = availabilityFor(player, date);
  return availability && availability.reason !== 'injury'
    ? ` ・ 次戦の疲労 ${availability.fatigue}`
    : '';
}

/** Availability for the next game, or null when there is none (season over). */
export function availabilityFor(player: Player, date: string | null): PitcherAvailability | null {
  return date && player.isP ? pitcherAvailability(player, date) : null;
}
