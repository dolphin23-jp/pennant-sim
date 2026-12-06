import {
  CENTRAL,
  FOREIGN_PLAYER_BALANCE,
  FREE_AGENCY_BALANCE,
  NEGOTIATION_BALANCE,
  PACIFIC,
} from '../data';
import { clubPlanFor } from './clubPlan';
import { canAffordSalary, financeOf, roundSalary, type SeasonOutcome } from './contracts';
import type { FaCompetition } from './difficulty';
import { countForeignPlayers } from './foreign';
import { marketBidScore, marketPlayerCost, marketView, winPctOf } from './market';
import { hashSeed, seededRandom } from './random';
import { bestLineup, calcOVR, effectiveOVR } from './ratings';
import type { Player, Team, TeamKey, Teams } from './types';

/**
 * 交渉: the user's club signs a market player by making an offer, not by taking the ask.
 * The CPU clubs keenest on the player bid against it, and the player picks among the offers
 * with a probability set by money, years, a contender's pull, the former club (宣言残留),
 * playing time, the market's size and the player's own taste. Everything is keyed on the
 * year, the player and the club, so the chance the user is shown is the chance the player
 * acts on, and the decision is made once: a player who turns the user down has decided.
 */

export type MarketKind = 'fa' | 'foreign';

export interface SigningOffer {
  salary: number;
  years: number;
}

export interface ClubOffer extends SigningOffer {
  teamKey: TeamKey;
}

export interface NegotiationContext {
  kind: MarketKind;
  /** The offseason's year: the player's decisions are fixed for it. */
  year: number;
  outcome?: SeasonOutcome;
  /**
   * How hard the CPU clubs compete (the difficulty): 'none' leaves the user alone at the
   * table, 'fierce' adds a bidder and makes every bidder keener. 'normal' when missing.
   */
  competition?: FaCompetition;
}

export interface NegotiationOutlook {
  /** The other clubs' offers, the keenest club first. */
  rivals: ClubOffer[];
  /** The chance the player takes the user's offer (0-1). */
  chance: number;
}

export type NegotiationResult =
  | { outcome: 'signed' }
  /** The player chose another club's offer, which is signed at once. */
  | { outcome: 'rival'; rival: ClubOffer }
  /** With nobody else bidding, the player turned the offer down to wait for the market. */
  | { outcome: 'declined' };

const balance = NEGOTIATION_BALANCE;

const hashedUniform = (key: string): number => seededRandom(hashSeed(key))();

function hashedGaussian(key: string): number {
  const draw = seededRandom(hashSeed(key));
  const first = Math.max(draw(), 1e-12);
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * draw());
}

export const askOf = (player: Player): number => player.ask ?? marketPlayerCost(player);

export const askYearsOf = (player: Player): number =>
  player.askYears ?? player.foreignProfile?.contractYearsRemaining ?? 1;

/** The offer the player asks for. */
export const askingOffer = (player: Player): SigningOffer => ({
  salary: askOf(player),
  years: askYearsOf(player),
});

/** The offer at `share` of the ask (rounded as salaries are) for `years`. */
export const offerAt = (player: Player, share: number, years: number): SigningOffer => ({
  salary: roundSalary(askOf(player) * share),
  years,
});

/** Contract lengths the user may offer: from one year to two past the ask (foreign
 * players sign for at most three). */
export function offerYearRange(player: Player): { minimum: number; maximum: number } {
  const cap = player.foreignProfile ? 3 : balance.maximumYears;
  return {
    minimum: 1,
    maximum: Math.min(
      cap,
      Math.max(askYearsOf(player), askYearsOf(player) + balance.maximumExtraYears),
    ),
  };
}

/** The player on the offer's terms, as they sign: the salary, and the years (for a foreign
 * player, the contract the yearly review counts down too). */
export function withOffer(player: Player, offer: SigningOffer): Player {
  return {
    ...player,
    ask: offer.salary,
    askYears: offer.years,
    ...(player.foreignProfile
      ? { foreignProfile: { ...player.foreignProfile, contractYearsRemaining: offer.years } }
      : {}),
  };
}

/** The shares of the ask the user may offer, lowest first. */
export function offerShares(): number[] {
  const shares: number[] = [];
  for (
    let share = balance.minimumOfferShare;
    share <= balance.maximumOfferShare + 1e-9;
    share += balance.offerStep
  )
    shares.push(Math.round(share * 100) / 100);
  return shares;
}

/**
 * How much the player would improve the club as it stands, in OVR: over the club's regular
 * at the player's position or its DH, over its fifth starter, or over the fourth arm of its
 * bullpen (the closer and the setup men). Above zero, the player would hold a real role.
 */
export function rosterUpgrade(team: Team, player: Player): number {
  if (player.isP) {
    const starter = player.role === '先発';
    const peers = team.pitchers
      .filter((peer) => peer.id !== player.id && (peer.role === '先発') === starter)
      .map((peer) => calcOVR(peer))
      .sort((first, second) => second - first);
    return calcOVR(player) - (peers[(starter ? 5 : 4) - 1] ?? 0);
  }
  const lineup = bestLineup({
    ...team,
    fielders: team.fielders.filter((peer) => peer.id !== player.id),
  });
  const ovr = effectiveOVR(player, player.pos);
  const there = lineup.find((entry) => !entry._isDH && entry._assignedPos === player.pos);
  const designated = lineup.find((entry) => entry._isDH);
  return Math.max(
    ovr - (there ? effectiveOVR(there, player.pos) : 0),
    ovr - (designated ? effectiveOVR(designated, designated.pos) : 0),
  );
}

/** How many clubs pursue the player at most: a star draws a bidding war, a role player
 * one club or none. */
export function suitorCount(player: Player, context: NegotiationContext): number {
  const view = marketView(player, context.kind);
  const ovr = view.isP ? calcOVR(view) : effectiveOVR(view, view.pos);
  const expected =
    (ovr - balance.suitorBaseOvr) / balance.suitorOvrPerClub +
    hashedGaussian(`suitors:${context.year}:${player.id}`) * balance.suitorSpread +
    (context.competition === 'fierce' ? 1 : 0);
  return Math.max(0, Math.min(balance.maximumRivals, Math.round(expected)));
}

/** The CPU clubs that bid for the player against the user: those the player would make
 * clearly better, the keenest (by the CPU bid score) first, each offering the ask raised by
 * the competition as eagerly as it wants the player. */
export function rivalOffers(
  teams: Teams,
  userTeam: TeamKey,
  player: Player,
  context: NegotiationContext,
): ClubOffer[] {
  if (context.competition === 'none') return [];
  const ask = askOf(player);
  const keen = [...CENTRAL, ...PACIFIC]
    .filter(
      (teamKey) =>
        teamKey !== userTeam &&
        (context.kind !== 'foreign' ||
          countForeignPlayers(teams[teamKey]) < FOREIGN_PLAYER_BALANCE.registeredLimit) &&
        canAffordSalary(teams[teamKey], ask) &&
        rosterUpgrade(teams[teamKey], marketView(player, context.kind)) >= balance.minimumUpgrade,
    )
    .map((teamKey) => ({
      teamKey,
      score: marketBidScore(
        teams[teamKey],
        player,
        context.kind,
        clubPlanFor(teams[teamKey], context.outcome),
        context.outcome,
        hashedGaussian(`bid:${context.year}:${player.id}:${teamKey}`) * balance.bidNoise,
      ),
    }))
    .filter((bid) => bid.score >= FREE_AGENCY_BALANCE.minimumBidScore)
    .sort((first, second) => second.score - first.score)
    .slice(0, suitorCount(player, context));
  // The user's club is a bidder too.
  const premium = Math.min(
    FREE_AGENCY_BALANCE.maximumPremium,
    FREE_AGENCY_BALANCE.competitionPremium * keen.length,
  );
  const { maximum } = balance.rivalEagerness;
  // A fierce market's bidders are at least middling keen.
  const minimum =
    context.competition === 'fierce'
      ? (balance.rivalEagerness.minimum + maximum) / 2
      : balance.rivalEagerness.minimum;
  return keen.map(({ teamKey }) => {
    const eagerness =
      minimum +
      (maximum - minimum) * hashedUniform(`eager:${context.year}:${player.id}:${teamKey}`);
    const raised = roundSalary(ask * (1 + premium * eagerness));
    return {
      teamKey,
      salary: canAffordSalary(teams[teamKey], raised) ? raised : ask,
      years: askYearsOf(player),
    };
  });
}

function meanBudget(teams: Teams): number {
  const budgets = Object.values(teams).map((team) => financeOf(team).budget);
  return budgets.reduce((sum, budget) => sum + budget, 0) / Math.max(1, budgets.length);
}

/** What an offer is worth to the player (see NEGOTIATION_BALANCE.utility). */
export function offerUtility(
  teams: Teams,
  player: Player,
  offer: ClubOffer,
  context: NegotiationContext,
): number {
  const weights = balance.utility;
  const askYears = askYearsOf(player);
  const team = teams[offer.teamKey];
  const money = weights.money * Math.log(offer.salary / Math.max(1, askOf(player)));
  const short = Math.max(0, askYears - offer.years) * weights.shortYear;
  const extra =
    Math.max(0, offer.years - askYears) *
    (player.age >= weights.veteranAge ? weights.veteranExtraYear : weights.extraYear);
  const contender = weights.contender * (winPctOf(context.outcome, offer.teamKey) - 0.5);
  const home = (player.faFrom ?? player.homeTeam) === offer.teamKey ? weights.home : 0;
  const role =
    rosterUpgrade(team, marketView(player, context.kind)) > 0 ? weights.regular : weights.bench;
  const market = weights.market * (financeOf(team).budget / meanBudget(teams) - 1);
  const taste =
    weights.taste * hashedGaussian(`taste:${context.year}:${player.id}:${offer.teamKey}`);
  return money - short + extra + contender + home + role + market + taste;
}

/** Each option's chance: the user's offer first, then the rivals', then (with no rival)
 * turning the offer down. */
function choiceShares(
  teams: Teams,
  userTeam: TeamKey,
  player: Player,
  offer: SigningOffer,
  rivals: ClubOffer[],
  context: NegotiationContext,
): number[] {
  const utilities = [{ teamKey: userTeam, ...offer }, ...rivals].map((option) =>
    offerUtility(teams, player, option, context),
  );
  if (!rivals.length) utilities.push(balance.utility.outsideOption);
  const top = Math.max(...utilities);
  const weights = utilities.map((utility) =>
    Math.exp((utility - top) / balance.utility.temperature),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / total);
}

function outlookShares(
  teams: Teams,
  userTeam: TeamKey,
  player: Player,
  offer: SigningOffer,
  context: NegotiationContext,
): { rivals: ClubOffer[]; shares: number[] } {
  const rivals = rivalOffers(teams, userTeam, player, context);
  return { rivals, shares: choiceShares(teams, userTeam, player, offer, rivals, context) };
}

/** Who else is bidding, and the chance the player takes this offer: the very numbers
 * resolveNegotiation decides by. */
export function negotiationOutlook(
  teams: Teams,
  userTeam: TeamKey,
  player: Player,
  offer: SigningOffer,
  context: NegotiationContext,
): NegotiationOutlook {
  const { rivals, shares } = outlookShares(teams, userTeam, player, offer, context);
  return { rivals, chance: shares[0] ?? 0 };
}

/** The player's leaning this winter (0-1), fixed for the year and the player: he takes the
 * user's offer when it falls below the chance shown for it, so the same terms always get
 * the same answer, and only better terms (a higher chance) can change it. */
export const negotiationRoll = (player: Player, context: NegotiationContext): number =>
  hashedUniform(`choice:${context.year}:${player.id}`);

/** The player's answer to the offer. The same offer always gets the same answer. */
export function resolveNegotiation(
  teams: Teams,
  userTeam: TeamKey,
  player: Player,
  offer: SigningOffer,
  context: NegotiationContext,
): NegotiationResult {
  const { rivals, shares } = outlookShares(teams, userTeam, player, offer, context);
  const roll = negotiationRoll(player, context);
  let cumulative = 0;
  let chosen = shares.length - 1;
  for (let index = 0; index < shares.length; index += 1) {
    cumulative += shares[index]!;
    if (roll < cumulative) {
      chosen = index;
      break;
    }
  }
  if (chosen === 0) return { outcome: 'signed' };
  const rival = rivals[chosen - 1];
  return rival ? { outcome: 'rival', rival } : { outcome: 'declined' };
}
