import { ceilingBreakthroughMaxAge, playingTimeGrowthMultiplier } from './growth';
import { clamp } from './random';
import type { FarmLine } from './farmLeague';
import type { Player, PlayerStats } from './types';

export interface ExperienceGaugeInfo {
  /** Whether the player is in the primary youth / late-bloomer growth window. */
  isYouthEligible: boolean;
  /** Maximum age at which this player's maturity type can still trigger 叩き上げ ceiling breakthroughs. */
  breakthroughMaxAge: number;
  /** Current live-game growth speed bonus in percent (0 to 35). */
  growthBoostPct: number;
  /** Progress toward full +35% growth speed bonus (0 to 100). */
  growthProgressPct: number;
  /** Current progress toward 叩き上げ (ceiling breakthrough) minimum threshold (0 to 100+). */
  ceilingProgressPct: number;
  /** Whether the player has already cleared the 叩き上げ ceiling-breakthrough line this season. */
  hasClearedBreakthrough: boolean;
  /** Whether the player has cleared the high-tier 3-stat breakthrough line (`share >= 0.85`). */
  hasClearedFullBreakout: boolean;
  /** Human-readable current volume label (e.g. `142打席` or `48.1回 / 18登板`). */
  currentVolumeLabel: string;
  /** Human-readable remaining volume to clear the breakthrough line (or next tier). */
  nextMilestoneLabel: string;
  /** Tier badge label for UI chips. */
  tierBadge: string;
}

function formatOutsAsIp(ip3: number): string {
  const whole = Math.floor(ip3 / 3);
  const rem = ip3 % 3;
  return rem === 0 ? `${whole}回` : `${whole}回${rem}/3`;
}

/**
 * Visualizes a player's 一軍 live-rep development gauge (#12), mirroring the exact math of
 * `playingTimeGrowthMultiplier` and `expandCeilingFromExperience` in `growth.ts`.
 */
export function computeExperienceGauge(
  player: Player,
  stats?: PlayerStats,
  /** The season's farm games, when they are played: the boost counts the farm too. */
  farm?: { line: FarmLine | undefined },
): ExperienceGaugeInfo {
  const breakthroughMaxAge = ceilingBreakthroughMaxAge(player.mat);
  const isYouthEligible = player.age <= breakthroughMaxAge;
  const multiplier = playingTimeGrowthMultiplier(player, stats, farm);
  const growthBoostPct = Math.round((multiplier - 1) * 100);
  const growthProgressPct = clamp(Math.round(((multiplier - 1) / 0.35) * 100), 0, 100);

  if (!player.isP) {
    const pa = stats?.type === 'bat' ? stats.pa : 0;
    const minBreakPa = Math.ceil(360 * 0.32); // 116 PA
    const fullBreakPa = Math.ceil(360 * 0.85); // 306 PA
    const maxBoostPa = 450;
    const share = pa / 360;
    const hasClearedBreakthrough = isYouthEligible && share >= 0.32;
    const hasClearedFullBreakout = isYouthEligible && share >= 0.85;
    const ceilingProgressPct = clamp(Math.round((pa / minBreakPa) * 100), 0, 100);

    let nextMilestoneLabel: string;
    if (!isYouthEligible) {
      nextMilestoneLabel =
        pa < maxBoostPa
          ? `最大成長ブースト(+35%)まで残り${maxBoostPa - pa}打席`
          : '実戦稼働フル到達';
    } else if (!hasClearedBreakthrough) {
      nextMilestoneLabel = `潜在上限突破ライン（${minBreakPa}打席）まで残り${minBreakPa - pa}打席`;
    } else if (!hasClearedFullBreakout) {
      nextMilestoneLabel = `潜在3能力拡張ライン（${fullBreakPa}打席）まで残り${fullBreakPa - pa}打席`;
    } else if (pa < maxBoostPa) {
      nextMilestoneLabel = `来春成長最大ブースト（${maxBoostPa}打席）まで残り${maxBoostPa - pa}打席`;
    } else {
      nextMilestoneLabel = '一軍実戦経験MAX（潜在3枠拡張＋成長速度+35%確定）';
    }

    const tierBadge = hasClearedFullBreakout
      ? '本格開花圏'
      : hasClearedBreakthrough
        ? '上限突破到達'
        : growthBoostPct >= 10
          ? '一軍適応中'
          : '実戦経験蓄積中';

    return {
      isYouthEligible,
      breakthroughMaxAge,
      growthBoostPct,
      growthProgressPct,
      ceilingProgressPct,
      hasClearedBreakthrough,
      hasClearedFullBreakout,
      currentVolumeLabel: `${pa}打席`,
      nextMilestoneLabel,
      tierBadge,
    };
  }

  // Pitcher gauge
  const ip3 = stats?.type === 'pit' ? stats.ip3 : 0;
  const g = stats?.type === 'pit' ? stats.g : 0;
  const minBreakOuts = Math.ceil(300 * 0.32); // 96 outs = 32.0 IP
  const minBreakGames = Math.ceil(42 * 0.32); // 14 G
  const fullBreakOuts = Math.ceil(300 * 0.85); // 255 outs = 85.0 IP
  const fullBreakGames = Math.ceil(42 * 0.85); // 36 G

  const share = Math.max(ip3 / 300, g / 42);
  const hasClearedBreakthrough = isYouthEligible && share >= 0.32;
  const hasClearedFullBreakout = isYouthEligible && share >= 0.85;
  const ceilingProgressPct = clamp(Math.round((share / 0.32) * 100), 0, 100);

  const isStarter = player.role === '先発';
  let nextMilestoneLabel: string;
  if (!isYouthEligible) {
    nextMilestoneLabel =
      growthBoostPct < 35 ? '登板イニング・試合数に応じて来春維持・成長補正' : '実戦稼働フル到達';
  } else if (!hasClearedBreakthrough) {
    nextMilestoneLabel = isStarter
      ? `潜在上限突破ライン（32回）まで残り${formatOutsAsIp(Math.max(0, minBreakOuts - ip3))}`
      : `潜在上限突破ライン（${minBreakGames}登板）まで残り${Math.max(0, minBreakGames - g)}登板`;
  } else if (!hasClearedFullBreakout) {
    nextMilestoneLabel = isStarter
      ? `潜在3能力拡張ライン（85回）まで残り${formatOutsAsIp(Math.max(0, fullBreakOuts - ip3))}`
      : `潜在3能力拡張ライン（${fullBreakGames}登板）まで残り${Math.max(0, fullBreakGames - g)}登板`;
  } else {
    nextMilestoneLabel = '一軍実戦経験MAX（潜在3枠拡張＋高成長ブースト圏）';
  }

  const tierBadge = hasClearedFullBreakout
    ? '本格開花圏'
    : hasClearedBreakthrough
      ? '上限突破到達'
      : growthBoostPct >= 10
        ? '一軍適応中'
        : '実戦経験蓄積中';

  return {
    isYouthEligible,
    breakthroughMaxAge,
    growthBoostPct,
    growthProgressPct,
    ceilingProgressPct,
    hasClearedBreakthrough,
    hasClearedFullBreakout,
    currentVolumeLabel: `${formatOutsAsIp(ip3)} / ${g}登板`,
    nextMilestoneLabel,
    tierBadge,
  };
}
