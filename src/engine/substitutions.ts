import { FIELDER_FATIGUE_BALANCE, FOREIGN_PLAYER_BALANCE, SUBSTITUTION_BALANCE } from '../data';
import { fielderDefenseScore } from './fielding';
import { foreignPerformanceMultiplier, isForeignPlayer } from './foreign';
import { formOf } from './form';
import { aptitudeFor, designatedHitterScore } from './ratings';
import type { BenchTactic } from './tactics';
import type {
  BaseState,
  FieldPosition,
  GameState,
  GameSubstitution,
  ManagementDecision,
  Player,
  Side,
  SubstitutionKind,
} from './types';

/**
 * The bench in a game: pinch hitters, pinch runners and defensive replacements. Every choice
 * here is made from the game as it stands (no random draw), so a game replayed from the same
 * seed makes the same moves. A player who leaves the game does not come back, the designated
 * hitter stays the designated hitter, and a catcher is always left to go behind the plate.
 */

const BALANCE = SUBSTITUTION_BALANCE;

/** Where a lineup entry plays: the designated hitter or a field position. */
export function lineupPosition(player: Player): FieldPosition | 'DH' {
  return player._isDH ? 'DH' : (player._assignedPos ?? player.pos ?? '左翼手');
}

const substitutionsOf = (gameState: GameState, side: Side): GameSubstitution[] =>
  (gameState.substitutions ?? []).filter((substitution) => substitution.side === side);

/** Everyone who has played for `side` in this game, in it still or replaced. */
function enteredIds(gameState: GameState, side: Side): Set<string> {
  const ids = new Set(
    (gameState.startingLineups?.[side] ?? gameState.lineups[side]).map((player) => player.id),
  );
  for (const substitution of substitutionsOf(gameState, side)) ids.add(substitution.inId);
  return ids;
}

/** The 一軍 position players who are fit and have not played in this game yet. */
export function benchPlayers(gameState: GameState, side: Side): Player[] {
  const entered = enteredIds(gameState, side);
  return gameState.teams[side].fielders.filter(
    (player) =>
      player.activeRoster !== false && (player.injuryDays ?? 0) <= 0 && !entered.has(player.id),
  );
}

const canCatch = (player: Player): boolean =>
  player.pos === '捕手' || aptitudeFor(player, '捕手') >= BALANCE.catcherAptitude;

/** Whether `incoming` can replace `outgoing` without breaking the limit on foreign players
 * in the game at once. */
function foreignRoom(lineup: readonly Player[], outgoing: Player, incoming: Player): boolean {
  if (!isForeignPlayer(incoming) || isForeignPlayer(outgoing)) return true;
  return lineup.filter(isForeignPlayer).length < FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit;
}

/** Taking `outgoing` out for `incoming` still leaves a catcher: `outgoing` was not catching,
 * the substitute can catch, or someone else on the bench can. */
function keepsCatcher(outgoing: Player, incoming: Player, bench: readonly Player[]): boolean {
  if (lineupPosition(outgoing) !== '捕手') return true;
  return (
    canCatch(incoming) || bench.some((player) => player.id !== incoming.id && canCatch(player))
  );
}

const hasPlatoonEdge = (batter: Player, pitcher: Player): boolean => {
  const batterHand = batter.hand?.bat ?? '右';
  return batterHand === '両' || batterHand !== (pitcher.hand?.th ?? '右');
};

/** A hitter's worth against this pitcher on the designated-hitter scale, with the platoon
 * edge, form and the tiredness of a player who has been playing every day. */
export function pinchHitValue(batter: Player, pitcher: Player): number {
  const rule = BALANCE.pinchHitter;
  return (
    designatedHitterScore(batter) * foreignPerformanceMultiplier(batter) +
    (hasPlatoonEdge(batter, pitcher) ? rule.platoonValue : -rule.platoonValue) +
    formOf(batter) * rule.formValue -
    Math.max(0, (batter.fatigue ?? 0) - FIELDER_FATIGUE_BALANCE.effectFrom) * rule.fatiguePerPoint
  );
}

/** A substitution and the manager's reason, for the play-by-play. */
export interface SubstitutionMove {
  slot: number;
  incoming: Player;
  kind: SubstitutionKind;
  reason: string;
}

const HAND_NAME = { 右: '右', 左: '左', 両: '両打ち' } as const;

/**
 * Whether to send up a pinch hitter for the batter due up in `slot`, and whom: late in a
 * game that can still be won or tied, the bench bat who is clearly better against this
 * pitcher (the platoon edge counts), above all with a runner in scoring position.
 */
export function choosePinchHitter(
  gameState: GameState,
  side: Side,
  slot: number,
  pitcher: Player,
  situation: { inning: number; lead: number; bases: BaseState },
  tactic: BenchTactic,
): SubstitutionMove | null {
  const rule = BALANCE.pinchHitter;
  if (tactic === 'none' || situation.inning < rule.fromInning) return null;
  if (situation.lead < rule.minimumLead || situation.lead > rule.maximumLead) return null;
  const used = substitutionsOf(gameState, side).filter((entry) => entry.kind === 'pinchHitter');
  if (used.length >= rule.maximumPerGame[tactic]) return null;
  const lineup = gameState.lineups[side];
  const batter = lineup[slot];
  if (!batter) return null;
  const bench = benchPlayers(gameState, side);
  const scoringPosition = Boolean(situation.bases[1] || situation.bases[2]);
  const margin = rule.margin[tactic] - (scoringPosition ? rule.scoringPositionRelief : 0);
  const batterValue = pinchHitValue(batter, pitcher);
  let best: { player: Player; value: number } | null = null;
  for (const candidate of bench) {
    if (!keepsCatcher(batter, candidate, bench) || !foreignRoom(lineup, batter, candidate))
      continue;
    const value = pinchHitValue(candidate, pitcher);
    if (!best || value > best.value) best = { player: candidate, value };
  }
  if (!best || best.value - batterValue < margin) return null;
  const pitcherHand = pitcher.hand?.th ?? '右';
  const incomingHand = best.player.hand?.bat ?? '右';
  const why =
    hasPlatoonEdge(best.player, pitcher) && !hasPlatoonEdge(batter, pitcher)
      ? `${pitcherHand}投手に${HAND_NAME[incomingHand]}の代打`
      : scoringPosition
        ? '得点圏で打力のある代打'
        : '打力で上回る代打';
  return {
    slot,
    incoming: best.player,
    kind: 'pinchHitter',
    reason: `${batter.name}に代えて（${why}）`,
  };
}

/** The bench players who could bat for the player in `slot` now (for the 采配 panel),
 * the best against this pitcher first. */
export function pinchHitCandidates(
  gameState: GameState,
  side: Side,
  slot: number,
  pitcher: Player,
): Player[] {
  const lineup = gameState.lineups[side];
  const batter = lineup[slot];
  if (!batter) return [];
  const bench = benchPlayers(gameState, side);
  return bench
    .filter(
      (candidate) =>
        keepsCatcher(batter, candidate, bench) && foreignRoom(lineup, batter, candidate),
    )
    .sort((first, second) => pinchHitValue(second, pitcher) - pinchHitValue(first, pitcher));
}

/** The user's pinch hitter for the batter in `slot`, when that player can bat for them. */
export function managerPinchHitter(
  gameState: GameState,
  side: Side,
  slot: number,
  pitcher: Player,
  playerId: string,
  reason: string,
): SubstitutionMove | null {
  const batter = gameState.lineups[side][slot];
  const incoming = pinchHitCandidates(gameState, side, slot, pitcher).find(
    (candidate) => candidate.id === playerId,
  );
  if (!batter || !incoming) return null;
  return {
    slot,
    incoming,
    kind: 'pinchHitter',
    reason: `${batter.name}に代えて（${reason}）`,
  };
}

/**
 * Whether to run for a slow runner whose run matters (the tying or go-ahead run, or the one
 * that would put the game further out of reach), and whom: the fastest bench player clearly
 * quicker than the runner.
 */
export function choosePinchRunner(
  gameState: GameState,
  side: Side,
  bases: BaseState,
  situation: { inning: number; lead: number },
  tactic: BenchTactic,
): (SubstitutionMove & { base: 0 | 1 | 2 }) | null {
  const rule = BALANCE.pinchRunner;
  if (tactic === 'none' || situation.inning < rule.fromInning) return null;
  if (situation.lead < rule.minimumLead || situation.lead > rule.maximumLead) return null;
  const used = substitutionsOf(gameState, side).filter((entry) => entry.kind === 'pinchRunner');
  if (used.length >= rule.maximumPerGame[tactic]) return null;
  const lineup = gameState.lineups[side];
  // The runs that tie and win it (or the first insurance run when ahead) are the ones worth
  // a pinch runner: the lead runner first.
  const runnersThatMatter = Math.max(1, 1 - situation.lead);
  const bench = benchPlayers(gameState, side);
  let rank = 0;
  for (const base of [2, 1, 0] as const) {
    const runner = bases[base];
    if (typeof runner !== 'object') continue;
    rank += 1;
    if (rank > runnersThatMatter) break;
    // Third base is a sacrifice fly or a ground ball away whatever the runner's speed; a pinch
    // runner is for first and second.
    if (base === 2) continue;
    const speed = runner.p.sp ?? 50;
    if (speed > rule.maximumRunnerSpeed) continue;
    const slot = lineup.findIndex((player) => player.id === runner.id);
    if (slot < 0) continue;
    const needed = Math.max(rule.minimumSpeed, speed + rule.speedMargin[tactic]);
    const candidate = bench
      .filter(
        (player) =>
          (player.p.sp ?? 50) >= needed &&
          keepsCatcher(runner, player, bench) &&
          foreignRoom(lineup, runner, player),
      )
      .sort((first, second) => (second.p.sp ?? 50) - (first.p.sp ?? 50))[0];
    if (!candidate) continue;
    return {
      base,
      slot,
      incoming: candidate,
      kind: 'pinchRunner',
      reason: `${runner.name}に代えて（俊足・走力${candidate.p.sp ?? 50}）`,
    };
  }
  return null;
}

/** The bench player best at `position` with at least `minimumAptitude` there. */
function bestFielderFor(
  bench: readonly Player[],
  lineup: readonly Player[],
  outgoing: Player,
  position: FieldPosition,
  minimumAptitude: number,
): Player | undefined {
  return bench
    .filter(
      (player) =>
        (position === '捕手'
          ? canCatch(player)
          : aptitudeFor(player, position) >= minimumAptitude) &&
        foreignRoom(lineup, outgoing, player),
    )
    .sort(
      (first, second) =>
        fielderDefenseScore(second, position) - fielderDefenseScore(first, position),
    )[0];
}

/**
 * Before a side takes the field: a pinch hitter or runner still in the game takes over the
 * position of the player replaced when able to play it, or a bench player who can comes in
 * instead; then, late with a small lead, the weakest glove may make way for a better one.
 */
export function chooseDefensiveMoves(
  gameState: GameState,
  side: Side,
  situation: { inning: number; lead: number },
  tactic: BenchTactic,
): SubstitutionMove[] {
  const moves: SubstitutionMove[] = [];
  const lineup = gameState.lineups[side];
  const subs = substitutionsOf(gameState, side);
  const pinchIds = new Set(
    subs.filter((entry) => entry.kind !== 'defensive').map((entry) => entry.inId),
  );
  // A pinch hitter or runner not yet placed in the field.
  for (const entry of subs) {
    if (entry.kind === 'defensive' || entry.position !== null || entry.vacated === 'DH') continue;
    const occupant = lineup[entry.slot];
    if (!occupant || occupant.id !== entry.inId) continue;
    const position = entry.vacated;
    const staysIn =
      position === '捕手'
        ? canCatch(occupant)
        : occupant.pos === position ||
          aptitudeFor(occupant, position) >= BALANCE.stayInFieldAptitude;
    if (staysIn) {
      entry.position = position;
      continue;
    }
    const bench = benchPlayers(gameState, side).filter(
      (player) => !moves.some((move) => move.incoming.id === player.id),
    );
    const replacement = bestFielderFor(
      bench,
      lineup,
      occupant,
      position,
      BALANCE.stayInFieldAptitude,
    );
    if (!replacement) {
      // Nobody who can play it is left: the substitute plays it anyway.
      entry.position = position;
      continue;
    }
    moves.push({
      slot: entry.slot,
      incoming: replacement,
      kind: 'defensive',
      reason: `${occupant.name}に代わって${position}へ`,
    });
  }
  const rule = BALANCE.defensive;
  if (
    tactic === 'none' ||
    situation.inning < rule.fromInning ||
    situation.lead < rule.minimumLead ||
    situation.lead > rule.maximumLead
  )
    return moves;
  const chosen = subs.filter(
    (entry) => entry.kind === 'defensive' && !pinchIds.has(entry.outId),
  ).length;
  if (chosen >= rule.maximumPerGame[tactic]) return moves;
  const bench = benchPlayers(gameState, side).filter(
    (player) => !moves.some((move) => move.incoming.id === player.id),
  );
  let best: { move: SubstitutionMove; gain: number } | null = null;
  lineup.forEach((occupant, slot) => {
    if (occupant._isDH || moves.some((move) => move.slot === slot)) return;
    if (pinchIds.has(occupant.id)) return;
    const position = lineupPosition(occupant) as FieldPosition;
    const replacement = bestFielderFor(bench, lineup, occupant, position, rule.minimumAptitude);
    if (!replacement) return;
    const gain =
      fielderDefenseScore(replacement, position) - fielderDefenseScore(occupant, position);
    if (gain < rule.margin[tactic] || (best && gain <= best.gain)) return;
    best = {
      gain,
      move: {
        slot,
        incoming: replacement,
        kind: 'defensive',
        reason: `守備固め：${occupant.name}に代えて${position}の守備を強化`,
      },
    };
  });
  if (best) moves.push((best as { move: SubstitutionMove }).move);
  return moves;
}

/**
 * Put `move.incoming` into the lineup in place of whoever is in `move.slot`, and record it.
 * A pinch hitter or runner takes over the outgoing player's position for now (the place in
 * the field is settled when that side next takes the field); a defensive replacement plays it.
 */
export function makeSubstitution(
  gameState: GameState,
  side: Side,
  move: SubstitutionMove,
  timing: { inning: number; isBot: boolean },
  decision: Omit<
    ManagementDecision,
    'teamKey' | 'type' | 'playerId' | 'playerName' | 'attempted' | 'reason'
  >,
): Player {
  const lineup = gameState.lineups[side];
  const outgoing = lineup[move.slot]!;
  const vacated = lineupPosition(outgoing);
  const entering: Player = {
    ...move.incoming,
    _assignedPos: vacated === 'DH' ? undefined : vacated,
    _isDH: vacated === 'DH' ? true : undefined,
  };
  lineup[move.slot] = entering;
  (gameState.substitutions ??= []).push({
    side,
    inning: timing.inning,
    isBot: timing.isBot,
    kind: move.kind,
    slot: move.slot,
    inId: entering.id,
    inName: entering.name,
    outId: outgoing.id,
    outName: outgoing.name,
    position: move.kind === 'defensive' || vacated === 'DH' ? vacated : null,
    vacated,
  });
  gameState.managementLog?.push({
    ...decision,
    teamKey: gameState.teams[side].key,
    type:
      move.kind === 'pinchHitter'
        ? 'pinchHitter'
        : move.kind === 'pinchRunner'
          ? 'pinchRunner'
          : 'defensiveSub',
    playerId: entering.id,
    playerName: entering.name,
    attempted: true,
    reason: move.reason,
  });
  return entering;
}
