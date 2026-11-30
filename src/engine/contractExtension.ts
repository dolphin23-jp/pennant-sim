import { FREE_AGENCY_BALANCE } from '../data';
import {
  budgetRoom,
  canAffordSalary,
  financeOf,
  hasOverseasFreeAgency,
  marketSalary,
  roundSalary,
  salaryOf,
  yearsUntilFreeAgency,
} from './contracts';
import { isForeignPlayer } from './foreign';
import { freeAgentContractYears } from './market';
import { clamp } from './random';
import { calcOVR } from './ratings';
import type { Player, Team } from './types';

/**
 * 契約延長: the user's club may offer a player in the last year of his contract, who will
 * hold domestic FA rights this winter, a new multi-year deal before he decides whether to
 * declare. The answer is deterministic, built from the same circumstances that push a
 * player toward FA (freeAgency.ts declareChance): a star's market, a losing club, a club
 * short of money and a veteran's wish to stay. Shares are whole percentages of the
 * player's market salary so that the boundaries are exact.
 */
export const CONTRACT_EXTENSION_BALANCE = {
  minimumYears: 2,
  maximumYears: 4,
  /** Offers run from 80% to 130% of market value. */
  minimumOfferPercent: 80,
  maximumOfferPercent: 130,
  offerPercentStep: 5,
  /** The share of market value a player asks for before the factors below. */
  baseRequiredPercent: 95,
  starPremium: 10,
  losingClubPremium: 10,
  tightBudgetPremium: 5,
  /** A star who could go to MLB gives that up with a new contract. */
  mlbAmbitionPremium: 10,
  /** Per season between the offer and the length he wants. */
  yearsGapPremium: 3,
  veteranDiscount: 10,
  /** Win percentage below which the club counts as losing (as in declareChance). */
  losingWinPct: 0.45,
  /** An offer at most this far below his number is considered rather than turned down. */
  considerMargin: 8,
} as const;

export type ExtensionFactorId =
  'star' | 'losingClub' | 'tightBudget' | 'mlbAmbition' | 'yearsGap' | 'veteran';

export interface ExtensionFactor {
  id: ExtensionFactorId;
  /** Signed change to the share of market value he asks for, in percentage points. */
  percent: number;
}

export interface ExtensionDemand {
  /** The lowest offer, as a percentage of market value, that he accepts. */
  requiredPercent: number;
  /** The contract length he would choose himself. */
  preferredYears: number;
  factors: ExtensionFactor[];
}

export interface ExtensionOffer {
  years: number;
  /** Yearly salary as a whole percentage of the player's market value. */
  percent: number;
}

export interface ExtensionContext {
  /** The season being played. */
  year: number;
  /** The club's current win percentage. */
  winPct: number;
}

export type ExtensionStatus = 'agreed' | 'refused' | 'open' | 'ineligible';

/** 合意 / 前向きに検討 / この条件では難しい, or an offer the club cannot make. */
export type ExtensionResponse = 'accept' | 'consider' | 'refuse' | 'overBudget' | 'unavailable';

export interface ExtensionResult {
  response: ExtensionResponse;
  /** The player after the answer: carrying the agreement, or the season's refusal. */
  player: Player;
  salary: number;
  demand: ExtensionDemand | null;
}

export interface ExtensionBudget {
  budget: number;
  /** Budget left against next season's committed payroll, before and after the offer. */
  roomBefore: number;
  roomAfter: number;
  affordable: boolean;
}

const playerOvr = (player: Player): number => calcOVR(player, player.isP ? undefined : player.pos);

/** In the last year of his contract and holding domestic FA rights by this winter. */
export function extensionEligible(player: Player): boolean {
  if (isForeignPlayer(player)) return false;
  if ((player.contractYears ?? 0) > 1) return false;
  return (yearsUntilFreeAgency(player) ?? Number.POSITIVE_INFINITY) <= 1;
}

export function extensionStatus(player: Player, year: number): ExtensionStatus {
  if (player.extension) return 'agreed';
  if (!extensionEligible(player)) return 'ineligible';
  return player.extensionRefusedYear === year ? 'refused' : 'open';
}

/** The length he would sign for on the open market, within what an extension offers. */
export function preferredExtensionYears(player: Player): number {
  return clamp(
    freeAgentContractYears(player),
    CONTRACT_EXTENSION_BALANCE.minimumYears,
    CONTRACT_EXTENSION_BALANCE.maximumYears,
  );
}

/** Whether he could move to MLB this winter if he were free to. */
function mlbAmbition(player: Player): boolean {
  const balance = FREE_AGENCY_BALANCE;
  if (playerOvr(player) < balance.mlbMinimumOvr) return false;
  if (player.age < balance.mlbMinimumAge || player.age > balance.mlbMaximumAge) return false;
  // Rights are counted after this season's service, as the winter will count them.
  return hasOverseasFreeAgency({ ...player, serviceYears: (player.serviceYears ?? 0) + 1 });
}

/** What the player asks for an extension of `years` seasons, and why. */
export function extensionDemand(
  team: Team,
  player: Player,
  winPct: number,
  years: number,
): ExtensionDemand {
  const balance = CONTRACT_EXTENSION_BALANCE;
  const preferredYears = preferredExtensionYears(player);
  const factors: ExtensionFactor[] = [];
  if (playerOvr(player) >= FREE_AGENCY_BALANCE.starOvr)
    factors.push({ id: 'star', percent: balance.starPremium });
  if (mlbAmbition(player)) factors.push({ id: 'mlbAmbition', percent: balance.mlbAmbitionPremium });
  if (winPct < balance.losingWinPct)
    factors.push({ id: 'losingClub', percent: balance.losingClubPremium });
  if (budgetRoom(team) < marketSalary(player))
    factors.push({ id: 'tightBudget', percent: balance.tightBudgetPremium });
  if (years !== preferredYears)
    factors.push({
      id: 'yearsGap',
      percent: Math.abs(years - preferredYears) * balance.yearsGapPremium,
    });
  if (player.age >= FREE_AGENCY_BALANCE.veteranAge)
    factors.push({ id: 'veteran', percent: -balance.veteranDiscount });
  return {
    requiredPercent: factors.reduce<number>(
      (total, factor) => total + factor.percent,
      balance.baseRequiredPercent,
    ),
    preferredYears,
    factors,
  };
}

/** The yearly salary an offer of `percent` of his market value comes to. */
export function extensionOfferSalary(player: Player, percent: number): number {
  return roundSalary((marketSalary(player) * percent) / 100);
}

/** Next season's payroll as far as it is settled: agreed extensions at their new salary. */
const committedSalary = (player: Player): number => player.extension?.salary ?? salaryOf(player);

export function committedPayroll(team: Team): number {
  return [...team.pitchers, ...team.fielders].reduce(
    (total, player) => total + committedSalary(player),
    0,
  );
}

/** The budget with this offer in place of his current (or already agreed) salary. */
export function extensionBudget(team: Team, player: Player, salary: number): ExtensionBudget {
  const budget = financeOf(team).budget;
  const committed = committedPayroll(team);
  const others = (players: Player[]) =>
    players
      .filter((candidate) => candidate.id !== player.id)
      .map((candidate) => ({ ...candidate, salary: committedSalary(candidate) }));
  const withoutPlayer: Team = {
    ...team,
    pitchers: others(team.pitchers),
    fielders: others(team.fielders),
  };
  return {
    budget,
    roomBefore: budget - committed,
    roomAfter: budget - (committed - committedSalary(player) + salary),
    affordable: canAffordSalary(withoutPlayer, salary),
  };
}

function validOffer(offer: ExtensionOffer): boolean {
  const balance = CONTRACT_EXTENSION_BALANCE;
  return (
    Number.isInteger(offer.years) &&
    Number.isInteger(offer.percent) &&
    offer.years >= balance.minimumYears &&
    offer.years <= balance.maximumYears &&
    offer.percent >= balance.minimumOfferPercent &&
    offer.percent <= balance.maximumOfferPercent
  );
}

/**
 * The player's answer to an extension offer. No random draws: the same offer in the same
 * circumstances always gets the same answer. A refusal ends talks for the season, so an
 * offer is not a free probe of his number.
 */
export function respondToExtension(
  team: Team,
  player: Player,
  offer: ExtensionOffer,
  context: ExtensionContext,
): ExtensionResult {
  if (extensionStatus(player, context.year) !== 'open' || !validOffer(offer))
    return { response: 'unavailable', player, salary: 0, demand: null };
  const salary = extensionOfferSalary(player, offer.percent);
  if (!extensionBudget(team, player, salary).affordable)
    return { response: 'overBudget', player, salary, demand: null };
  const demand = extensionDemand(team, player, context.winPct, offer.years);
  if (offer.percent >= demand.requiredPercent)
    return {
      response: 'accept',
      player: {
        ...player,
        extension: { years: offer.years, salary, agreedYear: context.year },
      },
      salary,
      demand,
    };
  if (offer.percent >= demand.requiredPercent - CONTRACT_EXTENSION_BALANCE.considerMargin)
    return { response: 'consider', player, salary, demand };
  return {
    response: 'refuse',
    player: { ...player, extensionRefusedYear: context.year },
    salary,
    demand,
  };
}
