import { AT_BAT_BALANCE, PITCHER_USAGE_BALANCE } from '../data';
import {
  lineupHitterValue,
  sacrificeBuntDecision,
  sacrificeBuntSuccessRate,
  stealAttemptRate,
  stealDecisionReason,
  stealSuccessRate,
  stealThrowingErrorChance,
  stealThirdAttemptRate,
  stealThirdSuccessRate,
  strategicBestLineup,
  strategyForTeam,
  repairLineup,
  strategicPitcherOrder,
  strategicPitcherPlan,
  type TeamStrategy,
} from './aiStrategy';
import { advBases, buildDesc, simAB } from './atBat';
import { applyPostGamePlayerEvents } from './playerEvents';
import { resolveClosers, resolveStarterRotation, type PitcherPlanInput } from './pitcherPlan';
import { formLevel, formLevelsOf, formOf, updateTeamForm } from './form';
import {
  applyFielderWorkloads,
  applyPitcherWorkloads,
  bullpenSelectionScore,
  isPitcherSelectable,
  prepareTeamPitchersForGame,
} from './pitcherUsage';
import { clamp, random, randomChoice, randomInt } from './random';
import { effectiveOVR, masteryFromAccum } from './ratings';
import {
  batterRunnerResponsibility,
  progressiveScoringEvents,
  type RunnerResponsibility,
} from './scoring';
import { specialLevel } from './specials';
import {
  AUTO_CHOICE,
  choiceFor,
  isBattingMoment,
  isFieldingMoment,
  managerRule,
  MANAGER_REASON,
  type GameManager,
  type ManagerFrequency,
} from './managerMode';
import {
  chooseDefensiveMoves,
  choosePinchHitter,
  choosePinchRunner,
  lineupPosition,
  makeSubstitution,
  managerPinchHitter,
  pinchHitCandidates,
} from './substitutions';
import {
  decidedByTactic,
  normalizeTeamTactics,
  starterTacticRules,
  TACTIC_REASON,
  type BenchTactic,
  type CloserTactic,
  type StarterTacticRules,
  type TeamTactics,
} from './tactics';
import type {
  AccumulatedStats,
  AtBatLogEntry,
  BaseState,
  BattedBallType,
  FieldPosition,
  GameState,
  HalfInningResult,
  ManagementDecision,
  FormLevel,
  ManagerChoice,
  ManagerMoment,
  PlateAppearanceResult,
  Player,
  ScoredRun,
  Score,
  Side,
  Team,
  TeamKey,
  Teams,
} from './types';
const teamKeyForSide = (gameState: GameState, side: Side): TeamKey => gameState.teams[side].key;
const HIT_RESULTS: ReadonlySet<string> = new Set(['1B', '2B', '3B', 'HR']);

/** Every game permanently uses a DH. Normalise old/custom ninth-fielder saves here. */
function normalizeDesignatedHitter(lineup: Player[]): Player[] {
  const selected = lineup.slice(0, 9).map((player) => ({ ...player }));
  const alreadyMarked = selected.find((player) => player._isDH);
  if (alreadyMarked) {
    return selected.map((player) =>
      player.id === alreadyMarked.id
        ? { ...player, _assignedPos: undefined, _isDH: true }
        : { ...player, _isDH: undefined },
    );
  }
  const byPosition = new Map<FieldPosition, Player>();
  let dhId: string | null = null;
  for (const player of selected) {
    const position = player._assignedPos ?? player.pos;
    if (!position) continue;
    const incumbent = byPosition.get(position);
    if (!incumbent) {
      byPosition.set(position, player);
      continue;
    }
    dhId =
      effectiveOVR(incumbent, position) >= effectiveOVR(player, position)
        ? player.id
        : incumbent.id;
    break;
  }
  const resolvedDhId = dhId ?? selected[selected.length - 1]?.id ?? null;
  return selected.map((player) =>
    player.id === resolvedDhId
      ? { ...player, _assignedPos: undefined, _isDH: true }
      : { ...player, _isDH: undefined },
  );
}

function resolveLineup(
  team: Team,
  supplied?: Player[] | null,
  allowCatcherRest = false,
  restDay = false,
): Player[] {
  if (supplied === null || supplied === undefined)
    return normalizeDesignatedHitter(strategicBestLineup(team, undefined, { restDay }).lineup);
  // The manager's order, with anyone hurt, sent down or gone replaced one for one (and a
  // tired regular given the day off, as the CPU does).
  return normalizeDesignatedHitter(
    repairLineup(team, supplied, { allowCatcherRest, restDay }).lineup,
  );
}
interface HalfInningManagement {
  battingStrategy: TeamStrategy;
  fieldingStrategy: TeamStrategy;
  closerPriority: string[];
  bullpenPriority: string[];
  /** The user's 作戦方針 for whichever side is the user's club; CPU sides leave it out. */
  battingTactics?: TeamTactics | null;
  fieldingTactics?: TeamTactics | null;
  /** How freely each side uses its bench (pinch hitters and runners for the batting side,
   * defensive replacements for the fielding side). Left out, nobody comes off the bench:
   * the All-Star game makes its own changes. */
  battingBench?: BenchTactic;
  fieldingBench?: BenchTactic;
  /** The user's calls at the 勝負所, in a game the user manages (采配モード). */
  manager?: GameManager | null;
}

function orderByPriority(
  players: Player[],
  priority: string[],
  fallback: Map<string, number>,
): Player[] {
  const priorityIndex = new Map(priority.map((playerId, index) => [playerId, index]));
  return [...players].sort((first, second) => {
    const firstIndex = priorityIndex.get(first.id);
    const secondIndex = priorityIndex.get(second.id);
    if (firstIndex !== undefined || secondIndex !== undefined)
      return (firstIndex ?? Number.MAX_SAFE_INTEGER) - (secondIndex ?? Number.MAX_SAFE_INTEGER);
    return (
      (fallback.get(second.id) ?? bullpenSelectionScore(second)) -
      (fallback.get(first.id) ?? bullpenSelectionScore(first))
    );
  });
}

/** Start a new outing record for a pitcher taking the mound. */
/**
 * How much of the pitcher's stamina is left after `pitches` in this game, 20-100 (%): what
 * the at-bat model reads, and the live viewer's at-bat card shows.
 */
export function staminaLeft(pitcher: Player, pitches: number): number {
  return clamp(
    100 -
      (pitches /
        Math.max(
          1,
          // 疲れにくい stretches how many pitches a given stamina rating is worth.
          pitcher.p.stam *
            1.5 *
            (1 + specialLevel(pitcher, 'tough') * AT_BAT_BALANCE.specials.toughPerLevel),
        )) *
        100,
    20,
    100,
  );
}

export function openAppearance(
  gameState: GameState,
  side: Side,
  pitcher: Player,
  inning: number,
  enteredOuts: number,
  enteredRunners: number,
  // Mid-inning changes pass the live score: gameState.score only absorbs a half-inning's
  // runs after simHalf returns.
  score: Score = gameState.score,
): void {
  (gameState.appearances ??= []).push({
    pitcherId: pitcher.id,
    side,
    isStarter: pitcher.id === (side === 'home' ? gameState.starterH.id : gameState.starterA.id),
    enteredInning: inning,
    enteredOuts,
    enteredRunners,
    scoreOnEntry: { ...score },
    scoreOnExit: { ...score },
    entrySeq: gameState.scoringSequence?.length ?? 0,
    outsRecorded: 0,
    runsCharged: 0,
  });
}

/** The outing a pitcher is currently in, if he has not yet been replaced. */
function openAppearanceFor(gameState: GameState, pitcherId: string) {
  const records = gameState.appearances ?? [];
  for (let index = records.length - 1; index >= 0; index -= 1) {
    if (records[index]!.pitcherId === pitcherId) return records[index];
  }
  return undefined;
}

/** Stamp the score a pitcher left with, for the lead-preserved rules. */
export function closeAppearance(
  gameState: GameState,
  side: Side,
  score: Score = gameState.score,
): void {
  const records = gameState.appearances ?? [];
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index]!;
    if (record.side === side) {
      record.scoreOnExit = { ...score };
      return;
    }
  }
}

export function simHalf(
  gameState: GameState,
  battingSide: Side,
  inning: number,
  accumulatedStats: AccumulatedStats,
  management?: HalfInningManagement,
): HalfInningResult {
  const fieldingSide: Side = battingSide === 'home' ? 'away' : 'home';
  const battingStrategy =
      management?.battingStrategy ?? strategyForTeam(gameState.teams[battingSide]),
    fieldingStrategy =
      management?.fieldingStrategy ?? strategyForTeam(gameState.teams[fieldingSide]),
    closerPriority = management?.closerPriority ?? [],
    bullpenPriority = management?.bullpenPriority ?? [],
    // Without a 作戦方針 a side plays the standard rules, which is what every CPU club does.
    stealTactic = management?.battingTactics?.steal ?? 'standard',
    buntTactic = management?.battingTactics?.bunt ?? 'standard',
    fieldingTactics = management?.fieldingTactics ?? null,
    battingBench = management?.battingBench ?? 'none',
    fieldingBench = management?.fieldingBench ?? 'none',
    manager = management?.manager ?? null,
    decisionStart = (gameState.managementLog ??= []).length,
    isBot = battingSide === 'home',
    fieldingLeadAtStart =
      fieldingSide === 'home'
        ? gameState.score.home - gameState.score.away
        : gameState.score.away - gameState.score.home;
  // Before the first pitch: pinch hitters and runners left in the game take the field (or
  // make way for someone who can), and a late lead may bring in a better glove.
  for (const move of chooseDefensiveMoves(
    gameState,
    fieldingSide,
    { inning, lead: fieldingLeadAtStart },
    fieldingBench,
  ))
    makeSubstitution(
      gameState,
      fieldingSide,
      move,
      { inning: inning + 1, isBot },
      {
        inning: inning + 1,
        playIndex: 0,
        scoreDifference: fieldingLeadAtStart,
        outs: 0,
        bases: [false, false, false],
        runsAtDecision: 0,
      },
    );
  const catcher = gameState.lineups[fieldingSide].find(
      (player) => !player._isDH && (player._assignedPos === '捕手' || player.pos === '捕手'),
    ),
    catcherGameCalling = catcher
      ? (catcher.p.ld || 50) +
        specialLevel(catcher, 'ld_art') * AT_BAT_BALANCE.specials.gameCallingPerLevel
      : 50;
  // The arms in the closer slots, in priority order: the manager's choice from the whole
  // bullpen (the AI's is its best relievers), whatever role each is listed in.
  const closerOrder = resolveClosers(gameState.teams[fieldingSide], closerPriority),
    closerIds = new Set(closerOrder.map((pitcher) => pitcher.id));
  // The hits and baserunners (hits, walks, hit batsmen) a pitcher has allowed in this game,
  // in earlier half-innings and this one.
  const allowedBy = (pitcherId: string): { hits: number; baserunners: number } => {
    let hits = 0;
    let baserunners = 0;
    for (const entries of [gameState.atBatLog, atBats])
      for (const entry of entries) {
        if (entry.pitcherId !== pitcherId) continue;
        if (HIT_RESULTS.has(entry.result)) hits += 1;
        if (HIT_RESULTS.has(entry.result) || entry.result === 'BB' || entry.result === 'HBP')
          baserunners += 1;
      }
    return { hits, baserunners };
  };
  // Whether the pitcher on the mound comes out before the next batter, and for whom: the
  // AI's call. The random draw for the pitch limit is made here every time, whatever the
  // call turns out to be.
  const planPitchingChange = (): { pitcher: Player; reason: string } | null => {
    const currentPitcher = gameState.curP[fieldingSide],
      pitchCount = gameState.pc[fieldingSide],
      pitchBalance = PITCHER_USAGE_BALANCE.pitchCount,
      gameStarter = fieldingSide === 'home' ? gameState.starterH : gameState.starterA,
      isStartingPitcher = currentPitcher.id === gameStarter.id,
      isCloser = closerIds.has(currentPitcher.id);
    const baseMaximumPitchCount = isStartingPitcher
      ? Math.round(
          pitchBalance.starterBase +
            currentPitcher.p.stam * pitchBalance.starterStaminaShare +
            (random() * pitchBalance.starterVariation - pitchBalance.starterVariation / 2),
        )
      : isCloser
        ? Math.round(
            pitchBalance.closerBase +
              currentPitcher.p.stam * pitchBalance.closerStaminaShare +
              (random() * pitchBalance.closerVariation - pitchBalance.closerVariation / 2),
          )
        : Math.round(
            pitchBalance.relieverBase +
              currentPitcher.p.stam * pitchBalance.relieverStaminaShare +
              (random() * pitchBalance.relieverVariation - pitchBalance.relieverVariation / 2),
          );
    const reliefPitchBuffer = isStartingPitcher ? 0 : isCloser ? 3 : 4;
    // A lopsided game is a long man's: a reliever keeps the ball for a few innings instead of
    // the bullpen being emptied one inning at a time.
    const scoreNow = {
      home: gameState.score.home + (battingSide === 'home' ? runs : 0),
      away: gameState.score.away + (battingSide === 'away' ? runs : 0),
    };
    const blowoutLead =
      fieldingSide === 'home' ? scoreNow.home - scoreNow.away : scoreNow.away - scoreNow.home;
    const blowoutStretch =
      !isStartingPitcher && Math.abs(blowoutLead) >= pitchBalance.blowoutMargin
        ? pitchBalance.blowoutReliefStretch
        : 0;
    const runsOffStarter = isStartingPitcher
      ? (openAppearanceFor(gameState, currentPitcher.id)?.runsCharged ?? 0)
      : 0;
    // A starter throwing a no-hitter late is given extra pitches, so the bid is decided on
    // the field and he comes out only when he is clearly spent.
    const allowed = isStartingPitcher ? allowedBy(currentPitcher.id) : null;
    const noHitBid =
      isStartingPitcher && inning + 1 >= pitchBalance.noHitBid.fromInning && allowed?.hits === 0;
    // The pitch limit under a set of starter rules: the standard ones, or the user's 継投
    // setting, which moves the starter's leash (never during a no-hit bid) and early hook.
    const pitchLimit = (rules: StarterTacticRules): number => {
      // A starter being hit hard early is lifted sooner rather than left to his pitch count.
      const hook = rules.earlyHook,
        earlyHookPitches =
          inning + 1 < hook.beforeInning && runsOffStarter >= hook.minimumRuns
            ? runsOffStarter * hook.pitchesPerRun
            : 0;
      return Math.max(
        5,
        Math.round(
          baseMaximumPitchCount +
            reliefPitchBuffer +
            blowoutStretch -
            earlyHookPitches -
            (fieldingStrategy.bullpenAggression - 1) * 16 +
            (noHitBid ? pitchBalance.noHitBid.extraPitches : 0) +
            (isStartingPitcher && !noHitBid ? rules.leashPitches : 0),
        ),
      );
    };
    const starterRules = starterTacticRules(fieldingTactics?.bullpen ?? 'standard'),
      maximumPitchCount = pitchLimit(starterRules);
    const unusedBullpen = gameState.teams[fieldingSide].pitchers.filter(
      (p) =>
        p.role !== '先発' && !gameState.usedR[fieldingSide].has(p.id) && (p.injuryDays ?? 0) <= 0,
    );
    // Relief comes from the 一軍 bullpen; the farm is a last resort in a marathon game.
    const activeBullpen = unusedBullpen.filter((p) => p.activeRoster !== false);
    const bullpen = activeBullpen.length ? activeBullpen : unusedBullpen;
    const rested = bullpen.filter((pitcher) => isPitcherSelectable(pitcher));
    // With every rested arm used up, the pitcher on the mound works a little longer before
    // a tired reliever is pressed into service.
    if (
      !rested.length &&
      pitchCount <
        maximumPitchCount +
          (isStartingPitcher
            ? pitchBalance.exhaustedBullpenStretch
            : pitchBalance.exhaustedBullpenReliefStretch)
    )
      return null;
    const available =
      rested.length > 0 ? rested : bullpen.filter((pitcher) => isPitcherSelectable(pitcher, true));
    if (!available.length) return null;
    const liveScore = {
        home: gameState.score.home + (battingSide === 'home' ? runs : 0),
        away: gameState.score.away + (battingSide === 'away' ? runs : 0),
      },
      fieldingLead =
        fieldingSide === 'home' ? liveScore.home - liveScore.away : liveScore.away - liveScore.home,
      availableIds = new Set(available.map((pitcher) => pitcher.id)),
      // Today's closer is the first closer-slot arm still available. Only he is kept back for
      // the ninth; the other one works the high-leverage innings (a setup man), not the early
      // innings or a lopsided game, unless nobody else is left.
      todaysCloser = closerOrder.find((pitcher) => availableIds.has(pitcher.id)),
      relievers = available.filter((p) => p.role !== '先発' && p.id !== todaysCloser?.id),
      lowLeverageRelievers = relievers.filter((pitcher) => !closerIds.has(pitcher.id));
    const closerRank = (pitcher: Player | undefined): number => {
      const rank = pitcher ? closerOrder.findIndex((closer) => closer.id === pitcher.id) : -1;
      return rank < 0 ? closerOrder.length : rank;
    };
    // Whether the pitcher comes out now, and whether the closer is the man to bring in, under a
    // set of starter rules, a pitch limit and a closer rule.
    const callUnder = (rules: StarterTacticRules, limit: number, closerRule: CloserTactic) => {
      // The closer protects a lead (or holds a tie, unless the user saves him for leads)
      // late, not a deficit.
      const close = fieldingLead >= (closerRule === 'saveOnly' ? 1 : 0) && fieldingLead <= 3,
        // `inning` counts from 0 here: 8 is the ninth. From then on a lead of three or fewer,
        // or a tie, belongs to the closer: whoever comes in next is today's closer, including
        // when the closer himself runs out of pitches (the second closer follows him).
        lateClose = inning >= 8 && close && todaysCloser !== undefined,
        // A starter throwing a shutout or a dominant game is sent out for the inning only with
        // a reasonable pitch count (an inning's work left); once he has taken the mound for it
        // he stays while he has pitches left. A no-hitter keeps the ball until he is spent.
        dominantStart =
          runsOffStarter === 0 ||
          (runsOffStarter <= rules.dominantMaximumRuns &&
            (allowed?.baserunners ?? Number.POSITIVE_INFINITY) <= rules.dominantMaximumBaserunners),
        sentOutForInning =
          atBats.some((entry) => entry.pitcherId === currentPitcher.id) ||
          limit - pitchCount >= pitchBalance.lateStarter.pitchesForInning,
        starterKeepsBall = isStartingPitcher && (noHitBid || (dominantStart && sentOutForInning)),
        // The closer is brought in at once for anyone but a starter keeping the ball and a
        // closer ranked ahead of today's (the first closer, still with pitches left).
        forceLateCloser =
          lateClose && !starterKeepsBall && closerRank(todaysCloser) < closerRank(currentPitcher);
      return { lateClose, change: pitchCount >= limit || forceLateCloser };
    };
    const call = callUnder(starterRules, maximumPitchCount, fieldingTactics?.closer ?? 'tiedToo');
    if (!call.change) return null;
    // What the standard rules would do, to tell when the user's setting made the call.
    const standardRules = starterTacticRules('standard'),
      standardCall = fieldingTactics
        ? callUnder(standardRules, pitchLimit(standardRules), 'tiedToo')
        : call;
    const lateClose = call.lateClose;
    const strategicScores = new Map(
      strategicPitcherOrder(
        gameState.teams[fieldingSide],
        'bullpen',
        fieldingStrategy,
        accumulatedStats,
      ).map((entry) => [entry.playerId, entry.score]),
    );
    let nextPitcher: Player;
    let reason: string;
    if (lateClose) {
      nextPitcher = todaysCloser as Player;
      // What the fans are told: the score that called for the closer, not the rule.
      reason =
        closerRank(currentPitcher) < closerRank(todaysCloser)
          ? '抑えの球数が限界に達し、2人目の抑えへ'
          : fieldingLead > 0
            ? `${fieldingLead}点リードで抑えを投入`
            : '同点で抑えを投入';
    } else if (relievers.length) {
      const lowLeverage = inning < 6 || Math.abs(fieldingLead) >= 4;
      const ordered = orderByPriority(
        lowLeverage && lowLeverageRelievers.length ? lowLeverageRelievers : relievers,
        bullpenPriority,
        strategicScores,
      );
      nextPitcher = ordered[lowLeverage ? Math.min(2, ordered.length - 1) : 0] as Player;
      reason = !lowLeverage
        ? '接戦のため、ブルペンで最も信頼できる救援へ'
        : Math.abs(fieldingLead) >= 4
          ? `${Math.abs(fieldingLead)}点差のため、勝ちパターン以外の救援へ`
          : '序盤・中盤のため、勝ちパターン以外の救援へ';
    } else {
      nextPitcher = orderByPriority(available, bullpenPriority, strategicScores)[0] as Player;
      reason = '救援が手薄のため、投げられる投手を送る';
    }
    // The user's setting made the call: the standard rules would have left the pitcher in,
    // or would have brought the closer into a tie.
    if (!standardCall.change && fieldingTactics?.bullpen === 'early')
      reason = TACTIC_REASON.earlyHook;
    else if (standardCall.lateClose && !lateClose) reason = TACTIC_REASON.closerHeld;
    return { pitcher: nextPitcher, reason };
  };
  // Bring in `nextPitcher` for whoever is on the mound.
  const changePitcher = (nextPitcher: Player, reason: string): void => {
    const liveScore = {
        home: gameState.score.home + (battingSide === 'home' ? runs : 0),
        away: gameState.score.away + (battingSide === 'away' ? runs : 0),
      },
      fieldingLead =
        fieldingSide === 'home' ? liveScore.home - liveScore.away : liveScore.away - liveScore.home;
    gameState.changes.push({
      inning: inning + 1,
      isBot: battingSide === 'home',
      pitcher: nextPitcher.name,
      side: fieldingSide,
    });
    closeAppearance(gameState, fieldingSide, liveScore);
    openAppearance(
      gameState,
      fieldingSide,
      nextPitcher,
      inning + 1,
      currentOuts(),
      basesOccupied(),
      liveScore,
    );
    gameState.curP[fieldingSide] = nextPitcher;
    gameState.usedR[fieldingSide].add(nextPitcher.id);
    gameState.pc[fieldingSide] = 0;
    gameState.managementLog?.push({
      teamKey: teamKeyForSide(gameState, fieldingSide),
      inning: inning + 1,
      playIndex: atBats.length,
      type: 'pitchingChange',
      playerId: nextPitcher.id,
      playerName: nextPitcher.name,
      attempted: true,
      scoreDifference: fieldingLead,
      outs: currentOuts(),
      bases: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
      reason,
      runsAtDecision: runs,
    });
  };
  // The relievers the user can bring in: the 一軍 bullpen not yet used and fit to pitch by
  // the same rules the AI picks by (rested enough, not on a run of days in a row; a tired
  // arm only once every rested one is gone), in the order the AI rates them.
  const relieverChoices = (): Player[] => {
    const bullpen = gameState.teams[fieldingSide].pitchers.filter(
      (pitcher) =>
        pitcher.role !== '先発' &&
        pitcher.activeRoster !== false &&
        (pitcher.injuryDays ?? 0) <= 0 &&
        !gameState.usedR[fieldingSide].has(pitcher.id),
    );
    const rested = bullpen.filter((pitcher) => isPitcherSelectable(pitcher));
    const unused = rested.length
      ? rested
      : bullpen.filter((pitcher) => isPitcherSelectable(pitcher, true));
    const scores = new Map(
      strategicPitcherOrder(
        gameState.teams[fieldingSide],
        'bullpen',
        fieldingStrategy,
        accumulatedStats,
      ).map((entry) => [entry.playerId, entry.score]),
    );
    return orderByPriority(unused, bullpenPriority, scores);
  };
  const atBats: AtBatLogEntry[] = [];
  const currentOuts = (): number => outs;
  const basesOccupied = (): number => bases.filter(Boolean).length;
  // Who put each runner on base, and whether an error was responsible. A run is charged
  // to the pitcher who allowed the runner, not whoever happens to be pitching when it
  // scores, and is unearned when it would not have scored had the defence been clean.
  // `advancedOnError`: an error moved him up a base after he reached; his run is then
  // treated as unearned (an approximation of the official reconstruction).
  const runnerResponsibility = new Map<string, RunnerResponsibility>();
  // Outs the defence should have recorded but did not, because of an error. Once the
  // inning would have been over without them, every later run is unearned.
  let phantomOuts = 0;
  // The play-by-play's reason for a steal decision once the roll is made: the user's 盗塁
  // setting when it decided the roll (the standard rate would have gone the other way),
  // otherwise the game situation.
  const stealReason = (
    target: 'second' | 'third',
    roll: number,
    rate: number,
    standardRate: number,
    context: { inning: number; outs: number; scoreDifference: number },
  ): string => {
    const attempted = roll < rate;
    if (decidedByTactic(roll, rate, standardRate))
      return attempted ? TACTIC_REASON.stealAttempt : TACTIC_REASON.stealHold;
    return stealDecisionReason(target, attempted, context);
  };
  let outs = 0,
    bases: BaseState = [false, false, false],
    runs = 0;
  // The batting side's lead (negative: behind), this half-inning's runs included.
  const battingLead = (): number =>
    (battingSide === 'home'
      ? gameState.score.home - gameState.score.away
      : gameState.score.away - gameState.score.home) + runs;
  const occupied = (): [boolean, boolean, boolean] => [
    Boolean(bases[0]),
    Boolean(bases[1]),
    Boolean(bases[2]),
  ];
  const momentsThisHalf = (): number =>
    (gameState.managerMoments ?? []).filter(
      (moment) => moment.inning === inning + 1 && moment.isBot === isBot,
    ).length;
  // A 勝負所 of the user's club in a managed game: recorded with what could be done there,
  // and answered by the user's call (or left to the AI).
  const recordMoment = (
    side: 'batting' | 'fielding',
    detail: Partial<ManagerMoment> & { involved?: readonly Player[] },
  ): ManagerChoice => {
    const moments = (gameState.managerMoments ??= []);
    const index = moments.length;
    const choice = manager ? choiceFor(manager, index) : AUTO_CHOICE;
    const lineupNow = gameState.lineups[battingSide];
    const batterNow = lineupNow[gameState.batIdx[battingSide] % lineupNow.length] as Player;
    const pitcherNow = gameState.curP[fieldingSide];
    // What the panel shows of each player: the form and, in the field, the fatigue, as
    // they stand at the moment.
    const everyone = [batterNow, pitcherNow, ...(detail.involved ?? [])];
    const forms: Record<string, FormLevel> = {};
    for (const player of everyone) {
      const level = formLevel(formOf(player));
      if (level !== 'even') forms[player.id] = level;
    }
    const fatigue: Record<string, number> = {};
    if (side === 'fielding')
      for (const player of everyone)
        if (player.isP) fatigue[player.id] = Math.round(player.fatigue ?? 0);
    const recorded: Partial<ManagerMoment> & { involved?: unknown } = { ...detail };
    delete recorded.involved;
    moments.push({
      index,
      side,
      inning: inning + 1,
      isBot,
      playIndex: atBats.length,
      outs,
      bases: occupied(),
      lead: side === 'batting' ? battingLead() : -battingLead(),
      batterId: batterNow.id,
      batterName: batterNow.name,
      pitcherId: pitcherNow.id,
      pitcherName: pitcherNow.name,
      pitcherPitches: gameState.pc[fieldingSide],
      ...recorded,
      ...(Object.keys(forms).length ? { forms } : {}),
      ...(Object.keys(fatigue).length ? { fatigue } : {}),
      choice,
    });
    return choice;
  };
  while (outs < 3) {
    let pitchingPlan = planPitchingChange();
    // In the field, the user's club may keep the pitcher, bring in someone else, or walk
    // the batter.
    let intentionalWalk = false;
    if (
      manager?.side === fieldingSide &&
      momentsThisHalf() < managerRule(manager.frequency).perHalfInning &&
      isFieldingMoment(
        {
          inning,
          lead: -battingLead(),
          outs,
          bases,
          aiChange: Boolean(pitchingPlan),
        },
        manager.frequency,
      )
    ) {
      const relievers = relieverChoices();
      const choice = recordMoment('fielding', {
        involved: relievers,
        relieverIds: relievers.map((pitcher) => pitcher.id),
        aiPitcherId: pitchingPlan?.pitcher.id ?? null,
      });
      if (choice.kind === 'pitch') {
        if (choice.pitcherId === null) pitchingPlan = null;
        else {
          const chosen = relievers.find((pitcher) => pitcher.id === choice.pitcherId);
          if (chosen) pitchingPlan = { pitcher: chosen, reason: MANAGER_REASON.relieve };
        }
        intentionalWalk = choice.walk;
      }
    }
    if (pitchingPlan) changePitcher(pitchingPlan.pitcher, pitchingPlan.reason);
    const pitcher = gameState.curP[fieldingSide];
    // At bat, the user's club may let the batter hit, send up a pinch hitter, steal or bunt.
    let battingChoice: ManagerChoice = AUTO_CHOICE;
    if (
      manager?.side === battingSide &&
      momentsThisHalf() < managerRule(manager.frequency).perHalfInning &&
      isBattingMoment({ inning, lead: battingLead(), outs, bases }, manager.frequency)
    ) {
      const lineupNow = gameState.lineups[battingSide];
      const slotNow = gameState.batIdx[battingSide] % lineupNow.length;
      const aiMove = choosePinchHitter(
        gameState,
        battingSide,
        slotNow,
        pitcher,
        { inning, lead: battingLead(), bases },
        battingBench,
      );
      const candidates = pinchHitCandidates(gameState, battingSide, slotNow, pitcher);
      battingChoice = recordMoment('batting', {
        involved: candidates,
        pinchHitterIds: candidates.map((player) => player.id),
        canSteal:
          (typeof bases[0] === 'object' && !bases[1]) ||
          (!bases[0] && typeof bases[1] === 'object' && !bases[2] && outs < 2),
        canBunt: outs < 2 && !bases[2] && Boolean(bases[0] || bases[1]),
        ...(aiMove ? { aiPinchHitterId: aiMove.incoming.id } : {}),
      });
    }
    const userCalled = battingChoice.kind !== 'auto';
    // Why a steal or bunt was not tried when the user's call (or the walk) ruled it out.
    const heldReason = intentionalWalk ? MANAGER_REASON.intentionalWalk : MANAGER_REASON.hold;
    // A pinch runner for a slow runner whose run matters, before any steal is tried.
    const runnerMove = userCalled
      ? null
      : choosePinchRunner(
          gameState,
          battingSide,
          bases,
          { inning, lead: battingLead() },
          battingBench,
        );
    if (runnerMove) {
      const outgoing = bases[runnerMove.base] as Player;
      const entering = makeSubstitution(
        gameState,
        battingSide,
        runnerMove,
        { inning: inning + 1, isBot },
        {
          inning: inning + 1,
          playIndex: atBats.length,
          scoreDifference: battingLead(),
          outs,
          bases: occupied(),
          runsAtDecision: runs,
        },
      );
      const next = [...bases] as BaseState;
      next[runnerMove.base] = entering;
      bases = next;
      // The runner's run stays charged to the pitcher who let the original runner on.
      const responsibility = runnerResponsibility.get(outgoing.id);
      if (responsibility) {
        runnerResponsibility.set(entering.id, responsibility);
        runnerResponsibility.delete(outgoing.id);
      }
    }
    if (bases[0] && !bases[1]) {
      const runner = bases[0],
        runnerPlayer = typeof runner === 'object' ? runner : undefined;
      if (runnerPlayer) {
        const liveScore = {
            home: gameState.score.home + (battingSide === 'home' ? runs : 0),
            away: gameState.score.away + (battingSide === 'away' ? runs : 0),
          },
          scoreDifference =
            battingSide === 'home'
              ? liveScore.home - liveScore.away
              : liveScore.away - liveScore.home,
          stealContext = { inning: inning + 1, outs, scoreDifference },
          attemptRate = stealAttemptRate(
            runnerPlayer,
            catcher,
            pitcher,
            battingStrategy,
            stealContext,
            stealTactic,
          ),
          standardRate =
            stealTactic === 'standard'
              ? attemptRate
              : stealAttemptRate(runnerPlayer, catcher, pitcher, battingStrategy, stealContext),
          roll = random(),
          attempted =
            !intentionalWalk &&
            (battingChoice.kind === 'steal' || (!userCalled && roll < attemptRate)),
          decision: ManagementDecision = {
            teamKey: teamKeyForSide(gameState, battingSide),
            inning: inning + 1,
            type: 'steal' as const,
            playerId: runnerPlayer.id,
            playerName: runnerPlayer.name,
            attempted,
            probability: attemptRate,
            scoreDifference,
            outs,
            bases: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])] as [
              boolean,
              boolean,
              boolean,
            ],
            reason:
              battingChoice.kind === 'steal'
                ? MANAGER_REASON.steal
                : userCalled || intentionalWalk
                  ? heldReason
                  : stealReason('second', roll, attemptRate, standardRate, stealContext),
            runsAtDecision: runs,
          };
        decision.playIndex = atBats.length;
        gameState.managementLog?.push(decision);
        if (attempted) {
          const successRate = stealSuccessRate(runnerPlayer, catcher, pitcher),
            snapshot = {
              home: gameState.score.home + (battingSide === 'home' ? runs : 0),
              away: gameState.score.away + (battingSide === 'away' ? runs : 0),
            };
          if (random() < successRate) {
            decision.success = true;
            // A throw into center field lets the runner go on to an open third.
            const throwingError =
              Boolean(catcher) && !bases[2] && random() < stealThrowingErrorChance(catcher);
            bases = throwingError ? [false, false, runnerPlayer] : [false, runnerPlayer, bases[2]];
            if (throwingError) {
              const responsibility = runnerResponsibility.get(runnerPlayer.id);
              if (responsibility)
                runnerResponsibility.set(runnerPlayer.id, {
                  ...responsibility,
                  advancedOnError: true,
                });
            }
            atBats.push({
              inning: inning + 1,
              isBot: battingSide === 'home',
              batter: runnerPlayer.name,
              batterId: runnerPlayer.id,
              bSide: teamKeyForSide(gameState, battingSide),
              pitcher: pitcher.name,
              pitcherId: pitcher.id,
              pSide: teamKeyForSide(gameState, fieldingSide),
              result: 'SB',
              rbi: 0,
              desc: throwingError
                ? `${runnerPlayer.name}、盗塁成功（捕手の悪送球で三塁へ）`
                : `${runnerPlayer.name}、盗塁成功`,
              snap: snapshot,
              outsBefore: outs,
              ...(throwingError && catcher ? { errorFielderId: catcher.id } : {}),
              basesAfter: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
            });
          } else {
            decision.success = false;
            bases = [false, bases[1], bases[2]];
            outs += 1;
            const stealAppearance = openAppearanceFor(gameState, pitcher.id);
            if (stealAppearance) stealAppearance.outsRecorded += 1;
            atBats.push({
              inning: inning + 1,
              isBot: battingSide === 'home',
              batter: runnerPlayer.name,
              batterId: runnerPlayer.id,
              bSide: teamKeyForSide(gameState, battingSide),
              pitcher: pitcher.name,
              pitcherId: pitcher.id,
              pSide: teamKeyForSide(gameState, fieldingSide),
              result: 'CS',
              rbi: 0,
              desc: `${runnerPlayer.name}、盗塁失敗`,
              snap: snapshot,
              outsBefore: outs - 1,
              basesAfter: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
            });
            if (outs >= 3) break;
          }
        }
      }
    } else if (!bases[0] && bases[1] && !bases[2] && outs < 2) {
      const runner = bases[1],
        runnerPlayer = typeof runner === 'object' ? runner : undefined;
      if (runnerPlayer) {
        const liveScore = {
            home: gameState.score.home + (battingSide === 'home' ? runs : 0),
            away: gameState.score.away + (battingSide === 'away' ? runs : 0),
          },
          scoreDifference =
            battingSide === 'home'
              ? liveScore.home - liveScore.away
              : liveScore.away - liveScore.home,
          stealContext = { inning: inning + 1, outs, scoreDifference },
          attemptRate = stealThirdAttemptRate(
            runnerPlayer,
            catcher,
            pitcher,
            battingStrategy,
            stealContext,
            stealTactic,
          ),
          standardRate =
            stealTactic === 'standard'
              ? attemptRate
              : stealThirdAttemptRate(
                  runnerPlayer,
                  catcher,
                  pitcher,
                  battingStrategy,
                  stealContext,
                ),
          roll = random(),
          attempted =
            !intentionalWalk &&
            (battingChoice.kind === 'steal' || (!userCalled && roll < attemptRate)),
          decision: ManagementDecision = {
            teamKey: teamKeyForSide(gameState, battingSide),
            inning: inning + 1,
            type: 'steal' as const,
            playerId: runnerPlayer.id,
            playerName: runnerPlayer.name,
            attempted,
            probability: attemptRate,
            scoreDifference,
            outs,
            bases: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])] as [
              boolean,
              boolean,
              boolean,
            ],
            reason:
              battingChoice.kind === 'steal'
                ? MANAGER_REASON.steal
                : userCalled || intentionalWalk
                  ? heldReason
                  : stealReason('third', roll, attemptRate, standardRate, stealContext),
            runsAtDecision: runs,
          };
        decision.playIndex = atBats.length;
        gameState.managementLog?.push(decision);
        if (attempted) {
          const successRate = stealThirdSuccessRate(runnerPlayer, catcher, pitcher),
            snapshot = {
              home: gameState.score.home + (battingSide === 'home' ? runs : 0),
              away: gameState.score.away + (battingSide === 'away' ? runs : 0),
            };
          if (random() < successRate) {
            decision.success = true;
            bases = [bases[0], false, runnerPlayer];
            atBats.push({
              inning: inning + 1,
              isBot: battingSide === 'home',
              batter: runnerPlayer.name,
              batterId: runnerPlayer.id,
              bSide: teamKeyForSide(gameState, battingSide),
              pitcher: pitcher.name,
              pitcherId: pitcher.id,
              pSide: teamKeyForSide(gameState, fieldingSide),
              result: 'SB',
              rbi: 0,
              desc: `${runnerPlayer.name}、盗塁成功（三塁）`,
              snap: snapshot,
              outsBefore: outs,
              basesAfter: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
            });
          } else {
            decision.success = false;
            bases = [bases[0], false, bases[2]];
            outs += 1;
            const stealAppearance = openAppearanceFor(gameState, pitcher.id);
            if (stealAppearance) stealAppearance.outsRecorded += 1;
            atBats.push({
              inning: inning + 1,
              isBot: battingSide === 'home',
              batter: runnerPlayer.name,
              batterId: runnerPlayer.id,
              bSide: teamKeyForSide(gameState, battingSide),
              pitcher: pitcher.name,
              pitcherId: pitcher.id,
              pSide: teamKeyForSide(gameState, fieldingSide),
              result: 'CS',
              rbi: 0,
              desc: `${runnerPlayer.name}、盗塁失敗（三塁）`,
              snap: snapshot,
              outsBefore: outs - 1,
              basesAfter: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
            });
            if (outs >= 3) break;
          }
        }
      }
    }
    const lineup = gameState.lineups[battingSide];
    if (lineup.length === 0) {
      throw new Error(
        `Cannot simulate an at-bat: ${teamKeyForSide(gameState, battingSide)} has no eligible fielders in its lineup.`,
      );
    }
    const slot = gameState.batIdx[battingSide] % lineup.length;
    const hitterMove = intentionalWalk
      ? null
      : battingChoice.kind === 'pinchHit'
        ? managerPinchHitter(
            gameState,
            battingSide,
            slot,
            pitcher,
            battingChoice.playerId,
            MANAGER_REASON.pinchHit,
          )
        : userCalled
          ? null
          : choosePinchHitter(
              gameState,
              battingSide,
              slot,
              pitcher,
              { inning, lead: battingLead(), bases },
              battingBench,
            );
    if (hitterMove)
      makeSubstitution(
        gameState,
        battingSide,
        hitterMove,
        { inning: inning + 1, isBot },
        {
          inning: inning + 1,
          playIndex: atBats.length,
          scoreDifference: battingLead(),
          outs,
          bases: occupied(),
          runsAtDecision: runs,
        },
      );
    const batter = lineup[slot] as Player;
    gameState.batIdx[battingSide] += 1;
    const staminaPercentage = staminaLeft(pitcher, gameState.pc[fieldingSide]),
      // A pinch is a runner in scoring position — second or third — regardless of outs.
      isPinch = Boolean(bases[1] || bases[2]),
      isLead = outs === 0 && !bases[0] && !bases[1] && !bases[2],
      pitcherMastery = masteryFromAccum(pitcher, accumulatedStats),
      batterMastery = masteryFromAccum(batter, accumulatedStats),
      matchupKey = `${pitcher.id}:${batter.id}`,
      priorMatchups = gameState.matchupCounts[matchupKey] ?? 0;
    const basesBefore: [boolean, boolean, boolean] = [
      Boolean(bases[0]),
      Boolean(bases[1]),
      Boolean(bases[2]),
    ];
    const outsBefore = outs;
    const runnersBefore = bases;
    let result: PlateAppearanceResult, pitchCount: number, direction: string | null;
    let battedBall: BattedBallType | undefined;
    let errorFielderId: string | undefined;
    let fieldingSlot: string | undefined;
    let spray: 'pull' | 'center' | 'oppo' | undefined;
    let forceOutAt: 'second' | 'third' | undefined;
    const liveScore = {
        home: gameState.score.home + (battingSide === 'home' ? runs : 0),
        away: gameState.score.away + (battingSide === 'away' ? runs : 0),
      },
      scoreDifference =
        battingSide === 'home' ? liveScore.home - liveScore.away : liveScore.away - liveScore.home,
      buntSituation = outs === 0 && !bases[2] && Boolean(bases[0] || bases[1]),
      buntDecision = buntSituation
        ? sacrificeBuntDecision(
            batter,
            battingStrategy,
            {
              inning: inning + 1,
              outs,
              bases: basesBefore,
              scoreDifference,
              lineupHitterValue: lineupHitterValue(gameState.lineups[battingSide]),
            },
            buntTactic,
          )
        : null,
      buntRate = buntDecision?.rate ?? 0,
      // The roll is drawn only in a bunt situation, as it always has been.
      buntRoll = buntSituation ? random() : 1,
      // The user may call a bunt with a runner on first or second and fewer than two out.
      userBunt =
        battingChoice.kind === 'bunt' && outs < 2 && !bases[2] && Boolean(bases[0] || bases[1]),
      buntAttempted =
        !intentionalWalk && (userBunt || (!userCalled && buntSituation && buntRoll < buntRate)),
      buntSucceeded = buntAttempted && random() < sacrificeBuntSuccessRate(batter);
    // A failed sacrifice: the batter swings away after fouling it off, or the bunt goes
    // straight to a fielder who cuts down the lead runner (the batter safe at first), or it
    // is popped up. With only a runner on second there is no force, so it is a pop-up.
    let failedBunt: 'leadRunnerForced' | 'poppedUp' | null = null;
    if (buntAttempted && !buntSucceeded) {
      const failure = AT_BAT_BALANCE.sacrificeBunt.failure,
        roll = random();
      if (roll >= failure.swingAwayShare)
        failedBunt =
          roll < failure.swingAwayShare + failure.leadRunnerForcedShare && bases[0]
            ? 'leadRunnerForced'
            : 'poppedUp';
    }
    if (buntSituation || userBunt) {
      gameState.managementLog?.push({
        teamKey: teamKeyForSide(gameState, battingSide),
        inning: inning + 1,
        playIndex: atBats.length,
        type: 'bunt',
        playerId: batter.id,
        playerName: batter.name,
        attempted: buntAttempted,
        success: buntAttempted ? buntSucceeded : undefined,
        probability: buntRate,
        scoreDifference,
        outs,
        bases: basesBefore,
        // The reason follows what the manager actually did on this pitch, and names the
        // user's 送りバント setting when it decided the roll.
        reason: userBunt
          ? MANAGER_REASON.bunt
          : userCalled || intentionalWalk
            ? heldReason
            : !buntDecision
              ? '犠打の場面ではない'
              : decidedByTactic(buntRoll, buntRate, buntDecision.standardRate)
                ? buntAttempted
                  ? TACTIC_REASON.buntAttempt
                  : TACTIC_REASON.buntHold
                : buntAttempted
                  ? buntDecision.attemptReason
                  : buntDecision.holdReason,
        runsAtDecision: runs,
      });
    }
    if (intentionalWalk) {
      // 申告敬遠: the batter is sent to first without a pitch.
      result = 'BB';
      pitchCount = 0;
      direction = null;
    } else if (buntSucceeded) {
      result = 'SH';
      pitchCount = randomInt(1, 4);
      direction = randomChoice(['投犠', '一犠', '三犠']);
    } else if (failedBunt) {
      pitchCount = randomInt(1, 4);
      if (failedBunt === 'leadRunnerForced') {
        // Runners on first and second: the lead runner is cut down at third.
        forceOutAt = bases[1] ? 'third' : 'second';
        fieldingSlot = randomChoice(['投手', '捕手', '一塁手', '三塁手']);
        result = 'GO';
        battedBall = 'ground';
        direction = `${fieldingSlot.slice(0, 1)}ゴ`;
      } else {
        fieldingSlot = randomChoice(['投手', '捕手', '一塁手', '三塁手']);
        result = 'FO';
        battedBall = 'popup';
        direction = `${fieldingSlot.slice(0, 1)}飛`;
      }
    } else {
      const outcome = simAB(
        pitcher,
        batter,
        {
          pStam: staminaPercentage,
          isPinch,
          isLead,
          outs,
          bases,
          // The defence actually on the field decides whether a batted ball is fielded.
          fieldingLineup: gameState.lineups[fieldingSide],
          highLeverage:
            gameState.stage === 'postseason' || (inning >= 6 && Math.abs(scoreDifference) <= 1),
          ...(gameState.year === undefined ? {} : { year: gameState.year }),
        },
        catcherGameCalling,
        pitcherMastery,
        batterMastery,
        gameState.park,
        priorMatchups,
      );
      result = outcome.result;
      pitchCount = outcome.pc;
      direction = outcome.dir;
      battedBall = outcome.battedBall;
      fieldingSlot = outcome.fieldingSlot;
      spray = outcome.spray;
      errorFielderId = outcome.errorFielderId ?? undefined;
      forceOutAt = outcome.forceOutAt;
    }
    gameState.matchupCounts[matchupKey] = priorMatchups + 1;
    gameState.pc[fieldingSide] += pitchCount;
    let officialResult = result;
    let runsBattedIn = 0;
    let scorers: Player[] = [];
    if (result === 'K') outs += 1;
    else if (result === 'GO' || result === 'SH') {
      const advancement = advBases(bases, result, batter, outs, battedBall, forceOutAt);
      bases = advancement.bases;
      runsBattedIn = advancement.runs;
      scorers = advancement.scorers;
      outs += 1;
      runs += runsBattedIn;
    } else if (result === 'FO') {
      const advancement = advBases(bases, result, batter, outs, battedBall);
      bases = advancement.bases;
      runsBattedIn = advancement.runs;
      scorers = advancement.scorers;
      // A fly out that brings a runner home from third is officially a sacrifice fly,
      // which is a plate appearance but not an at-bat.
      if (runsBattedIn > 0) {
        officialResult = 'SF';
        direction = direction ? direction.replace('飛', '犠飛') : '犠飛';
      }
      outs += 1;
      runs += runsBattedIn;
    } else if (result === 'DP') {
      const advancement = advBases(bases, result, batter, outs, battedBall);
      bases = advancement.bases;
      // A run can score on a double play with nobody out, but no RBI is credited.
      scorers = advancement.scorers;
      runs += advancement.runs;
      outs += 2;
      if (outs > 3) outs = 3;
    } else {
      const advancement = advBases(bases, result, batter, outs, battedBall);
      bases = advancement.bases;
      scorers = advancement.scorers;
      runs += advancement.runs;
      // No run batted in when the run only scored because of an error.
      runsBattedIn = result === 'E' ? 0 : advancement.runs;
    }

    // Walk-off (rule 9.06(f)): unless it is a home run, the game ends the moment the winning
    // run scores, and a hit counts for only as many bases as that runner advanced.
    if (battingSide === 'home' && inning >= 8 && result !== 'HR' && scorers.length) {
      const homeBeforePlay = gameState.score.home + runs - scorers.length,
        needed = gameState.score.away - homeBeforePlay + 1;
      if (needed >= 1 && scorers.length >= needed) {
        const startingBase = (runner: Player): number =>
          runnersBefore.findIndex(
            (onBase) => typeof onBase === 'object' && onBase.id === runner.id,
          );
        // Lead runners cross the plate first.
        const ordered = [...scorers].sort(
          (first, second) => startingBase(second) - startingBase(first),
        );
        scorers = ordered.slice(0, needed);
        runs -= ordered.length - needed;
        runsBattedIn = Math.min(runsBattedIn, needed);
        const hitBases = { '1B': 1, '2B': 2, '3B': 3 } as const;
        if (result === '1B' || result === '2B' || result === '3B') {
          const winningRunnerBase = startingBase(scorers[needed - 1] as Player),
            advanced = winningRunnerBase >= 0 ? 3 - winningRunnerBase : 4,
            credited = Math.max(1, Math.min(hitBases[result], advanced));
          officialResult = (['1B', '2B', '3B'] as const)[credited - 1] as PlateAppearanceResult;
        }
      }
    }

    // An error is a play the defence should have converted, so it also costs an out that
    // the official reconstruction of the inning would have had.
    if (result === 'E') phantomOuts += 1;

    const playAppearance = openAppearanceFor(gameState, pitcher.id);
    if (playAppearance) playAppearance.outsRecorded += outs - outsBefore;

    const runsScored: ScoredRun[] = scorers.map((runner) => {
      // The batter scoring on his own hit is the current pitcher's responsibility, even when
      // he was on base (for another pitcher) earlier in a half-inning that batted around.
      const responsibility =
        runner.id === batter.id ? undefined : runnerResponsibility.get(runner.id);
      const chargedPitcherId = responsibility?.pitcherId ?? pitcher.id;
      const reachedOnError =
        (responsibility?.reachedOnError ?? result === 'E') ||
        Boolean(responsibility?.advancedOnError);
      return {
        runnerId: runner.id,
        chargedPitcherId,
        earned: !reachedOnError && outs + phantomOuts < 3,
      };
    });
    const scoredIds = runsScored.map((run) => run.runnerId);
    const runsBeforePlay = runs - runsScored.length;
    const scoringEvents = progressiveScoringEvents(
      gameState.score,
      battingSide,
      runsBeforePlay,
      runsScored,
    );
    scoringEvents.forEach((event, index) => {
      (gameState.scoringSequence ??= []).push(event);
      const run = runsScored[index] as ScoredRun;
      const appearance = openAppearanceFor(gameState, run.chargedPitcherId);
      if (appearance) appearance.runsCharged += 1;
    });

    // Register the batter if he is now standing on a base, so a later run is charged to
    // the pitcher who let him on (or, safe on a fielder's choice, to whoever put the retired
    // runner on).
    if (bases.some((runner) => typeof runner === 'object' && runner.id === batter.id)) {
      runnerResponsibility.set(
        batter.id,
        batterRunnerResponsibility(
          { pitcherId: pitcher.id, result, forceOutAt, basesBefore: runnersBefore },
          (runnerId) => runnerResponsibility.get(runnerId),
        ),
      );
    }
    const snapshot = {
      home: gameState.score.home + (battingSide === 'home' ? runs : 0),
      away: gameState.score.away + (battingSide === 'away' ? runs : 0),
    };
    atBats.push({
      inning: inning + 1,
      isBot: battingSide === 'home',
      batter: batter.name,
      batterId: batter.id,
      bSide: teamKeyForSide(gameState, battingSide),
      pitcher: pitcher.name,
      pitcherId: pitcher.id,
      pSide: teamKeyForSide(gameState, fieldingSide),
      result: officialResult,
      dir: direction,
      pc: pitchCount,
      rbi: runsBattedIn,
      snap: snapshot,
      scoredIds,
      runsScored,
      battedBall,
      errorFielderId,
      basesBefore,
      pHand: pitcher.hand?.th,
      bHand: batter.hand?.bat,
      outsBefore,
      ...(fieldingSlot ? { fieldingSlot } : {}),
      ...(spray ? { spray } : {}),
      ...(forceOutAt ? { forceOutAt } : {}),
      basesAfter: [Boolean(bases[0]), Boolean(bases[1]), Boolean(bases[2])],
      ...(intentionalWalk ? { intentional: true as const } : {}),
      desc: intentionalWalk
        ? `${batter.name}、申告敬遠${runsBattedIn ? `（押し出し${runsBattedIn}点）` : ''}`
        : buildDesc(batter.name, officialResult, direction, runsBattedIn, {
            fieldingSlot,
            forceOutAt,
            failedBunt: Boolean(failedBunt),
            runs: runsScored.length,
          }),
    });
    if (battingSide === 'home' && inning >= 8 && snapshot.home > snapshot.away) {
      outs = 3;
      break;
    }
  }
  for (const decision of (gameState.managementLog ?? []).slice(decisionStart))
    decision.runsAfterDecision = Math.max(0, runs - decision.runsAtDecision);
  return { runs, atBats };
}
const leadFor = (side: Side, score: Score): number =>
  side === 'home' ? score.home - score.away : score.away - score.home;

/**
 * Assign the winning, losing and saving pitchers by the official rules rather than by
 * counting batters faced and runs allowed.
 */
export function assignDecisions(gameState: GameState): void {
  const appearances = gameState.appearances ?? [];
  const homeWon = gameState.score.home > gameState.score.away;
  const winningSide: Side = homeWon ? 'home' : 'away';
  const losingSide: Side = homeWon ? 'away' : 'home';
  const winners = appearances.filter((entry) => entry.side === winningSide);
  const losers = appearances.filter((entry) => entry.side === losingSide);

  // --- Losing pitcher: whoever allowed the go-ahead run the leaders never gave back. ---
  const scoring = gameState.scoringSequence ?? [];
  let goAheadPitcherId: string | null = null;
  let goAheadIndex = -1;
  for (let index = scoring.length - 1; index >= 0; index -= 1) {
    const event = scoring[index]!;
    const leadAfter = homeWon
      ? event.homeScore - event.awayScore
      : event.awayScore - event.homeScore;
    const previous = scoring[index - 1];
    const leadBefore = previous
      ? homeWon
        ? previous.homeScore - previous.awayScore
        : previous.awayScore - previous.homeScore
      : 0;
    // The run that put the winners ahead for good: scanning from the most recent event
    // backward, the first crossing from <=0 to >0 for the winning side is that run.
    if (event.scoringSide === winningSide && leadBefore <= 0 && leadAfter > 0) {
      goAheadPitcherId = event.chargedPitcherId;
      goAheadIndex = index;
      break;
    }
  }
  gameState.loserPitcherId = goAheadPitcherId ?? losers[0]?.pitcherId ?? null;

  // --- Winning pitcher ---
  // The winners' pitcher of record when they took the lead for good gets the win; a starter
  // additionally needs five innings, otherwise the most effective reliever is credited.
  const starter = winners.find((entry) => entry.isStarter);
  const reliefCandidates = winners.filter((entry) => !entry.isStarter);
  const pitcherOfRecord =
    goAheadIndex >= 0
      ? [...winners].reverse().find((entry) => (entry.entrySeq ?? 0) <= goAheadIndex)
      : undefined;
  const effective = [...reliefCandidates].sort(
    (first, second) =>
      second.outsRecorded - second.runsCharged * 3 - (first.outsRecorded - first.runsCharged * 3),
  )[0];
  if (pitcherOfRecord && !pitcherOfRecord.isStarter) {
    gameState.winnerPitcherId = pitcherOfRecord.pitcherId;
  } else if (starter && (pitcherOfRecord ?? starter) === starter && starter.outsRecorded >= 15) {
    gameState.winnerPitcherId = starter.pitcherId;
  } else {
    gameState.winnerPitcherId = (effective ?? starter)?.pitcherId ?? null;
  }

  // --- Save ---
  const finisher = winners[winners.length - 1];
  // Official save: finish a win without being the winning pitcher, and either (a) enter
  // with a lead of three or fewer and pitch at least an inning, (b) enter with the tying
  // run on base, at bat or on deck, or (c) pitch at least three innings.
  const earnsSave = (entry: (typeof winners)[number]): boolean => {
    const leadOnEntry = leadFor(winningSide, entry.scoreOnEntry);
    if (leadOnEntry <= 0) return entry.outsRecorded >= 9;
    return (
      (leadOnEntry <= 3 && entry.outsRecorded >= 3) ||
      leadOnEntry - entry.enteredRunners <= 2 ||
      entry.outsRecorded >= 9
    );
  };
  gameState.savePitcherId =
    finisher &&
    !finisher.isStarter &&
    finisher.pitcherId !== gameState.winnerPitcherId &&
    earnsSave(finisher)
      ? finisher.pitcherId
      : null;
  assignHoldsAndBlownSaves(gameState);
}

/**
 * Holds and blown saves, on either side. They do not depend on the game having a winner,
 * so a drawn game credits them too (NPB counts a hold in a 引き分け).
 */
export function assignHoldsAndBlownSaves(gameState: GameState): void {
  const appearances = gameState.appearances ?? [];
  const lastBySide: Record<Side, (typeof appearances)[number] | undefined> = {
    home: [...appearances].reverse().find((entry) => entry.side === 'home'),
    away: [...appearances].reverse().find((entry) => entry.side === 'away'),
  };
  const isSaveSituationFor = (side: Side, entry: (typeof appearances)[number]): boolean => {
    const leadOnEntry = leadFor(side, entry.scoreOnEntry);
    if (leadOnEntry <= 0) return false;
    // Ahead by no more than three, or the tying run already at bat or on deck.
    if (leadOnEntry <= 3) return true;
    return leadOnEntry - entry.enteredRunners <= 2;
  };
  // NPB Official Hold rule: awarded to middle relievers on either side who record >= 1 out
  // without being the winning, losing, or save pitcher, and either:
  // (a) enter in a save situation and leave with the lead intact, or
  // (b) enter a tie game, allow 0 runs, and leave tied or ahead before the game ends.
  gameState.holdPitcherIds = appearances
    .filter((entry) => {
      if (entry.isStarter) return false;
      if (entry === lastBySide[entry.side]) return false;
      if (
        entry.pitcherId === gameState.winnerPitcherId ||
        entry.pitcherId === gameState.loserPitcherId ||
        entry.pitcherId === gameState.savePitcherId
      )
        return false;
      if (entry.outsRecorded < 1) return false;
      const leadOnEntry = leadFor(entry.side, entry.scoreOnEntry);
      const leadOnExit = leadFor(entry.side, entry.scoreOnExit);
      if (isSaveSituationFor(entry.side, entry) && leadOnExit > 0) return true;
      if (leadOnEntry === 0 && entry.runsCharged === 0 && leadOnExit >= 0) return true;
      return false;
    })
    .map((entry) => entry.pitcherId);
  // A blown save is entering with a lead to protect and letting it go, on either side.
  gameState.blownSavePitcherIds = appearances
    .filter(
      (entry) =>
        !entry.isStarter &&
        leadFor(entry.side, entry.scoreOnEntry) > 0 &&
        leadFor(entry.side, entry.scoreOnEntry) <= 3 &&
        leadFor(entry.side, entry.scoreOnExit) <= 0,
    )
    .map((entry) => entry.pitcherId);
}

function updateCatcherStreaks(team: Team, lineup: readonly Player[]): Team {
  const startedCatcherId = lineup.find(
    (player) => !player._isDH && (player._assignedPos ?? player.pos) === '捕手',
  )?.id;
  return {
    ...team,
    fielders: team.fielders.map((fielder) => {
      const nextStreak = fielder.id === startedCatcherId ? (fielder.catcherStreak ?? 0) + 1 : 0;
      if ((fielder.catcherStreak ?? 0) === nextStreak) return fielder;
      return { ...fielder, catcherStreak: nextStreak };
    }),
  };
}

// Post-game bookkeeping shared by decided and drawn games: development events, pitcher
// workload, and writing the resulting rosters back for the caller.
function finalizeGame(
  gameState: GameState,
  teams: Teams,
  homeKey: TeamKey,
  awayKey: TeamKey,
  gameDate: string | undefined,
  seasonBefore: AccumulatedStats,
): GameState {
  const pitchesByPitcher = new Map<string, number>();
  for (const entry of gameState.atBatLog) {
    pitchesByPitcher.set(
      entry.pitcherId,
      (pitchesByPitcher.get(entry.pitcherId) ?? 0) + (entry.pc ?? 0),
    );
  }
  const participantIds = (side: Side): Set<string> => {
      const teamKey = gameState.teams[side].key,
        ids = new Set<string>();
      for (const entry of gameState.atBatLog) {
        if (entry.bSide === teamKey) ids.add(entry.batterId);
        if (entry.pSide === teamKey) ids.add(entry.pitcherId);
      }
      // Substitutes who ran or fielded without coming to the plate played too.
      for (const substitution of gameState.substitutions ?? [])
        if (substitution.side === side) ids.add(substitution.inId);
      return ids;
    },
    // Who played where, for the position players' fatigue: the starters at their starting
    // positions, substitutes (a share of the load) where they played, or as a DH when they
    // only batted or ran.
    fieldersPlayed = (side: Side) => {
      const played = new Map<string, { position: FieldPosition | 'DH'; substitute: boolean }>();
      for (const starter of gameState.startingLineups?.[side] ?? gameState.lineups[side])
        played.set(starter.id, { position: lineupPosition(starter), substitute: false });
      for (const substitution of gameState.substitutions ?? [])
        if (substitution.side === side)
          played.set(substitution.inId, {
            position: substitution.position ?? 'DH',
            substitute: true,
          });
      return played;
    },
    finish = (team: Team, side: Side, starterId: string): Team =>
      updateCatcherStreaks(
        updateTeamForm(
          applyFielderWorkloads(
            applyPitcherWorkloads(team, gameState.atBatLog, gameDate, starterId),
            fieldersPlayed(side),
            gameDate,
          ),
          gameState.atBatLog,
          seasonBefore,
        ),
        gameState.startingLineups?.[side] ?? gameState.lineups[side],
      ),
    homePostGame = applyPostGamePlayerEvents(gameState.teams.home, participantIds('home'), {
      starterId: gameState.starterH.id,
      pitches: pitchesByPitcher.get(gameState.starterH.id) ?? 0,
    }),
    awayPostGame = applyPostGamePlayerEvents(gameState.teams.away, participantIds('away'), {
      starterId: gameState.starterA.id,
      pitches: pitchesByPitcher.get(gameState.starterA.id) ?? 0,
    }),
    homeAfterWorkload = finish(homePostGame.team, 'home', gameState.starterH.id),
    awayAfterWorkload = finish(awayPostGame.team, 'away', gameState.starterA.id);
  // Read before the teams below replace them: the form the players brought into the game.
  gameState.formBefore = formLevelsOf(
    [gameState.teams.home, gameState.teams.away],
    new Set([...participantIds('home'), ...participantIds('away')]),
  );
  gameState.teams = { home: homeAfterWorkload, away: awayAfterWorkload };
  gameState.postGameEvents = {
    awakenings: [...homePostGame.events.awakenings, ...awayPostGame.events.awakenings],
    injuries: [...homePostGame.events.injuries, ...awayPostGame.events.injuries],
    recoveries: [
      ...(homePostGame.events.recoveries ?? []),
      ...(awayPostGame.events.recoveries ?? []),
    ],
  };
  // Deliberately persist post-game roster state for every caller, including CPU skips and diagnostics.
  teams[homeKey] = homeAfterWorkload;
  teams[awayKey] = awayAfterWorkload;
  return gameState;
}

/** The rotation turn's starter, or the first healthy pitcher when the rotation is empty. */
function pickStarter(team: Team, rotationOrder: string[], starterIndex: number): Player {
  const starters = resolveStarterRotation(team, rotationOrder);
  return (starters[starterIndex % Math.max(1, starters.length)] ||
    team.pitchers.find((player) => (player.injuryDays ?? 0) <= 0) ||
    team.pitchers[0]) as Player;
}

/**
 * Who will start the club's next game: the same choice simulateGame makes, from the same
 * rest, pitching plan (the AI's when `pitcherPlan` is null) and rotation turn.
 */
export function probableStarter(
  team: Team,
  starterIndex: number,
  pitcherPlan: PitcherPlanInput | null,
  accumulatedStats: AccumulatedStats,
  gameDate?: string,
): Player {
  const prepared = prepareTeamPitchersForGame(team, gameDate);
  const plan =
    pitcherPlan ?? strategicPitcherPlan(prepared, strategyForTeam(prepared), accumulatedStats);
  return pickStarter(prepared, plan.rotationOrder, starterIndex);
}

const MAXIMUM_INNINGS = 12;

export interface SimulateGameOptions {
  /** The 作戦方針 of a side the user manages. A CPU club leaves it out and plays the standard
   * rules, as does the user's club under おまかせ. */
  homeTactics?: TeamTactics | null;
  awayTactics?: TeamTactics | null;
  /** When skipping multiple games (week/month/season), allow backup catchers to spell tired starters. */
  allowCatcherRest?: boolean;
  /** 休養日 (7a): the regular season's day off for a tired regular, every club and every
   * way of advancing (FIELDER_FATIGUE_BALANCE.restFrom). Left out, it is on for a regular-
   * season game played on a date (fatigue is kept by the date) and off otherwise. */
  restDays?: boolean;
  /** 采配モード: the club the user manages in this game and the calls made at its 勝負所. */
  manager?: {
    teamKey: TeamKey;
    choices: readonly ManagerChoice[];
    frequency?: ManagerFrequency;
  } | null;
}

export function simulateGame(
  homeKey: TeamKey,
  awayKey: TeamKey,
  teams: Teams,
  homeLineup?: Player[] | null,
  awayLineup?: Player[] | null,
  homeStarterIndex = 0,
  awayStarterIndex = 0,
  accumulatedStats: AccumulatedStats = {},
  homePitcherPlan?: PitcherPlanInput | null,
  awayPitcherPlan?: PitcherPlanInput | null,
  gameDate?: string,
  stage: 'regular' | 'postseason' = 'regular',
  options: SimulateGameOptions = {},
): GameState {
  const homeTactics = options.homeTactics ? normalizeTeamTactics(options.homeTactics) : null,
    awayTactics = options.awayTactics ? normalizeTeamTactics(options.awayTactics) : null;
  const managedSide: Side | null =
    options.manager?.teamKey === homeKey
      ? 'home'
      : options.manager?.teamKey === awayKey
        ? 'away'
        : null;
  const manager: GameManager | null =
    managedSide && options.manager
      ? {
          side: managedSide,
          choices: options.manager.choices,
          ...(options.manager.frequency ? { frequency: options.manager.frequency } : {}),
        }
      : null;
  const homeTeam = prepareTeamPitchersForGame(teams[homeKey], gameDate),
    awayTeam = prepareTeamPitchersForGame(teams[awayKey], gameDate),
    homeStrategy = strategyForTeam(homeTeam),
    awayStrategy = strategyForTeam(awayTeam),
    resolvedHomePitcherPlan =
      homePitcherPlan ?? strategicPitcherPlan(homeTeam, homeStrategy, accumulatedStats),
    resolvedAwayPitcherPlan =
      awayPitcherPlan ?? strategicPitcherPlan(awayTeam, awayStrategy, accumulatedStats),
    restDays = options.restDays ?? (stage === 'regular' && Boolean(gameDate)),
    resolvedHomeLineup = resolveLineup(
      homeTeam,
      homeLineup,
      Boolean(options.allowCatcherRest),
      restDays,
    ),
    resolvedAwayLineup = resolveLineup(
      awayTeam,
      awayLineup,
      Boolean(options.allowCatcherRest),
      restDays,
    ),
    homeStarter = pickStarter(homeTeam, resolvedHomePitcherPlan.rotationOrder, homeStarterIndex),
    awayStarter = pickStarter(awayTeam, resolvedAwayPitcherPlan.rotationOrder, awayStarterIndex);
  const gameState: GameState = {
    stage,
    ...(gameDate ? { year: Number(gameDate.slice(0, 4)) } : {}),
    teams: { home: homeTeam, away: awayTeam },
    lineups: { home: resolvedHomeLineup, away: resolvedAwayLineup },
    startingLineups: { home: [...resolvedHomeLineup], away: [...resolvedAwayLineup] },
    substitutions: [],
    park: homeTeam.park,
    matchupCounts: {},
    score: { home: 0, away: 0 },
    innings: [],
    atBatLog: [],
    changes: [],
    curP: { home: homeStarter as Player, away: awayStarter as Player },
    pc: { home: 0, away: 0 },
    batIdx: { home: 0, away: 0 },
    usedR: {
      home: new Set([(homeStarter as Player).id]),
      away: new Set([(awayStarter as Player).id]),
    },
    starterH: homeStarter as Player,
    starterA: awayStarter as Player,
    appearances: [],
    scoringSequence: [],
    managementLog: [],
    postGameEvents: { awakenings: [], injuries: [] },
  };
  openAppearance(gameState, 'home', homeStarter as Player, 1, 0, 0);
  openAppearance(gameState, 'away', awayStarter as Player, 1, 0, 0);
  // NPB regular-season and postseason games are called a draw after twelve innings.
  for (let inningIndex = 0; inningIndex < MAXIMUM_INNINGS; inningIndex += 1) {
    const inningScore = { away: 0, home: 0 },
      awayHalf = simHalf(gameState, 'away', inningIndex, accumulatedStats, {
        battingStrategy: awayStrategy,
        fieldingStrategy: homeStrategy,
        closerPriority: resolvedHomePitcherPlan.closerPriority,
        bullpenPriority: resolvedHomePitcherPlan.bullpenPriority ?? [],
        battingTactics: awayTactics,
        fieldingTactics: homeTactics,
        battingBench: awayTactics?.bench ?? 'standard',
        fieldingBench: homeTactics?.bench ?? 'standard',
        manager,
      });
    inningScore.away = awayHalf.runs;
    gameState.score.away += awayHalf.runs;
    gameState.atBatLog.push(...awayHalf.atBats);
    if (inningIndex >= 8 && gameState.score.home > gameState.score.away) {
      gameState.innings.push({ home: inningScore.home, away: inningScore.away });
      break;
    }
    const homeHalf = simHalf(gameState, 'home', inningIndex, accumulatedStats, {
      battingStrategy: homeStrategy,
      fieldingStrategy: awayStrategy,
      closerPriority: resolvedAwayPitcherPlan.closerPriority,
      bullpenPriority: resolvedAwayPitcherPlan.bullpenPriority ?? [],
      battingTactics: homeTactics,
      fieldingTactics: awayTactics,
      battingBench: homeTactics?.bench ?? 'standard',
      fieldingBench: awayTactics?.bench ?? 'standard',
      manager,
    });
    inningScore.home = homeHalf.runs;
    gameState.score.home += homeHalf.runs;
    gameState.atBatLog.push(...homeHalf.atBats);
    gameState.innings.push({ home: inningScore.home, away: inningScore.away });
    if (inningIndex >= 8 && gameState.score.home !== gameState.score.away) break;
  }
  // A drawn game has no winning or losing pitcher and no save, so skip the whole
  // decision block rather than treating the away side as the nominal winner.
  if (gameState.score.home === gameState.score.away) {
    gameState.winnerPitcherId = null;
    gameState.loserPitcherId = null;
    gameState.savePitcherId = null;
    // Holds and blown saves still count in a draw: a reliever who held a tie through
    // the eighth earned his hold whatever happened after him.
    closeAppearance(gameState, 'home');
    closeAppearance(gameState, 'away');
    assignHoldsAndBlownSaves(gameState);
    return finalizeGame(gameState, teams, homeKey, awayKey, gameDate, accumulatedStats);
  }
  // Every pitcher still on the mound gets his exit score stamped.
  closeAppearance(gameState, 'home');
  closeAppearance(gameState, 'away');
  assignDecisions(gameState);
  return finalizeGame(gameState, teams, homeKey, awayKey, gameDate, accumulatedStats);
}
