import {
  calcOVR,
  displayOVR,
  effectiveOVR,
  formatManYen,
  isForeignPlayer,
  monetaryCompensation,
  offerShares,
  owesCompensation,
  salaryOf,
  signFreeAgent,
  teamPayroll,
  teamStrength,
} from '../engine';
import type { Player, Team, TeamKey, Teams } from '../engine';
import { potentialOverall } from './draftBoard';
import type { TradeOffer } from './offseason';

/** Internal trade/release fairness OVR (kept stable for trade valuation baselines). */
export function playerOverall(player: Player): number {
  return player.isP ? calcOVR(player) : effectiveOVR(player, player.pos);
}

/** Unified UI OVR (specials-inclusive standard OVR). */
export function uiPlayerOverall(player: Player): number {
  return displayOVR(player, player.isP ? undefined : player.pos);
}

/** 先発 / 捕手 ...: a pitcher's role or a fielder's position. */
export function roleLabel(player: Player): string {
  return (player.isP ? player.role : player.pos) ?? (player.isP ? '投手' : '野手');
}

/** What is left of his contract this winter: the coming season counts, and an expired one
 * is renewed at the end of the winter (契約更改). */
export function contractStatus(player: Player): string {
  const years = isForeignPlayer(player)
    ? (player.foreignProfile?.contractYearsRemaining ?? player.contractYears ?? 0)
    : (player.contractYears ?? 0);
  return years > 0 ? `残り${years}年` : '今オフ更改';
}

/** A market player's asking terms: 「1億2000万円×3年」. */
export function askText(player: Player): string {
  if (player.ask == null) return '';
  const years = player.askYears ?? 1;
  return years > 1 ? `${formatManYen(player.ask)}×${years}年` : formatManYen(player.ask);
}

/** Retirement candidates for the user's club: veterans of 35 and over, at most ten, the
 * furthest in decline first. 8b: the decline is this winter's fall in OVR (`before` holds the
 * players as they were before the winter's growth), as the screen says; among players who
 * fell as far, the weakest for their age first (OVR against age), as before. */
export function retirementCandidates(team: Team, before?: ReadonlyMap<string, Player>): Player[] {
  const fall = (player: Player) => {
    const previous = before?.get(player.id);
    return previous ? uiPlayerOverall(previous) - uiPlayerOverall(player) : 0;
  };
  return [...team.pitchers, ...team.fielders]
    .filter((player) => player.age >= 35)
    .map((player) => ({
      player,
      fall: fall(player),
      standing: calcOVR(player, player.pos) - player.age,
    }))
    .sort((first, second) => second.fall - first.fall || first.standing - second.standing)
    .slice(0, 10)
    .map(({ player }) => player);
}

/** Domestic players under 35 not on multi-year contracts, weakest current + ceiling value
 * first, so the user can trim excess roster spots (戦力外通告) over multi-season play. */
export function releaseCandidates(team: Team): Player[] {
  const keepScore = (player: Player) =>
    playerOverall(player) + Math.max(0, potentialOverall(player) - playerOverall(player)) * 0.35;
  return [...team.pitchers, ...team.fielders]
    .filter(
      (player) =>
        player.age < 35 &&
        !isForeignPlayer(player) &&
        !player.rookieSeason &&
        (player.contractYears ?? 0) <= 1,
    )
    .sort((first, second) => keepScore(first) - keepScore(second) || second.age - first.age)
    .slice(0, 24);
}

/** The rosters with one player replaced wherever he is; the same object when he is not on
 * any of them. */
export function replacePlayerInTeams(teams: Teams, updated: Player): Teams {
  let changed = false;
  const replace = (players: Player[]): Player[] => {
    if (!players.some((player) => player.id === updated.id)) return players;
    changed = true;
    return players.map((player) => (player.id === updated.id ? updated : player));
  };
  const next = Object.fromEntries(
    Object.entries(teams).map(([teamKey, team]) => {
      const pitchers = replace(team.pitchers);
      const fielders = replace(team.fielders);
      return [
        teamKey,
        pitchers === team.pitchers && fielders === team.fielders
          ? team
          : { ...team, pitchers, fielders },
      ];
    }),
  ) as Teams;
  return changed ? next : teams;
}

/** A list with one player replaced; the same array when he is not in it. */
export function replacePlayerInList(players: Player[], updated: Player): Player[] {
  return players.some((player) => player.id === updated.id)
    ? players.map((player) => (player.id === updated.id ? updated : player))
    : players;
}

// ---------------------------------------------------------------------------------------
// Trades

/**
 * The roster as the coming season will see it. The winter keeps last season's 一軍/二軍
 * flags and the fatigue of the final games, but every club registers afresh before
 * opening day (applyOffseasonCompletion), so here everyone healthy is available and
 * rested. Injured players stay injured. Players already in that state keep their object.
 */
export function nextSeasonRoster(team: Team): Team {
  const ready = (player: Player): Player =>
    player.activeRoster === false || (player.fatigue ?? 0) > 0
      ? { ...player, activeRoster: true, fatigue: 0 }
      : player;
  return { ...team, pitchers: team.pitchers.map(ready), fielders: team.fielders.map(ready) };
}

/** The strength the club opens next season with: teamStrength, the measure the owner's
 * expectations use, on the roster the opening-day registration will see. */
export function openingStrength(team: Team): number {
  return teamStrength(nextSeasonRoster(team));
}

export interface TradeSummary {
  /** Change in the club's opening strength (teamStrength: lineup, rotation and bullpen),
   * the measure the owner's expectations use. */
  strength: number;
  /** Change in the yearly payroll (万円). */
  salary: number;
  /** Average age of the players coming in minus that of the players going out. */
  age: number;
}

/** The user's club after the offer: its players out, the other club's players in. */
export function rosterAfterTrade(team: Team, offer: TradeOffer): Team {
  const outgoing = new Set(offer.receive.map((player) => player.id));
  const incoming = offer.give.map((player) => ({ ...player, tk: team.key }));
  return {
    ...team,
    pitchers: [
      ...team.pitchers.filter((player) => !outgoing.has(player.id)),
      ...incoming.filter((player) => player.isP),
    ],
    fielders: [
      ...team.fielders.filter((player) => !outgoing.has(player.id)),
      ...incoming.filter((player) => !player.isP),
    ],
  };
}

const averageAge = (players: Player[]) =>
  players.length ? players.reduce((total, player) => total + player.age, 0) / players.length : 0;

// salaryOf, as teamPayroll counts it, so the change matches the payroll shown beside it.
const salaryTotal = (players: Player[]) =>
  players.reduce((total, player) => total + salaryOf(player), 0);

export function tradeSummary(team: Team, offer: TradeOffer): TradeSummary {
  return {
    strength: openingStrength(rosterAfterTrade(team, offer)) - openingStrength(team),
    salary: salaryTotal(offer.give) - salaryTotal(offer.receive),
    age: Math.round((averageAge(offer.give) - averageAge(offer.receive)) * 10) / 10,
  };
}

/** 「余力 2億7970万円」 or 「予算超過 3000万円」: the budget left after the payroll. */
export const roomText = (room: number) =>
  room >= 0 ? `余力 ${formatManYen(room)}` : `予算超過 ${formatManYen(-room)}`;

/** The payroll after the offer, as the budget line counts it. */
export function payrollAfterTrade(team: Team, offer: TradeOffer): number {
  return teamPayroll(rosterAfterTrade(team, offer));
}

/** 「+2」「−8,000万円」「±0」: signed figures for the trade summary. */
export function signedNumber(value: number, digits = 0): string {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return '±0';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(digits)}`;
}

export function signedManYen(value: number): string {
  if (Math.round(value) === 0) return '±0';
  return `${value > 0 ? '+' : '−'}${formatManYen(Math.abs(value))}`;
}

// ---------------------------------------------------------------------------------------
// Free agents and foreign players

export type MarketSort = 'ovr' | 'salary' | 'age';
export type PositionGroup = 'all' | 'pitcher' | 'catcher' | 'infield' | 'outfield';

const INFIELD = new Set(['一塁手', '二塁手', '三塁手', '遊撃手']);
const OUTFIELD = new Set(['左翼手', '中堅手', '右翼手']);

export function positionGroupOf(player: Player): Exclude<PositionGroup, 'all'> {
  if (player.isP) return 'pitcher';
  if (player.pos === '捕手') return 'catcher';
  if (player.pos && INFIELD.has(player.pos)) return 'infield';
  if (player.pos && OUTFIELD.has(player.pos)) return 'outfield';
  return 'infield';
}

export const POSITION_GROUP_LABEL: Record<PositionGroup, string> = {
  all: 'すべて',
  pitcher: '投手',
  catcher: '捕手',
  infield: '内野',
  outfield: '外野',
};

/** OVR and salary high to low, age young to old; ties keep the market's own order. */
export function sortMarket(
  players: readonly Player[],
  sort: MarketSort,
  /** The OVR to sort by: the scouts' estimate where the club only has one. */
  overallOf: (player: Player) => number = playerOverall,
): Player[] {
  const key = (player: Player) =>
    sort === 'ovr' ? -overallOf(player) : sort === 'salary' ? -(player.ask ?? 0) : player.age;
  return players
    .map((player, index) => ({ player, index }))
    .sort((first, second) => key(first.player) - key(second.player) || first.index - second.index)
    .map((entry) => entry.player);
}

export function filterByPosition(players: readonly Player[], group: PositionGroup): Player[] {
  return group === 'all'
    ? [...players]
    : players.filter((player) => positionGroupOf(player) === group);
}

export interface SigningPreview {
  /** Payroll after the signing, with any 人的補償 player gone. */
  payroll: number;
  /** The player the former club takes (人的補償), and where he goes. */
  compensation: { player: Player; toTeam: TeamKey } | null;
  /** Whether the former club is owed compensation at all (A/B rank, another club). */
  compensationDue: boolean;
  /** The 金銭補償 paid instead, when no player off the protected list is worth a place. */
  cash: number;
}

/**
 * What signing this market player does to the user's club, worked out exactly the way the
 * signing will: 人的補償 is chosen deterministically from the unprotected players, so the
 * player who would leave is known before the user commits.
 */
export function previewSigning(
  teams: Teams,
  teamKey: TeamKey,
  player: Player,
  protectedIds?: readonly string[],
): SigningPreview {
  const compensationDue = owesCompensation(player, teamKey);
  const after = signFreeAgent(teams, teamKey, player, undefined, undefined, { protectedIds });
  // The player cannot join (a full foreign-player list): show what the salary alone would do.
  if (after === teams)
    return {
      payroll: teamPayroll(teams[teamKey]) + (player.ask ?? 0),
      compensation: null,
      compensationDue,
      cash: 0,
    };
  const lost = departedPlayers(teams[teamKey], after[teamKey])[0];
  return {
    payroll: teamPayroll(after[teamKey]),
    compensation: lost && player.faFrom ? { player: lost, toTeam: player.faFrom } : null,
    compensationDue,
    cash: compensationDue && !lost ? monetaryCompensation(player) : 0,
  };
}

/** The players who left the user's club between two rosters (a 人的補償 after a signing). */
export function departedPlayers(before: Team, after: Team): Player[] {
  const kept = new Set([...after.pitchers, ...after.fielders].map((player) => player.id));
  return [...before.pitchers, ...before.fielders].filter((player) => !kept.has(player.id));
}

/** The chance shown for an offer: to 1% near either end (where 「ごくわずか」 hid a chance
 * that can still come up), to 5% in between, and never 0% or 100% while either can happen. */
export function chanceText(chance: number): string {
  if (chance < 0.005) return '1%未満';
  if (chance > 0.995) return '99%超';
  const percent = chance * 100;
  if (percent < 10 || percent > 90) return `約${Math.round(percent)}%`;
  return `約${Math.round(percent / 5) * 5}%`;
}

/** 8b: why a stepper cannot go further, shown beside it. */
export interface StepLimits {
  up: string | null;
  down: string | null;
}

/** Why the offer's salary and years cannot go up or down a step (null where they can). */
export function offerStepLimits(input: {
  share: number;
  /** The shares the club can afford, lowest first. */
  affordable: readonly number[];
  years: number;
  yearRange: { minimum: number; maximum: number };
  askYears: number;
  foreign: boolean;
}): { salary: StepLimits; years: StepLimits } {
  const all = offerShares();
  const index = input.affordable.indexOf(input.share);
  const highestOffered = all[all.length - 1]!;
  const salaryUp =
    index >= 0 && index < input.affordable.length - 1
      ? null
      : input.share >= highestOffered - 1e-9
        ? `提示額は要求の${Math.round(highestOffered * 100)}%までです。`
        : 'これ以上は予算の上限を超えます（前借りで広げられます）。';
  const salaryDown = index > 0 ? null : `提示額は要求の${Math.round(all[0]! * 100)}%からです。`;
  const yearsUp =
    input.years < input.yearRange.maximum
      ? null
      : input.foreign
        ? `外国人選手の契約は最長${input.yearRange.maximum}年です。`
        : input.yearRange.maximum > input.askYears
          ? `年数は要求（${input.askYears}年）の${input.yearRange.maximum - input.askYears}年増しまでです。`
          : `契約は最長${input.yearRange.maximum}年です。`;
  const yearsDown = input.years > input.yearRange.minimum ? null : '契約は1年が最短です。';
  return { salary: { up: salaryUp, down: salaryDown }, years: { up: yearsUp, down: yearsDown } };
}
