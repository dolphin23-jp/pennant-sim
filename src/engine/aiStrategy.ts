import {
  AT_BAT_BALANCE,
  FIELDER_FATIGUE_BALANCE,
  FIELDING_BALANCE,
  FOREIGN_PLAYER_BALANCE,
} from '../data';
import { isForeignPlayer } from './foreign';
import { closerRating } from './pitcherPlan';
import { needsRestDay } from './pitcherUsage';
import { clamp } from './random';
import { designatedHitterScore, selectRosterPool } from './ratings';
import { hasGold, hasSpecial, specialLevel } from './specials';
import {
  buntTacticRule,
  stealRateBounds,
  stealTacticMultiplier,
  TEAM_TACTICS_BALANCE,
  type BuntTactic,
  type StealTactic,
} from './tactics';
import type {
  AccumulatedStats,
  FieldPosition,
  GameState,
  ManagementDecision,
  Player,
  Team,
  TeamKey,
} from './types';

export type TeamPhilosophy =
  'balanced' | 'power' | 'onBase' | 'speed' | 'defense' | 'youth' | 'veteran';

export type LineupPhilosophy = 'traditional' | 'onBaseFirst' | 'powerFirst' | 'speedFirst';

export interface TeamStrategy {
  teamKey: TeamKey;
  philosophy: TeamPhilosophy;
  lineupPhilosophy: LineupPhilosophy;
  youthPreference: number;
  veteranPreference: number;
  defenseWeight: number;
  offenseWeight: number;
  onBaseWeight: number;
  powerWeight: number;
  speedWeight: number;
  formReaction: number;
  fatigueReaction: number;
  fixedStarterBias: number;
  buntAggression: number;
  stealAggression: number;
  bullpenAggression: number;
}

export interface CandidateScoreComponent {
  id: string;
  label: string;
  value: number;
}

export interface CandidateAudit {
  playerId: string;
  playerName: string;
  score: number;
  components: CandidateScoreComponent[];
  reasons: string[];
}

export interface StrategicPitcherPlan {
  rotationOrder: string[];
  closerPriority: string[];
  bullpenPriority: string[];
}

export interface TacticAuditLine {
  opportunities: number;
  attempts: number;
  successes: number;
  attemptRate: number;
  successRate: number;
  averageRunsAfterAttempt: number;
  averageRunsAfterHold: number;
}

export interface TeamManagementAudit {
  teamKey: TeamKey;
  bunt: TacticAuditLine;
  steal: TacticAuditLine;
  pitchingChanges: number;
  warnings: string[];
}

const PHILOSOPHIES: TeamPhilosophy[] = [
  'balanced',
  'power',
  'onBase',
  'speed',
  'defense',
  'youth',
  'veteran',
];

function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalized(hash: number, shift: number): number {
  return (((hash >>> shift) & 255) / 255) * 2 - 1;
}

function philosophyFactor(
  philosophy: TeamPhilosophy,
  values: Partial<Record<TeamPhilosophy, number>>,
): number {
  return values[philosophy] ?? 1;
}

export function teamStrategyFor(teamKey: TeamKey): TeamStrategy {
  const hash = hashText(String(teamKey));
  const philosophy = PHILOSOPHIES[hash % PHILOSOPHIES.length] as TeamPhilosophy;
  const lineupPhilosophy: LineupPhilosophy =
    philosophy === 'power'
      ? 'powerFirst'
      : philosophy === 'onBase'
        ? 'onBaseFirst'
        : philosophy === 'speed'
          ? 'speedFirst'
          : 'traditional';
  const philosophyBonus = (target: TeamPhilosophy, amount: number): number =>
    philosophy === target ? amount : 0;
  return {
    teamKey,
    philosophy,
    lineupPhilosophy,
    youthPreference: 0.12 + philosophyBonus('youth', 0.35) + normalized(hash, 4) * 0.08,
    veteranPreference: 0.08 + philosophyBonus('veteran', 0.32) + normalized(hash, 7) * 0.07,
    defenseWeight: 0.24 + philosophyBonus('defense', 0.35) + normalized(hash, 10) * 0.06,
    offenseWeight: 0.62 + normalized(hash, 13) * 0.08,
    onBaseWeight: 0.22 + philosophyBonus('onBase', 0.34) + normalized(hash, 16) * 0.06,
    powerWeight: 0.2 + philosophyBonus('power', 0.38) + normalized(hash, 19) * 0.06,
    speedWeight: 0.1 + philosophyBonus('speed', 0.36) + normalized(hash, 22) * 0.05,
    formReaction: 0.25 + ((hash >>> 3) % 40) / 100,
    fatigueReaction: 0.55 + ((hash >>> 8) % 35) / 100,
    fixedStarterBias: 0.2 + ((hash >>> 12) % 55) / 100,
    // Now that every club bunts at an NPB rate, the philosophies differ by about 1.7x
    // between the extremes, as NPB clubs' sacrifice totals do, rather than by 2x.
    buntAggression:
      philosophyFactor(philosophy, {
        power: 0.7,
        speed: 1.2,
        defense: 1.1,
        youth: 0.94,
        veteran: 1.12,
      }) +
      normalized(hash, 2) * 0.08,
    stealAggression:
      philosophyFactor(philosophy, {
        power: 0.72,
        onBase: 1.08,
        speed: 1.5,
        defense: 0.86,
        youth: 1.12,
        veteran: 0.78,
      }) +
      normalized(hash, 5) * 0.08,
    bullpenAggression:
      philosophyFactor(philosophy, {
        power: 1.06,
        defense: 1.18,
        youth: 0.9,
        veteran: 0.84,
      }) +
      normalized(hash, 8) * 0.07,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function component(id: string, label: string, value: number): CandidateScoreComponent {
  return { id, label, value: round(value) };
}

function batterForm(player: Player): number {
  const form = Number(player.form ?? 0);
  return Number.isFinite(form) ? Math.max(-10, Math.min(10, form)) : 0;
}

export function strategyForTeam(team: Team): TeamStrategy {
  const base = teamStrategyFor(team.key);
  const policy = team.rosterPolicy;
  if (!policy) return base;
  if (policy === 'balanced') {
    return {
      ...base,
      philosophy: 'balanced',
      lineupPhilosophy: 'traditional',
      youthPreference: 0.14,
      veteranPreference: 0.1,
      defenseWeight: 0.28,
      offenseWeight: 0.65,
      onBaseWeight: 0.24,
      powerWeight: 0.24,
      speedWeight: 0.14,
    };
  }
  if (policy === 'youth') {
    return {
      ...base,
      philosophy: 'youth',
      lineupPhilosophy: 'traditional',
      youthPreference: 0.95,
      veteranPreference: 0,
      defenseWeight: 0.24,
      offenseWeight: 0.6,
      onBaseWeight: 0.22,
      powerWeight: 0.22,
      speedWeight: 0.16,
    };
  }
  if (policy === 'defense') {
    return {
      ...base,
      philosophy: 'defense',
      lineupPhilosophy: 'traditional',
      youthPreference: 0.12,
      veteranPreference: 0.1,
      defenseWeight: 0.72,
      offenseWeight: 0.56,
      onBaseWeight: 0.22,
      powerWeight: 0.18,
      speedWeight: 0.16,
    };
  }
  if (policy === 'power') {
    return {
      ...base,
      philosophy: 'power',
      lineupPhilosophy: 'powerFirst',
      youthPreference: 0.12,
      veteranPreference: 0.1,
      defenseWeight: 0.18,
      offenseWeight: 0.72,
      onBaseWeight: 0.22,
      powerWeight: 0.68,
      speedWeight: 0.08,
    };
  }
  return {
    ...base,
    philosophy: 'speed',
    lineupPhilosophy: 'speedFirst',
    youthPreference: 0.16,
    veteranPreference: 0.08,
    defenseWeight: 0.26,
    offenseWeight: 0.6,
    onBaseWeight: 0.56,
    powerWeight: 0.16,
    speedWeight: 0.62,
  };
}

export function auditLineupCandidate(
  player: Player,
  position: FieldPosition,
  strategy: TeamStrategy,
  basePositionScore: number,
  options?: { allowCatcherRest?: boolean; restDay?: boolean },
): CandidateAudit {
  const contact = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
  const discipline = player.p.dc ?? 50;
  const power = player.p.pw ?? 50;
  const speed = player.p.sp ?? 50;
  const defense = ((player.p.df ?? 50) + (player.p.arm ?? 50)) / 2;
  const offense = contact * 0.55 + discipline * 0.2 + power * 0.25;
  const ageDelta = player.age <= 25 ? 26 - player.age : player.age >= 32 ? player.age - 31 : 0;
  const maxPotGap =
    player.age <= 25 && strategy.youthPreference >= 0.4
      ? Math.max(
          0,
          ...Object.entries(player.pot ?? {}).map(([k, v]) => {
            const cur = player.p[k as keyof typeof player.p];
            return typeof v === 'number' && typeof cur === 'number' ? v - cur : 0;
          }),
        )
      : 0;
  const youth =
    player.age <= 25
      ? ageDelta * strategy.youthPreference * 2.2 + Math.min(7, maxPotGap * 0.16)
      : 0;
  const veteran = player.age >= 32 ? ageDelta * strategy.veteranPreference * 1.25 : 0;
  const catcherRest =
    position === '捕手' && options?.allowCatcherRest && (player.catcherStreak ?? 0) >= 5 ? -22 : 0;
  // 休養日 (7a): a regular this tired sits today when someone else can play the position.
  const restDay =
    options?.restDay && needsRestDay(player, strategy.fatigueReaction)
      ? -FIELDER_FATIGUE_BALANCE.restPenalty * strategy.fatigueReaction
      : 0;
  const fatigue =
    -Math.max(0, Number(player.fatigue ?? 0) - FIELDER_FATIGUE_BALANCE.effectFrom) *
      strategy.fatigueReaction *
      FIELDER_FATIGUE_BALANCE.lineupPenaltyPerPoint +
    catcherRest +
    restDay;
  const injury = (player.injuryDays ?? 0) > 0 ? -1000 : 0;
  const form = batterForm(player) * strategy.formReaction;
  const components = [
    component('position', `${position}適性・総合力`, basePositionScore * 0.66),
    component('offense', '打撃', offense * strategy.offenseWeight * 0.24),
    component('onBase', '出塁志向', discipline * strategy.onBaseWeight * 0.16),
    component('power', '長打志向', power * strategy.powerWeight * 0.17),
    component('speed', '機動力志向', speed * strategy.speedWeight * 0.16),
    component('defense', '守備志向', defense * strategy.defenseWeight * 0.2),
    component('youth', '若手起用', youth),
    component('veteran', 'ベテラン信頼', veteran),
    component('form', '好不調', form),
    component('fatigue', '疲労', fatigue),
    component('injury', '怪我', injury),
  ];
  const score = round(components.reduce((sum, item) => sum + item.value, 0));
  const reasons = [...components]
    .filter((item) => Math.abs(item.value) >= 3)
    .sort((first, second) => Math.abs(second.value) - Math.abs(first.value))
    .slice(0, 4)
    .map((item) => `${item.label}${item.value >= 0 ? '+' : ''}${item.value.toFixed(1)}`);
  return { playerId: player.id, playerName: player.name, score, components, reasons };
}

export function auditPitcherCandidate(
  player: Player,
  strategy: TeamStrategy,
  usage: 'starter' | 'bullpen' | 'closer',
  baseScore: number,
  seasonAppearances = 0,
): CandidateAudit {
  const control = player.p.ctrl ?? 50;
  const stamina = player.p.stam ?? 50;
  const movement = player.p.nobi ?? 50;
  // A closer is ranked on his closer grade (the caller's baseScore) alone, with labelled
  // closers first among equals; the job is the bullpen's best arm, whatever his role.
  const roleFit =
    usage === 'starter'
      ? stamina * 0.22
      : usage === 'closer'
        ? player.role === 'クローザー'
          ? 2
          : 0
        : control * 0.11 + movement * 0.09;
  // Starter and closer orders must remain stable across the season: dynamically re-sorting
  // the whole rotation around its current index can accidentally give one ace 40-50 starts,
  // and a closer who changes with every day's fatigue never collects saves. Tired starters
  // are skipped by resolveStarterRotation and a closer who needs rest by the game's
  // availability check; middle-relief ranking remains dynamic.
  const stableOrder = usage !== 'bullpen';
  const fatigue = stableOrder ? 0 : -Number(player.fatigue ?? 0) * strategy.fatigueReaction * 0.13;
  const consecutive = stableOrder
    ? 0
    : -Number(player.consecutivePitchingGames ?? 0) * 3.5 * strategy.fatigueReaction;
  const fixed = usage === 'starter' && player.role === '先発' ? strategy.fixedStarterBias * 8 : 0;
  const injury = (player.injuryDays ?? 0) > 0 ? -1000 : 0;
  const youth = player.age <= 25 ? (26 - player.age) * strategy.youthPreference : 0;
  const veteran = player.age >= 32 ? (player.age - 31) * strategy.veteranPreference * 0.7 : 0;
  // Keep trusted arms in important games, but make the penalty accelerate after roughly
  // one appearance every three team games so the same reliever is not pushed toward
  // 80-90 outings while rested alternatives sit unused.
  const seasonUsage = stableOrder
    ? 0
    : -seasonAppearances * 0.2 - Math.max(0, seasonAppearances - 45) * 1.25;
  const components = [
    component('base', '基礎評価', baseScore * (usage === 'closer' ? 1 : 0.75)),
    component('role', '役割適性', roleFit),
    component('fixed', '固定起用', fixed),
    component('youth', '若手起用', youth),
    component('veteran', '経験値', veteran),
    component('fatigue', '疲労', fatigue),
    component('consecutive', '連投', consecutive),
    component('seasonUsage', '年間登板負荷', seasonUsage),
    component('injury', '怪我', injury),
  ];
  const score = round(components.reduce((sum, item) => sum + item.value, 0));
  const reasons = [...components]
    .filter((item) => Math.abs(item.value) >= 3)
    .sort((first, second) => Math.abs(second.value) - Math.abs(first.value))
    .slice(0, 4)
    .map((item) => `${item.label}${item.value >= 0 ? '+' : ''}${item.value.toFixed(1)}`);
  return { playerId: player.id, playerName: player.name, score, components, reasons };
}

export function strategyLabel(strategy: TeamStrategy): string {
  const labels: Record<TeamPhilosophy, string> = {
    balanced: '総合力重視',
    power: '長打力重視',
    onBase: '出塁重視',
    speed: '機動力重視',
    defense: '守備重視',
    youth: '若手育成重視',
    veteran: '経験重視',
  };
  return labels[strategy.philosophy];
}

/** A batter's value at the plate for the bunt decision: contact and power. */
export function buntHitterValue(batter: Player): number {
  const sacrifice = AT_BAT_BALANCE.sacrificeBunt;
  return (
    (((batter.p.cf ?? 50) + (batter.p.cb ?? 50)) / 2) * sacrifice.hitterContactWeight +
    (batter.p.pw ?? 50) * sacrifice.hitterPowerWeight
  );
}

/** The mean bunt-decision value of a batting order, the yardstick for "a weak hitter". */
export function lineupHitterValue(lineup: readonly Player[]): number {
  return lineup.length
    ? lineup.reduce((total, player) => total + buntHitterValue(player), 0) / lineup.length
    : AT_BAT_BALANCE.sacrificeBunt.defaultLineupHitterValue;
}

export interface SacrificeBuntContext {
  inning: number;
  outs: number;
  bases: [boolean, boolean, boolean];
  scoreDifference: number;
  /** Mean lineupHitterValue of the batting order; a settled league's when omitted. */
  lineupHitterValue?: number;
}

/** A sacrifice decision: how likely the manager is to bunt, and what the play-by-play says
 * when he does and when he lets the batter swing away. The reason is picked after the roll. */
export interface SacrificeBuntDecision {
  rate: number;
  /** The rate under the standard 送りバント setting (CPU clubs' rate); `rate` itself when the
   * setting is the standard one. */
  standardRate: number;
  attemptReason: string;
  holdReason: string;
}

/**
 * Whether to give up an out to move the runner over, as a comparison of what the batter is
 * worth swinging away against what the base is worth: a batter weak for his lineup who
 * bunts well, above all in a one-run game late, sacrifices; a power hitter never does.
 * Returns the attempt rate and the manager's reasons for bunting and for swinging away.
 * A 送りバント setting (the user's club only) moves the value line and the rate.
 */
export function sacrificeBuntDecision(
  batter: Player,
  strategy: TeamStrategy,
  context: SacrificeBuntContext,
  tactic: BuntTactic = 'standard',
): SacrificeBuntDecision {
  if (context.outs !== 0 || context.bases[2] || (!context.bases[0] && !context.bases[1]))
    return {
      rate: 0,
      standardRate: 0,
      attemptReason: '犠打の場面ではない',
      holdReason: '犠打の場面ではない',
    };
  const sacrifice = AT_BAT_BALANCE.sacrificeBunt;
  const reference = context.lineupHitterValue ?? sacrifice.defaultLineupHitterValue;
  // How far the batter sits below the line where bunting stops paying.
  const weaknessBelow = (weaknessOffset: number) =>
    clamp(
      (reference + weaknessOffset - buntHitterValue(batter)) / sacrifice.weaknessScale,
      0,
      sacrifice.maximumWeakness,
    );
  const weakness = weaknessBelow(sacrifice.weaknessOffset);
  const skill = clamp(
    ((batter.p.bnt ?? 50) - sacrifice.skillFloorRating) / sacrifice.skillScale,
    sacrifice.minimumSkill,
    sacrifice.maximumSkill,
  );
  const powerVeto = clamp(
    1 - ((batter.p.pw ?? 50) - sacrifice.powerVetoStart) / sacrifice.powerVetoScale,
    0,
    1,
  );
  const lateClose = context.inning >= 7 && Math.abs(context.scoreDifference) <= 1;
  const situation =
    Math.abs(context.scoreDifference) >= sacrifice.blowoutMargin
      ? sacrifice.blowoutFactor
      : context.scoreDifference <= -2
        ? sacrifice.trailingFactor
        : context.scoreDifference >= 3
          ? sacrifice.leadingFactor
          : lateClose
            ? sacrifice.lateCloseFactor
            : 1;
  const rateFor = (weaknessValue: number, rateMultiplier: number) => {
    const raw =
      (sacrifice.attemptScale * weaknessValue * skill +
        specialLevel(batter, 'bnt') * sacrifice.attemptPerSpecialLevel) *
      powerVeto *
      situation;
    return clamp(
      (raw / (1 + raw / sacrifice.saturation)) * strategy.buntAggression * rateMultiplier,
      0,
      sacrifice.maximumAttemptRate,
    );
  };
  const standardRate = rateFor(weakness, 1);
  const rule = buntTacticRule(tactic);
  const rate =
    tactic === 'standard'
      ? standardRate
      : rateFor(
          weaknessBelow(sacrifice.weaknessOffset + rule.weaknessOffsetShift),
          rule.rateMultiplier,
        );
  const attemptReason =
    context.scoreDifference <= -2
      ? 'まず1点を返すため送りバント'
      : context.scoreDifference >= 3
        ? '着実に追加点を狙って送りバント'
        : powerVeto === 0 || weakness === 0
          ? 'バント巧者で確実に送る'
          : lateClose
            ? '終盤の同点・1点差で確実に送る'
            : weakness >= 0.6
              ? '下位打線の好機で送りバント'
              : '犠打能力と打順から送りバント';
  const holdReason =
    context.scoreDifference <= -2
      ? '複数点を追うため強攻を優先'
      : context.scoreDifference >= 3
        ? 'リードを広げるため強攻'
        : powerVeto === 0 || weakness === 0
          ? '打力を生かして強攻'
          : lateClose
            ? '終盤の接戦だが打者に任せる'
            : weakness >= 0.6
              ? '下位打線だが強攻を選択'
              : '打者の打力・球団方針から強攻';
  return { rate, standardRate, attemptReason, holdReason };
}

/**
 * What the play-by-play says about a runner on first breaking for second (or a lone runner
 * on second for third), once the manager has decided: why he went, or why he was held.
 */
export function stealDecisionReason(
  target: 'second' | 'third',
  attempted: boolean,
  context: { inning: number; outs: number; scoreDifference: number },
): string {
  const lateClose = context.inning >= 7 && Math.abs(context.scoreDifference) <= 1;
  if (attempted) {
    if (context.scoreDifference <= -2) return '足で反撃の好機を広げる';
    if (target === 'second' && context.outs >= 2) return '二死から得点圏へ進める';
    if (lateClose) return target === 'second' ? '終盤接戦で次の塁を狙う' : '終盤接戦で三塁を狙う';
    return target === 'second'
      ? '走力と相手バッテリーを見て企図'
      : '走力と相手バッテリーを見て三塁へ';
  }
  if (context.scoreDifference <= -2) return '複数点を追うため自重';
  if (context.scoreDifference >= 3) return 'リードがあるため自重';
  if (target === 'second' && context.outs >= 2) return '二死のため自重';
  if (lateClose) return '終盤の接戦で自重';
  return '走力と相手バッテリーを見て自重';
}

export function sacrificeBuntAttemptRate(
  batter: Player,
  strategy: TeamStrategy,
  context: SacrificeBuntContext,
  tactic: BuntTactic = 'standard',
): number {
  return sacrificeBuntDecision(batter, strategy, context, tactic).rate;
}

export function sacrificeBuntSuccessRate(batter: Player): number {
  const sacrifice = AT_BAT_BALANCE.sacrificeBunt;
  const buntRating = batter.p.bnt ?? 50;
  return clamp(
    sacrifice.baseSuccessRate +
      (buntRating - 50) / sacrifice.successRatingScale +
      specialLevel(batter, 'bnt') * sacrifice.successPerSpecialLevel,
    sacrifice.minimumSuccessRate,
    sacrifice.maximumSuccessRate,
  );
}

/** Effective catcher arm against the running game, 強肩 included. */
function catcherArmAgainstSteals(catcher: Player | undefined): number {
  return (
    (catcher?.p.arm ?? 50) +
    (catcher ? specialLevel(catcher, 'strong_arm') * FIELDING_BALANCE.strongArmPerLevel : 0)
  );
}

/**
 * How often a runner on first (second open) breaks for second. Speed drives it on a
 * convex, saturating curve; two out, the battery and the score hold him back. A 盗塁
 * setting (the user's club only) scales it by the runner's chance of making it.
 */
export function stealAttemptRate(
  runner: Player,
  catcher: Player | undefined,
  pitcher: Player,
  strategy: TeamStrategy,
  context: { inning: number; outs: number; scoreDifference: number },
  tactic: StealTactic = 'standard',
): number {
  if (context.outs >= 3) return 0;
  const stealing = AT_BAT_BALANCE.stealing;
  // 盗塁 and its gold version lift the runner's base rate, inside the saturation, so a
  // fast specialist is told apart from a fast runner without running away from the field.
  const raw =
    stealing.attemptBase *
    Math.exp(((runner.p.sp ?? 50) - stealing.attemptPivotSpeed) / stealing.attemptSpeedScale) *
    (hasSpecial(runner, 'sb') ? stealing.stealerSpecialMultiplier : 1) *
    (hasGold(runner, 'sb_gold') ? stealing.stealerGoldMultiplier : 1);
  let abilityRate = raw / (1 + raw / stealing.attemptSaturation);
  if (context.outs >= 2) abilityRate *= stealing.twoOutFactor;
  const deterrence = clamp(
    1 -
      Math.max(0, catcherArmAgainstSteals(catcher) - 50) / 170 -
      Math.max(0, (pitcher.p.ctrl ?? 50) - 50) / 330,
    0.52,
    1.08,
  );
  const scoreFactor =
    context.scoreDifference <= -2
      ? 0.36
      : context.scoreDifference >= 3
        ? 0.5
        : context.inning >= 7 && Math.abs(context.scoreDifference) <= 1
          ? 1.24
          : context.inning <= 2
            ? 0.82
            : 1;
  const rate =
    abilityRate *
    strategy.stealAggression *
    deterrence *
    scoreFactor *
    stealing.leagueRateCalibration;
  if (tactic === 'standard')
    return clamp(rate, stealing.minimumAttemptRate, stealing.maximumAttemptRate);
  const bounds = stealRateBounds(tactic, stealing.minimumAttemptRate, stealing.maximumAttemptRate);
  return clamp(
    rate *
      stealTacticMultiplier(
        tactic,
        stealSuccessRate(runner, catcher, pitcher),
        TEAM_TACTICS_BALANCE.steal.breakEven.second,
      ),
    bounds.minimum,
    bounds.maximum,
  );
}

export function stealSuccessRate(
  runner: Player,
  catcher: Player | undefined,
  pitcher: Player,
): number {
  const stealing = AT_BAT_BALANCE.stealing;
  const defensePenalty =
    (catcherArmAgainstSteals(catcher) - 50) / stealing.catcherArmScale +
    ((pitcher.p.ctrl ?? 50) - 50) / stealing.pitcherControlScale;
  return clamp(
    (stealing.baseSuccessRate +
      ((runner.p.sp ?? 50) - 50) / stealing.successSpeedScale -
      defensePenalty) *
      (hasGold(runner, 'sb_gold') ? stealing.goldSuccessMultiplier : 1),
    stealing.minimumSuccessRate,
    stealing.maximumSuccessRate,
  );
}

/** A catcher's chance of throwing the ball away on a successful steal of second. */
export function stealThrowingErrorChance(catcher: Player | undefined): number {
  const stealing = AT_BAT_BALANCE.stealing;
  return clamp(
    stealing.throwingErrorRate *
      (1 - ((catcher?.p.arm ?? 50) - 50) / stealing.throwingErrorArmScale),
    0,
    stealing.throwingErrorRate * 2,
  );
}

// A runner alone on second (first and third open) can break for third. Real basestealers
// try this far less often than second - the payoff is smaller and a passed ball or wild
// pitch can score them from third anyway - but succeed noticeably more often once they go,
// since the throw is longer and nobody is usually holding third close.
export function stealThirdAttemptRate(
  runner: Player,
  catcher: Player | undefined,
  pitcher: Player,
  strategy: TeamStrategy,
  context: { inning: number; outs: number; scoreDifference: number },
  tactic: StealTactic = 'standard',
): number {
  if (context.outs >= 2) return 0;
  let abilityRate = clamp((((runner.p.sp ?? 50) - 30) / 260) * 0.32, 0.005, 0.075);
  if (hasSpecial(runner, 'sb')) abilityRate *= 1.35;
  if (hasGold(runner, 'sb_gold')) abilityRate *= 1.5;
  const catcherArm = catcherArmAgainstSteals(catcher);
  const deterrence = clamp(
    1 - Math.max(0, catcherArm - 50) / 190 - Math.max(0, (pitcher.p.ctrl ?? 50) - 50) / 360,
    0.55,
    1.1,
  );
  const scoreFactor =
    context.scoreDifference <= -2
      ? 0.36
      : context.scoreDifference >= 3
        ? 0.5
        : context.inning >= 7 && Math.abs(context.scoreDifference) <= 1
          ? 1.24
          : context.inning <= 2
            ? 0.82
            : 1;
  const rate = abilityRate * strategy.stealAggression * deterrence * scoreFactor;
  if (tactic === 'standard') return clamp(rate, 0.002, 0.1);
  const bounds = stealRateBounds(tactic, 0.002, 0.1);
  return clamp(
    rate *
      stealTacticMultiplier(
        tactic,
        stealThirdSuccessRate(runner, catcher, pitcher),
        TEAM_TACTICS_BALANCE.steal.breakEven.third,
      ),
    bounds.minimum,
    bounds.maximum,
  );
}

export function stealThirdSuccessRate(
  runner: Player,
  catcher: Player | undefined,
  pitcher: Player,
): number {
  const defensePenalty =
    (catcherArmAgainstSteals(catcher) - 50) / 520 + ((pitcher.p.ctrl ?? 50) - 50) / 1000;
  return clamp(
    (0.74 + ((runner.p.sp ?? 50) - 50) / 320 - defensePenalty) *
      (hasGold(runner, 'sb_gold') ? 1.08 : 1),
    0.5,
    0.95,
  );
}

/** The bat and legs approximatePositionScore weighs, alone. */
function approximateBattingScore(player: Player): number {
  const contact = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
  return (
    contact * 0.42 +
    (player.p.pw ?? 50) * 0.28 +
    (player.p.dc ?? 50) * 0.18 +
    (player.p.sp ?? 50) * 0.12
  );
}

function approximatePositionScore(player: Player, position: FieldPosition): number {
  const offense = approximateBattingScore(player);
  const defense =
    (player.p.df ?? 50) * 0.62 +
    (player.p.arm ?? 50) * 0.28 +
    (position === '捕手' ? (player.p.ld ?? 0) * 0.1 : 0);
  const aptitude =
    player.pos === position
      ? 100
      : (player.positions?.find((entry) => entry.pos === position)?.apt ?? 35);
  return (offense * 0.58 + defense * 0.42) * (0.72 + aptitude * 0.0028);
}

function strategicBattingOrder(players: Player[], strategy: TeamStrategy): Player[] {
  const contact = (player: Player) => ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
  const onBase = (player: Player) => contact(player) * 0.68 + (player.p.dc ?? 50) * 0.32;
  const power = (player: Player) => player.p.pw ?? 50;
  const speed = (player: Player) => player.p.sp ?? 50;
  const runCreation = (player: Player) => onBase(player) * 0.58 + power(player) * 0.42;
  const used = new Set<string>();
  const slots: Array<Player | undefined> = Array.from({ length: players.length });
  const take = (score: (player: Player) => number): Player | undefined => {
    const selected = players
      .filter((player) => !used.has(player.id))
      .sort((a, b) => score(b) - score(a))[0];
    if (selected) used.add(selected.id);
    return selected;
  };
  if (strategy.lineupPhilosophy === 'powerFirst') {
    slots[3] = take((player) => power(player) * 0.75 + contact(player) * 0.25);
    slots[2] = take(runCreation);
    slots[0] = take((player) => onBase(player) * 0.8 + power(player) * 0.2);
  } else if (strategy.lineupPhilosophy === 'onBaseFirst') {
    slots[0] = take(onBase);
    slots[1] = take(onBase);
    slots[2] = take(runCreation);
    slots[3] = take((player) => power(player) * 0.68 + contact(player) * 0.32);
  } else if (strategy.lineupPhilosophy === 'speedFirst') {
    slots[0] = take((player) => onBase(player) * 0.55 + speed(player) * 0.45);
    slots[1] = take((player) => contact(player) * 0.52 + speed(player) * 0.48);
    slots[2] = take(runCreation);
    slots[3] = take((player) => power(player) * 0.7 + contact(player) * 0.3);
  } else {
    slots[3] = take((player) => power(player) * 0.65 + contact(player) * 0.35);
    slots[2] = take(runCreation);
    slots[0] = take((player) => onBase(player) * 0.72 + speed(player) * 0.28);
    slots[1] = take((player) => contact(player) * 0.6 + onBase(player) * 0.4);
  }
  const remaining = players
    .filter((player) => !used.has(player.id))
    .sort((a, b) => runCreation(b) - runCreation(a));
  let remainingIndex = 0;
  for (let index = 0; index < slots.length; index += 1)
    if (!slots[index]) slots[index] = remaining[remainingIndex++];
  return slots.filter((player): player is Player => Boolean(player));
}

/**
 * The lineup a club's AI plays. `restDay` (the regular season's games, 7a): a regular past
 * FIELDER_FATIGUE_BALANCE.restFrom sits today when someone else can play his position.
 * Without it (a saved order, the AI button, the roster review) the lineup is the club's best
 * as it stands.
 */
export function strategicBestLineup(
  team: Team,
  strategy: TeamStrategy = strategyForTeam(team),
  options: { restDay?: boolean } = {},
): { lineup: Player[]; audit: Record<FieldPosition, CandidateAudit[]> } {
  const restDay = Boolean(options.restDay);
  const pool = selectRosterPool(team.fielders, 9);
  const catcherCount = pool.filter(
    (player) =>
      (player.injuryDays ?? 0) <= 0 &&
      (player.pos === '捕手' || player.positions?.some((entry) => entry.pos === '捕手')),
  ).length;
  const allowCatcherRest = catcherCount >= 2;
  const positions: FieldPosition[] = [
    '捕手',
    '遊撃手',
    '中堅手',
    '二塁手',
    '三塁手',
    '左翼手',
    '右翼手',
    '一塁手',
  ];
  const audit = Object.fromEntries(
    positions.map((position) => [
      position,
      pool
        .filter(
          (player) =>
            player.pos === position || player.positions?.some((entry) => entry.pos === position),
        )
        .map((player) =>
          auditLineupCandidate(
            player,
            position,
            strategy,
            approximatePositionScore(player, position),
            { allowCatcherRest, restDay },
          ),
        )
        .sort((first, second) => second.score - first.score),
    ]),
  ) as Record<FieldPosition, CandidateAudit[]>;
  const used = new Set<string>();
  const selected: Player[] = [];
  for (const position of positions) {
    const choice = audit[position].find((entry) => {
      if (used.has(entry.playerId)) return false;
      const player = pool.find((candidate) => candidate.id === entry.playerId);
      return (
        !player ||
        !isForeignPlayer(player) ||
        selected.filter(isForeignPlayer).length < FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit
      );
    });
    const player = choice ? pool.find((candidate) => candidate.id === choice.playerId) : undefined;
    if (!player) continue;
    used.add(player.id);
    selected.push({ ...player, _assignedPos: position });
  }
  // A position nobody on hand has played is still filled, by whoever can best play it out
  // of position, before the DH: otherwise it is left empty and a second DH takes the field.
  for (const position of positions) {
    if (selected.some((player) => player._assignedPos === position)) continue;
    const player = pool
      .filter(
        (candidate) =>
          !used.has(candidate.id) &&
          (!isForeignPlayer(candidate) ||
            selected.filter(isForeignPlayer).length <
              FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit),
      )
      .sort(
        (first, second) =>
          approximatePositionScore(second, position) - approximatePositionScore(first, position),
      )[0];
    if (!player) continue;
    used.add(player.id);
    selected.push({ ...player, _assignedPos: position });
  }
  for (const player of [...pool].sort(
    (first, second) => designatedHitterScore(second) - designatedHitterScore(first),
  )) {
    if (selected.length >= 9) break;
    if (
      used.has(player.id) ||
      (isForeignPlayer(player) &&
        selected.filter(isForeignPlayer).length >= FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit)
    )
      continue;
    selected.push({ ...player, _assignedPos: undefined, _isDH: true });
    used.add(player.id);
  }
  const assigned = improveLineupAssignment(
    selected.slice(0, 9),
    pool,
    strategy,
    allowCatcherRest,
    restDay,
  );
  return { lineup: strategicBattingOrder(assigned, strategy), audit };
}

export type LineupSlotKey = FieldPosition | 'DH';

const slotKeyOf = (player: Player): LineupSlotKey =>
  player._isDH ? 'DH' : ((player._assignedPos as FieldPosition | undefined) ?? 'DH');

/** What one player is worth to the lineup in one slot, on the scale the AI picks starters
 * by. At DH only the bat counts: a good glove there is a glove unused. */
export function lineupSlotScore(
  player: Player,
  slot: LineupSlotKey,
  strategy: TeamStrategy,
  allowCatcherRest: boolean,
  restDay = false,
): number {
  if (slot !== 'DH')
    return auditLineupCandidate(player, slot, strategy, approximatePositionScore(player, slot), {
      allowCatcherRest,
      restDay,
    }).score;
  const audit = auditLineupCandidate(
    player,
    '一塁手',
    strategy,
    approximateBattingScore(player) * 0.58,
    { restDay },
  );
  const glove = audit.components.find((entry) => entry.id === 'defense')?.value ?? 0;
  // At DH a tired regular gets half a day off (the field is what tires him): half the
  // rest-day penalty.
  const halfRest =
    restDay && needsRestDay(player, strategy.fatigueReaction)
      ? (FIELDER_FATIGUE_BALANCE.restPenalty * strategy.fatigueReaction) / 2
      : 0;
  return audit.score - glove + halfRest;
}

/**
 * The positions of the nine the greedy pass picked, improved as a whole: the greedy pass
 * fills 捕手, 遊撃手, 中堅手 and on in turn with the best player left, so a natural 中堅手 can end
 * up at DH while a poor fit plays third. Swapping two starters' positions, or a starter for a
 * player on the bench, is kept whenever it raises the nine's total; a player takes only a
 * position they have played (or the one the greedy pass gave them when no one had), and DH is
 * open to anyone. Repeated until no swap helps, which a 9-slot lineup reaches in a few rounds.
 */
function improveLineupAssignment(
  selected: Player[],
  pool: Player[],
  strategy: TeamStrategy,
  allowCatcherRest: boolean,
  restDay: boolean,
): Player[] {
  if (selected.length < 9) return selected;
  const slots = selected.map(slotKeyOf);
  if (new Set(slots).size !== slots.length) return selected;
  const fallbackSlot = new Map(selected.map((player) => [player.id, slotKeyOf(player)]));
  const plays = (player: Player, slot: LineupSlotKey) =>
    slot === 'DH' ||
    player.pos === slot ||
    Boolean(player.positions?.some((entry) => entry.pos === slot)) ||
    fallbackSlot.get(player.id) === slot;
  const cache = new Map<string, number>();
  const value = (player: Player, slot: LineupSlotKey): number => {
    if (!plays(player, slot)) return Number.NEGATIVE_INFINITY;
    const key = `${player.id}|${slot}`;
    let score = cache.get(key);
    if (score === undefined) {
      score = lineupSlotScore(player, slot, strategy, allowCatcherRest, restDay);
      cache.set(key, score);
    }
    return score;
  };
  const players = [...selected];
  const limit = FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit;
  const foreignIn = () => players.filter(isForeignPlayer).length;
  const bench = () => pool.filter((candidate) => !players.some((p) => p.id === candidate.id));
  const EPSILON = 0.05;
  for (let round = 0; round < 30; round += 1) {
    let improved = false;
    for (let first = 0; first < players.length; first += 1) {
      for (let second = first + 1; second < players.length; second += 1) {
        const a = players[first] as Player;
        const b = players[second] as Player;
        const before = value(a, slots[first]!) + value(b, slots[second]!);
        const after = value(b, slots[first]!) + value(a, slots[second]!);
        if (after > before + EPSILON) {
          players[first] = b;
          players[second] = a;
          improved = true;
        }
      }
    }
    for (let index = 0; index < players.length; index += 1) {
      const out = players[index] as Player;
      const slot = slots[index]!;
      let best: Player | null = null;
      let bestValue = value(out, slot) + EPSILON;
      for (const candidate of bench()) {
        if (isForeignPlayer(candidate) && !isForeignPlayer(out) && foreignIn() >= limit) continue;
        const candidateValue = value(candidate, slot);
        if (candidateValue > bestValue) {
          best = candidate;
          bestValue = candidateValue;
        }
      }
      if (best) {
        players[index] = best;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return players.map((player, index) => {
    const slot = slots[index]!;
    return slot === 'DH'
      ? { ...player, _assignedPos: undefined, _isDH: true }
      : { ...player, _assignedPos: slot, _isDH: undefined };
  });
}

/** The lineup the AI would play for this club: the same strategy-driven selection CPU
 * clubs use, so the user's "AI" button and the CPU agree. */
export function recommendedLineup(team: Team): Player[] {
  return strategicBestLineup(team).lineup;
}

export interface LineupSubstitution {
  outId: string;
  outName: string;
  inId: string;
  inName: string;
  slot: string;
  /** rest: a 休養日 (7a), for this game only. */
  reason: 'injury' | 'farm' | 'departed' | 'rest';
}

/**
 * A saved lineup made playable: every starter who is hurt, sent to the farm or gone from
 * the club is replaced one for one in the same batting slot and position by the best
 * available 一軍 fielder there, instead of discarding the manager's order. Returns the
 * repaired lineup and what changed. An empty saved lineup yields the AI lineup.
 */
export function repairLineup(
  team: Team,
  saved: readonly Player[],
  options?: { allowCatcherRest?: boolean; restDay?: boolean },
): {
  lineup: Player[];
  substitutions: LineupSubstitution[];
  /** Too few fielders were left to repair the order, so the AI picked the whole lineup. */
  aiFallback?: boolean;
} {
  if (!saved.length)
    return { lineup: recommendedLineup(team), substitutions: [], aiFallback: true };
  const roster = new Map(team.fielders.map((player) => [player.id, player]));
  const available = (player: Player) =>
    (player.injuryDays ?? 0) <= 0 && player.activeRoster !== false;
  const activeCatchers = team.fielders.filter(
    (player) =>
      available(player) &&
      (player.pos === '捕手' || player.positions?.some((entry) => entry.pos === '捕手')),
  );
  const plays = (player: Player, position: FieldPosition) =>
    player.pos === position || Boolean(player.positions?.some((entry) => entry.pos === position));
  const savedIds = new Set(saved.slice(0, 9).map((entry) => entry.id));
  // 休養日 (7a): a tired starter in the field sits when someone on the bench, rested, can
  // play his position. Only for this game: the saved order keeps him. The club's own
  // point, as its CPU lineups use.
  const reaction = strategyForTeam(team).fatigueReaction;
  const tired = (player: Player) => needsRestDay(player, reaction);
  const restsToday = (entry: Player, current: Player): boolean => {
    if (!options?.restDay || entry._isDH || !tired(current)) return false;
    const position = (entry._assignedPos ?? current.pos) as FieldPosition;
    return team.fielders.some(
      (other) =>
        !savedIds.has(other.id) && available(other) && !tired(other) && plays(other, position),
    );
  };
  let foreignKept = 0;
  const kept = saved.slice(0, 9).map((entry) => {
    const current = roster.get(entry.id);
    const assignedCatcher =
      !entry._isDH && (entry._assignedPos ?? current?.pos ?? entry.pos) === '捕手';
    const needsCatcherRest =
      Boolean(options?.allowCatcherRest) &&
      assignedCatcher &&
      activeCatchers.length >= 2 &&
      (current?.catcherStreak ?? 0) >= 5;
    const slot: {
      entry: Player;
      current: Player | null;
      reason: LineupSubstitution['reason'] | null;
    } = !current
      ? { entry, current: null, reason: 'departed' }
      : (current.injuryDays ?? 0) > 0
        ? { entry, current: null, reason: 'injury' }
        : current.activeRoster === false
          ? { entry, current: null, reason: 'farm' }
          : needsCatcherRest || restsToday(entry, current)
            ? { entry, current: null, reason: 'rest' }
            : isForeignPlayer(current) &&
                foreignKept >= FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit
              ? { entry, current: null, reason: 'farm' }
              : { entry, current, reason: null };
    if (slot.current && isForeignPlayer(slot.current)) foreignKept += 1;
    return slot;
  });
  const used = new Set(kept.flatMap((slot) => (slot.current ? [slot.current.id] : [])));
  const foreignCount = () =>
    kept.filter((slot) => slot.current && isForeignPlayer(slot.current)).length;
  const substitutions: LineupSubstitution[] = [];
  const lineup: Player[] = [];
  for (const slot of kept) {
    if (slot.current) {
      lineup.push({
        ...slot.current,
        _assignedPos: slot.entry._isDH ? undefined : (slot.entry._assignedPos ?? slot.current.pos),
        _isDH: slot.entry._isDH,
      });
      continue;
    }
    const position = slot.entry._isDH ? null : (slot.entry._assignedPos ?? slot.entry.pos ?? null);
    const open = team.fielders.filter(
      (player) =>
        available(player) &&
        !used.has(player.id) &&
        (!isForeignPlayer(player) ||
          foreignCount() < FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit),
    );
    // A rested regular's stand-in is someone who plays the position, and not tired himself.
    const resting =
      slot.reason === 'rest' && position
        ? open.filter((player) => plays(player, position) && !tired(player))
        : [];
    const candidates = resting.length ? resting : open;
    const score = (player: Player) =>
      position ? approximatePositionScore(player, position) : designatedHitterScore(player);
    const replacement = [...candidates].sort((a, b) => score(b) - score(a))[0];
    if (!replacement) continue;
    used.add(replacement.id);
    slot.current = replacement;
    lineup.push({
      ...replacement,
      _assignedPos: position ?? undefined,
      _isDH: slot.entry._isDH,
    });
    substitutions.push({
      outId: slot.entry.id,
      outName: slot.entry.name,
      inId: replacement.id,
      inName: replacement.name,
      slot: position ?? 'DH',
      reason: slot.reason ?? 'departed',
    });
  }
  // Too few fielders left to repair the order: the AI picks the whole lineup.
  if (lineup.length < 9)
    return { lineup: recommendedLineup(team), substitutions, aiFallback: true };
  return { lineup, substitutions };
}

/** A starter the user's lineup keeps while they are hurt: a stand-in fills the slot for now,
 * and the starter takes it back the first game they are fit. */
export interface LineupHold {
  playerId: string;
  name: string;
  /** The position the starter returns to, or 'DH'. */
  slot: string;
  /** Batting order, 1-9. */
  order: number;
  standInId: string;
  standInName: string;
}

/** A starter back from injury who took the slot back from the stand-in. */
export type LineupRestoration = LineupHold;

const lineupSlotLabel = (entry: Player): string =>
  entry._isDH ? 'DH' : (entry._assignedPos ?? entry.pos ?? 'DH');

/**
 * The next game's lineup from the lineup the user chose (the plan). Anyone hurt, sent down or
 * gone is replaced one for one, as repairLineup does. A replacement for someone sent down or
 * gone is for good: it is written into the plan. One for a starter who is hurt is for now:
 * with `restoreInjured` (the default) the plan keeps the starter, so the first game they are fit
 * they are back in their own batting slot and position, and the stand-in returns to the bench.
 * Without it the plan takes the stand-in, the way a hand-edited lineup would.
 */
export function lineupFromPlan(
  team: Team,
  plan: readonly Player[],
  options: { restoreInjured?: boolean } = {},
): {
  /** The lineup the next game plays. */
  lineup: Player[];
  /** The user's lineup as it now stands (only holds differ from `lineup`). */
  plan: Player[];
  /** The starters the plan keeps while they are hurt. */
  holds: LineupHold[];
  substitutions: LineupSubstitution[];
} {
  const repaired = repairLineup(team, plan);
  const restore = options.restoreInjured ?? true;
  const planned = plan.slice(0, 9);
  if (repaired.aiFallback || planned.length !== repaired.lineup.length) {
    return {
      lineup: repaired.lineup,
      plan: repaired.lineup,
      holds: [],
      substitutions: repaired.substitutions,
    };
  }
  const injured = new Set(
    repaired.substitutions.flatMap((sub) => (sub.reason === 'injury' ? [sub.outId] : [])),
  );
  const holds: LineupHold[] = [];
  const nextPlan = planned.map((entry, index) => {
    const today = repaired.lineup[index] as Player;
    if (today.id === entry.id) return today;
    if (!restore || !injured.has(entry.id)) return today;
    holds.push({
      playerId: entry.id,
      name: entry.name,
      slot: lineupSlotLabel(today),
      order: index + 1,
      standInId: today.id,
      standInName: today.name,
    });
    return entry;
  });
  return { lineup: repaired.lineup, plan: nextPlan, holds, substitutions: repaired.substitutions };
}

/**
 * The plan behind a lineup the user saves by hand. A starter the old plan kept while hurt
 * stays kept when the user leaves the stand-in at the same position (moving them up or down
 * the order is fine): the starter returns to wherever the stand-in now bats. Anything else -
 * the stand-in moved or replaced, or the starter fit again - is the user's own choice, and
 * the plan is the saved lineup.
 */
export function planForSavedLineup(
  team: Team,
  holds: readonly LineupHold[],
  saved: readonly Player[],
): Player[] {
  if (!holds.length) return [...saved];
  const roster = new Map(team.fielders.map((player) => [player.id, player]));
  const savedIds = new Set(saved.map((entry) => entry.id));
  return saved.map((entry) => {
    const hold = holds.find(
      (candidate) =>
        candidate.standInId === entry.id &&
        candidate.slot === lineupSlotLabel(entry) &&
        !savedIds.has(candidate.playerId),
    );
    const starter = hold ? roster.get(hold.playerId) : undefined;
    if (!hold || !starter || (starter.injuryDays ?? 0) <= 0) return entry;
    return { ...starter, _assignedPos: entry._assignedPos, _isDH: entry._isDH };
  });
}

/** The holds a saved plan and the lineup played from it imply: a planned starter, hurt, whose
 * slot another player fills. Anything else that differs means the two are not one plan. */
export function holdsBetween(
  team: Team,
  plan: readonly Player[],
  lineup: readonly Player[],
): LineupHold[] | null {
  if (plan.length !== lineup.length) return null;
  const roster = new Map(team.fielders.map((player) => [player.id, player]));
  const holds: LineupHold[] = [];
  for (let index = 0; index < plan.length; index += 1) {
    const planned = plan[index] as Player;
    const today = lineup[index] as Player;
    if (planned.id === today.id) continue;
    const starter = roster.get(planned.id);
    if (!starter || (starter.injuryDays ?? 0) <= 0) return null;
    if (lineupSlotLabel(planned) !== lineupSlotLabel(today)) return null;
    holds.push({
      playerId: planned.id,
      name: planned.name,
      slot: lineupSlotLabel(today),
      order: index + 1,
      standInId: today.id,
      standInName: today.name,
    });
  }
  return holds;
}

/** The user's plan and its holds, from the saved plan and the lineup played from it. A save
 * without a plan, or with one the lineup no longer matches (the lineup was set some other
 * way), plans the lineup itself. */
export function resolveLineupPlan(
  team: Team,
  plan: readonly Player[],
  lineup: readonly Player[],
): { plan: Player[]; holds: LineupHold[] } {
  if (!plan.length) return { plan: [...lineup], holds: [] };
  const holds = holdsBetween(team, plan, lineup);
  return holds ? { plan: [...plan], holds } : { plan: [...lineup], holds: [] };
}

/**
 * One step of the user's lineup: the next game's lineup from the plan (lineupFromPlan), with
 * what changed since the step before, whose holds were `before`. A starter still hurt and still
 * covered by the same stand-in was announced already, so only new replacements are listed, and
 * every starter back in the lineup is a restoration.
 */
export function advanceLineupPlan(
  team: Team,
  plan: readonly Player[],
  before: readonly LineupHold[],
  options: { restoreInjured?: boolean } = {},
): ReturnType<typeof lineupFromPlan> & { restorations: LineupRestoration[] } {
  const step = lineupFromPlan(team, plan, options);
  const held = new Map(before.map((hold) => [hold.playerId, hold]));
  const substitutions = step.substitutions.filter(
    (sub) => !(sub.reason === 'injury' && held.get(sub.outId)?.standInId === sub.inId),
  );
  const restorations: LineupRestoration[] = [];
  for (const hold of before) {
    const index = step.lineup.findIndex((player) => player.id === hold.playerId);
    if (index < 0) continue;
    restorations.push({
      ...hold,
      order: index + 1,
      slot: lineupSlotLabel(step.lineup[index] as Player),
    });
  }
  return { ...step, substitutions, restorations };
}

export function strategicPitcherOrder(
  team: Team,
  usage: 'starter' | 'bullpen' | 'closer',
  strategy: TeamStrategy = teamStrategyFor(team.key),
  accumulatedStats: AccumulatedStats = {},
): CandidateAudit[] {
  // Starters come from the 先発 staff; closing and middle relief from the whole bullpen,
  // so the best reliever can close whatever role he is listed in.
  const eligible = team.pitchers.filter(
    (player) =>
      (usage === 'starter' ? player.role === '先発' : player.role !== '先発') &&
      (player.injuryDays ?? 0) <= 0,
  );
  const active = eligible.filter((player) => player.activeRoster !== false);
  const pool = active.length ? active : eligible;
  return pool
    .map((player) => {
      const base =
        usage === 'closer'
          ? closerRating(player)
          : (player.p.vel ?? 50) * 0.28 +
            (player.p.ctrl ?? 50) * 0.3 +
            (player.p.stam ?? 50) * 0.22 +
            (player.p.nobi ?? 50) * 0.2;
      const stats = accumulatedStats[player.id];
      const seasonAppearances = stats?.type === 'pit' ? stats.g : 0;
      return auditPitcherCandidate(player, strategy, usage, base, seasonAppearances);
    })
    .sort((first, second) => second.score - first.score);
}

export function strategicPitcherPlan(
  team: Team,
  strategy: TeamStrategy = teamStrategyFor(team.key),
  accumulatedStats: AccumulatedStats = {},
): StrategicPitcherPlan {
  return {
    rotationOrder: strategicPitcherOrder(team, 'starter', strategy, accumulatedStats)
      .slice(0, team.rotSize || 6)
      .map((entry) => entry.playerId),
    closerPriority: strategicPitcherOrder(team, 'closer', strategy, accumulatedStats).map(
      (entry) => entry.playerId,
    ),
    bullpenPriority: strategicPitcherOrder(team, 'bullpen', strategy, accumulatedStats).map(
      (entry) => entry.playerId,
    ),
  };
}

function tacticLine(decisions: ManagementDecision[]): TacticAuditLine {
  const attempts = decisions.filter((decision) => decision.attempted);
  const holds = decisions.filter((decision) => !decision.attempted);
  const successes = attempts.filter((decision) => decision.success).length;
  const average = (items: ManagementDecision[]): number =>
    items.length
      ? items.reduce((sum, decision) => sum + (decision.runsAfterDecision ?? 0), 0) / items.length
      : 0;
  return {
    opportunities: decisions.length,
    attempts: attempts.length,
    successes,
    attemptRate: decisions.length ? attempts.length / decisions.length : 0,
    successRate: attempts.length ? successes / attempts.length : 0,
    averageRunsAfterAttempt: average(attempts),
    averageRunsAfterHold: average(holds),
  };
}

export function auditGameManagement(games: GameState[]): TeamManagementAudit[] {
  const decisions = games.flatMap((game) => game.managementLog ?? []);
  const teamKeys = [...new Set(decisions.map((decision) => decision.teamKey))];
  return teamKeys.map((teamKey) => {
    const teamDecisions = decisions.filter((decision) => decision.teamKey === teamKey);
    const bunt = tacticLine(teamDecisions.filter((decision) => decision.type === 'bunt'));
    const steal = tacticLine(teamDecisions.filter((decision) => decision.type === 'steal'));
    const warnings: string[] = [];
    if (bunt.opportunities >= 100 && bunt.attempts === 0)
      warnings.push('犠打機会が100回以上あるのに企図がありません');
    if (bunt.opportunities >= 30 && bunt.attemptRate > 0.28)
      warnings.push(`犠打企図率が高すぎます (${(bunt.attemptRate * 100).toFixed(1)}%)`);
    if (steal.opportunities >= 100 && steal.attempts < 2)
      warnings.push('盗塁機会が100回以上あるのに企図がほぼありません');
    if (steal.opportunities >= 40 && steal.attemptRate > 0.3)
      warnings.push(`盗塁企図率が高すぎます (${(steal.attemptRate * 100).toFixed(1)}%)`);
    if (steal.attempts >= 20 && (steal.successRate < 0.5 || steal.successRate > 0.92))
      warnings.push(`盗塁成功率が極端です (${(steal.successRate * 100).toFixed(1)}%)`);
    return {
      teamKey,
      bunt,
      steal,
      pitchingChanges: teamDecisions.filter((decision) => decision.type === 'pitchingChange')
        .length,
      warnings,
    };
  });
}
