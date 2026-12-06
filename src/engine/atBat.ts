import { AT_BAT_BALANCE, FIELDING_BALANCE, PITCHER_USAGE_BALANCE } from '../data';
import {
  errorChance,
  fielderArmScore,
  fielderDefenseScore,
  fieldingSlotFor,
  isOutfieldSlot,
  resolveFielder,
  type BattedBallDirection,
  type FieldingSlot,
} from './fielding';
import { arsenalProfile } from './arsenal';
import { foreignPerformanceMultiplier } from './foreign';
import { formMultiplier } from './form';
import { fielderBattingMultiplier } from './pitcherUsage';
import { clamp, random, randomInt } from './random';
import { hasGold, hasSpecial, specialLevel, specialMultiplier } from './specials';
import type {
  AtBatOutcome,
  AtBatSituation,
  BaseState,
  BattedBallType,
  ParkFactors,
  PlateAppearanceResult,
  Player,
} from './types';
import { spotlightMultiplier } from './temperament';

// The subset of outcomes the at-bat simulation itself can produce (sacrifices are
// determined by the game loop, not by the pitcher/batter matchup roll).
type SimulatedPlateAppearanceResult = Exclude<PlateAppearanceResult, 'SH' | 'SF'>;

const PITCH_COUNT_RANGE: Record<SimulatedPlateAppearanceResult, [number, number]> = {
  K: [4, 7],
  BB: [5, 8],
  HBP: [1, 3],
  HR: [2, 5],
  '1B': [2, 5],
  '2B': [2, 5],
  '3B': [2, 4],
  GO: [1, 4],
  FO: [1, 4],
  DP: [3, 6],
  E: [1, 4],
};

const pitchCountFor = (result: SimulatedPlateAppearanceResult): number => {
  const [minimum, maximum] = PITCH_COUNT_RANGE[result];
  return randomInt(minimum, maximum);
};

const SLOT_LABEL: Record<string, string> = {
  投手: '投',
  捕手: '捕',
  一塁手: '一',
  二塁手: '二',
  三塁手: '三',
  遊撃手: '遊',
  左翼手: '左',
  中堅手: '中',
  右翼手: '右',
};

/** How an infield hit is written: 「遊撃内野安打」「投手内野安打」. */
const INFIELD_HIT_LABEL: Record<string, string> = {
  投手: '投手内野',
  捕手: '捕手内野',
  一塁手: '一塁内野',
  二塁手: '二塁内野',
  三塁手: '三塁内野',
  遊撃手: '遊撃内野',
};

/** The outfield a single reaches after getting past (or over) an infielder. */
function singleThroughTo(slot: FieldingSlot, direction: BattedBallDirection): string {
  if (slot === '三塁手') return '左';
  if (slot === '遊撃手') return direction === 'center' ? '中' : '左';
  if (slot === '二塁手') return direction === 'center' ? '中' : '右';
  if (slot === '一塁手') return '右';
  return '中';
}

/** Build the Japanese play description fragment, e.g. 「遊ゴ」「左飛」「右中」. */
function describeContact(
  result: SimulatedPlateAppearanceResult,
  battedBall: BattedBallType,
  slot: FieldingSlot,
  direction: BattedBallDirection,
  infieldHit = false,
): string {
  const label = SLOT_LABEL[slot] ?? '中';
  if (result === 'HR') return label;
  if (result === '3B' || result === '2B') {
    // Extra-base hits are described by the gap they found.
    if (direction === 'center') return slot === '左翼手' ? '左中' : '右中';
    return label;
  }
  if (result === '1B') {
    // A single on a ball an infielder could reach either beat the throw or went through
    // to the outfield; only the first is written at the infield position.
    if (isOutfieldSlot(slot)) return label;
    if (infieldHit) return INFIELD_HIT_LABEL[slot] ?? `${label}内野`;
    return singleThroughTo(slot, direction);
  }
  if (battedBall === 'ground') return `${label}ゴ`;
  if (battedBall === 'line') return `${label}直`;
  if (battedBall === 'popup') return `${label}飛`;
  return `${label}飛`;
}

function finishNonContact(result: 'K' | 'BB' | 'HBP'): AtBatOutcome {
  return { result, pc: pitchCountFor(result), dir: null };
}

function finishContact(
  result: SimulatedPlateAppearanceResult,
  battedBall: BattedBallType,
  slot: FieldingSlot,
  direction: BattedBallDirection,
  errorFielderId: string | null,
  infieldHit = false,
): AtBatOutcome {
  return {
    result,
    pc: pitchCountFor(result),
    dir: describeContact(result, battedBall, slot, direction, infieldHit),
    battedBall,
    fieldingSlot: slot,
    spray: direction,
    errorFielderId,
  };
}

/** Draw from a set of weighted shares. */
function pickWeighted<T extends string>(shares: Record<T, number>): T {
  const keys = Object.keys(shares) as T[];
  const total = keys.reduce((sum, key) => sum + Math.max(0, shares[key]), 0);
  let roll = random() * total;
  for (const key of keys) {
    roll -= Math.max(0, shares[key]);
    if (roll <= 0) return key;
  }
  return keys[keys.length - 1] as T;
}

/** What stage 2's mix depends on, as numbers (special-ability levels and ratings). */
export interface BattedBallShareInput {
  /** 重い球 + 低め○ + 1.4 × ゴロ打たせ○ levels of the pitcher. */
  pitcherGroundLevels: number;
  /** 流し打ち and プルヒッター levels of the batter. */
  batterOppoLevel: number;
  batterPullLevel: number;
  adjustedPower: number;
  /** The batter's contact against this pitcher's mix (ミート直 and ミート変 by how often
   * the fastball comes). */
  adjustedContact: number;
  adjustedMovement: number;
}

/** Stage 2's weights before the draw (they need not sum to one). */
export function battedBallShares(input: BattedBallShareInput): Record<BattedBallType, number> {
  const config = AT_BAT_BALANCE.battedBall;
  // 重い球 / 低め○ / ゴロ打たせ○ all push the ball into the ground; a pitcher who works
  // up in the zone gives up more air.
  const groundPush = input.pitcherGroundLevels * config.groundPerPitcherLevel;
  const movementLift = (input.adjustedMovement - 50) * config.flyPerPitcherMovement;
  const batterGround = input.batterOppoLevel * config.groundPerBatterOppoLevel;
  const batterAir =
    input.batterPullLevel * config.flyPerBatterPullLevel +
    (input.adjustedPower - 50) * config.flyPerPowerPoint;
  // Line drives come from squaring the ball up, so from the batter's contact (with the same
  // top-end taper as his hit rate on contact); power lifts the ball into the air. 7a: power
  // used to add the line drives too, so the sluggers also led in batting average.
  const contactLine =
    kneeSoftRatingDelta(
      input.adjustedContact,
      AT_BAT_BALANCE.hitOnContact.contactKnee,
      AT_BAT_BALANCE.hitOnContact.contactSoftness,
    ) * config.linePerContactPoint;
  const shares = {
    ground: config.shares.ground + groundPush + batterGround - movementLift - batterAir * 0.6,
    line: config.shares.line + contactLine,
    fly: config.shares.fly + movementLift + batterAir * 0.75 - groundPush * 0.7,
    popup: config.shares.popup + movementLift * 0.3 - groundPush * 0.3,
  };
  for (const key of Object.keys(shares) as BattedBallType[]) {
    shares[key] = Math.max(config.minShare, shares[key]);
  }
  return shares;
}

/** Stage 2 — ground ball, line drive, fly ball or pop-up. */
export function resolveBattedBallType(
  pitcher: Player,
  batter: Player,
  adjustedPower: number,
  adjustedMovement: number,
  adjustedContact: number,
): BattedBallType {
  return pickWeighted(
    battedBallShares({
      pitcherGroundLevels:
        specialLevel(pitcher, 'heavy') +
        specialLevel(pitcher, 'low') +
        specialLevel(pitcher, 'gb') * 1.4,
      batterOppoLevel: specialLevel(batter, 'oppo'),
      batterPullLevel: specialLevel(batter, 'pull'),
      adjustedPower,
      adjustedContact,
      adjustedMovement,
    }),
  );
}

/** Stage 3's weights from the batter's プルヒッター, 広角打法 and 流し打ち levels. */
export function directionShares(levels: {
  pull: number;
  spray: number;
  oppo: number;
}): Record<BattedBallDirection, number> {
  const config = AT_BAT_BALANCE.direction;
  const shares = {
    pull: config.shares.pull + levels.pull * config.pullPerPullLevel,
    center: config.shares.center + levels.spray * config.centerPerSprayLevel,
    oppo: config.shares.oppo + levels.oppo * config.oppoPerOppoLevel,
  };
  for (const key of Object.keys(shares) as BattedBallDirection[]) {
    shares[key] = Math.max(config.minShare, shares[key]);
  }
  return shares;
}

/** Stage 3 — pull, centre or opposite field. */
export function resolveDirection(batter: Player): BattedBallDirection {
  return pickWeighted(
    directionShares({
      pull: specialLevel(batter, 'pull'),
      spray: specialLevel(batter, 'spray'),
      oppo: specialLevel(batter, 'oppo'),
    }),
  );
}

/**
 * How much the batter's power multiplies the base home-run rate. Power uses its own, gentle
 * rating softness (not the strikeout tail's), so each extra point keeps paying off through
 * the whole attainable range and the 30/40 HR tail comes from power itself rather than from
 * stacked specials.
 */
export function homeRunPowerMultiplier(adjustedPower: number): number {
  const config = AT_BAT_BALANCE.homeRunOnFly;
  return Math.exp(
    clamp(
      (kneeSoftRatingDelta(adjustedPower, config.powerKnee, config.powerDeltaSoftness) -
        kneeSoftRatingDelta(
          config.powerCurveReference,
          config.powerKnee,
          config.powerDeltaSoftness,
        )) /
        config.powerCurveScale,
      config.minimumPowerLogMultiplier,
      config.maximumPowerLogMultiplier,
    ),
  );
}

/** Stage 4a — the chance an outfield fly or liner carries over the fence. */
function homeRunChanceOnContact(input: {
  battedBall: BattedBallType;
  direction: BattedBallDirection;
  adjustedPower: number;
  adjustedVelocity: number;
  adjustedMovement: number;
  staminaRatio: number;
  /** The pitcher's 重い球 level and whether he has the gold version. */
  pitcherHeavyLevel: number;
  pitcherHeavyGold: boolean;
  /** アーチスト. */
  batterSlugger: boolean;
  parkHomeRun: number;
  batterContextMultiplier: number;
  aceShield: number;
}): number {
  const config = AT_BAT_BALANCE.homeRunOnFly;
  let chance = config.flyBase;
  if (input.battedBall === 'line') chance *= config.lineDriveFactor;
  chance *= homeRunPowerMultiplier(input.adjustedPower);
  chance *= config.directionFactor[input.direction];
  chance -= shieldPitcherEdge(
    softRatingDelta(input.adjustedVelocity) / config.velocityScale +
      softRatingDelta(input.adjustedMovement) / config.movementScale,
    input.aceShield,
  );
  chance *= 1 + (1 - input.staminaRatio) * config.fatigueBonus;
  chance *= 1 - input.pitcherHeavyLevel * 0.05;
  if (input.pitcherHeavyGold) chance *= 0.84;
  if (input.batterSlugger)
    chance *=
      config.sluggerBaseMultiplier +
      clamp(
        (input.adjustedPower - config.powerCurveReference) / config.sluggerPowerBonusScale,
        0,
        config.sluggerMaximumPowerBonus,
      );
  chance *= input.batterContextMultiplier * input.parkHomeRun;
  return clamp(chance, config.minRate, config.maxRate);
}

/**
 * The strikeout rate of a matchup from the ratings alone, before the catcher's lead, fatigue,
 * specials and the situation move it (simAB applies those).
 */
export function matchupStrikeoutRate(input: {
  adjustedVelocity: number;
  adjustedMovement: number;
  /** softRatingDelta of the best breaking ball over breakingBallScale; 0 without one. */
  breakingBallContribution: number;
  adjustedContact: number;
  /** The batter's power: a slugger swings to drive the ball and misses more. */
  adjustedPower?: number;
  aceShield: number;
}): number {
  const strikeoutRatingEdge =
    shieldPitcherEdge(
      softRatingDelta(input.adjustedVelocity) / AT_BAT_BALANCE.strikeout.velocityScale +
        softRatingDelta(input.adjustedMovement) / AT_BAT_BALANCE.strikeout.movementScale +
        input.breakingBallContribution,
      input.aceShield,
    ) -
    softRatingDelta(input.adjustedContact, AT_BAT_BALANCE.strikeout.batterContactSoftness) /
      AT_BAT_BALANCE.strikeout.batterContactScale;
  const { powerSwingPerPoint, powerSwingReference } = AT_BAT_BALANCE.strikeout;
  return (
    AT_BAT_BALANCE.strikeout.baseRate +
    Math.tanh(strikeoutRatingEdge / PITCHER_USAGE_BALANCE.strikeoutTail.ratingEffectSoftness) *
      PITCHER_USAGE_BALANCE.strikeoutTail.maximumRatingEffect +
    ((input.adjustedPower ?? powerSwingReference) - powerSwingReference) * powerSwingPerPoint
  );
}

/** The walk rate of a matchup from control and discipline, before fatigue and specials. */
export function matchupWalkRate(adjustedControl: number, adjustedDiscipline: number): number {
  return (
    AT_BAT_BALANCE.walk.baseRate -
    softRatingDelta(adjustedControl) / AT_BAT_BALANCE.walk.controlScale +
    softRatingDelta(adjustedDiscipline) / AT_BAT_BALANCE.walk.disciplineScale
  );
}

/**
 * The league's typical opponent, for expectations that need one: the settled league's
 * pitching ratings weighted by batters faced (40 measured seasons on this engine: velocity
 * 65.4, movement 57.9, control 63.2, best breaking ball 59.9).
 */
export const REFERENCE_PITCHER_RATINGS = {
  velocity: 65,
  movement: 58,
  control: 63,
  breakingBall: 60,
} as const;

export interface HomeRunExpectationOptions {
  /** アーチスト. */
  slugger?: boolean;
  /** (ミート + 変化球ミート) / 2 and 選球眼: fewer strikeouts or walks leave more balls in
   * play. 50 when not given. */
  contact?: number;
  discipline?: number;
  /** プルヒッター, 流し打ち and 広角打法 levels. */
  pullLevel?: number;
  oppoLevel?: number;
  sprayLevel?: number;
  /** The pitcher faced; the league reference by default. */
  pitcher?: { velocity: number; movement: number; control: number; breakingBall: number };
}

/**
 * Home runs per plate appearance the at-bat model gives a batter of this power, worked out
 * from its own pieces without drawing a random number: the chance the plate appearance ends
 * in play (the matchup's strikeout, walk and hit-by-pitch rates), the line-drive and fly-ball
 * shares for this power, the spray, and the chance an outfield liner or fly carries out in
 * each direction. Line drives and fly balls always go to an outfielder (fieldingSlotFor), so
 * every one of them is a chance. It assumes the plain matchup: a rested pitcher without
 * specials, a neutral park, no platoon edge, full mastery, and strikeout and walk rates the
 * catcher's lead leaves unscaled (as a 100-rated catcher does).
 */
export function expectedHomeRunRatePerPlateAppearance(
  power: number,
  options: HomeRunExpectationOptions = {},
): number {
  const pitcher = options.pitcher ?? REFERENCE_PITCHER_RATINGS;
  const pull = options.pullLevel ?? 0,
    oppo = options.oppoLevel ?? 0,
    spray = options.sprayLevel ?? 0;
  const strikeoutRate = clamp(
    matchupStrikeoutRate({
      adjustedVelocity: pitcher.velocity,
      adjustedMovement: pitcher.movement,
      breakingBallContribution:
        softRatingDelta(pitcher.breakingBall) / AT_BAT_BALANCE.strikeout.breakingBallScale,
      adjustedContact: options.contact ?? 50,
      adjustedPower: power,
      aceShield: 0,
    }),
    AT_BAT_BALANCE.strikeout.minRate,
    AT_BAT_BALANCE.strikeout.maxRate,
  );
  const walkRate = clamp(
    matchupWalkRate(pitcher.control, options.discipline ?? 50),
    AT_BAT_BALANCE.walk.minRate,
    AT_BAT_BALANCE.walk.maxRate,
  );
  const hitByPitchRate = clamp(
    AT_BAT_BALANCE.hitByPitch.baseRate,
    AT_BAT_BALANCE.hitByPitch.minRate,
    AT_BAT_BALANCE.hitByPitch.maxRate,
  );
  const inPlay = Math.max(0, 1 - strikeoutRate - walkRate - hitByPitchRate);
  const batted = battedBallShares({
    pitcherGroundLevels: 0,
    batterOppoLevel: oppo,
    batterPullLevel: pull,
    adjustedPower: power,
    adjustedContact: options.contact ?? 50,
    adjustedMovement: pitcher.movement,
  });
  const battedTotal = batted.ground + batted.line + batted.fly + batted.popup;
  const directions = directionShares({ pull, spray, oppo });
  const directionTotal = directions.pull + directions.center + directions.oppo;
  let perBallInPlay = 0;
  for (const battedBall of ['fly', 'line'] as const)
    for (const direction of ['pull', 'center', 'oppo'] as const)
      perBallInPlay +=
        (batted[battedBall] / battedTotal) *
        (directions[direction] / directionTotal) *
        homeRunChanceOnContact({
          battedBall,
          direction,
          adjustedPower: power,
          adjustedVelocity: pitcher.velocity,
          adjustedMovement: pitcher.movement,
          staminaRatio: 1,
          pitcherHeavyLevel: 0,
          pitcherHeavyGold: false,
          batterSlugger: options.slugger ?? false,
          parkHomeRun: 1,
          batterContextMultiplier: 1,
          aceShield: 0,
        });
  return inPlay * perBallInPlay;
}

/**
 * Stage 4c — how much the pitcher's stuff (velocity, late movement and his best breaking
 * ball) takes off the hit rate on balls in play. It is measured from the league reference,
 * so the league's BABIP stays where it is and only the spread between pitchers grows: aces
 * allow weaker contact, fringe arms get squared up more.
 */
export function pitcherContactEdge(
  adjustedVelocity: number,
  adjustedMovement: number,
  bestBreakingBall: number,
): number {
  const config = AT_BAT_BALANCE.hitOnContact,
    rating = (adjustedVelocity + adjustedMovement + bestBreakingBall) / 3;
  return (
    (softRatingDelta(rating) - softRatingDelta(config.pitcherContactReference)) /
    config.pitcherContactScale
  );
}

/** Stage 4c — the chance a fielded ball falls in for a hit. */
function hitChanceOnContact(input: {
  battedBall: BattedBallType;
  direction: BattedBallDirection;
  defenseScore: number;
  adjustedSpeed: number;
  adjustedContact: number;
  batter: Player;
  park: ParkFactors;
  batterContextMultiplier: number;
  isPinch: boolean;
  pitcherContactEdge: number;
}): number {
  const config = AT_BAT_BALANCE.hitOnContact;
  let chance = config.base[input.battedBall];
  // Better defence turns more of the same batted balls into outs.
  chance -= (input.defenseScore - config.defenseReference) / config.defenseScale;
  chance -= input.pitcherContactEdge;
  // Speed and contact keep lifting the hit rate above a good regular's level, with
  // diminishing returns, so a 120-speed, 120-contact hitter wins batting titles instead of
  // threatening .400 and 240 hits.
  chance +=
    kneeSoftRatingDelta(input.adjustedSpeed, config.topEndKnee, config.topEndSoftness) /
    config.speedScale[input.battedBall];
  chance +=
    kneeSoftRatingDelta(input.adjustedContact, config.contactKnee, config.contactSoftness) /
    AT_BAT_BALANCE.ballsInPlay.contactScale;
  chance *= config.directionFactor[input.direction];
  chance *= hitSkillMultiplier(input.batter);
  // 勝負強さ only shows up with a runner in scoring position.
  if (input.isPinch)
    chance *= 1 + specialLevel(input.batter, 'win') * AT_BAT_BALANCE.specials.clutchHitPerLevel;
  // 初球○ puts more balls in play; 初球× wastes the count's best pitch.
  chance *=
    1 + specialLevel(input.batter, 'fbo') * AT_BAT_BALANCE.specials.firstPitchContactPerLevel;
  chance *=
    1 - specialLevel(input.batter, 'fbx') * AT_BAT_BALANCE.specials.firstPitchContactPerLevel;
  chance *= input.batterContextMultiplier * input.park.hit;
  return clamp(chance, config.minRate, config.maxRate);
}

/**
 * How much the batter's hitting specials lift a ball in play's chance of a hit: アベレージ
 * and 広角打法 by level, 安打製造機 and 芸術的流し打ち outright, together no more than
 * AT_BAT_BALANCE.specials.maximumHitSkillMultiplier.
 */
export function hitSkillMultiplier(batter: Player): number {
  return Math.min(
    AT_BAT_BALANCE.specials.maximumHitSkillMultiplier,
    (1 + specialLevel(batter, 'avg') * 0.02) *
      (1 + specialLevel(batter, 'spray') * 0.015) *
      (hasGold(batter, 'avg_gold') ? 1.12 : 1) *
      (hasGold(batter, 'spray_gold') ? 1.08 : 1),
  );
}

/**
 * The share of ground-ball singles that are infield hits: about one in six for an average
 * runner, more for a fast one. A comebacker the pitcher could reach seldom is one.
 */
export function infieldHitShare(adjustedSpeed: number, slot: FieldingSlot): number {
  const base = slot === '投手' ? 0.1 : 0.17;
  return clamp(base + (adjustedSpeed - 50) / 200, 0.05, 0.4);
}

/** Stage 5 — single, double or triple. */
export function resolveHitType(
  battedBall: BattedBallType,
  direction: BattedBallDirection,
  adjustedSpeed: number,
  fielder: Player | null,
): '1B' | '2B' | '3B' {
  const config = AT_BAT_BALANCE.hitType;
  const gapFactor = config.directionExtraBase[direction];
  const speedBonus = (adjustedSpeed - 50) / config.speedScale;
  const armPenalty = (fielderArmScore(fielder) - 50) / config.outfieldArmScale;
  const tripleChance = Math.max(
    0,
    config.tripleShare[battedBall] * gapFactor + speedBonus * 0.5 - armPenalty,
  );
  const doubleChance = Math.max(
    0,
    config.doubleShare[battedBall] * gapFactor + speedBonus - armPenalty,
  );
  const roll = random();
  if (roll < tripleChance) return '3B';
  if (roll < tripleChance + doubleChance) return '2B';
  return '1B';
}

/** 対エース○: the share `shield` of a pitcher's edge over the batter is cancelled; a
 * pitcher without an edge is unaffected. */
export function shieldPitcherEdge(edge: number, shield: number): number {
  return edge > 0 ? edge * (1 - shield) : edge;
}

/**
 * A rating's distance from 50, linear up to `knee` points above it and with diminishing
 * returns beyond: a point `softness` past the knee is worth a quarter of one below it. Only
 * the very top is reshaped; average and weak ratings keep their full slope.
 */
export function kneeSoftRatingDelta(value: number, knee: number, softness: number): number {
  const raw = value - 50;
  if (raw <= knee) return raw;
  const excess = raw - knee;
  return knee + excess / (1 + excess / softness);
}

/**
 * A rating's distance from the league-average 50, compressed toward the extremes so each
 * further point is worth a little less. `softness` is the distance at which a point is worth
 * a quarter of one near 50; the strikeout tail's 45 is the default.
 */
export function softRatingDelta(
  value: number,
  softness: number = PITCHER_USAGE_BALANCE.strikeoutTail.ratingDeltaSoftness,
): number {
  const raw = value - 50;
  return raw / (1 + Math.abs(raw) / softness);
}

const asPlayer = (runner: BaseState[number]): Player | null =>
  typeof runner === 'object' ? runner : null;

/**
 * On a ground-ball out with the runner on first forced, the chance the fielder takes the
 * lead runner at second and the batter is safe at first (a fielder's choice). A strong arm
 * gets the lead runner more often, a fast runner beats the throw more often.
 */
export function forceAtSecondShare(fielder: Player | null, runner: Player | null): number {
  const config = AT_BAT_BALANCE.groundBall.forceAtSecond;
  return clamp(
    config.base +
      (fielderArmScore(fielder) - 50) / config.fielderArmScale -
      ((runner?.p.sp ?? 50) - 50) / config.runnerSpeedScale,
    config.minimumShare,
    config.maximumShare,
  );
}

export function simAB(
  pitcher: Player,
  batter: Player,
  situation: AtBatSituation,
  catcherGameCalling: number,
  pitcherMastery: number,
  batterMastery: number,
  park: ParkFactors,
  priorMatchups: number,
): AtBatOutcome {
  const pitcherParams = pitcher.p,
    batterParams = batter.p,
    pitcherAdaptation = foreignPerformanceMultiplier(pitcher),
    batterAdaptation = foreignPerformanceMultiplier(batter),
    staminaRatio = clamp((situation.pStam || 80) / 100, 0.2, 1),
    pitcherHand = pitcher.hand.th ?? '右',
    batterHand = batter.hand.bat ?? '右',
    hasPlatoonAdvantage = batterHand === '両' || batterHand !== pitcherHand,
    platoonMultiplier = hasPlatoonAdvantage
      ? AT_BAT_BALANCE.platoon.batterAdvantageMultiplier
      : AT_BAT_BALANCE.platoon.pitcherAdvantageMultiplier,
    familiarityMultiplier = Math.min(
      AT_BAT_BALANCE.familiarity.maxMultiplier,
      1 + Math.max(0, priorMatchups) * AT_BAT_BALANCE.familiarity.perPriorMatchup,
    ),
    // 対エース○ gives the batter back part of what a strong pitcher takes away (his
    // strikeout, home-run and contact edges), so it matters more the better the pitcher is.
    // It never lifts the batter past even and does nothing against a pitcher with no edge.
    aceShield = Math.min(
      1,
      specialLevel(batter, 'ace') * AT_BAT_BALANCE.specials.aceShieldPerLevel,
    ),
    // The spotlight: a popular batter who rises to it hits a little better, one who
    // tightens a little worse; the pitcher's temperament works the other way.
    spotlightEdge =
      spotlightMultiplier(batter, situation.highLeverage, situation.year) /
      spotlightMultiplier(pitcher, situation.highLeverage, situation.year),
    // 調子 on both sides, and a position player worn down by playing every day.
    conditionEdge =
      (formMultiplier(batter) * fielderBattingMultiplier(batter)) / formMultiplier(pitcher),
    batterContextMultiplier =
      platoonMultiplier * familiarityMultiplier * spotlightEdge * conditionEdge;
  const catcherLeadMultiplier = catcherGameCalling
    ? AT_BAT_BALANCE.catcherLead.baseMultiplier +
      (catcherGameCalling / 100) * AT_BAT_BALANCE.catcherLead.ratingShare
    : AT_BAT_BALANCE.catcherLead.fallbackMultiplier;
  const pitcherMasteryMultiplier =
      AT_BAT_BALANCE.mastery.baseMultiplier +
      (pitcherMastery || AT_BAT_BALANCE.mastery.defaultMastery) *
        AT_BAT_BALANCE.mastery.ratingShare,
    batterMasteryMultiplier =
      AT_BAT_BALANCE.mastery.baseMultiplier +
      (batterMastery || AT_BAT_BALANCE.mastery.defaultMastery) * AT_BAT_BALANCE.mastery.ratingShare;
  // The whole repertoire (7a): the breaking balls' キレ and 変化量 by how often each is
  // thrown, each pitch's 制球 for the walks, and the fastball's share for which of the
  // batter's two contact ratings is tested more.
  const arsenal = arsenalProfile(pitcherParams);
  const breakingBallContribution =
    softRatingDelta(arsenal.breakingStuff) / AT_BAT_BALANCE.strikeout.breakingBallScale;
  const adjustedVelocity = (pitcherParams.vel ?? 50) * pitcherMasteryMultiplier * pitcherAdaptation,
    adjustedMovement = (pitcherParams.nobi ?? 50) * pitcherMasteryMultiplier * pitcherAdaptation,
    adjustedFastballContact = (batterParams.cf ?? 50) * batterMasteryMultiplier * batterAdaptation,
    adjustedBreakingContact = (batterParams.cb ?? 50) * batterMasteryMultiplier * batterAdaptation,
    adjustedContact =
      adjustedFastballContact * arsenal.fastballShare +
      adjustedBreakingContact * (1 - arsenal.fastballShare);
  const adjustedPower = (batterParams.pw ?? 50) * batterMasteryMultiplier * batterAdaptation;
  let strikeoutRate = matchupStrikeoutRate({
    adjustedVelocity,
    adjustedMovement,
    breakingBallContribution,
    adjustedContact,
    adjustedPower,
    aceShield,
  });
  strikeoutRate *= catcherLeadMultiplier;
  strikeoutRate *= 1 - (1 - staminaRatio) * AT_BAT_BALANCE.strikeout.fatiguePenalty;
  strikeoutRate *= specialMultiplier(pitcher, 'nobi', 0.025);
  strikeoutRate *= specialMultiplier(pitcher, 'kire', 0.022);
  strikeoutRate *= specialMultiplier(pitcher, 'kk', 0.03);
  if (hasGold(pitcher, 'kk_gold')) strikeoutRate *= 1.22;
  if (hasGold(pitcher, 'kire_gold')) strikeoutRate *= 1.1;
  if (situation.isPinch) {
    // Pitcher specials: ピンチ◎ makes the pitcher better in a jam (more strikeouts),
    // ピンチ× worse. Batter specials run the opposite way: チャンス◎ means the batter
    // is harder to strike out.
    strikeoutRate *= 1 + specialLevel(pitcher, 'po') * 0.02;
    strikeoutRate *= 1 - specialLevel(pitcher, 'px') * 0.03;
    strikeoutRate *= 1 - specialLevel(batter, 'co') * 0.02;
    strikeoutRate *= 1 + specialLevel(batter, 'cx') * 0.03;
    if (hasGold(pitcher, 'po_gold')) strikeoutRate *= 1.12;
  }
  if (situation.isLead) {
    strikeoutRate *= 1 + specialLevel(pitcher, 'ldo') * 0.02;
    strikeoutRate *= 1 - specialLevel(pitcher, 'ldx') * 0.03;
  }
  strikeoutRate /= batterContextMultiplier;
  strikeoutRate = clamp(
    strikeoutRate,
    AT_BAT_BALANCE.strikeout.minRate,
    AT_BAT_BALANCE.strikeout.maxRate,
  );
  const adjustedControl = arsenal.command * pitcherMasteryMultiplier * pitcherAdaptation,
    adjustedDiscipline = (batterParams.dc ?? 50) * batterMasteryMultiplier * batterAdaptation;
  let walkRate = matchupWalkRate(adjustedControl, adjustedDiscipline);
  walkRate *= 1 + (1 - staminaRatio) * AT_BAT_BALANCE.walk.fatigueBonus;
  walkRate *= catcherLeadMultiplier;
  walkRate *= 1 - specialLevel(pitcher, 'cnr') * 0.03;
  walkRate *= 1 + specialLevel(batter, 'eye') * 0.04;
  walkRate *= 1 - specialLevel(batter, 'fbo') * AT_BAT_BALANCE.specials.firstPitchWalkPerLevel;
  walkRate *= 1 + specialLevel(batter, 'fbx') * AT_BAT_BALANCE.specials.firstPitchWalkPerLevel;
  if (hasGold(pitcher, 'cnr_gold')) walkRate *= 0.86;
  if (hasGold(batter, 'eye_gold')) walkRate *= 1.12;
  walkRate = clamp(walkRate, AT_BAT_BALANCE.walk.minRate, AT_BAT_BALANCE.walk.maxRate);
  const hitByPitchRate = clamp(
    AT_BAT_BALANCE.hitByPitch.baseRate +
      (1 - staminaRatio) * AT_BAT_BALANCE.hitByPitch.fatigueBonus,
    AT_BAT_BALANCE.hitByPitch.minRate,
    AT_BAT_BALANCE.hitByPitch.maxRate,
  );
  const adjustedSpeed = (batterParams.sp ?? 50) * batterMasteryMultiplier * batterAdaptation;

  // ---- Stage 1: strikeout / walk / hit-by-pitch / ball in play ----
  const disciplineRoll = random();
  let cumulativeProbability = strikeoutRate;
  if (cumulativeProbability > disciplineRoll) return finishNonContact('K');
  if ((cumulativeProbability += walkRate) > disciplineRoll) return finishNonContact('BB');
  if ((cumulativeProbability += hitByPitchRate) > disciplineRoll) return finishNonContact('HBP');

  // ---- Stage 2: what kind of ball was hit ----
  const battedBall = resolveBattedBallType(
    pitcher,
    batter,
    adjustedPower,
    adjustedMovement,
    adjustedContact,
  );

  // ---- Stage 3: where it went ----
  const direction = resolveDirection(batter);
  const slot = fieldingSlotFor(battedBall, direction, batterHand);
  const fielder = resolveFielder(situation.fieldingLineup ?? [], slot);
  // The pitcher fields his own position, so his fielding rating is what matters there.
  const defenseScore =
    slot === '投手'
      ? (pitcher.p.fld ?? FIELDING_BALANCE.defaultDefenseScore)
      : fielderDefenseScore(fielder, slot);

  // ---- Stage 4a: does it leave the park ----
  if ((battedBall === 'fly' || battedBall === 'line') && isOutfieldSlot(slot)) {
    const homeRunChance = homeRunChanceOnContact({
      battedBall,
      direction,
      adjustedPower,
      adjustedVelocity,
      adjustedMovement,
      staminaRatio,
      pitcherHeavyLevel: specialLevel(pitcher, 'heavy'),
      pitcherHeavyGold: hasGold(pitcher, 'heavy_gold'),
      batterSlugger: hasGold(batter, 'slugger_gold'),
      parkHomeRun: park.homeRun,
      batterContextMultiplier,
      aceShield,
    });
    if (random() < homeRunChance) return finishContact('HR', battedBall, slot, direction, null);
  }

  // ---- Stage 4b: misplayed into an error ----
  if (random() < errorChance(battedBall, defenseScore, slot)) {
    // The pitcher fielding his own position is not in the fielding lineup, so he is charged
    // by his own id.
    const chargedFielderId = slot === '投手' ? pitcher.id : (fielder?.id ?? null);
    return finishContact('E', battedBall, slot, direction, chargedFielderId);
  }

  // ---- Stage 4c: hit or out ----
  const hitChance = hitChanceOnContact({
    battedBall,
    direction,
    defenseScore,
    adjustedSpeed,
    adjustedContact,
    batter,
    park,
    batterContextMultiplier,
    isPinch: situation.isPinch,
    pitcherContactEdge: shieldPitcherEdge(
      pitcherContactEdge(adjustedVelocity, adjustedMovement, arsenal.breakingStuff),
      aceShield,
    ),
  });
  const contactRoll = random();
  if (contactRoll >= hitChance) {
    // An out. A ground ball with a force at first and room for two outs can be doubled up,
    // or the fielder can settle for the lead runner at second.
    if (battedBall === 'ground' && Boolean(situation.bases[0]) && situation.outs < 2) {
      if (random() < AT_BAT_BALANCE.groundBall.doublePlayShare)
        return finishContact('DP', battedBall, slot, direction, null);
      if (random() < forceAtSecondShare(fielder, asPlayer(situation.bases[0])))
        return { ...finishContact('GO', battedBall, slot, direction, null), forceOutAt: 'second' };
    }
    return finishContact(battedBall === 'ground' ? 'GO' : 'FO', battedBall, slot, direction, null);
  }

  // ---- Stage 5: how far the batter got ----
  const hitType = resolveHitType(battedBall, direction, adjustedSpeed, fielder);
  // On a hit the contact roll is uniform below hitChance, so its position there decides
  // whether a ground-ball single beat the throw: no extra draw shifts the random stream.
  const infieldHit =
    hitType === '1B' &&
    battedBall === 'ground' &&
    contactRoll / Math.max(hitChance, Number.EPSILON) < infieldHitShare(adjustedSpeed, slot);
  return finishContact(hitType, battedBall, slot, direction, null, infieldHit);
}

// Whether a runner takes the extra base is a property of that runner, not of whoever
// happens to be batting. 走塁センス stands in for instincts the raw speed rating misses.
const isFastRunner = (runner: BaseState[number]): boolean => {
  const player = asPlayer(runner);
  if (!player) return false;
  const instinctBonus = hasSpecial(player, 'run')
    ? AT_BAT_BALANCE.baseRunning.baseRunningInstinctSpeedBonus
    : 0;
  return (player.p.sp ?? 50) + instinctBonus > AT_BAT_BALANCE.baseRunning.fastRunnerSpeed;
};

export function advBases(
  bases: BaseState,
  result: PlateAppearanceResult,
  batter: Player,
  outs: number,
  battedBall?: BattedBallType,
  /** On a ground out with fewer than two out: the lead runner was forced out at this base
   * instead of the batter at first. */
  forceOutAt?: 'second' | 'third',
): { bases: BaseState; runs: number; scorers: Player[] } {
  const [runnerOnFirst, runnerOnSecond, runnerOnThird] = bases;
  // Scorers are listed in the order they cross the plate, lead runner first: the scoring
  // sequence (and so the go-ahead run that decides the losing pitcher) is read from it.
  switch (result) {
    case 'HR': {
      const scorers = [runnerOnThird, runnerOnSecond, runnerOnFirst, batter]
        .map(asPlayer)
        .filter((player): player is Player => player !== null);
      return { bases: [false, false, false], runs: scorers.length, scorers };
    }
    case '3B': {
      const scorers = [runnerOnThird, runnerOnSecond, runnerOnFirst]
        .map(asPlayer)
        .filter((player): player is Player => player !== null);
      return { bases: [false, false, batter], runs: scorers.length, scorers };
    }
    case '2B': {
      const scorers = [runnerOnThird, runnerOnSecond]
        .map(asPlayer)
        .filter((player): player is Player => player !== null);
      const next: BaseState = [false, batter, false];
      if (runnerOnFirst) {
        if (
          random() <
          (isFastRunner(runnerOnFirst)
            ? AT_BAT_BALANCE.baseRunning.scoreFromFirstOnDouble.fast
            : AT_BAT_BALANCE.baseRunning.scoreFromFirstOnDouble.standard)
        ) {
          const player = asPlayer(runnerOnFirst);
          if (player) scorers.push(player);
        } else next[2] = runnerOnFirst;
      }
      return { bases: next, runs: scorers.length, scorers };
    }
    // Reaching on an error advances runners like a single: the batter is safe at first
    // and everyone moves up, with the runner from third scoring.
    case 'E':
    case '1B': {
      const scorers = asPlayer(runnerOnThird) ? [asPlayer(runnerOnThird) as Player] : [];
      const next: BaseState = [batter, false, false];
      if (runnerOnSecond) {
        if (
          random() <
          (isFastRunner(runnerOnSecond)
            ? AT_BAT_BALANCE.baseRunning.scoreFromSecondOnSingle.fast
            : AT_BAT_BALANCE.baseRunning.scoreFromSecondOnSingle.standard)
        ) {
          const player = asPlayer(runnerOnSecond);
          if (player) scorers.push(player);
        } else next[2] = runnerOnSecond;
      }
      if (runnerOnFirst) next[1] = runnerOnFirst;
      return { bases: next, runs: scorers.length, scorers };
    }
    case 'BB':
    case 'HBP': {
      const loaded = runnerOnFirst && runnerOnSecond && runnerOnThird,
        forcedScorer = loaded ? asPlayer(runnerOnThird) : null,
        second = runnerOnFirst || runnerOnSecond,
        third = runnerOnFirst && runnerOnSecond ? runnerOnSecond : runnerOnThird;
      return {
        bases: [batter, second, third],
        runs: forcedScorer ? 1 : 0,
        scorers: forcedScorer ? [forcedScorer] : [],
      };
    }
    case 'GO': {
      // The batter is retired at first. With two out that is the third out and nothing moves.
      if (outs >= 2) return { bases: [...bases], runs: 0, scorers: [] };
      const loaded = Boolean(runnerOnFirst && runnerOnSecond && runnerOnThird);
      // Forced runners must advance; the runner on third scores only if forced or if he
      // beats the throw home, and the runner on second moves up only into an empty base.
      const thirdScores =
        Boolean(runnerOnThird) &&
        (loaded || random() < AT_BAT_BALANCE.baseRunning.scoreFromThirdOnGroundOut);
      const thirdAfter = thirdScores ? false : runnerOnThird;
      const secondAdvances =
        Boolean(runnerOnSecond) &&
        !thirdAfter &&
        (Boolean(runnerOnFirst) ||
          random() < AT_BAT_BALANCE.baseRunning.advanceFromSecondOnGroundOut);
      const scorer = thirdScores ? asPlayer(runnerOnThird) : null;
      const scored = { runs: scorer ? 1 : 0, scorers: scorer ? [scorer] : [] };
      // A fielder's choice: the batter is safe at first and the lead runner is out.
      if (forceOutAt === 'third' && runnerOnFirst && runnerOnSecond)
        return { bases: [batter, runnerOnFirst, thirdAfter], ...scored };
      if (forceOutAt === 'second' && runnerOnFirst)
        return {
          bases: [
            batter,
            secondAdvances ? false : runnerOnSecond,
            secondAdvances ? runnerOnSecond : thirdAfter,
          ],
          ...scored,
        };
      return {
        bases: [
          false,
          runnerOnFirst || (secondAdvances ? false : runnerOnSecond),
          secondAdvances ? runnerOnSecond : thirdAfter,
        ],
        ...scored,
      };
    }
    case 'FO': {
      // Only a ball caught in the outfield lets the runner on third tag up; an infield
      // pop-up holds him.
      const scores =
        battedBall !== 'popup' &&
        Boolean(runnerOnThird) &&
        outs < 2 &&
        random() < AT_BAT_BALANCE.baseRunning.scoreFromThirdOnFlyOut;
      const scorer = scores ? asPlayer(runnerOnThird) : null;
      return {
        bases: [runnerOnFirst, runnerOnSecond, scores ? false : runnerOnThird],
        runs: scorer ? 1 : 0,
        scorers: scorer ? [scorer] : [],
      };
    }
    case 'SF': {
      // Scored as a sacrifice fly only because a run came home; the runner tags from third.
      const scorer = outs < 2 ? asPlayer(runnerOnThird) : null;
      return {
        bases: [runnerOnFirst, runnerOnSecond, scorer ? false : runnerOnThird],
        runs: scorer ? 1 : 0,
        scorers: scorer ? [scorer] : [],
      };
    }
    case 'SH':
      // The batter is retired at first; each existing runner moves up one base.
      return {
        bases: [false, runnerOnFirst, runnerOnSecond || runnerOnThird],
        runs: 0,
        scorers: [],
      };
    case 'DP': {
      // Batter and the runner from first are out. With nobody out the runner on third can
      // still score (a run, but no RBI); the runner on second moves up into an empty third.
      const thirdScores =
        outs === 0 &&
        Boolean(runnerOnThird) &&
        random() < AT_BAT_BALANCE.baseRunning.scoreFromThirdOnGroundOut;
      const scorer = thirdScores ? asPlayer(runnerOnThird) : null;
      const thirdAfter = thirdScores ? false : runnerOnThird;
      return {
        bases: [false, thirdAfter ? runnerOnSecond : false, thirdAfter || runnerOnSecond],
        runs: scorer ? 1 : 0,
        scorers: scorer ? [scorer] : [],
      };
    }
    default:
      return { bases: [...bases], runs: 0, scorers: [] };
  }
}

/** What the result code alone cannot say about a play, for its description. */
export interface PlayDescriptionDetail {
  /** Who handled the ball (投手, 遊撃手 …); names the fielder charged with an error. */
  fieldingSlot?: string;
  /** The lead runner was forced out here while the batter reached first. */
  forceOutAt?: 'second' | 'third';
  /** A sacrifice bunt attempt that failed. */
  failedBunt?: boolean;
  /** Runs that scored on the play. Those not credited as RBI (on an error or a double play)
   * are still named, so the play-by-play never shows the score change without a cause. */
  runs?: number;
}

const FORCE_OUT_LABEL = { second: '二塁封殺', third: '三塁封殺' } as const;

export function buildDesc(
  batterName: string,
  result: PlateAppearanceResult,
  direction: string | null,
  rbi: number,
  detail: PlayDescriptionDetail = {},
): string {
  const runsText = rbi > 0 ? `で${rbi}点` : '';
  const runsWithoutRbi = Math.max(0, (detail.runs ?? 0) - rbi);
  if (detail.failedBunt)
    return `${batterName}、送りバント失敗（${detail.forceOutAt ? FORCE_OUT_LABEL[detail.forceOutAt] : (direction ?? '小飛')}）`;
  if (detail.forceOutAt && (result === 'GO' || result === 'FO'))
    return `${batterName}、${direction}${runsText}（${FORCE_OUT_LABEL[detail.forceOutAt]}）`;
  if (result === 'K') return `${batterName}、三振`;
  // With the bases loaded the walk forces a run in (押し出し).
  if (result === 'BB')
    return rbi > 0 ? `${batterName}、押し出し四球で${rbi}点` : `${batterName}、四球`;
  if (result === 'HBP')
    return rbi > 0 ? `${batterName}、押し出し死球で${rbi}点` : `${batterName}、死球`;
  if (result === 'HR') return `${batterName}、${direction}本塁打${rbi > 1 ? `（${rbi}ラン）` : ''}`;
  if (result === '3B') return `${batterName}、${direction}三塁打${rbi > 0 ? `で${rbi}点` : ''}`;
  if (result === '2B') return `${batterName}、${direction}二塁打${rbi > 0 ? `で${rbi}点` : ''}`;
  if (result === '1B') return `${batterName}、${direction}安打${rbi > 0 ? `で${rbi}点` : ''}`;
  if (result === 'SH') return `${batterName}、${direction}`;
  if (result === 'SF') return `${batterName}、${direction}で${rbi}点`;
  if (result === 'GO' || result === 'FO')
    return `${batterName}、${direction}${rbi > 0 ? `で${rbi}点` : ''}`;
  if (result === 'DP')
    return `${batterName}、${direction}併殺打${runsWithoutRbi > 0 ? `の間に${runsWithoutRbi}点` : ''}`;
  if (result === 'E') {
    const fielder =
      detail.fieldingSlot && SLOT_LABEL[detail.fieldingSlot] ? detail.fieldingSlot : '';
    const scored = runsWithoutRbi > 0 ? `（${runsWithoutRbi}点）` : '';
    return fielder
      ? `${batterName}、${fielder}の失策で出塁${scored}`
      : `${batterName}、失策で出塁${scored}`;
  }
  return batterName;
}
