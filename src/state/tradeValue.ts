import { FINANCE_BALANCE } from '../data';
import {
  clubPlanFor,
  effectiveBudget,
  marketSalary,
  salaryOf,
  teamPayroll,
  teamStrengthRaw,
  type ClubPlan,
  type ClubPlanMode,
  type Player,
  type SeasonOutcome,
  type Team,
} from '../engine';
import { potentialOverall } from './draftBoard';
import { nextSeasonRoster, playerOverall } from './offseasonView';

/**
 * How clubs value a trade with the user's club. Every club prices players the same way
 * (tradeValue: OVR with the age curve and young players' room to grow, convex so one star
 * outweighs several role players, and moved by his pay against what the market pays him),
 * and judges a deal by its own needs and direction: what it does to next season's
 * strength, the outlook of the players who move, and the payroll.
 */
export const TRADE_BALANCE = {
  /** Offers the user hears in one winter. Accepting one brings no new ones. */
  maximumOffers: 4,
  /** The user's side may come out at most this share ahead in trade value... */
  userEdge: 0.1,
  /** ...and a club may ask at most this share more than it gives. */
  clubEdge: 0.3,
  /** A club makes an offer only for at least this gain, in strength points. */
  minimumClubGain: 0.15,
  /** Judged evenly (the balanced weights), the user's side loses at most this much. */
  minimumUserGain: -0.15,
  /** Share of the gap to his ceiling a young player is expected to close, by age. */
  upsideRates: [
    { maximumAge: 21, rate: 0.3 },
    { maximumAge: 24, rate: 0.22 },
    { maximumAge: 26, rate: 0.12 },
  ],
  upsideCap: 12,
  /** Veterans: outlook points lost per year past 30, and again past 34. */
  declineAge: 30,
  declinePerYear: 1.2,
  steepDeclineAge: 34,
  steepDeclinePerYear: 1,
  /** Trade value = exp((outlook - pivot) / scale): 60 → 1, 70 → 2.3, 80 → 5.3, 90 → 12.2. */
  valuePivot: 60,
  valueScale: 12,
  /** Pay against the market's price for him moves his value by up to this share. */
  contractShare: 0.25,
  contractFloor: 0.8,
  contractCeiling: 1.15,
  /** A player out injured is worth less: the share of a season he will miss, at most this. */
  injuryMaximumDiscount: 0.6,
  seasonDays: 180,
  /**
   * Weights by the club's plan, in strength points: per point of next season's strength,
   * per outlook point of growth (or decline) of the players who move, per 1億円 of payroll.
   */
  weights: {
    contend: { now: 1, future: 0.03, pay: 0.12 },
    balanced: { now: 0.8, future: 0.06, pay: 0.25 },
    rebuild: { now: 0.4, future: 0.12, pay: 0.4 },
  } satisfies Record<ClubPlanMode, TradeWeights>,
  /** The players a club offers and asks for: its best tradeable ones, and the user's
   * players it wants most. */
  giveCandidates: 12,
  askCandidates: 12,
  /** A club keeps its best players by trade value out of any deal; a rebuilding club only
   * its young ones (this age and under), since moving veterans is the point. */
  coreSize: 3,
  rebuildCoreMaximumAge: 28,
  /** Nobody builds an offer around a player below this OVR. */
  minimumOverall: 45,
  /** A trade must leave both clubs at least this many pitchers and fielders. */
  minimumPitchers: 18,
  minimumFielders: 22,
  /** An offer must give the user a reason the card shows: 戦力 up (a whole point, as the
   * card rounds it), outlook points, or salary relief (万円). */
  reasonStrength: 1,
  reasonOutlook: 3,
  reasonPayrollRelief: 3000,
} as const;

export interface TradeWeights {
  now: number;
  future: number;
  pay: number;
}

const ceilingGap = (player: Player) =>
  Math.max(0, potentialOverall(player) - playerOverall(player));

/** OVR over the next few seasons: a young player's room to grow (a share of the gap to
 * his ceiling), a veteran's decline. */
export function tradeOutlook(player: Player): number {
  const balance = TRADE_BALANCE;
  const overall = playerOverall(player);
  const youth = balance.upsideRates.find((entry) => player.age <= entry.maximumAge);
  if (youth) return overall + Math.min(balance.upsideCap, ceilingGap(player) * youth.rate);
  const decline =
    Math.max(0, player.age - balance.declineAge) * balance.declinePerYear +
    Math.max(0, player.age - balance.steepDeclineAge) * balance.steepDeclinePerYear;
  return overall - decline;
}

/** Outlook points a player adds over his current OVR (negative for a veteran). */
export const outlookChange = (player: Player): number =>
  tradeOutlook(player) - playerOverall(player);

/** A player's trade value, the same for every club. */
export function tradeValue(player: Player): number {
  const balance = TRADE_BALANCE;
  const worth = Math.exp((tradeOutlook(player) - balance.valuePivot) / balance.valueScale);
  const fair = marketSalary(player);
  const salary = salaryOf(player);
  const contract = Math.min(
    balance.contractCeiling,
    Math.max(
      balance.contractFloor,
      1 + (balance.contractShare * (fair - salary)) / Math.max(fair, salary, 1),
    ),
  );
  const injury =
    1 -
    Math.min(
      balance.injuryMaximumDiscount,
      Math.max(0, player.injuryDays ?? 0) / balance.seasonDays,
    );
  return worth * contract * injury;
}

export const tradeValueOf = (players: readonly Player[]): number =>
  players.reduce((total, player) => total + tradeValue(player), 0);

/** A club as it weighs a deal: its plan and weights, and its strength, payroll and budget
 * before the deal. */
export interface TradeClubView {
  team: Team;
  /** The roster as the coming season will see it (nextSeasonRoster). */
  ready: Team;
  plan: ClubPlan;
  weights: TradeWeights;
  strength: number;
  payroll: number;
  /** The payroll the club may reach by adding salary (its budget and the small overspend
   * clubs allow themselves to complete a deal, as in free agency). */
  payrollLimit: number;
}

export function tradeClubView(team: Team, outcome?: SeasonOutcome, evenly = false): TradeClubView {
  const plan = clubPlanFor(team, outcome);
  const ready = nextSeasonRoster(team);
  return {
    team,
    ready,
    plan,
    weights: TRADE_BALANCE.weights[evenly ? 'balanced' : plan.mode],
    strength: teamStrengthRaw(ready),
    payroll: teamPayroll(team),
    payrollLimit: effectiveBudget(team) * (1 + FINANCE_BALANCE.overspendAllowance),
  };
}

const salaries = (players: readonly Player[]) =>
  players.reduce((total, player) => total + salaryOf(player), 0);

/** The roster with `outgoing` gone and `incoming` joined (as the coming season sees them). */
export function swapPlayers(
  team: Team,
  outgoing: readonly Player[],
  incoming: readonly Player[],
): Team {
  const out = new Set(outgoing.map((player) => player.id));
  const joined = nextSeasonRoster({
    ...team,
    pitchers: incoming
      .filter((player) => player.isP)
      .map((player) => ({ ...player, tk: team.key })),
    fielders: incoming
      .filter((player) => !player.isP)
      .map((player) => ({ ...player, tk: team.key })),
  });
  return {
    ...team,
    pitchers: [...team.pitchers.filter((player) => !out.has(player.id)), ...joined.pitchers],
    fielders: [...team.fielders.filter((player) => !out.has(player.id)), ...joined.fielders],
  };
}

export interface ClubTradeJudgement {
  /** Change in next season's strength (unrounded). */
  strength: number;
  /** Outlook points gained over the players' current OVR, in minus out. */
  outlook: number;
  /** Change in payroll (万円). */
  payroll: number;
  /** The weighted sum the club decides on. */
  gain: number;
  /** Whether the payroll stays within what the club can spend. */
  affordable: boolean;
  /** The club after the deal. */
  after: Team;
}

/** What a deal does for one club: it sends `outgoing` away and takes `incoming` in. */
export function judgeTrade(
  view: TradeClubView,
  outgoing: readonly Player[],
  incoming: readonly Player[],
): ClubTradeJudgement {
  const after = swapPlayers(view.ready, outgoing, incoming);
  const strength = teamStrengthRaw(after) - view.strength;
  const outlook =
    incoming.reduce((total, player) => total + outlookChange(player), 0) -
    outgoing.reduce((total, player) => total + outlookChange(player), 0);
  const payroll = salaries(incoming) - salaries(outgoing);
  const affordable = payroll <= 0 || view.payroll + payroll <= view.payrollLimit;
  const gain =
    view.weights.now * strength +
    view.weights.future * outlook -
    (view.weights.pay * payroll) / 10000;
  return { strength, outlook, payroll, gain, affordable, after };
}
