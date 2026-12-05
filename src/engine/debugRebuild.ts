import { FIELD_POSITIONS } from '../data';
import { estimatedSalary } from './contracts';
import {
  buildDraftProspect,
  DRAFT_PITCHER_ROLES,
  drawDraftAge,
  drawDraftOrigin,
  drawDraftQuality,
} from './draft';
import { createPreProHistory } from './preProHistory';
import { randomChoice, seededRandom, withRandomSource } from './random';
import type {
  DraftOrigin,
  FieldPosition,
  Maturity,
  PitcherRole,
  Player,
  PotentialClass,
} from './types';

/**
 * 素材の格 as the debug panel offers it: the draft's own quality bands, the ones its scouts
 * label (素材型 and 有望株 are one band, told apart only by age: 19 or younger is 素材型).
 */
export type RookieTier = 'raw' | 'ready' | 'monster';
export const ROOKIE_TIER_LABEL: Record<RookieTier, string> = {
  raw: '素材型・有望株',
  ready: '即戦力候補',
  monster: '怪物候補',
};
/** The quality band behind each label (draft.ts prospectLabelOf). */
const TIER_BAND: Record<RookieTier, readonly [number, number]> = {
  raw: [-Infinity, 75],
  ready: [75, 90],
  monster: [90, Infinity],
};
export function rookieTierOf(quality: number): RookieTier {
  return quality >= 90 ? 'monster' : quality >= 75 ? 'ready' : 'raw';
}

/** Which way to set the player's hands: as they are, drawn afresh, or one side (両 for a batter). */
export type RookieHandChoice = 'keep' | 'reroll' | '右' | '左' | '両';

/**
 * What the user fixes for 新人として作り直す. Anything left undefined is drawn as the draft
 * draws it (おまかせ).
 */
export interface RookieRebuildSpec {
  origin?: DraftOrigin;
  age?: number;
  /** Pitcher or position player; left out, the player stays what they are. */
  isPitcher?: boolean;
  /** 'keep' keeps the position or role (when the player stays a pitcher or a position player). */
  position?: FieldPosition | PitcherRole | 'keep';
  maturity?: Maturity;
  potentialClass?: PotentialClass;
  generationalTalent?: boolean;
  tier?: RookieTier;
  hand?: RookieHandChoice;
  /** Put the player on a rookie's salary too (otherwise the contract stays as it is). */
  rookieSalary?: boolean;
}

export interface RookieRebuildContext {
  /** The debug panel's own draw: a fresh one for each 引き直し. */
  seed: number;
  /** The first season the player plays as the new rookie (this one if it is still going). */
  debutYear: number;
}

const PITCHER_ROLE_SET = new Set<string>(DRAFT_PITCHER_ROLES);
const isPitcherRole = (value: string): value is PitcherRole => PITCHER_ROLE_SET.has(value);

/** A quality from the draft's own mix for `origin`, inside the band of `tier`: the draft's
 * prospects of that label, exactly (drawn until one lands in the band). */
function qualityFor(origin: DraftOrigin, tier: RookieTier | undefined): number {
  if (!tier) return drawDraftQuality(origin);
  const [low, high] = TIER_BAND[tier];
  for (let attempt = 0; attempt < 5000; attempt += 1) {
    const quality = drawDraftQuality(origin);
    if (quality >= low && quality < high) return quality;
  }
  return tier === 'monster' ? 100 : tier === 'ready' ? 80 : 58;
}

function positionFor(current: Player, isPitcher: boolean, spec: RookieRebuildSpec) {
  const position = spec.position;
  if (position === 'keep' && isPitcher === current.isP) {
    if (isPitcher) return current.role ?? '先発';
    return (current.pos as FieldPosition | undefined) ?? randomChoice(FIELD_POSITIONS);
  }
  if (position && position !== 'keep') {
    if (isPitcher && isPitcherRole(position)) return position;
    if (!isPitcher && !isPitcherRole(position)) return position;
  }
  return isPitcher ? randomChoice([...DRAFT_PITCHER_ROLES]) : randomChoice(FIELD_POSITIONS);
}

function handsFor(current: Player, made: Player, choice: RookieHandChoice | undefined) {
  if (!choice || choice === 'reroll') return made.hand;
  if (choice === 'keep') {
    // Switching sides keeps what the player had and fills the side they never needed (a pitcher's
    // bat, a batter's throw) from the new draw.
    return { ...made.hand, ...current.hand };
  }
  if (made.isP) return { ...current.hand, th: choice === '両' ? '右' : choice };
  return { ...current.hand, bat: choice };
}

/** Fields that belong to who the player was and go when they are made again. */
const RESET_FIELDS = [
  // State.
  'injuryDays',
  'injurySeverity',
  'rehabGames',
  'fatigueUpdatedOn',
  'form',
  'postingRefused',
  'lastPitchedOn',
  'consecutivePitchingGames',
  'catcherStreak',
  '_assignedPos',
  'conversionTarget',
  // Development history.
  'growthLog',
  'mentorHistory',
  'skillLabHistory',
  // Service time.
  'faExercisedAt',
  // Abroad and foreign status: the player is remade as a domestic rookie.
  'foreignProfile',
  'signedVia',
  'mlbSeasons',
  'abroadSince',
  'homeTeam',
  'draftRound',
  // Market-only.
  'ask',
  'askYears',
  'faFrom',
  'faRank',
] as const;

const CONTRACT_FIELDS = ['extension', 'extensionRefusedYear', 'renewalEstimate'] as const;

/**
 * デバッグ：新人として作り直す. A player made again as a rookie the draft could have
 * produced: the abilities, potential, growth type, pitches, specials, aptitudes and amateur
 * career are drawn the draft's way from what `spec` fixes. The player keeps their identity
 * in the game (id, name, club, number, records and honors, followers, temperament) and,
 * unless asked otherwise, the contract; injuries, fatigue, form, growth history and service
 * time start over, and earlier 一軍 play no longer counts against the 新人王 (registeredYear).
 *
 * Every draw comes from `context.seed`, never the game's stream: rerolling as often as you
 * like leaves the season to come exactly as it was.
 */
export function rebuildAsRookie(
  current: Player,
  spec: RookieRebuildSpec,
  context: RookieRebuildContext,
): Player {
  return withRandomSource(seededRandom(context.seed), () => {
    const origin = spec.origin ?? drawDraftOrigin();
    const age = spec.age ?? drawDraftAge(origin);
    const quality = qualityFor(origin, spec.tier);
    const isPitcher = spec.isPitcher ?? current.isP;
    const position = positionFor(current, isPitcher, spec);
    // An explicit standard class rules out a 規格外素材 (which is always elite) unless the
    // talent is asked for too.
    const generationalTalent =
      spec.generationalTalent ?? (spec.potentialClass === 'standard' ? false : undefined);
    const made = buildDraftProspect(position, origin, age, quality, {
      maturity: spec.maturity,
      potentialClass: spec.potentialClass,
      generationalTalent,
      identity: { id: current.id, name: current.name },
    });

    const kept: Player = { ...current };
    for (const field of RESET_FIELDS) delete kept[field];
    if (spec.rookieSalary) for (const field of CONTRACT_FIELDS) delete kept[field];
    if (isPitcher) {
      delete kept.pos;
      delete kept.positions;
    } else {
      delete kept.role;
    }

    const rebuilt: Player = {
      ...kept,
      age: made.age,
      isP: made.isP,
      ...(made.isP ? { role: made.role } : { pos: made.pos, positions: made.positions }),
      mat: made.mat,
      hand: handsFor(current, made, spec.hand),
      p: made.p,
      pot: made.pot,
      potentialClass: made.potentialClass,
      generationalTalent: Boolean(made.generationalTalent),
      specials: made.specials,
      specialLevels: made.specialLevels,
      draftOrigin: origin,
      note: made.note,
      fatigue: 0,
      awakeCount: 0,
      seasonAwakenDone: false,
      serviceYears: 0,
      registeredYear: context.debutYear,
      rookieSeason: true,
      growthLog: [],
    };
    rebuilt.preProHistory = createPreProHistory(rebuilt, {
      entryYear: context.debutYear,
      origin,
      entryAge: made.age,
      prospectQuality: quality,
      variant: context.seed,
    });
    if (spec.rookieSalary) {
      rebuilt.salary = estimatedSalary(rebuilt);
      rebuilt.contractYears = 0;
    }
    return rebuilt;
  });
}
