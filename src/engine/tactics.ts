import { PITCHER_USAGE_BALANCE } from '../data';
import { clamp } from './random';

/**
 * 作戦方針: how the user's manager runs the club's games - how freely runners steal, how often
 * batters bunt, how long the starter stays in, whether the closer comes in tied, and how
 * freely the bench is used late in a game.
 * Only the user's club has one. CPU clubs always play the standard rules, and the standard
 * setting is exactly those rules: the same rates, so the same random draws and decisions.
 */
export type StealTactic = 'aggressive' | 'standard' | 'cautious';
export type BuntTactic = 'often' | 'standard' | 'rarely';
export type BullpenTactic = 'early' | 'standard' | 'starterLong';
export type CloserTactic = 'saveOnly' | 'tiedToo';
/** 控えの起用: pinch hitters, pinch runners and defensive replacements late in a game. */
export type BenchTactic = 'active' | 'standard' | 'none';

export interface TeamTactics {
  steal: StealTactic;
  bunt: BuntTactic;
  bullpen: BullpenTactic;
  closer: CloserTactic;
  bench: BenchTactic;
}

/** Today's managing, which every CPU club uses: the closer comes in tied as well. */
export const DEFAULT_TEAM_TACTICS: Readonly<TeamTactics> = Object.freeze({
  steal: 'standard',
  bunt: 'standard',
  bullpen: 'standard',
  closer: 'tiedToo',
  bench: 'standard',
});

/** The choices for each setting, in the order the picker shows them. */
export const TACTIC_CHOICES: { readonly [K in keyof TeamTactics]: readonly TeamTactics[K][] } = {
  steal: ['aggressive', 'standard', 'cautious'],
  bunt: ['often', 'standard', 'rarely'],
  bullpen: ['early', 'standard', 'starterLong'],
  closer: ['saveOnly', 'tiedToo'],
  bench: ['active', 'standard', 'none'],
};

export const TACTIC_CATEGORY_LABEL: Record<keyof TeamTactics, string> = {
  steal: '盗塁',
  bunt: '送りバント',
  bullpen: '継投',
  closer: '抑えの起用',
  bench: '控えの起用',
};

export const TACTIC_LABEL: { readonly [K in keyof TeamTactics]: Record<TeamTactics[K], string> } = {
  steal: { aggressive: '積極的', standard: '標準', cautious: '慎重' },
  bunt: { often: '多用', standard: '標準', rarely: '少なめ' },
  bullpen: { early: '早め', standard: '標準', starterLong: '先発に任せる' },
  closer: { saveOnly: 'セーブ機会のみ', tiedToo: '同点でも' },
  bench: { active: '積極的', standard: '標準', none: '使わない' },
};

/**
 * The play-by-play's reason when the setting, not the situation, decided a play: the
 * standard rules would have gone the other way. A held play names 自重 or 強攻, as every
 * reason for holding back does.
 */
export const TACTIC_REASON = {
  stealAttempt: '方針：積極的に走らせる',
  stealHold: '方針：リスクを避けて自重',
  buntAttempt: '方針：手堅く送りバント',
  buntHold: '方針：バントは控えて強攻',
  earlyHook: '方針：早めの継投',
  closerHeld: '方針：同点では抑えを温存',
} as const;

export const TEAM_TACTICS_BALANCE = {
  steal: {
    /** The success chance at which a steal pays for the out it risks (NPB run values: about
     * 70% for second, 78% for third). A setting moves a runner's attempt rate by how far
     * his chance against this battery sits from it. */
    breakEven: { second: 0.7, third: 0.78 },
    /** 積極的: every runner goes more often, the ones short of the break-even most of all, so
     * steals and caught stealings both climb and the success rate falls. `rateCeiling`
     * raises the per-chance ceiling by this factor. */
    aggressive: { atBreakEven: 1.6, slope: -6, minimum: 1.2, maximum: 2.8, rateCeiling: 1.2 },
    /** 慎重: runners well clear of the break-even keep most of their attempts, the rest go
     * seldom (and a slow runner never). */
    cautious: { atBreakEven: 0.45, slope: 4, minimum: 0.05, maximum: 0.85 },
  },
  bunt: {
    /** 多用: the value line moves up, so a batter above his lineup's mean still bunts, and
     * every chance is taken more often. 少なめ: only a clearly weak hitter bunts, and less
     * often. The shift is in the same units as sacrificeBunt.weaknessOffset. */
    often: { weaknessOffsetShift: 8, rateMultiplier: 1.3 },
    rarely: { weaknessOffsetShift: -7, rateMultiplier: 0.7 },
  },
  bullpen: {
    /** 早め: a shorter leash, a hook from the third run through the sixth, and only a
     * shutout (or a no-hitter) keeps the ninth: no run is "dominant" enough. */
    early: {
      leashPitches: -12,
      earlyHook: { beforeInning: 7, minimumRuns: 3, pitchesPerRun: 8 },
      dominantMaximumRuns: 0,
      dominantMaximumBaserunners: 4,
    },
    /** 先発に任せる: a longer leash, a hook only from the fifth run before the fifth, and a
     * starter who has allowed two runs or fewer finishes what he started. */
    starterLong: {
      leashPitches: 10,
      earlyHook: { beforeInning: 5, minimumRuns: 5, pitchesPerRun: 5 },
      dominantMaximumRuns: 2,
      dominantMaximumBaserunners: 6,
    },
  },
} as const;

export interface StarterTacticRules {
  /** Pitches added to (or taken off) the starter's usual limit; never during a no-hit bid. */
  leashPitches: number;
  earlyHook: { beforeInning: number; minimumRuns: number; pitchesPerRun: number };
  /** A starter within these keeps the ninth when he goes out for it with pitches left. */
  dominantMaximumRuns: number;
  dominantMaximumBaserunners: number;
}

const isChoice = <K extends keyof TeamTactics>(key: K, value: unknown): value is TeamTactics[K] =>
  (TACTIC_CHOICES[key] as readonly unknown[]).includes(value);

/** A stored setting made safe: anything missing or unknown falls back to the default. */
export function normalizeTeamTactics(value: unknown): TeamTactics {
  const raw = value && typeof value === 'object' ? (value as Partial<Record<string, unknown>>) : {};
  return {
    steal: isChoice('steal', raw.steal) ? raw.steal : DEFAULT_TEAM_TACTICS.steal,
    bunt: isChoice('bunt', raw.bunt) ? raw.bunt : DEFAULT_TEAM_TACTICS.bunt,
    bullpen: isChoice('bullpen', raw.bullpen) ? raw.bullpen : DEFAULT_TEAM_TACTICS.bullpen,
    closer: isChoice('closer', raw.closer) ? raw.closer : DEFAULT_TEAM_TACTICS.closer,
    bench: isChoice('bench', raw.bench) ? raw.bench : DEFAULT_TEAM_TACTICS.bench,
  };
}

/** The settings that differ from the default, in picker order. */
export function changedTactics(tactics: TeamTactics): Array<keyof TeamTactics> {
  return (Object.keys(TACTIC_CHOICES) as Array<keyof TeamTactics>).filter(
    (key) => tactics[key] !== DEFAULT_TEAM_TACTICS[key],
  );
}

/**
 * Whether the 作戦方針 decided a roll: with the standard rate the same roll would have gone
 * the other way. Always false when the two rates are equal.
 */
export function decidedByTactic(roll: number, rate: number, standardRate: number): boolean {
  return roll < rate !== roll < standardRate;
}

/** The multiplier a 盗塁 setting puts on a runner's attempt rate, from his success chance. */
export function stealTacticMultiplier(
  tactic: StealTactic,
  successChance: number,
  breakEven: number,
): number {
  if (tactic === 'standard') return 1;
  const rule = TEAM_TACTICS_BALANCE.steal[tactic];
  return clamp(
    rule.atBreakEven + rule.slope * (successChance - breakEven),
    rule.minimum,
    rule.maximum,
  );
}

/** Per-chance attempt bounds under a 盗塁 setting, from the standard ones. */
export function stealRateBounds(
  tactic: StealTactic,
  minimum: number,
  maximum: number,
): { minimum: number; maximum: number } {
  if (tactic === 'aggressive')
    return { minimum, maximum: maximum * TEAM_TACTICS_BALANCE.steal.aggressive.rateCeiling };
  if (tactic === 'cautious') return { minimum: 0, maximum };
  return { minimum, maximum };
}

/** How a 送りバント setting moves the bunt value line and the attempt rate. */
export function buntTacticRule(tactic: BuntTactic): {
  weaknessOffsetShift: number;
  rateMultiplier: number;
} {
  return tactic === 'standard'
    ? { weaknessOffsetShift: 0, rateMultiplier: 1 }
    : TEAM_TACTICS_BALANCE.bunt[tactic];
}

/** The starter's leash, early hook and ninth-inning rule under a 継投 setting. */
export function starterTacticRules(tactic: BullpenTactic): StarterTacticRules {
  if (tactic !== 'standard') return TEAM_TACTICS_BALANCE.bullpen[tactic];
  const pitchCount = PITCHER_USAGE_BALANCE.pitchCount;
  return {
    leashPitches: 0,
    earlyHook: pitchCount.earlyHook,
    dominantMaximumRuns: pitchCount.lateStarter.dominantMaximumRuns,
    dominantMaximumBaserunners: pitchCount.lateStarter.dominantMaximumBaserunners,
  };
}

import type { RosterPolicy } from './types';
export type { RosterPolicy };

export const ROSTER_POLICY_CHOICES: readonly RosterPolicy[] = [
  'balanced',
  'youth',
  'defense',
  'power',
  'speed',
] as const;

export const ROSTER_POLICY_LABEL: Record<RosterPolicy, string> = {
  balanced: '実力重視（標準）',
  youth: '若手・育成重視',
  defense: '守備重視',
  power: '打撃・長打重視',
  speed: '機動力・出塁重視',
};

export const ROSTER_POLICY_EXPLANATION: Record<RosterPolicy, string> = {
  balanced: '総合力を素直に評価して一軍登録・AIオーダーを組みます。',
  youth:
    '25歳以下・高潜在の若手を一軍昇格・スタメンで積極抜擢します（実戦経験による成長・叩き上げと好相性）。おまかせのドラフトでは高卒・高潜在の選手を重く見ます。',
  defense: '捕手・二遊間・中堅を中心に守備力と肩力を高く評価してオーダーを組みます。',
  power: '長打力・強打者を優先して一軍枠と中軸打順を組みます。',
  speed: '走力と選球眼・出塁能力を重視して機動力型の打線を組みます。',
};

export function normalizeRosterPolicy(value: unknown): RosterPolicy {
  return (ROSTER_POLICY_CHOICES as readonly unknown[]).includes(value)
    ? (value as RosterPolicy)
    : 'balanced';
}
