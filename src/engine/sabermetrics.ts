import { aptitudeFor } from './ratings';
import type {
  BatterStats,
  FieldPosition,
  PitcherStats,
  Player,
  PlayerParams,
  PlayerSeasonRecord,
  PlayerStats,
} from './types';

/** Optional defensive skill & slot context used to compute UZR and positional WAR adjustments. */
export interface FieldingContext {
  position?: FieldPosition;
  params?: Partial<PlayerParams>;
  aptitude?: number;
  isDH?: boolean;
}

const cleanZero = (value: number): number =>
  Object.is(value, -0) || Math.abs(value) < 1e-9 ? 0 : value;
const round1 = (value: number): number => cleanZero(Math.round(value * 10) / 10);

const EXPECTED_ERRORS_PER_143: Record<FieldPosition, number> = {
  捕手: 5.5,
  一塁手: 6.5,
  二塁手: 8.5,
  三塁手: 11.5,
  遊撃手: 13.0,
  左翼手: 3.5,
  中堅手: 4.0,
  右翼手: 4.0,
};

const RANGE_WEIGHT_PER_143: Record<FieldPosition, number> = {
  捕手: 0.32,
  遊撃手: 0.36,
  二塁手: 0.3,
  中堅手: 0.3,
  三塁手: 0.25,
  右翼手: 0.2,
  左翼手: 0.16,
  一塁手: 0.12,
};

const POSITIONAL_RUNS_PER_600PA: Record<FieldPosition, number> = {
  捕手: 10.0,
  遊撃手: 6.5,
  二塁手: 2.5,
  中堅手: 2.5,
  三塁手: 2.0,
  右翼手: -5.5,
  左翼手: -6.5,
  一塁手: -10.0,
};

const NPB_LEAGUE_WOBA = 0.315;
const WOBA_SCALE = 1.22;
const LEAGUE_RUNS_PER_PA = 0.112;
const FIP_CONSTANT = 3.1;

export function fieldingContextFromPlayer(player: Player): FieldingContext {
  if (player.isP) return {};
  const pos = player._assignedPos ?? player.pos;
  return {
    position: pos,
    params: player.p,
    aptitude: pos ? aptitudeFor(player, pos) : undefined,
    isDH: Boolean(player._isDH),
  };
}

export function fieldingContextFromRecord(record: PlayerSeasonRecord): FieldingContext {
  if (record.isPitcher) return {};
  return {
    position: record.position,
    params: record.params,
  };
}

/** Weighted On-Base Average (wOBA), calibrated to an NPB run environment (~.315 average). */
export function woba(stats: BatterStats): number | null {
  const denominator = stats.ab + stats.bb + stats.sf + stats.hbp;
  if (denominator <= 0) return null;
  const numerator =
    0.69 * stats.bb +
    0.72 * stats.hbp +
    0.88 * stats.s +
    1.25 * stats.d +
    1.58 * stats.t +
    2.05 * stats.hr;
  return numerator / denominator;
}

/** Weighted Runs Above Average (wRAA). */
export function wraa(stats: BatterStats): number {
  const w = woba(stats);
  if (w === null || stats.pa <= 0) return 0;
  return ((w - NPB_LEAGUE_WOBA) / WOBA_SCALE) * stats.pa;
}

/** Weighted Runs Created Plus (wRC+), where 100 represents league-average offensive output. */
export function wrcPlus(stats: BatterStats): number | null {
  if (stats.pa <= 0 || woba(stats) === null) return null;
  const runsPerPa = wraa(stats) / stats.pa;
  return Math.round((1 + runsPerPa / LEAGUE_RUNS_PER_PA) * 100);
}

/** Isolated Power (ISO = SLG - AVG). */
export function isolatedPower(stats: BatterStats): number | null {
  if (stats.ab <= 0) return null;
  return (stats.d + stats.t * 2 + stats.hr * 3) / stats.ab;
}

/**
 * Lightweight Ultimate Zone Rating (UZR, in runs above average).
 * Combines defensive range/arm skill (scaled by games played and positional difficulty)
 * with actual error prevention relative to positional norms.
 */
export function uzr(stats: BatterStats, context?: FieldingContext): number {
  if (stats.g <= 0 || context?.isDH) return 0;
  const pos = context?.position;
  const expectedErrorsPer143 = pos ? EXPECTED_ERRORS_PER_143[pos] : 6.5;
  const expectedErrors = expectedErrorsPer143 * (stats.g / 143);
  const errorRuns = (expectedErrors - (stats.e ?? 0)) * 0.75;

  let rangeRuns = 0;
  if (context?.params && (context.params.df !== undefined || context.params.arm !== undefined)) {
    const df = context.params.df ?? 55;
    const arm = context.params.arm ?? 55;
    const outOfPosPenalty =
      context.aptitude !== undefined ? ((100 - context.aptitude) / 100) * 14 : 0;
    const skillDelta = (df - outOfPosPenalty - 55) * 0.72 + (arm - 55) * 0.28;
    const rangeWeight = pos ? RANGE_WEIGHT_PER_143[pos] : 0.22;
    const gamesFactor = stats.g / 143;
    rangeRuns = skillDelta * rangeWeight * gamesFactor;
  }

  return round1(rangeRuns + errorRuns);
}

/** Position-player Wins Above Replacement (WAR = Batting + Baserunning + UZR + Pos + Rep). */
export function batterWar(stats: BatterStats, context?: FieldingContext): number {
  if (stats.pa <= 0 && stats.g <= 0) return 0;
  const paShare = stats.pa / 600;
  const battingRuns = wraa(stats);
  const baserunningRuns =
    0.2 * stats.sb - 0.42 * stats.cs - 0.35 * Math.max(0, stats.gdp - stats.ab * 0.022);
  const fieldingRuns = uzr(stats, context);
  const posBase = context?.isDH
    ? -14.0
    : context?.position
      ? POSITIONAL_RUNS_PER_600PA[context.position]
      : 0;
  const positionalRuns = posBase * paShare;
  const replacementRuns = 20.0 * paShare;
  return round1(
    (battingRuns + baserunningRuns + fieldingRuns + positionalRuns + replacementRuns) / 10,
  );
}

/** Fielding Independent Pitching (FIP) with NPB constant 3.10. */
export function fip(stats: PitcherStats): number | null {
  if (stats.ip3 <= 0) return null;
  const ip = stats.ip3 / 3;
  const raw = (13 * stats.hr + 3 * (stats.bb + stats.hbp) - 2 * stats.k) / ip + FIP_CONSTANT;
  return Math.max(0, raw);
}

/** Strikeout rate minus Walk rate (K-BB%, in percentage points). */
export function kMinusBbPct(stats: PitcherStats): number | null {
  if (stats.bf <= 0) return null;
  return ((stats.k - stats.bb) / stats.bf) * 100;
}

/** Pitcher Wins Above Replacement (blended FIP/RA9 above role-adjusted replacement level). */
export function pitcherWar(stats: PitcherStats): number {
  if (stats.ip3 <= 0) return 0;
  const ip = stats.ip3 / 3;
  const fipVal = fip(stats) ?? 4.2;
  const ra9 = (stats.r * 9) / ip;
  const runRate = fipVal * 0.7 + ra9 * 0.3;
  const starterShare = stats.g > 0 ? Math.min(1, stats.gs / stats.g) : 0;
  const replacementRate = 4.35 + 0.35 * starterShare;
  const highLeverageShare = stats.g > 0 ? Math.min(1, (stats.sv + stats.hld) / stats.g) : 0;
  const leverage = 1 + 0.25 * (1 - starterShare) * highLeverageShare;
  return round1(((replacementRate - runRate) * (ip / 9) * leverage) / 10);
}

export function playerWar(
  stats: PlayerStats | undefined,
  context?: FieldingContext,
): number | null {
  if (!stats) return null;
  return stats.type === 'pit' ? pitcherWar(stats) : batterWar(stats, context);
}

export function formatWar(value: number | null): string {
  if (value === null) return '-.-';
  return cleanZero(value).toFixed(1);
}

export function formatSignedRuns(value: number | null): string {
  if (value === null) return '-.-';
  const cleaned = cleanZero(value);
  return `${cleaned > 0 ? '+' : ''}${cleaned.toFixed(1)}`;
}
