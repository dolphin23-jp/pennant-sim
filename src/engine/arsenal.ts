import { ARSENAL_BALANCE } from '../data/constants';
import type { PitchDefinition, PlayerParams } from './types';

/**
 * A pitcher's repertoire as the at-bat model uses it. Every pitch counts, not only the best
 * breaking ball: a breaking ball's キレ and 変化量 make its stuff (swings and misses, weaker
 * contact), each pitch's 制球 counts toward the walks by how often it is thrown, and the
 * mix of fastballs and breaking balls decides how much of a batter's contact is his ミート直
 * and how much his ミート変. Deterministic: no random draws.
 */
export interface ArsenalProfile {
  /** The breaking stuff on the scale of a breaking ball's キレ (50 with none). */
  breakingStuff: number;
  /** How often the fastball is thrown, 0-1. */
  fastballShare: number;
  /** Control as the walks see it: the overall 制球 with each pitch's 制球 mixed in. */
  command: number;
  /** Each pitch with how often it is thrown (the shares sum to 1). */
  usage: Array<{ pitch: PitchDefinition; share: number }>;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

/** A breaking ball's stuff: its キレ and 変化量 together. */
export function pitchStuff(pitch: Pick<PitchDefinition, 'shr' | 'brk'>): number {
  return pitch.shr * ARSENAL_BALANCE.sharpnessWeight + pitch.brk * ARSENAL_BALANCE.breakWeight;
}

export function arsenalProfile(
  params: Pick<PlayerParams, 'vel' | 'ctrl' | 'pitches'>,
): ArsenalProfile {
  const config = ARSENAL_BALANCE,
    control = params.ctrl ?? 50,
    velocity = params.vel ?? 50,
    pitches = params.pitches ?? [],
    fastball = pitches.find((pitch) => pitch.type === '直球'),
    breaking = pitches.filter((pitch) => pitch.type !== '直球');
  if (!breaking.length) {
    const share = config.fastballShare.maximum;
    return {
      breakingStuff: 50,
      fastballShare: share,
      command: control,
      usage: fastball ? [{ pitch: fastball, share: 1 }] : [],
    };
  }
  const stuff = breaking.map(pitchStuff),
    best = Math.max(...stuff),
    raw = stuff.map((value) => Math.exp((value - best) / config.usageSoftness)),
    total = raw.reduce((sum, value) => sum + value, 0),
    weights = raw.map((value) => value / total),
    mixStuff = weights.reduce((sum, weight, index) => sum + weight * stuff[index]!, 0),
    // The effective number of breaking balls (1 for one pitch, n for n equal ones).
    depth = 1 / weights.reduce((sum, weight) => sum + weight * weight, 0),
    depthBonus = Math.min(config.maximumDepthBonus, (depth - 1) * config.depthBonusPerPitch),
    breakingStuff = mixStuff + depthBonus + config.stuffOffset,
    fastballShare = clamp(
      config.fastballShare.base -
        (breaking.length - 1) * config.fastballShare.perExtraBreakingBall +
        (velocity - breakingStuff) * config.fastballShare.perStuffPoint,
      config.fastballShare.minimum,
      config.fastballShare.maximum,
    ),
    breakingCommand = weights.reduce(
      (sum, weight, index) => sum + weight * breaking[index]!.ctl,
      0,
    ),
    mixCommand = fastballShare * (fastball?.ctl ?? control) + (1 - fastballShare) * breakingCommand,
    command =
      control * (1 - config.commandShare) +
      (mixCommand + config.commandOffset) * config.commandShare;
  const usage = [
    ...(fastball ? [{ pitch: fastball, share: fastballShare }] : []),
    ...breaking.map((pitch, index) => ({
      pitch,
      share: (fastball ? 1 - fastballShare : 1) * weights[index]!,
    })),
  ];
  return { breakingStuff, fastballShare: fastball ? fastballShare : 0, command, usage };
}
