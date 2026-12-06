import { emitRosterExits } from './narrativeEvents';
import type { NarrativeEvent, NarrativeEventContext } from '../narrative/types';
import {
  CENTRAL,
  FIELD_POSITIONS,
  FOREIGN_PLAYER_BALANCE,
  MATURITY_PEAK_AGE,
  PACIFIC,
  RETIREMENT_BALANCE,
} from '../data';
import {
  accrueServiceTime,
  estimatedSalary,
  performanceSignal,
  projectRenewals,
  renewContracts,
  openingFinances,
  updateTeamFinances,
  withTeamContractDefaults,
  type ClubFinanceRules,
  type SeasonOutcome,
} from './contracts';
import { clubPlanFor, planRetentionAdjustment, type ClubPlan } from './clubPlan';
import type { CpuDraftOptions, DraftPick } from './draft';
import type { FarmStats } from './farmLeague';
import { runCpuDraft } from './draftPrePro';
import { foreignPerformanceMultiplier, isForeignPlayer } from './foreign';
import {
  advanceOverseasPlayers,
  declareFreeAgents,
  refusePosting,
  resolveMlbDepartures,
  returnUnsignedFreeAgents,
  type MlbDeparture,
} from './freeAgency';
import { estimatedPlayingTime } from './burnInPlayingTime';
import { growthPhase } from './growth';
import { restTeamsOverWinter } from './playerEvents';
import {
  cpuAutoSignMarketRounds,
  cpuAutoTradeBetweenTeams,
  genForeignMarket,
  genFreeAgentMarket,
  withoutMarketFields,
  type MarketRoomCheck,
  type PendingCompensation,
} from './market';
import { clamp, gaussian, random, randomChoice, randomInt } from './random';
import { generateBatter, generatePitcher, initTeams } from './players';
import { calcOVR } from './ratings';
import type {
  AccumulatedStats,
  FieldPosition,
  ForeignPlayerProfile,
  Player,
  Team,
  TeamKey,
  Teams,
} from './types';

export type RosterExitReason =
  | 'mandatoryRetirement'
  | 'voluntaryRetirement'
  | 'ageAndPerformance'
  | 'draftOpportunity'
  | 'rosterCompetition'
  | 'foreignRelease'
  | 'mlbTransfer';

export interface RosterExit {
  teamKey: TeamKey;
  playerId: string;
  name: string;
  age: number;
  isPitcher: boolean;
  ovr: number;
  reason: RosterExitReason;
  /** The player as he left, so his record can be archived with the retired players. */
  player: Player;
  /** 8b: a foreign player the review let go, as the review left him (the season counted,
   * his adaptation updated): the user's club may keep him after all (契約デスク). */
  renewal?: Player;
}

export interface CpuRosterOptions {
  excludedTeam?: TeamKey | null;
  draftRounds?: number;
  targetPitchers?: number;
  targetFielders?: number;
  minimumPitchers?: number;
  minimumFielders?: number;
  year?: number;
  seasonStats?: AccumulatedStats;
  /** Last season, so each club's winter plan can shape its cuts. */
  outcome?: SeasonOutcome;
  /** Each club's players as the winter's moves began (after the pre-draft cuts, with its own
   * declared free agents): anyone else on the roster joined this winter from elsewhere (FA,
   * foreign, compensation, trade) and is cut at the end of the winter only when the roster
   * cannot be brought down otherwise. */
  openingRosters?: Partial<Record<TeamKey, readonly string[]>>;
}

/**
 * Each club's player ids, for CpuRosterOptions.openingRosters. A club's declared free agents
 * (`declared`, by faFrom) count as its own: one who stays, re-signed or back unsigned, was
 * there when the winter began. Counted as a signing, he was kept over the club's young
 * players, and late bloomers were cut before they could peak.
 */
export function rosterIdsByTeam(
  teams: Teams,
  declared: readonly Player[] = [],
): Record<TeamKey, string[]> {
  return Object.fromEntries(
    teamKeys().map((teamKey) => [
      teamKey,
      [
        ...[...teams[teamKey].pitchers, ...teams[teamKey].fielders].map((player) => player.id),
        ...declared.filter((player) => player.faFrom === teamKey).map((player) => player.id),
      ],
    ]),
  ) as Record<TeamKey, string[]>;
}

export interface ForeignLifecycleEvent {
  teamKey: TeamKey;
  playerId: string;
  name: string;
  type: 'adaptation' | 'renewed' | 'released' | 'mlbTransfer';
  origin: ForeignPlayerProfile['origin'];
  npbSeasons: number;
  adaptationBefore: number;
  adaptationAfter: number;
  contractYearsRemaining: number;
  ovr: number;
}

export interface AutomatedOffseasonResult {
  teams: Teams;
  growthTeams: Teams;
  awakeningEvents: ReturnType<typeof growthPhase>['awakeEvents'];
  exits: RosterExit[];
  draftPicks: DraftPick[];
  freeAgentSignings: number;
  foreignSignings: number;
  foreignLifecycleEvents: ForeignLifecycleEvent[];
  foreignRenewals: number;
  foreignReleases: number;
  mlbTransfers: number;
  /** Japanese stars who left for MLB this winter (also in exits). */
  mlbDepartures: MlbDeparture[];
  /** Players who declared free agency, and how many of them changed clubs. */
  declaredFreeAgents: Player[];
  freeAgentMoves: number;
  /** Players in MLB after this winter. */
  overseas: Player[];
  /** Players who ended their careers in MLB this winter. */
  retiredAbroad: Player[];
  narrativeEvents: NarrativeEvent[];
}

const DEFAULTS = {
  draftRounds: 6,
  targetPitchers: 28,
  targetFielders: 35,
  minimumPitchers: 18,
  minimumFielders: 22,
} as const;

const teamKeys = (): TeamKey[] => [...CENTRAL, ...PACIFIC];
const playerOvr = (player: Player): number => calcOVR(player, player.isP ? undefined : player.pos);

function legacyForeignProfile(player: Player, year: number): ForeignPlayerProfile {
  return (
    player.foreignProfile ?? {
      origin: 'その他',
      arrivalYear: year - 1,
      contractYearsRemaining: 1,
      npbSeasons: 1,
      adaptationFactor: 1,
    }
  );
}

function evolvedAdaptation(current: number, performance: number): number {
  const balance = FOREIGN_PLAYER_BALANCE.adaptation;
  let next =
    current +
    (1 - current) * balance.annualRegressionToAverage +
    performance * balance.annualPerformanceShare +
    gaussian(0, balance.annualVariation);
  const tailRoll = random();
  if (tailRoll < balance.annualBreakthroughRate) next += 0.04 + random() * 0.09;
  else if (tailRoll < balance.annualBreakthroughRate + balance.annualSetbackRate)
    next -= 0.03 + random() * 0.07;
  return clamp(next, balance.minimumFactor, balance.maximumFactor);
}

function renewalYears(score: number): number {
  if (score >= 90) return randomInt(2, 3);
  if (score >= 75) return random() < 0.55 ? 2 : 1;
  return 1;
}

export function reviewForeignPlayers(
  teams: Teams,
  seasonStats: AccumulatedStats = {},
  year = 2026,
  context?: NarrativeEventContext,
): {
  teams: Teams;
  exits: RosterExit[];
  events: ForeignLifecycleEvent[];
} {
  const next = { ...teams };
  const exits: RosterExit[] = [];
  const events: ForeignLifecycleEvent[] = [];
  for (const teamKey of teamKeys()) {
    const team = teams[teamKey];
    const review = (player: Player): Player | null => {
      if (!isForeignPlayer(player)) return player;
      const before = legacyForeignProfile(player, year);
      const performance = performanceSignal(player, seasonStats[player.id]);
      const adaptationAfter = evolvedAdaptation(before.adaptationFactor, performance);
      const contractYearsRemaining = Math.max(0, before.contractYearsRemaining - 1);
      const updatedProfile: ForeignPlayerProfile = {
        ...before,
        npbSeasons: before.npbSeasons + 1,
        adaptationFactor: adaptationAfter,
        contractYearsRemaining,
      };
      let reviewed: Player = {
        ...player,
        foreignProfile: updatedProfile,
      };
      const ovr = playerOvr(reviewed);
      const eventBase = {
        teamKey,
        playerId: player.id,
        name: player.name,
        origin: before.origin,
        npbSeasons: updatedProfile.npbSeasons,
        adaptationBefore: before.adaptationFactor,
        adaptationAfter,
        contractYearsRemaining,
        ovr,
      };
      if (Math.abs(adaptationAfter - before.adaptationFactor) >= 0.03)
        events.push({ ...eventBase, type: 'adaptation' });
      if (contractYearsRemaining > 0) return reviewed;

      const contractBalance = FOREIGN_PLAYER_BALANCE.contractReview;
      const mlbRate = clamp(
        contractBalance.mlbBaseRate +
          Math.max(0, ovr - contractBalance.mlbMinimumOvr) * contractBalance.mlbOvrRate,
        0,
        contractBalance.mlbMaximumRate,
      );
      if (
        ovr >= contractBalance.mlbMinimumOvr &&
        reviewed.age <= contractBalance.mlbMaximumAge &&
        performance >= contractBalance.mlbMinimumPerformanceSignal &&
        random() < mlbRate
      ) {
        events.push({ ...eventBase, type: 'mlbTransfer' });
        exits.push({
          teamKey,
          playerId: player.id,
          name: player.name,
          age: player.age,
          isPitcher: player.isP,
          ovr,
          reason: 'mlbTransfer',
          player,
        });
        return null;
      }

      const renewalScore =
        ovr + performance * 12 + (foreignPerformanceMultiplier(reviewed) - 1) * 20 + gaussian(0, 5);
      if (renewalScore < contractBalance.renewalScoreThreshold || reviewed.age >= 39) {
        events.push({ ...eventBase, type: 'released' });
        exits.push({
          teamKey,
          playerId: player.id,
          name: player.name,
          age: player.age,
          isPitcher: player.isP,
          ovr,
          reason: 'foreignRelease',
          player,
          ...(reviewed.age < 39 ? { renewal: reviewed } : {}),
        });
        return null;
      }

      const renewedYears = renewalYears(renewalScore);
      reviewed = {
        ...reviewed,
        foreignProfile: {
          ...updatedProfile,
          contractYearsRemaining: renewedYears,
        },
        note: `${before.origin}・契約更新 ${renewedYears}年`,
      };
      events.push({
        ...eventBase,
        type: 'renewed',
        contractYearsRemaining: renewedYears,
      });
      return reviewed;
    };
    next[teamKey] = {
      ...team,
      pitchers: team.pitchers.map(review).filter((player): player is Player => player !== null),
      fielders: team.fielders.map(review).filter((player): player is Player => player !== null),
    };
  }
  emitRosterExits(context, exits);
  return { teams: next, exits, events };
}

function retentionScore(player: Player, plan?: ClubPlan): number {
  const agePenalty = player.age <= 30 ? 0 : (player.age - 30) * (player.age >= 38 ? 1.8 : 1.05);
  const potentialGap = Math.max(
    0,
    ...Object.entries(player.pot ?? {}).map(([key, value]) => {
      const current = player.p[key as keyof typeof player.p];
      return typeof value === 'number' && typeof current === 'number' ? value - current : 0;
    }),
  );
  const potentialBonus =
    player.age <= MATURITY_PEAK_AGE[player.mat]
      ? potentialGap * 0.15 +
        (player.potentialClass === 'elite' ? 12 : 0) +
        (player.generationalTalent ? 18 : 0) +
        Math.max(0, MATURITY_PEAK_AGE[player.mat] - player.age) * 0.65
      : 0;
  const foreignContractBonus = isForeignPlayer(player)
    ? 16 + (player.foreignProfile?.contractYearsRemaining ?? 1) * 4
    : 0;
  return (
    playerOvr(player) -
    agePenalty +
    potentialBonus +
    foreignContractBonus +
    planRetentionAdjustment(plan, player)
  );
}

function voluntaryRetirementChance(player: Player): number {
  if (player.age < RETIREMENT_BALANCE.startAge || player.age >= 42) return 0;
  const byAge =
      RETIREMENT_BALANCE.chanceByAge[player.age as keyof typeof RETIREMENT_BALANCE.chanceByAge] ??
      0,
    ovr = playerOvr(player);
  return (
    byAge *
    (ovr >= RETIREMENT_BALANCE.legendOvr
      ? RETIREMENT_BALANCE.legendMultiplier
      : ovr >= RETIREMENT_BALANCE.starOvr
        ? RETIREMENT_BALANCE.starMultiplier
        : ovr <= RETIREMENT_BALANCE.fringeOvr
          ? RETIREMENT_BALANCE.fringeMultiplier
          : 1)
  );
}

function exitReason(
  player: Player,
  forcedForDraft: boolean,
  retiring: ReadonlySet<string>,
): RosterExitReason {
  if (player.age >= 42) return 'mandatoryRetirement';
  if (retiring.has(player.id)) return 'voluntaryRetirement';
  if (player.age >= 35 && playerOvr(player) <= 55) return 'ageAndPerformance';
  return forcedForDraft ? 'draftOpportunity' : 'rosterCompetition';
}

function removalPriority(player: Player, retiring: ReadonlySet<string>): number {
  if (player.age >= 42) return 0;
  if (retiring.has(player.id)) return 1;
  if (player.age >= 35 && playerOvr(player) <= 55) return 2;
  if (isForeignPlayer(player) && (player.foreignProfile?.contractYearsRemaining ?? 0) > 0) return 4;
  return 3;
}

function removePlayers(
  team: Team,
  teamKey: TeamKey,
  pitcherRemovals: number,
  fielderRemovals: number,
  reasonMode: 'draft' | 'competition',
  options: ReturnType<typeof resolvedOptions>,
): { team: Team; exits: RosterExit[] } {
  const exits: RosterExit[] = [];
  const plan = clubPlanFor(team, options.outcome);
  // Veterans decide once per winter, before the draft, whether this is their last season.
  const retiring = new Set(
    reasonMode === 'draft'
      ? [...team.pitchers, ...team.fielders]
          .filter((player) => {
            const chance = voluntaryRetirementChance(player);
            return chance > 0 && random() < chance;
          })
          .map((player) => player.id)
      : [],
  );
  const opening = options.openingRosters[teamKey];
  const openingIds = opening ? new Set(opening) : null;
  const choose = (players: Player[], count: number, minimum: number): Player[] => {
    // The winter's final cuts come after the draft: a club does not release a player it has
    // just drafted (rookieSeason) before he has played a season. Without this, late picks with
    // a low current rating were the first to go, a quarter of every draft class. Nor one it
    // signed or traded for this winter, unless there is no other way to get down to size:
    // clubs sign only with room for the player (winterRosterRoom), so this seldom costs one of
    // their own.
    const candidates =
      reasonMode === 'competition' ? players.filter((player) => !player.rookieSeason) : players;
    const joined = (player: Player) =>
      reasonMode === 'competition' && openingIds !== null && !openingIds.has(player.id);
    const mandatoryFirst = (player: Player) => (removalPriority(player, retiring) === 0 ? 0 : 1);
    const ordered = [...candidates].sort(
      (first, second) =>
        mandatoryFirst(first) - mandatoryFirst(second) ||
        Number(joined(first)) - Number(joined(second)) ||
        removalPriority(first, retiring) - removalPriority(second, retiring) ||
        retentionScore(first, plan) - retentionScore(second, plan),
    );
    // Mandatory retirements (sorted first) always happen; the roster minimum only limits
    // discretionary releases. The draft and free-agent phases refill the roster afterwards.
    const mandatory = ordered.filter((player) => removalPriority(player, retiring) === 0).length;
    const removable = Math.max(mandatory, players.length - minimum);
    return ordered.slice(0, Math.min(Math.max(count, mandatory), removable));
  };
  const pitchers = choose(team.pitchers, pitcherRemovals, options.minimumPitchers);
  const fielders = choose(team.fielders, fielderRemovals, options.minimumFielders);
  const removedIds = new Set([...pitchers, ...fielders].map((player) => player.id));
  for (const player of [...pitchers, ...fielders]) {
    exits.push({
      teamKey,
      playerId: player.id,
      name: player.name,
      age: player.age,
      isPitcher: player.isP,
      ovr: playerOvr(player),
      reason: exitReason(player, reasonMode === 'draft', retiring),
      player,
    });
  }
  return {
    team: {
      ...team,
      pitchers: team.pitchers.filter((player) => !removedIds.has(player.id)),
      fielders: team.fielders.filter((player) => !removedIds.has(player.id)),
    },
    exits,
  };
}

function resolvedOptions(options: CpuRosterOptions): Required<
  Omit<CpuRosterOptions, 'excludedTeam' | 'seasonStats' | 'outcome'>
> & {
  excludedTeam: TeamKey | null;
  seasonStats: AccumulatedStats;
  outcome: SeasonOutcome | undefined;
} {
  return {
    excludedTeam: options.excludedTeam ?? null,
    draftRounds: options.draftRounds ?? DEFAULTS.draftRounds,
    targetPitchers: options.targetPitchers ?? DEFAULTS.targetPitchers,
    targetFielders: options.targetFielders ?? DEFAULTS.targetFielders,
    minimumPitchers: options.minimumPitchers ?? DEFAULTS.minimumPitchers,
    minimumFielders: options.minimumFielders ?? DEFAULTS.minimumFielders,
    year: options.year ?? 2026,
    seasonStats: options.seasonStats ?? {},
    outcome: options.outcome,
    openingRosters: options.openingRosters ?? {},
  };
}

/** The draft picks a club makes room for on its pitching staff: about 45%, at least two. */
const draftPitcherSlots = (rounds: number): number =>
  Math.min(rounds, Math.max(2, Math.round(rounds * 0.45)));

/**
 * Whether a CPU club has room at the end of the winter for a player it is about to sign
 * (MarketSigningOptions.hasRoom). The draft still to come fills its share of the roster (as
 * the pre-draft cuts reserved it); past the target, the player must outrank, in the order of
 * the final cuts, the last of the club's own players who would go to make room for him. The
 * final cuts keep this winter's arrivals and the new draftees, so only the club's own players
 * (openingRosters) make room. Without this, clubs filled the draft's slots with veterans off
 * the market, and the final cuts, which keep them, released young players instead.
 */
export function winterRosterRoom(
  options: CpuRosterOptions & { draftToCome?: boolean } = {},
): MarketRoomCheck {
  const resolved = resolvedOptions(options);
  const draftPicks = options.draftToCome === false ? 0 : resolved.draftRounds;
  const pitcherPicks = draftPicks ? draftPitcherSlots(draftPicks) : 0;
  const nobodyRetiring = new Set<string>();
  const ranked = new WeakMap<Team, { plan: ClubPlan; pitchers: Player[]; fielders: Player[] }>();
  const cutOrder = (plan: ClubPlan) => (first: Player, second: Player) =>
    removalPriority(first, nobodyRetiring) - removalPriority(second, nobodyRetiring) ||
    retentionScore(first, plan) - retentionScore(second, plan);
  const rankedFor = (team: Team) => {
    const cached = ranked.get(team);
    if (cached) return cached;
    const plan = clubPlanFor(team, resolved.outcome);
    const opening = resolved.openingRosters[team.key];
    const openingIds = opening ? new Set(opening) : null;
    const cuttable = (players: Player[]) =>
      players
        .filter((player) => !player.rookieSeason && (!openingIds || openingIds.has(player.id)))
        .sort(cutOrder(plan));
    const entry = { plan, pitchers: cuttable(team.pitchers), fielders: cuttable(team.fielders) };
    ranked.set(team, entry);
    return entry;
  };
  return (team, pick) => {
    const side = pick.isP ? team.pitchers : team.fielders;
    const target = pick.isP ? resolved.targetPitchers : resolved.targetFielders;
    const picks = pick.isP ? pitcherPicks : draftPicks - pitcherPicks;
    const excess = side.length + picks + 1 - target;
    if (excess <= 0) return true;
    const { plan, pitchers, fielders } = rankedFor(team);
    const lastOut = (pick.isP ? pitchers : fielders)[excess - 1];
    return lastOut !== undefined && cutOrder(plan)(pick, lastOut) > 0;
  };
}

export function prepareCpuRostersForDraft(
  teams: Teams,
  options: CpuRosterOptions = {},
  context?: NarrativeEventContext,
): { teams: Teams; exits: RosterExit[] } {
  const resolved = resolvedOptions(options);
  const next = { ...teams };
  const exits: RosterExit[] = [];
  for (const teamKey of teamKeys()) {
    if (teamKey === resolved.excludedTeam) continue;
    const team = next[teamKey];
    const mandatoryPitcherRetirements = team.pitchers.filter((player) => player.age >= 42).length;
    const mandatoryFielderRetirements = team.fielders.filter((player) => player.age >= 42).length;
    const desiredPitcherSlots = draftPitcherSlots(resolved.draftRounds);
    const existingPitcherSlots = Math.max(0, resolved.targetPitchers - team.pitchers.length);
    const existingFielderSlots = Math.max(0, resolved.targetFielders - team.fielders.length);
    const result = removePlayers(
      team,
      teamKey,
      Math.max(mandatoryPitcherRetirements, desiredPitcherSlots - existingPitcherSlots, 0),
      Math.max(
        mandatoryFielderRetirements,
        resolved.draftRounds - desiredPitcherSlots - existingFielderSlots,
        0,
      ),
      'draft',
      resolved,
    );
    next[teamKey] = result.team;
    exits.push(...result.exits);
  }
  emitRosterExits(context, exits);
  return { teams: next, exits };
}

export function finalizeCpuRosters(
  teams: Teams,
  options: CpuRosterOptions = {},
  context?: NarrativeEventContext,
): { teams: Teams; exits: RosterExit[] } {
  const resolved = resolvedOptions(options);
  const next = { ...teams };
  const exits: RosterExit[] = [];
  for (const teamKey of teamKeys()) {
    if (teamKey === resolved.excludedTeam) continue;
    const team = next[teamKey];
    const result = removePlayers(
      team,
      teamKey,
      Math.max(0, team.pitchers.length - resolved.targetPitchers),
      Math.max(0, team.fielders.length - resolved.targetFielders),
      'competition',
      resolved,
    );
    next[teamKey] = withBalancedStaff(withRosterShortfallsFilled(result.team, teamKey, resolved));
    exits.push(...result.exits);
  }
  emitRosterExits(context, exits);
  return { teams: next, exits };
}

/** A development-squad (育成) player promoted to the roster. */
function promotedPlayer(
  teamKey: TeamKey,
  pitcher: boolean,
  position?: FieldPosition,
  year?: number,
): Player {
  const age = randomInt(19, 23);
  const quality = clamp(gaussian(50, 7), 36, 66);
  const generated = pitcher
    ? generatePitcher(teamKey, age, quality, random() < 0.45 ? '先発' : 'リリーフ')
    : generateBatter(teamKey, age, position ?? randomChoice(FIELD_POSITIONS), quality);
  const promoted: Player = {
    ...generated,
    tk: teamKey,
    originTeam: teamKey,
    draftOrigin: age <= 20 ? '高卒' : '大卒',
    signedVia: '育成から支配下登録',
    ...(year != null ? { registeredYear: year + 1 } : {}),
    serviceYears: 0,
    contractYears: 1,
  };
  return { ...promoted, salary: estimatedSalary(promoted) };
}

/** The bullpen a club takes into a season: enough arms that its closers are not worn out. */
const MINIMUM_BULLPEN = 11;
/** The starters a club keeps whatever its bullpen: a six-man rotation and its spares. */
const MINIMUM_STARTERS = 12;

/**
 * A club that ends the winter with too few relievers moves its surplus starters to the
 * bullpen, the weakest first, as clubs do in camp. Nobody joins or leaves, so the cuts and
 * the talent on the roster are untouched; without this, a few clubs a winter (those whose
 * drafts and signings ran to starters) opened with eight or nine relievers and rode their
 * closers to 85 appearances and 100+ innings.
 */
function withBalancedStaff(team: Team): Team {
  const starters = team.pitchers.filter((player) => player.role === '先発');
  const shortfall = MINIMUM_BULLPEN - (team.pitchers.length - starters.length);
  const movable = Math.min(shortfall, starters.length - MINIMUM_STARTERS);
  if (movable <= 0) return team;
  const moved = new Set(
    [...starters]
      .sort((first, second) => calcOVR(first) - calcOVR(second) || (first.id < second.id ? -1 : 1))
      .slice(0, movable)
      .map((player) => player.id),
  );
  return {
    ...team,
    pitchers: team.pitchers.map((player) =>
      moved.has(player.id) ? { ...player, role: 'リリーフ' as const } : player,
    ),
  };
}

/**
 * A club that ended the winter short (players who left in free agency or for MLB and were
 * not replaced) promotes development-squad players to keep its roster at the target.
 */
function withRosterShortfallsFilled(
  team: Team,
  teamKey: TeamKey,
  options: { targetPitchers: number; targetFielders: number; year?: number },
): Team {
  const pitcherShortfall = Math.max(0, options.targetPitchers - team.pitchers.length);
  const fielderShortfall = Math.max(0, options.targetFielders - team.fielders.length);
  if (!pitcherShortfall && !fielderShortfall) return team;
  const fielders = [...team.fielders];
  for (let index = 0; index < fielderShortfall; index += 1) {
    const thinnest = [...FIELD_POSITIONS].sort(
      (first, second) =>
        fielders.filter((player) => player.pos === first).length -
        fielders.filter((player) => player.pos === second).length,
    )[0];
    fielders.push(promotedPlayer(teamKey, false, thinnest, options.year));
  }
  return {
    ...team,
    pitchers: [
      ...team.pitchers,
      ...Array.from({ length: pitcherShortfall }, () =>
        promotedPlayer(teamKey, true, undefined, options.year),
      ),
    ],
    fielders,
  };
}

/**
 * The first half of every winter, shared by the automated and interactive offseasons:
 * foreign contract reviews, service time, growth, the budgets that follow last season's
 * revenue, stars leaving for MLB, FA declarations, and the CPU clubs' pre-draft cuts.
 * `userTeam` (when the user manages the winter) makes its own cuts and never posts.
 */
export function openOffseason(
  teams: Teams,
  options: {
    year: number;
    seasonStats?: AccumulatedStats;
    /** The season's 二軍成績: a farm regular grows a little faster (growthPhase). */
    farmStats?: FarmStats | null;
    outcome?: SeasonOutcome;
    userTeam?: TeamKey | null;
    /** The club that never posts a player to MLB; `userTeam` unless given. The CPU-run
     * winter passes the user's club here and leaves its cuts to the CPU. */
    consentWithheldBy?: TeamKey | null;
    /** Players currently in MLB. */
    overseas?: readonly Player[];
    /** The user's club's budget ceiling and levy at the difficulty (7b). */
    clubFinanceRules?: ClubFinanceRules | null;
    /** The playing time the growth works from, when no season was played (the opening
     * world's burn-in: estimatedPlayingTime). The season's stats otherwise. */
    growthStats?: AccumulatedStats;
  },
  context?: NarrativeEventContext,
) {
  const seasonStats = options.seasonStats ?? {};
  const abroad = advanceOverseasPlayers(options.overseas ?? [], options.year);
  // The winter off comes first: the markets, the trades and the reviews below see a
  // player who is over last season's injury and rested, as he will be by spring.
  const foreignReview = reviewForeignPlayers(
    withTeamContractDefaults(restTeamsOverWinter(teams)),
    seasonStats,
    options.year,
    context,
  );
  const served = accrueServiceTime(foreignReview.teams, seasonStats);
  const growth = growthPhase(
    served,
    context,
    options.growthStats ?? seasonStats,
    options.farmStats ?? undefined,
  );
  // Last season's money first (its payroll as it was), then next season's payroll with the
  // 契約更改 to come, which every step of the winter plans on.
  const funded = projectRenewals(
    updateTeamFinances(growth.teams, options.outcome, options.clubFinanceRules),
    seasonStats,
  );
  const mlb = resolveMlbDepartures(
    funded,
    {
      year: options.year,
      outcome: options.outcome,
      consentWithheldBy: options.consentWithheldBy ?? options.userTeam ?? null,
    },
    context,
  );
  const declaration = declareFreeAgents(mlb.teams, {
    outcome: options.outcome,
    userTeam: options.userTeam ?? null,
  });
  const prepared = prepareCpuRostersForDraft(
    declaration.teams,
    { excludedTeam: options.userTeam ?? null, year: options.year, outcome: options.outcome },
    context,
  );
  return {
    foreignReview,
    growth,
    mlb,
    declared: declaration.declared,
    prepared,
    teams: prepared.teams,
    /** The domestic market: this winter's declared free agents, players back from MLB and
     * the journeymen. */
    freeAgentMarket: [...declaration.declared, ...abroad.returning, ...genFreeAgentMarket()],
    /** Players in MLB after this winter's departures (returning players not included). */
    overseas: [...abroad.overseas, ...mlb.abroad],
    /** Players who ended their careers in MLB this winter. */
    retiredAbroad: abroad.retired,
  };
}

/** CPU bidding for the domestic market; declared free agents nobody signed go home. */
export function settleFreeAgency(
  teams: Teams,
  market: Player[],
  options: {
    excludedTeam?: TeamKey | null;
    outcome?: SeasonOutcome;
    rounds?: number;
    /** The club (the user's) that chooses its own 人的補償 or 金銭補償 afterwards. */
    deferCompensationFor?: TeamKey | null;
    /** Where a club has room for a signing (winterRosterRoom). */
    hasRoom?: MarketRoomCheck;
  } = {},
  context?: NarrativeEventContext,
): {
  teams: Teams;
  remaining: Player[];
  signed: number;
  moved: number;
  /** Players back from MLB whom no club signed; they stay abroad. */
  unsignedReturnees: Player[];
  /** Compensation owed to `deferCompensationFor`, for it to choose. */
  pendingCompensations: PendingCompensation[];
} {
  const bidding = cpuAutoSignMarketRounds(
    teams,
    market,
    'fa',
    options.rounds ?? 4,
    options.excludedTeam ?? null,
    context,
    options.outcome,
    { deferCompensationFor: options.deferCompensationFor ?? null, hasRoom: options.hasRoom },
  );
  const unsigned = returnUnsignedFreeAgents(bidding.teams, bidding.remaining, context);
  const remainingIds = new Set(bidding.remaining.map((player) => player.id));
  const signed = market.filter((player) => !remainingIds.has(player.id));
  const onRoster = new Map(
    Object.values(bidding.teams).flatMap((team) =>
      [...team.pitchers, ...team.fielders].map((player) => [player.id, team.key] as const),
    ),
  );
  return {
    teams: unsigned.teams,
    remaining: bidding.remaining.filter((player) => !player.faFrom),
    unsignedReturnees: bidding.remaining
      .filter((player) => player.abroadSince != null)
      .map((player) => ({
        ...withoutMarketFields(player),
        tk: 'foreign' as const,
        abroadSince: player.abroadSince,
        homeTeam: player.homeTeam,
      })),
    signed: signed.length,
    moved: signed.filter((player) => player.faFrom && onRoster.get(player.id) !== player.faFrom)
      .length,
    pendingCompensations: bidding.pendingCompensations,
  };
}

export function runAutomatedOffseason(
  teams: Teams,
  options: CpuRosterOptions & {
    outcome?: SeasonOutcome;
    overseas?: readonly Player[];
    /** See openOffseason: the burn-in's estimated playing time. */
    growthStats?: AccumulatedStats;
  } = {},
): AutomatedOffseasonResult {
  const resolved = resolvedOptions(options);
  const narrativeEvents: NarrativeEvent[] = [];
  const context: NarrativeEventContext = {
    year: resolved.year,
    date: `${resolved.year}年オフ`,
    emit: (e) => narrativeEvents.push(e),
  };
  const opened = openOffseason(
    teams,
    {
      year: resolved.year,
      seasonStats: resolved.seasonStats,
      outcome: options.outcome,
      overseas: options.overseas,
      growthStats: options.growthStats,
    },
    context,
  );
  const foreignPlayers = genForeignMarket(resolved.year + 1, opened.teams);
  const openingRosters = rosterIdsByTeam(opened.teams, opened.declared);
  const hasRoom = winterRosterRoom({ ...resolved, openingRosters });
  const afterFreeAgents = settleFreeAgency(
    opened.teams,
    opened.freeAgentMarket,
    { excludedTeam: resolved.excludedTeam, outcome: options.outcome, hasRoom },
    context,
  );
  const afterForeign = cpuAutoSignMarketRounds(
    afterFreeAgents.teams,
    foreignPlayers,
    'foreign',
    4,
    resolved.excludedTeam,
    context,
    options.outcome,
    { hasRoom },
  );
  const draft = runCpuDraft(afterForeign.teams, resolved.draftRounds, context);
  const finalized = finalizeCpuRosters(draft.teams, { ...resolved, openingRosters }, context);
  const foreignReview = opened.foreignReview;
  return {
    narrativeEvents,
    teams: renewContracts(finalized.teams, resolved.seasonStats),
    growthTeams: opened.growth.teams,
    awakeningEvents: opened.growth.awakeEvents,
    exits: [
      ...foreignReview.exits,
      ...opened.mlb.exits,
      ...opened.prepared.exits,
      ...finalized.exits,
    ],
    draftPicks: draft.picks,
    freeAgentSignings: afterFreeAgents.signed,
    foreignSignings: foreignPlayers.length - afterForeign.remaining.length,
    foreignLifecycleEvents: foreignReview.events,
    foreignRenewals: foreignReview.events.filter((event) => event.type === 'renewed').length,
    foreignReleases: foreignReview.events.filter((event) => event.type === 'released').length,
    mlbTransfers: foreignReview.events.filter((event) => event.type === 'mlbTransfer').length,
    mlbDepartures: opened.mlb.departures,
    declaredFreeAgents: opened.declared,
    freeAgentMoves: afterFreeAgents.moved,
    overseas: [...opened.overseas, ...afterFreeAgents.unsignedReturnees],
    retiredAbroad: opened.retiredAbroad,
  };
}

export interface FullOffseasonResult {
  teams: Teams;
  /** Every player who left a roster this winter (retired, released, or moved abroad). */
  exits: RosterExit[];
  foreignReview: ReturnType<typeof reviewForeignPlayers>;
  growth: ReturnType<typeof growthPhase>;
  draftPicks: DraftPick[];
  freeAgentSignings: number;
  foreignSignings: number;
  mlbDepartures: MlbDeparture[];
  /** The user's players whose posting request the CPU-run winter turned down. */
  postingRefusals: MlbDeparture[];
  declaredFreeAgents: Player[];
  freeAgentMoves: number;
  overseas: Player[];
  /** Players who ended their careers in MLB this winter. */
  retiredAbroad: Player[];
}

/**
 * The whole offseason with every club, the user's included, managed by the CPU: the same
 * order the interactive offseason screen follows (foreign review, service time, growth,
 * budgets, MLB departures, FA declarations, pre-draft cuts, the FA and foreign markets, CPU
 * trades, the draft in standings order, final cuts, contract renewals). The user's club
 * takes part in cuts, signings and the draft but is never traded away, and, as when the
 * user runs the winter, never posts a player to MLB.
 */
export function runFullOffseason(
  teams: Teams,
  options: {
    year: number;
    seasonStats: AccumulatedStats;
    farmStats?: FarmStats | null;
    draftOrder: TeamKey[];
    userTeam: TeamKey;
    outcome?: SeasonOutcome;
    overseas?: readonly Player[];
    /**
     * The winter training that follows growth (the club's coaches, the farm facility, the
     * playing-time breakthroughs), applied where the offseason screen applies it: to the
     * opened rosters, before the markets.
     */
    develop?: (teams: Teams) => Teams;
    /** How the draft is run (each club's scouts, 新人の適応); the bare draft without. */
    draft?: CpuDraftOptions;
    /**
     * CPU trades again after the user's own trade window, as the offseason screen runs a
     * second, shorter round (3) once the user is done.
     */
    lateTradeRounds?: number;
    /** The user's club's budget ceiling and levy at the difficulty (7b). */
    clubFinanceRules?: ClubFinanceRules | null;
  },
  context?: NarrativeEventContext,
): FullOffseasonResult {
  const opening = openOffseason(
    teams,
    {
      year: options.year,
      seasonStats: options.seasonStats,
      farmStats: options.farmStats,
      outcome: options.outcome,
      consentWithheldBy: options.userTeam,
      overseas: options.overseas,
      clubFinanceRules: options.clubFinanceRules,
    },
    context,
  );
  // The user's players who asked to be posted are turned down, as an unanswered request is
  // when the user runs the winter: they stay and open the season out of sorts.
  const answered = opening.mlb.postingRequests.reduce(
    (teams, request) => refusePosting(teams, request.teamKey, request.player.id),
    opening.teams,
  );
  const refused = { ...opening, teams: answered };
  const opened = options.develop ? { ...refused, teams: options.develop(refused.teams) } : refused;
  const rosterOptions: CpuRosterOptions = {
    excludedTeam: null,
    year: options.year,
    outcome: options.outcome,
  };
  const foreignMarket = genForeignMarket(options.year + 1, opened.teams);
  const openingRosters = rosterIdsByTeam(opened.teams, opened.declared);
  const hasRoom = winterRosterRoom({ ...rosterOptions, openingRosters });
  const afterFreeAgents = settleFreeAgency(
    opened.teams,
    opened.freeAgentMarket,
    { excludedTeam: null, outcome: options.outcome, hasRoom },
    context,
  );
  const afterForeign = cpuAutoSignMarketRounds(
    afterFreeAgents.teams,
    foreignMarket,
    'foreign',
    4,
    null,
    context,
    options.outcome,
    { hasRoom },
  );
  const firstTrades = cpuAutoTradeBetweenTeams(
    afterForeign.teams,
    options.userTeam,
    8,
    context,
    options.outcome,
  );
  const traded = options.lateTradeRounds
    ? cpuAutoTradeBetweenTeams(
        firstTrades,
        options.userTeam,
        options.lateTradeRounds,
        context,
        options.outcome,
      )
    : firstTrades;
  const draft = runCpuDraft(
    traded,
    DEFAULTS.draftRounds,
    context,
    options.draftOrder,
    options.draft,
  );
  const finalized = finalizeCpuRosters(draft.teams, { ...rosterOptions, openingRosters }, context);
  return {
    teams: renewContracts(finalized.teams, options.seasonStats),
    exits: [
      ...opened.foreignReview.exits,
      ...opened.mlb.exits,
      ...opened.prepared.exits,
      ...finalized.exits,
    ],
    foreignReview: opened.foreignReview,
    growth: opened.growth,
    draftPicks: draft.picks,
    freeAgentSignings: afterFreeAgents.signed,
    foreignSignings: foreignMarket.length - afterForeign.remaining.length,
    mlbDepartures: opened.mlb.departures,
    postingRefusals: opened.mlb.postingRequests,
    declaredFreeAgents: opened.declared,
    freeAgentMoves: afterFreeAgents.moved,
    overseas: [...opened.overseas, ...afterFreeAgents.unsignedReturnees],
    retiredAbroad: opened.retiredAbroad,
  };
}

/**
 * Offseasons run on freshly generated rosters before a world opens. Generated rosters
 * start well below the talent level the draft, growth and retirement cycle settles at,
 * and the generated record-class stars retire before home-grown ones replace them (a dip
 * in stars around years 10-16), so without this the first two decades of every world played
 * in a different era from the rest, and balance tuned on the opening season did not describe
 * the league a long-term player actually watches.
 */
export const SETTLED_LEAGUE_BURN_IN_YEARS = 20;

export function initSettledTeams(
  firstSeason = 2026,
  burnInYears = SETTLED_LEAGUE_BURN_IN_YEARS,
): Teams {
  return initSettledWorld(firstSeason, burnInYears).teams;
}

/** The settled league and the stars it has already sent to MLB, who may come back. */
export function initSettledWorld(
  firstSeason = 2026,
  burnInYears = SETTLED_LEAGUE_BURN_IN_YEARS,
): { teams: Teams; overseas: Player[] } {
  let teams = withTeamContractDefaults(initTeams());
  let overseas: Player[] = [];
  for (let index = 0; index < burnInYears; index += 1) {
    const year = firstSeason - burnInYears + index;
    const offseason = runAutomatedOffseason(teams, {
      year,
      overseas,
      // No games are played between these winters: each player grows on the playing time
      // that their place on the club would have given (burnInPlayingTime.ts).
      growthStats: estimatedPlayingTime(teams, year),
    });
    teams = offseason.teams;
    overseas = offseason.overseas;
  }
  // No season has moved the budgets either: each club opens on an ordinary season's.
  return { teams: openingFinances(teams), overseas };
}

/** Called by the user-retirement command, before removing the explicitly selected players. */
export function retirePlayers(
  teams: Teams,
  teamKey: TeamKey,
  ids: readonly string[],
  context?: NarrativeEventContext,
) {
  const selected = new Set(ids);
  const team = teams[teamKey];
  const removed = [...team.pitchers, ...team.fielders].filter((p) => selected.has(p.id));
  for (const player of removed)
    context?.emit({
      type: 'transaction',
      id: `transaction:retirement:${context.year}:${teamKey}:${player.id}`,
      year: context.year,
      date: context.date,
      transactionKind: 'retirement',
      playerId: player.id,
      playerName: player.name,
      fromTeamKey: teamKey,
      exitReason: 'userRetirement',
      // Like the CPU clubs' retirements, the article gives his age.
      ageAtExit: player.age,
    });
  return {
    teams: {
      ...teams,
      [teamKey]: {
        ...team,
        pitchers: team.pitchers.filter((p) => !selected.has(p.id)),
        fielders: team.fielders.filter((p) => !selected.has(p.id)),
      },
    },
    retiredPlayers: removed,
  };
}
