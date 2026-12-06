import { CENTRAL, CONTRACT_BALANCE, FINANCE_BALANCE, PACIFIC, TINFO } from '../data';
import { isForeignPlayer } from './foreign';
import { popularityOf, popularityRevenueFactor, teamPopularity } from './popularity';
import { clamp } from './random';
import { calcOVR } from './ratings';
import type {
  AccumulatedStats,
  Player,
  PlayerStats,
  StandingRecord,
  Team,
  TeamFinance,
  TeamKey,
  Teams,
} from './types';

const teamKeys = (): TeamKey[] => [...CENTRAL, ...PACIFIC];
const playerOvr = (player: Player): number => calcOVR(player, player.isP ? undefined : player.pos);
const rosterOf = (team: Team): Player[] => [...team.pitchers, ...team.fielders];

/** Salaries are quoted the way NPB reports them: 10万 steps below 1,000万, 100万 steps
 * below 1億 and 1,000万 steps above. */
export function roundSalary(value: number): number {
  const step = value < 1000 ? 10 : value < 10000 ? 100 : 1000;
  return clamp(
    Math.round(value / step) * step,
    CONTRACT_BALANCE.minimumSalary,
    CONTRACT_BALANCE.maximumSalary,
  );
}

/** Budgets and revenue move in 1,000万 steps. */
const roundBudget = (value: number): number => Math.round(value / 1000) * 1000;

/** "1億2000万円" / "8500万円". */
export function formatManYen(value: number): string {
  const rounded = Math.round(value);
  const oku = Math.floor(rounded / 10000);
  const man = rounded % 10000;
  if (!oku) return `${man.toLocaleString()}万円`;
  return man ? `${oku}億${man}万円` : `${oku}億円`;
}

/** What the open market pays this player for one season. Above 3億 the curve flattens,
 * so only the very best reach the maximum. */
export function marketSalary(player: Player): number {
  const balance = CONTRACT_BALANCE;
  const curve =
    balance.curveBase * Math.exp((playerOvr(player) - balance.curvePivot) / balance.curveScale);
  const base =
    curve > balance.compressionStart
      ? balance.compressionStart * (1 + Math.log(curve / balance.compressionStart))
      : curve;
  const ageFactor =
    player.age > balance.declineAge
      ? Math.max(
          balance.minimumAgeFactor,
          1 - (player.age - balance.declineAge) * balance.declinePerYear,
        )
      : 1;
  return roundSalary(base * ageFactor);
}

export function domesticFreeAgencyYears(player: Player): number {
  return player.draftOrigin === '高卒'
    ? CONTRACT_BALANCE.domesticFreeAgencyYearsHighSchool
    : CONTRACT_BALANCE.domesticFreeAgencyYears;
}

/** Service years the player's current FA rights are measured from. */
function serviceSinceRights(player: Player): number {
  const service = player.serviceYears ?? 0;
  return player.faExercisedAt == null ? service : service - player.faExercisedAt;
}

/** Holds domestic FA rights (first acquisition, or re-acquired four years after using them). */
export function hasDomesticFreeAgency(player: Player): boolean {
  if (isForeignPlayer(player)) return false;
  return player.faExercisedAt == null
    ? (player.serviceYears ?? 0) >= domesticFreeAgencyYears(player)
    : serviceSinceRights(player) >= CONTRACT_BALANCE.reacquireYears;
}

export function hasOverseasFreeAgency(player: Player): boolean {
  if (isForeignPlayer(player)) return false;
  return player.faExercisedAt == null
    ? (player.serviceYears ?? 0) >= CONTRACT_BALANCE.overseasFreeAgencyYears
    : serviceSinceRights(player) >= CONTRACT_BALANCE.reacquireYears;
}

/** Seasons until domestic FA rights, or 0 when the player holds them. */
export function yearsUntilFreeAgency(player: Player): number | null {
  if (isForeignPlayer(player)) return null;
  const needed =
    player.faExercisedAt == null
      ? domesticFreeAgencyYears(player)
      : player.faExercisedAt + CONTRACT_BALANCE.reacquireYears;
  return Math.max(0, needed - (player.serviceYears ?? 0));
}

/** Share of the market salary a player earns before free agency frees him to test it. */
function serviceShare(player: Player): number {
  if (isForeignPlayer(player) || hasDomesticFreeAgency(player) || player.faExercisedAt != null)
    return 1;
  return Math.min(
    1,
    CONTRACT_BALANCE.preFreeAgencyShareBase +
      CONTRACT_BALANCE.preFreeAgencySharePerYear * (player.serviceYears ?? 0),
  );
}

/** -1..1: how the season's numbers compare with an average regular's, weighted by playing
 * time. Shared with the foreign-player review. */
export function performanceSignal(player: Player, stats: PlayerStats | undefined): number {
  if (!stats) return 0;
  if (!player.isP && stats.type === 'bat') {
    const onBase = stats.ab + stats.bb > 0 ? (stats.h + stats.bb) / (stats.ab + stats.bb) : 0;
    const totalBases = stats.s + stats.d * 2 + stats.t * 3 + stats.hr * 4;
    const slugging = stats.ab > 0 ? totalBases / stats.ab : 0;
    const reliability = clamp(stats.pa / 360, 0, 1);
    return clamp(((onBase + slugging - 0.7) / 0.35) * reliability, -1, 1);
  }
  if (player.isP && stats.type === 'pit') {
    const era = stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : 9;
    const strikeoutWalkSignal = (stats.k - stats.bb * 2) / Math.max(40, stats.ip3 / 3);
    const reliability = clamp(stats.ip3 / 240, 0, 1);
    return clamp(((3.4 - era) / 2.5 + strikeoutWalkSignal * 0.15) * reliability, -1, 1);
  }
  return 0;
}

/** A rookie's first contract, by how the draft valued him. */
function rookieSalary(player: Player): number {
  const byOrigin =
    player.draftOrigin === '高卒' ? 600 : player.draftOrigin === '社会人' ? 1200 : 1000;
  return roundSalary(Math.max(byOrigin, Math.min(marketSalary(player) * 0.4, 1600)));
}

/** A reasonable salary for a player who has none yet (a legacy save or a new world). */
export function estimatedSalary(player: Player): number {
  if (player.rookieSeason) return rookieSalary(player);
  return roundSalary(marketSalary(player) * serviceShare(player));
}

export const salaryOf = (player: Player): number => player.salary ?? estimatedSalary(player);

/** His salary for the coming season as his club plans on it: his contract's, or over the
 * winter, once it has run out, what his 契約更改 is expected to bring (renewalEstimate). */
export const committedSalary = (player: Player): number =>
  (player.contractYears ?? 1) <= 0 && player.renewalEstimate != null
    ? player.renewalEstimate
    : salaryOf(player);

/** The coming season's payroll, the raises the winter's 契約更改 will bring included. */
export function teamPayroll(team: Team): number {
  return rosterOf(team).reduce((total, player) => total + committedSalary(player), 0);
}

/** The payroll on the contracts as they stand, without the 契約更改 still to come. */
function contractPayroll(team: Team): number {
  return rosterOf(team).reduce((total, player) => total + salaryOf(player), 0);
}

function withoutRenewalEstimate(player: Player): Player {
  const copy = { ...player };
  delete copy.renewalEstimate;
  return copy;
}

/**
 * When the winter opens: what each player whose contract has run out is expected to sign
 * for at the 契約更改 (by his value, service time and season), so every step of the
 * winter, the user's budget line and the CPU clubs' bids, plans on next season's payroll
 * with the raises in it rather than last season's.
 */
export function projectRenewals(teams: Teams, seasonStats: AccumulatedStats = {}): Teams {
  const next = { ...teams };
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    const project = (raw: Player): Player => {
      const player = withContractDefaults(raw);
      if ((player.contractYears ?? 0) > 0)
        return player.renewalEstimate == null ? player : withoutRenewalEstimate(player);
      return { ...player, renewalEstimate: renewalSalary(player, seasonStats[player.id]) };
    };
    next[teamKey] = {
      ...team,
      pitchers: team.pitchers.map(project),
      fielders: team.fielders.map(project),
    };
  }
  return next;
}

/** NPB's 減額制限: the most of a salary a renewal may take away (40% above 1億, 25% below). */
export function reductionLimit(salary: number): number {
  return salary > CONTRACT_BALANCE.reductionLimitThreshold
    ? CONTRACT_BALANCE.reductionLimitHigh
    : CONTRACT_BALANCE.reductionLimitLow;
}

/** The lowest salary a renewal can give him: his salary less the 減額制限. Null for a player
 * without a salary yet, whose renewal is an estimate with no limit. */
export function renewalFloorSalary(player: Player): number | null {
  return player.salary == null
    ? null
    : roundSalary(player.salary * (1 - reductionLimit(player.salary)));
}

/** The winter's salary negotiation (契約更改) for a player whose contract has run out.
 * `clubFactor` below 1 is a club over its budget holding raises down. */
export function renewalSalary(player: Player, stats?: PlayerStats, clubFactor = 1): number {
  if (player.salary == null) return estimatedSalary(player);
  const balance = CONTRACT_BALANCE;
  const target =
    marketSalary(player) *
    serviceShare(player) *
    clubFactor *
    (1 + balance.performanceShare * performanceSignal(player, stats));
  const limit = reductionLimit(player.salary);
  return roundSalary(
    clamp(target, player.salary * (1 - limit), player.salary * balance.maximumRaiseMultiplier),
  );
}

/** Legacy players get service years estimated from their age and entry route. */
export function estimatedServiceYears(player: Player): number {
  if (isForeignPlayer(player)) return player.foreignProfile?.npbSeasons ?? 0;
  const entryAge = player.draftOrigin === '高卒' ? 18 : player.draftOrigin === '社会人' ? 24 : 22;
  const seasons = Math.max(0, player.age - entryAge);
  const regularShare = clamp((playerOvr(player) - 35) / 30, 0.2, 1);
  return Math.round(seasons * regularShare);
}

/** Fill in contract fields a player is missing; players that already have them are
 * returned as is. */
export function withContractDefaults(player: Player): Player {
  if (player.salary != null && player.serviceYears != null && player.contractYears != null)
    return player;
  const serviceYears = player.serviceYears ?? estimatedServiceYears(player);
  const withService = { ...player, serviceYears };
  return {
    ...withService,
    salary: player.salary ?? estimatedSalary(withService),
    contractYears: player.contractYears ?? (isForeignPlayer(player) ? 1 : 0),
  };
}

export function baseBudget(teamKey: TeamKey): number {
  return roundBudget(
    FINANCE_BALANCE.budgetAtBd60 + (TINFO[teamKey].bd - 60) * FINANCE_BALANCE.budgetPerBd,
  );
}

/**
 * 7b: the budget's ceiling (万円), the same for every club: `share` of the league's average
 * base budget (FINANCE_BALANCE.maximumBudgetShare; the user's club's at the difficulty, see
 * difficulty.ts userFinanceRules). A big market reaches it sooner; any club can.
 */
export function budgetCeiling(share: number = FINANCE_BALANCE.maximumBudgetShare): number {
  const keys = teamKeys();
  const average = keys.reduce((total, teamKey) => total + baseBudget(teamKey), 0) / keys.length;
  return roundBudget(average * share);
}

export const financeOf = (team: Team): TeamFinance =>
  team.finance ?? { budget: baseBudget(team.key), revenue: baseBudget(team.key), reserve: 0 };

/** 8b: what the club has borrowed this winter from next winter's budget (前借り). */
export const budgetAdvanceOf = (team: Team): number =>
  Math.max(0, financeOf(team).budgetAdvance ?? 0);

/** Operating budget plus carried-over surplus reserve (内部留保) available for payroll, and
 * (8b) what the club has borrowed from next winter's budget. */
export function effectiveBudget(team: Team): number {
  const fin = financeOf(team);
  return fin.budget + (fin.reserve ?? 0) + budgetAdvanceOf(team);
}

/** 8b: the most a club may borrow from next winter's budget (前借り), in whole steps. */
export function maximumBudgetAdvance(team: Team): number {
  const step = FINANCE_BALANCE.budgetAdvanceStep;
  return (
    Math.floor((financeOf(team).budget * FINANCE_BALANCE.maximumBudgetAdvanceShare) / step) * step
  );
}

/** 8b: what next winter's budget repays for an advance, interest included. */
export const budgetAdvanceRepayment = (advance: number): number =>
  roundBudget(Math.max(0, advance) * (1 + FINANCE_BALANCE.budgetAdvanceInterest));

/**
 * 8b: why the club cannot set its 前借り to `amount`, or null when it can: within the
 * limit, and not so low that the payroll already signed would run past what the club may
 * spend (the budget, the reserve and the overspend allowance).
 */
export function budgetAdvanceBlocker(team: Team, amount: number): string | null {
  if (amount < 0) return '前借りは0円より下げられません。';
  if (amount > maximumBudgetAdvance(team))
    return `前借りは予算の${Math.round(FINANCE_BALANCE.maximumBudgetAdvanceShare * 100)}%までです。`;
  const limit =
    (effectiveBudget(team) - budgetAdvanceOf(team) + amount) *
    (1 + FINANCE_BALANCE.overspendAllowance);
  if (amount < budgetAdvanceOf(team) && teamPayroll(team) > limit)
    return '契約済みの年俸総額が、前借りを減らした後の予算を超えます。';
  return null;
}

/** 8b: the club with its 前借り set to `amount` (unchanged when budgetAdvanceBlocker says
 * it cannot be). */
export function withBudgetAdvance(team: Team, amount: number): Team {
  if (budgetAdvanceBlocker(team, amount)) return team;
  const finance = { ...financeOf(team) };
  delete finance.budgetAdvance;
  return { ...team, finance: amount > 0 ? { ...finance, budgetAdvance: amount } : finance };
}

/** A club's merchandise & sponsorship appeal (万円): its fans' popularity above the pivot and
 * its popular stars, scaled by how the season went. Half of what it earns goes into a pool
 * the league shares (merchandiseRevenues). */
export function merchandiseAppeal(team: Team, winPct = 0.5): number {
  const balance = FINANCE_BALANCE;
  const clubPop = teamPopularity(team);
  const clubBonus =
    Math.max(0, clubPop - balance.merchandiseClubPopularityPivot) *
    balance.merchandisePerClubPopularityPoint;
  const starBonus = rosterOf(team).reduce((sum, player) => {
    const pop = popularityOf(player);
    if (pop < balance.merchandiseStarPopularityThreshold) return sum;
    return sum + balance.merchandisePerStarPlayer + (pop >= 88 ? 8000 : 0);
  }, 0);
  const momentum = clamp((winPct - 0.43) / 0.14, 0, 1.35);
  return (clubBonus + starBonus) * momentum;
}

/**
 * Each club's merchandise & sponsorship income for the season (万円): the share of its own
 * appeal it keeps (FINANCE_BALANCE.merchandiseShareKept), and an even share of the rest of
 * the league's, within 0 and the maximum. A popular, winning club earns the most, a losing
 * club still earns its share of the pool, and the league's total is what its clubs' appeal
 * adds up to.
 */
export function merchandiseRevenues(
  teams: Teams,
  winPctOf: (teamKey: TeamKey) => number,
): Record<TeamKey, number> {
  const balance = FINANCE_BALANCE;
  const keys = teamKeys().filter((teamKey) => teams[teamKey]);
  const appeal = Object.fromEntries(
    keys.map((teamKey) => [teamKey, merchandiseAppeal(teams[teamKey], winPctOf(teamKey))]),
  ) as Record<TeamKey, number>;
  const average =
    keys.reduce((sum, teamKey) => sum + appeal[teamKey], 0) / Math.max(1, keys.length);
  return Object.fromEntries(
    keys.map((teamKey) => [
      teamKey,
      roundBudget(
        clamp(
          average + (appeal[teamKey] - average) * balance.merchandiseShareKept,
          0,
          balance.maximumMerchandiseRevenue,
        ),
      ),
    ]),
  ) as Record<TeamKey, number>;
}

/** 7b: what the season's payroll is measured against for the 課徴金 and the owner's
 * evaluation: the budget before the year's one-off costs (facility upkeep and upgrades,
 * 金銭補償), which are not payroll, plus the reserve. */
export function payrollAllowance(team: Team): number {
  const fin = financeOf(team);
  return (
    fin.budget + Math.max(0, fin.spentFromBudget ?? 0) + (fin.reserve ?? 0) + budgetAdvanceOf(team)
  );
}

/** Budget left for new salaries, including carried-over reserve (may be negative when over). */
export function budgetRoom(team: Team): number {
  return effectiveBudget(team) - teamPayroll(team);
}

/** Whether the club can add this salary, allowing carried-over reserve and small overspend. */
export function canAffordSalary(team: Team, salary: number): boolean {
  const budget = effectiveBudget(team);
  return teamPayroll(team) + salary <= budget * (1 + FINANCE_BALANCE.overspendAllowance);
}

export function withTeamContractDefaults(teams: Teams): Teams {
  const next = { ...teams };
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    if (!team) continue;
    next[teamKey] = {
      ...team,
      finance: financeOf(team),
      pitchers: team.pitchers.map(withContractDefaults),
      fielders: team.fielders.map(withContractDefaults),
    };
  }
  return next;
}

/** Whether a season's numbers count toward service time (一軍登録の目安): enough games or
 * plate appearances (outs for a pitcher) with the top team. */
export function countsAsServiceSeason(stats: PlayerStats | undefined): boolean {
  if (!stats) return false;
  const balance = CONTRACT_BALANCE;
  if (stats.type === 'bat')
    return (
      stats.g >= balance.serviceMinimumBatterGames ||
      stats.pa >= balance.serviceMinimumBatterPlateAppearances
    );
  return (
    stats.g >= balance.serviceMinimumPitcherGames || stats.ip3 >= balance.serviceMinimumPitcherOuts
  );
}

/**
 * A contract extension agreed during the season replaces the contract that just ran out,
 * and the season's refusal lock (if any) expires. Both fields are season-scoped and are
 * cleared here, at the start of the winter, so they never reach a winter transfer; a
 * player without them is returned as is.
 */
export function withAgreedExtension(player: Player): Player {
  if (player.extension == null && player.extensionRefusedYear == null) return player;
  const extension = player.extension;
  const next: Player = { ...player };
  delete next.extension;
  delete next.extensionRefusedYear;
  return extension ? { ...next, contractYears: extension.years, salary: extension.salary } : next;
}

/**
 * The season just played counts toward service time, and every contract is one season
 * shorter. With season statistics a season counts for players who were part of the top
 * team; without them (the silent burn-in) the best players by OVR stand in for them.
 * An agreed extension starts here, so the FA declaration that follows passes him over.
 */
export function accrueServiceTime(teams: Teams, seasonStats: AccumulatedStats = {}): Teams {
  const withStats = Object.keys(seasonStats).length > 0;
  const next = { ...teams };
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    const topByOvr = (players: Player[], count: number) =>
      new Set(
        [...players]
          .sort((first, second) => playerOvr(second) - playerOvr(first))
          .slice(0, count)
          .map((player) => player.id),
      );
    const fallback = withStats
      ? new Set<string>()
      : new Set([
          ...topByOvr(team.pitchers, CONTRACT_BALANCE.serviceFallbackPitchers),
          ...topByOvr(team.fielders, CONTRACT_BALANCE.serviceFallbackFielders),
        ]);
    const accrue = (raw: Player): Player => {
      const player = withContractDefaults(raw);
      const served = withStats
        ? countsAsServiceSeason(seasonStats[player.id])
        : fallback.has(player.id);
      return withAgreedExtension({
        ...player,
        serviceYears: (player.serviceYears ?? 0) + (served ? 1 : 0),
        contractYears: Math.max(0, (player.contractYears ?? 0) - 1),
      });
    };
    next[teamKey] = {
      ...team,
      pitchers: team.pitchers.map(accrue),
      fielders: team.fielders.map(accrue),
    };
  }
  return next;
}

/**
 * 契約更改: every player whose contract has run out signs for one more season at a salary
 * that follows his value, service time and season. Multi-year deals keep their terms.
 * Run last in the winter, once the roster is final.
 */
export function renewContracts(teams: Teams, seasonStats: AccumulatedStats = {}): Teams {
  const next = { ...teams };
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    // A club over budget negotiates harder; one with room (including reserve) pays the going rate.
    const clubFactor = clamp(
      effectiveBudget(team) / Math.max(1, contractPayroll(team)),
      FINANCE_BALANCE.minimumRenewalFactor,
      1,
    );
    const renew = (raw: Player): Player => {
      const defaulted = withContractDefaults(raw);
      const player =
        defaulted.renewalEstimate == null ? defaulted : withoutRenewalEstimate(defaulted);
      if ((player.contractYears ?? 0) > 0) return player;
      return {
        ...player,
        salary: renewalSalary(player, seasonStats[player.id], clubFactor),
        contractYears: 1,
      };
    };
    next[teamKey] = {
      ...team,
      pitchers: team.pitchers.map(renew),
      fielders: team.fielders.map(renew),
    };
  }
  return next;
}

/** How the finished season went for each club, for revenue. */
export interface SeasonOutcome {
  standings: Record<TeamKey, StandingRecord>;
  champion?: TeamKey | null;
  runnerUp?: TeamKey | null;
}

function leagueRank(outcome: SeasonOutcome, teamKey: TeamKey): number {
  const league = (CENTRAL as readonly TeamKey[]).includes(teamKey) ? CENTRAL : PACIFIC;
  const pct = (key: TeamKey) => {
    const standing = outcome.standings[key];
    return standing && standing.w + standing.l > 0 ? standing.w / (standing.w + standing.l) : 0.5;
  };
  return [...league].sort((first, second) => pct(second) - pct(first)).indexOf(teamKey) + 1;
}

export function seasonRevenue(teamKey: TeamKey, outcome: SeasonOutcome): number {
  const standing = outcome.standings[teamKey];
  const winPct =
    standing && standing.w + standing.l > 0 ? standing.w / (standing.w + standing.l) : 0.5;
  const bonus = FINANCE_BALANCE.postseasonRevenue;
  const postseason =
    (leagueRank(outcome, teamKey) <= 3 ? bonus.climax : 0) +
    (outcome.champion === teamKey || outcome.runnerUp === teamKey ? bonus.japanSeries : 0) +
    (outcome.champion === teamKey ? bonus.champion : 0);
  return roundBudget(
    baseBudget(teamKey) * (1 + FINANCE_BALANCE.winPctRevenueEffect * (winPct - 0.5) + postseason),
  );
}

/**
 * 7c: the finances a new world opens with (initSettledWorld). The twenty winters that settle
 * the league play no seasons, so its budgets never moved off the base (no season's revenue, no
 * merchandise income) while its salaries grew to the settled league's, and each club's reserve
 * gathered twenty winters of posting fees and 金銭補償 with nothing to take it down: a new
 * world opened with budgets about 14% below where its clubs' budgets then settle, and
 * reserves about six times as large. Each club now opens on what an ordinary season (.500, no
 * postseason) brings in, with the league's merchandise income set so that its budgets open
 * where a played league's settle (FINANCE_BALANCE.openingMerchandiseRevenue) and each club's
 * above or below it as its own appeal stands, and on the reserve that season left: the share
 * of the unused budget carried over, within the usual bounds. The room it leaves over the
 * payroll is then about the played league's (3.3億 a club against 3.1億).
 */
export function openingFinances(teams: Teams): Teams {
  const balance = FINANCE_BALANCE;
  const merchandise = merchandiseRevenues(teams, () => 0.5);
  const keys = teamKeys().filter((teamKey) => teams[teamKey]);
  const average =
    keys.reduce((sum, teamKey) => sum + (merchandise[teamKey] ?? 0), 0) / Math.max(1, keys.length);
  const next = { ...teams };
  for (const teamKey of keys) {
    const team = next[teamKey];
    const base = baseBudget(teamKey);
    const merchandiseRevenue = roundBudget(
      clamp(
        (merchandise[teamKey] ?? 0) + balance.openingMerchandiseRevenue - average,
        0,
        balance.maximumMerchandiseRevenue,
      ),
    );
    const revenue = roundBudget(base * popularityRevenueFactor(team, teams) + merchandiseRevenue);
    const budget = roundBudget(clamp(revenue, base * balance.minimumBudgetShare, budgetCeiling()));
    // What that season left unspent, carried over as in updateTeamFinances.
    const unused = Math.max(0, budget - teamPayroll(team));
    const reserve = roundBudget(
      clamp(unused * balance.surplusCarryoverRate, 0, base * balance.maximumReserveShare),
    );
    next[teamKey] = { ...team, finance: { budget, revenue, reserve, merchandiseRevenue } };
  }
  return next;
}

/** 7b: one club's money rules where they differ from the league's: the user's club at the
 * game's difficulty (difficulty.ts userFinanceRules). */
export interface ClubFinanceRules {
  teamKey: TeamKey;
  /** The budget's ceiling as a share of the league's average base budget (budgetCeiling). */
  budgetCeilingShare: number;
  /** Scales FINANCE_BALANCE.overspendLevyRate. */
  overspendLevyScale: number;
}

/**
 * Revenue from the season just finished moves each club's budget and carried-over reserve.
 * A club whose payroll ran past its budget and reserve pays a 課徴金 out of the next budget
 * (FINANCE_BALANCE.overspendLevyRate of the excess). `clubRules` sets the user's club's
 * ceiling and levy at the difficulty.
 */
export function updateTeamFinances(
  teams: Teams,
  outcome?: SeasonOutcome,
  clubRules?: ClubFinanceRules | null,
): Teams {
  const next = { ...teams };
  const winPctOf = (teamKey: TeamKey): number => {
    const standing = outcome?.standings[teamKey];
    return standing && standing.w + standing.l > 0 ? standing.w / (standing.w + standing.l) : 0.5;
  };
  const merchandise = outcome ? merchandiseRevenues(teams, winPctOf) : null;
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    const current = financeOf(team);
    if (!outcome || !merchandise) {
      next[teamKey] = { ...team, finance: current };
      continue;
    }
    const winPct = winPctOf(teamKey);
    const merchandiseRevenue = merchandise[teamKey];
    // Fan following against the league average moves gate revenue by up to 5% either way,
    // plus merchandise & sponsorship income set against the league's.
    const revenue = roundBudget(
      seasonRevenue(teamKey, outcome) * popularityRevenueFactor(team, teams) + merchandiseRevenue,
    );
    const base = baseBudget(teamKey);
    // The budget moves from where it stood before this year's one-off costs (facility
    // upkeep, 金銭補償): those were paid once, and do not lower every budget after.
    const budgetBefore = current.budget + Math.max(0, current.spentFromBudget ?? 0);
    const payroll = teamPayroll(team);
    const rules = clubRules?.teamKey === teamKey ? clubRules : null;
    const overspendLevy = roundBudget(
      Math.max(0, payroll - payrollAllowance(team)) *
        FINANCE_BALANCE.overspendLevyRate *
        (rules?.overspendLevyScale ?? 1),
    );
    // 8b: last winter's 前借り is repaid out of this budget, with interest.
    const advanceRepaid = budgetAdvanceRepayment(budgetAdvanceOf(team));
    const budget = roundBudget(
      clamp(
        budgetBefore +
          (revenue - budgetBefore) * FINANCE_BALANCE.budgetAdjustment -
          overspendLevy -
          advanceRepaid,
        base * FINANCE_BALANCE.minimumBudgetShare,
        budgetCeiling(rules?.budgetCeilingShare),
      ),
    );
    const unusedOperating = Math.max(0, current.budget - payroll);
    const carryRate = winPct >= 0.45 ? FINANCE_BALANCE.surplusCarryoverRate : 0.25;
    const reserve = roundBudget(
      clamp(
        (current.reserve ?? 0) * FINANCE_BALANCE.reserveDecayRate + unusedOperating * carryRate,
        0,
        base * FINANCE_BALANCE.maximumReserveShare,
      ),
    );
    next[teamKey] = {
      ...team,
      finance: {
        budget,
        revenue,
        reserve,
        merchandiseRevenue,
        ...(overspendLevy > 0 ? { overspendLevy } : {}),
        ...(advanceRepaid > 0 ? { advanceRepaid } : {}),
      },
    };
  }
  return next;
}
