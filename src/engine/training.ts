import type { Player, PlayerParams, TeamKey, Teams, TrainPolicyId } from './types';

/**
 * 練習方針: a training focus for the yearly offseason growth. The focus abilities grow
 * faster and every other ability grows a little slower, so a policy shapes the player
 * rather than handing out free OVR. Neither side touches decline: once a player is past
 * his peak (or an ability sits at its ceiling) the policy has nothing to work on.
 * CPU clubs keep everyone on 'balanced', which leaves growth exactly as it was.
 */
export const TRAINING_POLICY_BALANCE = {
  /** Extra share of positive growth for the abilities a policy focuses on. */
  focusGrowthBonus: 0.3,
  /** Multiplier on positive growth of every other ability under a non-balanced policy. */
  otherGrowthMultiplier: 0.9,
} as const;

interface TrainPolicyDefinition {
  /** Which side of the ball the policy is for. */
  forPitcher: boolean;
  focus: Array<keyof PlayerParams>;
}

const POLICY_DEFINITIONS: Record<Exclude<TrainPolicyId, 'balanced'>, TrainPolicyDefinition> = {
  power: { forPitcher: false, focus: ['pw'] },
  contact: { forPitcher: false, focus: ['cf', 'cb'] },
  speed: { forPitcher: false, focus: ['sp'] },
  defense: { forPitcher: false, focus: ['df', 'arm'] },
  velocity: { forPitcher: true, focus: ['vel'] },
  control: { forPitcher: true, focus: ['ctrl'] },
  stamina_t: { forPitcher: true, focus: ['stam'] },
};

/** The choices offered for a fielder or a pitcher, 'balanced' first. */
export const FIELDER_TRAIN_POLICIES: readonly TrainPolicyId[] = [
  'balanced',
  'power',
  'contact',
  'speed',
  'defense',
];
export const PITCHER_TRAIN_POLICIES: readonly TrainPolicyId[] = [
  'balanced',
  'velocity',
  'control',
  'stamina_t',
];

/** Short labels for the policy picker and notices. */
export const TRAIN_POLICY_LABEL: Record<TrainPolicyId, string> = {
  balanced: 'バランス',
  power: '長打力',
  contact: 'ミート',
  speed: '走力',
  defense: '守備',
  velocity: '球速',
  control: '制球',
  stamina_t: 'スタミナ',
};

/** Ability names as the player detail shows them, for the focus of each policy. */
export const TRAINING_FOCUS_LABEL: Partial<Record<keyof PlayerParams, string>> = {
  pw: '長打力',
  cf: '直球対応',
  cb: '変化球対応',
  sp: '走力',
  df: '守備力',
  arm: '肩力',
  vel: '球速',
  ctrl: '制球',
  stam: 'スタミナ',
};

export const trainPoliciesFor = (isPitcher: boolean): readonly TrainPolicyId[] =>
  isPitcher ? PITCHER_TRAIN_POLICIES : FIELDER_TRAIN_POLICIES;

function definitionOf(policy: unknown): TrainPolicyDefinition | undefined {
  return typeof policy === 'string' &&
    Object.prototype.hasOwnProperty.call(POLICY_DEFINITIONS, policy)
    ? POLICY_DEFINITIONS[policy as Exclude<TrainPolicyId, 'balanced'>]
    : undefined;
}

/** A known policy that suits the player's side of the ball; anything else (an unknown
 * value from an old or edited save, or a pitching focus on a fielder) reads as 'balanced'. */
export function normalizedTrainPolicy(policy: unknown, isPitcher: boolean): TrainPolicyId {
  if (policy === 'balanced') return 'balanced';
  const definition = definitionOf(policy);
  return definition && definition.forPitcher === isPitcher ? (policy as TrainPolicyId) : 'balanced';
}

/** The abilities the player's current policy focuses on; empty under 'balanced'. */
export function trainingFocus(
  player: Pick<Player, 'isP' | 'trainPolicy'>,
): ReadonlyArray<keyof PlayerParams> {
  const definition = definitionOf(player.trainPolicy);
  return definition && definition.forPitcher === player.isP ? definition.focus : [];
}

/** The focus abilities of a policy, whoever holds it (for labels). */
export function trainPolicyFocus(policy: TrainPolicyId): ReadonlyArray<keyof PlayerParams> {
  return definitionOf(policy)?.focus ?? [];
}

/**
 * Applies the policy to one ability's development growth. Growth that is not positive
 * (decline, or a rating above its ceiling settling back) is returned untouched, and so is
 * everything under 'balanced', so the default path is bit-for-bit the old one.
 */
export function withTrainingFocus(
  focus: ReadonlyArray<keyof PlayerParams>,
  parameter: keyof PlayerParams,
  growth: number,
): number {
  if (!focus.length || !(growth > 0)) return growth;
  return focus.includes(parameter)
    ? growth * (1 + TRAINING_POLICY_BALANCE.focusGrowthBonus)
    : growth * TRAINING_POLICY_BALANCE.otherGrowthMultiplier;
}

/** The player on the default regime (the same object when he already is). */
export function withBalancedTraining(player: Player): Player {
  return player.trainPolicy === 'balanced' ? player : { ...player, trainPolicy: 'balanced' };
}

/**
 * A 練習方針 is the user's club's call: a player who leaves the club (traded, signed
 * elsewhere, gone to MLB) goes back to 'balanced', so CPU clubs never train to a policy
 * the user chose. Clubs whose players are all balanced come back unchanged.
 */
export function withTrainingPoliciesOnlyAt(teams: Teams, clubKey: TeamKey): Teams {
  let changed = false;
  const next = { ...teams };
  const focused = (players: Player[]) =>
    players.some((player) => player.trainPolicy !== 'balanced');
  for (const teamKey of Object.keys(teams) as TeamKey[]) {
    const team = teams[teamKey];
    if (teamKey === clubKey || !team) continue;
    if (!focused(team.pitchers) && !focused(team.fielders)) continue;
    changed = true;
    next[teamKey] = {
      ...team,
      pitchers: team.pitchers.map(withBalancedTraining),
      fielders: team.fielders.map(withBalancedTraining),
    };
  }
  return changed ? next : teams;
}
