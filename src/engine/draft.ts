import type { NarrativeEventContext } from '../narrative/types';
import {
  CENTRAL,
  CLUB_PLAN_BALANCE,
  FIELD_POSITIONS,
  PACIFIC,
  PLAYER_DEVELOPMENT_BALANCE,
} from '../data';
import { generateBatter, generatePitcher, type PlayerGenerationOptions } from './players';
import { clamp, gaussian, hashSeed, random, randomChoice, randomInt } from './random';
import { bestLineup, calcOVR, effectiveOVR, topStarters } from './ratings';
import { buildDraftProspectSnapshotMap, type DraftProspectSnapshot } from './draftEvaluation';
import { applyProEntryAdaptation, scoutProspectForClub } from './draftScouting';
import { potentialUpside, teamNeedsScore } from './market';
import { relativeDraftNeedScores, type AnalysisSlotId } from './teamAnalysis';
import type {
  DraftOrigin,
  FieldPosition,
  PitcherRole,
  Player,
  StandingRecord,
  Team,
  TeamKey,
  Teams,
} from './types';

export type DraftPick = Player & { teamKey: TeamKey; round: number };
export interface FirstRoundWaveResult {
  picks: DraftPick[];
  unresolvedTeams: TeamKey[];
  bids: Record<string, TeamKey[]>;
}

function prospectFutureBonus(player: Player): number {
  const maximumPotentialGap = Math.max(
    0,
    ...Object.entries(player.pot).map(([key, value]) => {
      const current = player.p[key as keyof typeof player.p];
      return typeof value === 'number' && typeof current === 'number' ? value - current : 0;
    }),
  );
  return (
    maximumPotentialGap * 0.12 +
    (player.potentialClass === 'elite' ? 6 : 0) +
    (player.generationalTalent ? 12 : 0) +
    (player.age <= 19 ? 1 : 0)
  );
}

/** A 規格外素材 for a prospect of 88 or more: wide, elite potential and one standout
 * ability. `force` true makes one at any quality, false none. */
function applyGenerationalTalent(player: Player, quality: number, force?: boolean): Player {
  if (force === false || (quality < 88 && force !== true)) return player;
  const developmentParameters = player.isP
    ? (['vel', 'ctrl', 'stam', 'nobi', 'fld'] as const)
    : ([
        'cf',
        'cb',
        'pw',
        'dc',
        'sp',
        ...(player.pos === '捕手' ? (['ld'] as const) : []),
      ] as const);
  const broadPotential = { ...player.pot };
  for (const parameter of developmentParameters) {
    const current = Number(player.p[parameter] ?? 0);
    broadPotential[parameter] = Math.min(
      PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite,
      Math.max(
        Number(broadPotential[parameter] ?? current),
        current + randomInt(38, 62),
        Math.round(quality * (1.03 + random() * 0.24)),
      ),
    );
  }
  const talented: Player = {
    ...player,
    potentialClass: 'elite',
    generationalTalent: true,
    pot: broadPotential,
  };
  if (talented.isP) {
    const signature = randomChoice(['vel', 'ctrl', 'nobi'] as const);
    const current = Number(talented.p[signature] ?? 0);
    const boosted = Math.max(current, randomInt(92, 112));
    return {
      ...talented,
      p: { ...talented.p, [signature]: boosted },
      pot: {
        ...talented.pot,
        [signature]: Math.max(Number(talented.pot[signature] ?? 0), boosted + randomInt(8, 18)),
      },
    };
  }

  const signature = randomChoice(['cf', 'cf', 'cb', 'cb', 'pw', 'sp', 'df'] as const);
  const signatureValue = Math.max(
    Number(talented.p[signature] ?? 0),
    signature === 'pw' ? randomInt(96, 114) : randomInt(92, 114),
  );
  const secondary = randomChoice(
    (['cf', 'cb', 'pw', 'sp', 'df'] as const).filter((parameter) => parameter !== signature),
  );
  const secondaryValue = Math.max(Number(talented.p[secondary] ?? 0), randomInt(74, 98));
  return {
    ...talented,
    p: { ...talented.p, [signature]: signatureValue, [secondary]: secondaryValue },
    pot: {
      ...talented.pot,
      [signature]: Math.max(
        Number(talented.pot[signature] ?? 0),
        signatureValue + randomInt(10, 20),
      ),
      [secondary]: Math.max(
        Number(talented.pot[secondary] ?? 0),
        secondaryValue + randomInt(8, 16),
      ),
    },
  };
}

function calibrateDraftBatter(player: Player): Player {
  if (player.isP) return player;
  const contactBonus = 3;
  const fieldingAdjustment = -3;
  const ratingCeiling = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const potentialCeiling =
    player.potentialClass === 'elite'
      ? PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite
      : PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.standard;
  const cf = Math.min(ratingCeiling, Number(player.p.cf ?? 0) + contactBonus);
  const cb = Math.min(ratingCeiling, Number(player.p.cb ?? 0) + contactBonus);
  const df = Math.max(1, Number(player.p.df ?? 0) + fieldingAdjustment);
  return {
    ...player,
    p: { ...player.p, cf, cb, df },
    pot: {
      ...player.pot,
      cf: Math.max(cf, Math.min(potentialCeiling, Number(player.pot.cf ?? cf) + contactBonus)),
      cb: Math.max(cb, Math.min(potentialCeiling, Number(player.pot.cb ?? cb) + contactBonus)),
      df: Math.max(df, Number(player.pot.df ?? df) + fieldingAdjustment),
    },
  };
}

/** Lineup, rotation and bullpen in one figure (the measure the owner's expectations rank
 * clubs by). */
export function teamStrength(team: Team): number {
  return Math.round(teamStrengthRaw(team));
}

/** teamStrength before rounding, for comparisons finer than a whole point. */
export function teamStrengthRaw(team: Team): number {
  const lineup = bestLineup(team).slice(0, 9);
  const batting = lineup.length
    ? lineup.reduce(
        (total, player) => total + effectiveOVR(player, player._assignedPos ?? player.pos),
        0,
      ) / lineup.length
    : 50;
  const starters = topStarters(team).slice(0, 5);
  const starting = starters.length
    ? starters.reduce((total, player) => total + calcOVR(player), 0) / starters.length
    : 50;
  const bullpen = team.pitchers
    .filter((player) => player.role !== '先発')
    .sort((first, second) => calcOVR(second) - calcOVR(first))
    .slice(0, 6);
  const relief = bullpen.length
    ? bullpen.reduce((total, player) => total + calcOVR(player), 0) / bullpen.length
    : 50;
  return batting * 0.45 + starting * 0.3 + relief * 0.25;
}

/** 1位候補 from 先発 down: the draft's mix of pitcher roles. */
export const DRAFT_PITCHER_ROLES = [
  '先発',
  '先発',
  '先発',
  '先発',
  'リリーフ',
  'リリーフ',
  'リリーフ',
  'クローザー',
] as const satisfies readonly PitcherRole[];

/** Where a prospect comes from: 高卒 46%, 大卒 36%, 社会人 18%. */
export function drawDraftOrigin(): DraftOrigin {
  const originRoll = random();
  return originRoll < 0.46 ? '高卒' : originRoll < 0.82 ? '大卒' : '社会人';
}

/** A prospect's age on draft day, by where they come from. */
export const DRAFT_AGE_RANGE: Record<DraftOrigin, readonly [number, number]> = {
  高卒: [18, 19],
  大卒: [21, 22],
  社会人: [23, 25],
};

export function drawDraftAge(origin: DraftOrigin): number {
  const [low, high] = DRAFT_AGE_RANGE[origin];
  return randomInt(low, high);
}

/**
 * How good the prospect really is (the 素材の格 behind the label): most come from the broad
 * pool (mean 58), some are ready for the 一軍 (mean 78) and a few are once-in-a-generation
 * talents (mean 102); older routes bring more of both.
 */
export function drawDraftQuality(origin: DraftOrigin): number {
  const immediateChance = origin === '高卒' ? 0.07 : origin === '大卒' ? 0.13 : 0.16,
    monsterChance = origin === '高卒' ? 0.012 : origin === '大卒' ? 0.023 : 0.03;
  let quality = Math.max(32, Math.min(96, gaussian(58, 14)));
  if (random() < immediateChance) quality = Math.max(60, Math.min(104, gaussian(78, 8)));
  if (random() < monsterChance) quality = Math.max(88, Math.min(124, gaussian(102, 8)));
  return quality;
}

/** The label scouts give a prospect of this quality and age. */
export type ProspectLabel = '怪物候補' | '即戦力候補' | '素材型' | '有望株';
export function prospectLabelOf(quality: number, age: number): ProspectLabel {
  return quality >= 90
    ? '怪物候補'
    : quality >= 75
      ? '即戦力候補'
      : age <= 19
        ? '素材型'
        : '有望株';
}

/** What a caller may fix about a prospect (the debug 新人として作り直す); the rest is drawn
 * as the draft draws it. `generationalTalent` true makes one of any quality, false none. */
export interface DraftProspectOptions extends PlayerGenerationOptions {
  generationalTalent?: boolean;
}

/** One prospect, made exactly as the draft makes them. */
export function buildDraftProspect(
  position: FieldPosition | PitcherRole,
  draftOrigin: DraftOrigin,
  age: number,
  quality: number,
  options: DraftProspectOptions = {},
): Player {
  const { generationalTalent, ...generation } = options;
  const generated =
    position === '先発' || position === 'リリーフ' || position === 'クローザー'
      ? generatePitcher('draft', age, quality, position, generation)
      : generateBatter('draft', age, position, quality, generation);
  return {
    ...applyGenerationalTalent(calibrateDraftBatter(generated), quality, generationalTalent),
    draftOrigin,
    note: `${draftOrigin}・${prospectLabelOf(quality, age)}`,
  };
}

export function generateDraftProspects(): Player[] {
  const pool: Player[] = [];
  for (let index = 0; index < 96; index += 1) {
    const position: FieldPosition | PitcherRole =
        index < 40 ? randomChoice([...DRAFT_PITCHER_ROLES]) : randomChoice(FIELD_POSITIONS),
      draftOrigin = drawDraftOrigin(),
      age = drawDraftAge(draftOrigin);
    const quality = drawDraftQuality(draftOrigin);
    pool.push(buildDraftProspect(position, draftOrigin, age, quality));
  }
  return pool.sort(
    (first, second) =>
      (second.isP ? calcOVR(second) : calcOVR(second, second.pos)) +
      prospectFutureBonus(second) -
      ((first.isP ? calcOVR(first) : calcOVR(first, first.pos)) + prospectFutureBonus(first)),
  );
}

/** Headless fallback for callers that do not have a completed season table. The playable
 * offseason uses draftOrderFromStandings so FA/trades can never rewrite the prior season. */
export function draftOrder(teams: Teams): TeamKey[] {
  return [...CENTRAL, ...PACIFIC].sort(
    (first, second) => teamStrength(teams[first]) - teamStrength(teams[second]),
  );
}

/** Freeze the NPB-style second-round order from the completed regular season. Within
 * each league the worst club picks first; the league that performed better in
 * interleague play gets the first slot at each rank. */
export function draftOrderFromStandings(
  standings: Record<TeamKey, StandingRecord>,
  interleagueStandings?: Record<TeamKey, StandingRecord>,
): TeamKey[] {
  const worstFirst = (league: readonly TeamKey[]) =>
    [...league].sort((first, second) => {
      const firstRank = standings[first].rank ?? 0;
      const secondRank = standings[second].rank ?? 0;
      if (firstRank !== secondRank) return secondRank - firstRank;
      return (standings[first].pct ?? 0) - (standings[second].pct ?? 0);
    });
  const central = worstFirst(CENTRAL);
  const pacific = worstFirst(PACIFIC);
  const leagueInterleagueResult = (league: readonly TeamKey[]) =>
    league.reduce(
      (result, teamKey) => ({
        wins: result.wins + (interleagueStandings?.[teamKey].w ?? 0),
        runDifferential:
          result.runDifferential +
          (interleagueStandings?.[teamKey].rs ?? 0) -
          (interleagueStandings?.[teamKey].ra ?? 0),
      }),
      { wins: 0, runDifferential: 0 },
    );
  const centralInterleague = leagueInterleagueResult(CENTRAL);
  const pacificInterleague = leagueInterleagueResult(PACIFIC);
  const centralFirst =
    centralInterleague.wins !== pacificInterleague.wins
      ? centralInterleague.wins > pacificInterleague.wins
      : centralInterleague.runDifferential !== pacificInterleague.runDifferential
        ? centralInterleague.runDifferential > pacificInterleague.runDifferential
        : random() < 0.5;
  const first = centralFirst ? central : pacific;
  const second = centralFirst ? pacific : central;
  const order: TeamKey[] = [];
  for (let index = 0; index < Math.max(first.length, second.length); index += 1) {
    if (first[index]) order.push(first[index] as TeamKey);
    if (second[index]) order.push(second[index] as TeamKey);
  }
  return order;
}

/** Round 1 is simultaneous bidding. Round 2 starts from the frozen reverse-standing
 * order, then subsequent rounds alternate direction. */
export function draftRoundOrder(order: TeamKey[], round: number): TeamKey[] {
  return round >= 3 && round % 2 === 1 ? [...order].reverse() : [...order];
}

/** Resolve one simultaneous first-round nomination wave. A contested prospect is awarded
 * by equal-probability lottery; losing clubs remain unresolved and bid again next wave. */
export function resolveFirstRoundWave(
  teams: Teams,
  prospects: Player[],
  biddingTeams: readonly TeamKey[],
  playerTeam: TeamKey | null = null,
  userChoice: Player | null = null,
  options?: { scoutingByTeam?: Partial<Record<TeamKey, number>>; year?: number },
): FirstRoundWaveResult {
  const bidsByProspect = new Map<string, TeamKey[]>();
  const unresolvedWithoutBid: TeamKey[] = [];
  for (const teamKey of biddingTeams) {
    const selected =
      teamKey === playerTeam
        ? userChoice && prospects.some((prospect) => prospect.id === userChoice.id)
          ? userChoice
          : undefined
        : cpuDraftPick(teams[teamKey], prospects, {
            teams,
            round: 1,
            scoutingPower: options?.scoutingByTeam?.[teamKey],
            year: options?.year,
          });
    if (!selected) {
      unresolvedWithoutBid.push(teamKey);
      continue;
    }
    const bidders = bidsByProspect.get(selected.id) ?? [];
    bidders.push(teamKey);
    bidsByProspect.set(selected.id, bidders);
  }

  const picks: DraftPick[] = [];
  const unresolvedTeams = [...unresolvedWithoutBid];
  for (const [prospectId, bidders] of bidsByProspect) {
    const prospect = prospects.find((candidate) => candidate.id === prospectId);
    if (!prospect || !bidders.length) {
      unresolvedTeams.push(...bidders);
      continue;
    }
    const winner = randomChoice(bidders);
    picks.push({ ...prospect, teamKey: winner, round: 1 });
    unresolvedTeams.push(...bidders.filter((teamKey) => teamKey !== winner));
  }
  return {
    picks,
    unresolvedTeams,
    bids: Object.fromEntries(bidsByProspect.entries()),
  };
}

function clubDraftPolicyFit(team: Team, prospect: Player): number {
  const pol = team.pol;
  const pitBias = (pol.pitF - 5.92) * (prospect.isP ? 0.75 : -0.45);
  const pwrBias = !prospect.isP ? ((prospect.p.pw ?? 55) - 58) * (pol.pwrF - 6.0) * 0.04 : 0;
  const devBias =
    (prospect.draftOrigin === '高卒' ? 1 : prospect.draftOrigin === '社会人' ? -0.6 : -0.2) *
    (pol.dev - 6.25) *
    0.7;
  return pitBias + pwrBias + devBias + youthPolicyDraftFit(team, prospect);
}

/** 7b: a club on the 若手・育成重視 policy (the user's choice, when おまかせ drafts for it)
 * drafts for the years ahead: the high-school players and those with the most room to grow
 * over the ready-made ones. */
export function youthPolicyDraftFit(team: Team, prospect: Player): number {
  if (team.rosterPolicy !== 'youth') return 0;
  const balance = CLUB_PLAN_BALANCE.youthPolicyDraft;
  const origin =
    prospect.draftOrigin === '高卒'
      ? balance.highSchool
      : prospect.draftOrigin === '社会人'
        ? balance.industrial
        : 0;
  return origin + (prospect.potentialClass === 'elite' ? balance.elite : 0);
}

/** Deterministic per-club scout opinion (-4.2 to +4.2), consuming zero main-stream RNG draws. */
function scoutOpinionJitter(teamKey: TeamKey, prospectId: string): number {
  const h = hashSeed(`${teamKey}:scout-v1:${prospectId}`);
  return ((h % 2001) / 1000 - 1) * 4.2;
}

const prospectBaseScoreCache = new WeakMap<Player, number>();
function cachedProspectBasePlusFuture(prospect: Player): number {
  const cached = prospectBaseScoreCache.get(prospect);
  if (cached !== undefined) return cached;
  const sluggerUpside = !prospect.isP
    ? Math.max(0, Math.max(prospect.p.pw ?? 0, prospect.pot?.pw ?? 0) - 82) * 0.09
    : 0;
  const baseAbility = prospect.isP
    ? calcOVR(prospect) * 0.59 + potentialUpside(prospect)
    : effectiveOVR(prospect, prospect.pos) * 0.72 + potentialUpside(prospect) + sluggerUpside;
  const total = baseAbility + prospectFutureBonus(prospect);
  prospectBaseScoreCache.set(prospect, total);
  return total;
}

/** Fielders at one primary position a club carries before another weighs against a pick
 * (about 35 fielders over 8 positions; catchers, who rest and warm up the bullpen, more).
 * Only a crowd is held back: a tighter limit (4) spread the positions further but gave
 * every lineup more depth, and the bullpen's busiest arm about 9 more innings a season. */
const fielderDepthAt = (position: string | undefined) => (position === '捕手' ? 7 : 6);
/** What each one beyond that takes off a prospect's draft score. */
const FIELDER_CROWD_PENALTY = 6;

export function cpuDraftPick(
  team: Team,
  prospects: Player[],
  context?: { teams?: Teams; round?: number; scoutingPower?: number; year?: number },
): Player | undefined {
  const pitcherDeficit = Math.max(0, 28 - team.pitchers.length);
  const fielderDeficit = Math.max(0, 35 - team.fielders.length);
  const round = context?.round ?? 2;
  const strictCountFilter =
    !context?.teams || round >= 2 || Math.abs(pitcherDeficit - fielderDeficit) >= 2;
  const positionPool =
    strictCountFilter && pitcherDeficit > fielderDeficit
      ? prospects.filter((player) => player.isP)
      : strictCountFilter && fielderDeficit > pitcherDeficit
        ? prospects.filter((player) => !player.isP)
        : prospects;

  const relativeNeeds = context?.teams ? relativeDraftNeedScores(context.teams, team.key) : null;
  const starterCount = team.pitchers.filter((p) => p.role === '先発').length;
  const relieverCount = team.pitchers.filter((p) => p.role !== '先発').length;
  const scoutingPower = context?.scoutingPower;
  const scoutYear = context?.year ?? 2026;

  let best: Player | undefined;
  let bestScore = -Infinity;
  for (const prospect of positionPool.length ? positionPool : prospects) {
    let score: number;
    if (relativeNeeds) {
      const slot: AnalysisSlotId = prospect.isP
        ? (prospect.role ?? 'リリーフ')
        : ((prospect.pos ?? '一塁手') as AnalysisSlotId);
      const needBonus = clamp((relativeNeeds[slot] ?? 0) * 1.1, -8, 14);
      let depthGuard = 0;
      if (!prospect.isP && round >= 2) {
        // The need above is the starter's, which a draftee seldom fills at once: with
        // nothing checking depth, a club drafted the same position year after year (14 of
        // 19 farm fielders 中堅手). A position already deep weighs against another (8a).
        // Not in the first round, which takes the best talent wherever he plays (the
        // league's sluggers come from there: weighing it too left a third fewer 30-homer
        // seasons).
        const crowd = team.fielders.filter((f) => f.pos === prospect.pos).length;
        depthGuard -= Math.max(0, crowd - fielderDepthAt(prospect.pos)) * FIELDER_CROWD_PENALTY;
      }
      if (round >= 2) {
        if (prospect.isP) {
          if (prospect.role === '先発' && starterCount < 10) depthGuard = (10 - starterCount) * 4;
          else if (prospect.role !== '先発' && relieverCount < 13)
            depthGuard = (13 - relieverCount) * 3.5;
        } else {
          const posCount = team.fielders.filter(
            (f) => f.pos === prospect.pos || f.positions?.some((e) => e.pos === prospect.pos),
          ).length;
          if (posCount < 3) depthGuard = (3 - posCount) * 6;
        }
      }
      if (scoutingPower !== undefined) {
        score =
          scoutProspectForClub(prospect, team.key, scoutingPower, scoutYear).perceivedDraftScore +
          needBonus +
          depthGuard +
          clubDraftPolicyFit(team, prospect) +
          scoutOpinionJitter(team.key, prospect.id) * 0.45;
      } else {
        score =
          cachedProspectBasePlusFuture(prospect) +
          needBonus +
          depthGuard +
          clubDraftPolicyFit(team, prospect) +
          scoutOpinionJitter(team.key, prospect.id);
      }
    } else if (scoutingPower !== undefined) {
      const perceived = scoutProspectForClub(
        prospect,
        team.key,
        scoutingPower,
        scoutYear,
      ).perceivedDraftScore;
      score =
        perceived +
        clubDraftPolicyFit(team, prospect) +
        scoutOpinionJitter(team.key, prospect.id) * 0.5;
    } else {
      score = teamNeedsScore(team, prospect) + prospectFutureBonus(prospect);
    }
    if (score > bestScore) {
      best = prospect;
      bestScore = score;
    }
  }
  return best;
}

export function applyDraftPicks(
  teams: Teams,
  picks: DraftPick[],
  context?: NarrativeEventContext,
  prospectSnapshots?: ReadonlyMap<string, DraftProspectSnapshot>,
): Teams {
  const next = { ...teams };
  for (const pick of picks) {
    if (
      Object.values(next).some((t) => [...t.pitchers, ...t.fielders].some((p) => p.id === pick.id))
    )
      continue;
    const team = { ...next[pick.teamKey] };
    const signed = {
      ...pick,
      tk: pick.teamKey,
      originTeam: pick.teamKey,
      rookieSeason: true,
      draftRound: pick.round,
    };
    if (signed.isP) team.pitchers = [...team.pitchers, signed];
    else team.fielders = [...team.fielders, signed];
    next[pick.teamKey] = team;
    if (context)
      context.emit({
        type: 'draft',
        id: `draft:${context.year}:${pick.teamKey}:${pick.round}:${pick.id}`,
        year: context.year,
        date: context.date,
        teamKey: pick.teamKey,
        playerId: pick.id,
        playerName: pick.name,
        round: pick.round,
        origin: pick.draftOrigin,
        ...(prospectSnapshots?.get(pick.id)
          ? { prospectSnapshot: structuredClone(prospectSnapshots.get(pick.id)!) }
          : {}),
      });
  }
  return next;
}

/**
 * How the in-app draft is run, for a draft the CPU plays on the user's behalf (おまかせ):
 * every club bids on what its own scouts see, and the class meets the pro game (新人の
 *適応) once it is in, exactly as the draft screen does. Without it, the bare engine draft
 * (used to build the generated league's past) picks on true value.
 */
export interface CpuDraftOptions {
  scoutingByTeam?: Partial<Record<TeamKey, number>>;
  /** The draft's year, for the scouting reports and the 新人の適応 draw. */
  year?: number;
  adaptRookies?: boolean;
  /** The class to draft from; a fresh one is drawn when not given. */
  prospects?: readonly Player[];
}

export function runCpuDraft(
  teams: Teams,
  rounds = 6,
  context?: NarrativeEventContext,
  /** Waiver order; defaults to reverse team strength when standings are not available. */
  order: TeamKey[] = draftOrder(teams),
  options: CpuDraftOptions = {},
): { teams: Teams; picks: DraftPick[] } {
  let prospects = options.prospects ? [...options.prospects] : generateDraftProspects();
  const prospectSnapshots = buildDraftProspectSnapshotMap(prospects);
  const scouted = { scoutingByTeam: options.scoutingByTeam, year: options.year };
  // The draft screen fills rosters pick by pick as the draft goes and announces the class
  // once, adapted, at the end; the bare draft announces each pick as it is made.
  const pickContext = options.adaptRookies ? undefined : context;
  let nextTeams = teams;
  const picks: DraftPick[] = [];
  let unresolved = [...order];
  while (unresolved.length && rounds >= 1) {
    const wave = resolveFirstRoundWave(nextTeams, prospects, unresolved, null, null, scouted);
    if (!wave.picks.length) throw new Error('Draft first-round bidding could not resolve.');
    picks.push(...wave.picks);
    nextTeams = applyDraftPicks(nextTeams, wave.picks, pickContext, prospectSnapshots);
    const wonIds = new Set(wave.picks.map((pick) => pick.id));
    prospects = prospects.filter((prospect) => !wonIds.has(prospect.id));
    unresolved = wave.unresolvedTeams;
  }
  for (let round = 2; round <= rounds; round += 1) {
    for (const teamKey of draftRoundOrder(order, round)) {
      const selected = cpuDraftPick(nextTeams[teamKey], prospects, {
        teams: nextTeams,
        round,
        scoutingPower: options.scoutingByTeam?.[teamKey],
        year: options.year,
      });
      if (!selected) throw new Error(`Draft pool exhausted in round ${round}.`);
      const pick = { ...selected, teamKey, round };
      picks.push(pick);
      nextTeams = applyDraftPicks(nextTeams, [pick], pickContext, prospectSnapshots);
      prospects = prospects.filter((prospect) => prospect.id !== selected.id);
    }
  }
  if (!options.adaptRookies) return { teams: nextTeams, picks };
  const adapted = applyProEntryAdaptation(picks, options.year ?? 2026);
  return {
    teams: applyDraftPicks(teams, adapted.picks, context, prospectSnapshots),
    picks: adapted.picks,
  };
}
