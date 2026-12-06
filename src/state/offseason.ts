import { emitRosterExits, emitTrade } from '../engine/narrativeEvents';
import { CENTRAL, FINANCE_BALANCE, PACIFIC, TINFO } from '../data';
import {
  calcOVR,
  canAffordSalary,
  canRegisterForeignPlayer,
  effectiveBudget,
  financeOf,
  isForeignPlayer,
  salaryOf,
  teamPayroll,
  teamStrengthRaw,
  tradeRespectsForeignLimit,
} from '../engine';
import type {
  AccumulatedStats,
  ClubPlanMode,
  Player,
  RosterExit,
  SeasonOutcome,
  Team,
  TeamKey,
  Teams,
} from '../engine';
import type { NarrativeEventContext } from '../narrative/types';
import { playerOverall, roleLabel } from './offseasonView';
import {
  clubCoreIds,
  judgeTrade,
  outlookChange,
  swapPlayers,
  TRADE_BALANCE,
  tradeClubView,
  tradeOutlook,
  tradeValue,
  type ClubTradeJudgement,
  type TradeClubView,
} from './tradeValue';

export interface TradeOffer {
  id: string;
  fromTeam: TeamKey;
  /** Players moving from fromTeam to the player's team. */
  give: Player[];
  /** Players moving from the player's team to fromTeam. */
  receive: Player[];
  /** Cash moving with the package (万円), from one club's reserve to the other's: positive,
   * the player's team receives it; negative, the player's team pays it (金銭トレード, which
   * the user's own proposals may add). Offers the clubs make carry none. */
  cash: number;
  summary: string;
  /** The offering club's plan this winter (勝負 / 再建 / 中庸). */
  plan?: ClubPlanMode;
  /** Why the club wants the deal, in a short phrase for the offer card. */
  reason?: string;
  /** 8b: on a trade made this winter, the cash that actually moved (万円; positive, to the
   * user's club). A club pays only what its reserve holds, so it can be less than `cash`;
   * taking the trade back returns this much. */
  paid?: number;
}

export interface TradeOfferOptions {
  /** The season just played: it sets each club's plan for the winter. */
  outcome?: SeasonOutcome;
  /** That season's numbers: a player's season moves his trade value. */
  seasonStats?: AccumulatedStats;
}

interface Deal {
  /** From the club to the user. */
  give: Player[];
  /** From the user to the club. */
  receive: Player[];
  club: ClubTradeJudgement;
  user: ClubTradeJudgement;
  score: number;
  key: string;
}

const idsOf = (players: readonly Player[]) => players.map((player) => player.id).join('+');
const rosterOf = (team: Team) => [...team.pitchers, ...team.fielders];

/** Whether the user's side has something to show for the deal that the offer card shows:
 * 戦力 up (as the card rounds it), a younger or higher-ceiling roster, or salary relief. */
function hasReasonForUser(view: TradeClubView, user: ClubTradeJudgement): boolean {
  const balance = TRADE_BALANCE;
  const shownStrength = Math.round(view.strength + user.strength) - Math.round(view.strength);
  return (
    shownStrength >= balance.reasonStrength ||
    user.outlook >= balance.reasonOutlook ||
    user.payroll <= -balance.reasonPayrollRelief
  );
}

/** The players a club would move: everyone but its core and fringe, by trade value. */
function playersToOffer(
  view: TradeClubView,
  value: (player: Player) => number,
  stats: AccumulatedStats | undefined,
): Player[] {
  const balance = TRADE_BALANCE;
  const byValue = [...rosterOf(view.team)].sort(
    (first, second) => value(second) - value(first) || first.id.localeCompare(second.id),
  );
  const core = clubCoreIds(view.team, view.plan.mode, value, stats);
  return byValue
    .filter((player) => !core.has(player.id) && tradeable(player))
    .slice(0, balance.giveCandidates);
}

/** Good enough, now or soon, to build a deal around. */
const tradeable = (player: Player) =>
  playerOverall(player) >= TRADE_BALANCE.minimumOverall ||
  tradeOutlook(player) >= TRADE_BALANCE.minimumOverall + 5;

/** The user's players the club wants most: what each would add to it on his own. */
function playersToAskFor(view: TradeClubView, userPlayers: readonly Player[]): Player[] {
  return userPlayers
    .filter(tradeable)
    .map((player) => {
      const strength = teamStrengthRaw(swapPlayers(view.ready, [], [player])) - view.strength;
      const interest =
        view.weights.now * strength +
        view.weights.future * outlookChange(player) -
        (view.weights.pay * salaryOf(player)) / 10000;
      return { player, interest };
    })
    .filter((entry) => entry.interest > 0)
    .sort(
      (first, second) =>
        second.interest - first.interest || first.player.id.localeCompare(second.player.id),
    )
    .slice(0, TRADE_BALANCE.askCandidates)
    .map((entry) => entry.player);
}

const enoughPlayers = (team: Team) =>
  team.pitchers.length >= TRADE_BALANCE.minimumPitchers &&
  team.fielders.length >= TRADE_BALANCE.minimumFielders;

/**
 * The best deal one club would offer the user: players it can spare for players it wants,
 * judged by its own needs and plan, within the fairness band, affordable for both clubs,
 * within the foreign-player limit, and giving the user a reason to say yes. Tries one for
 * one first, then evens out a lopsided pair with a second player from the lighter side.
 */
function bestDealFor(
  view: TradeClubView,
  user: TradeClubView,
  stats: AccumulatedStats | undefined,
): Deal | null {
  const balance = TRADE_BALANCE;
  const values = new Map<string, number>();
  const value = (player: Player) => {
    let cached = values.get(player.id);
    if (cached == null) {
      cached = tradeValue(player, stats);
      values.set(player.id, cached);
    }
    return cached;
  };
  const sum = (players: readonly Player[]) =>
    players.reduce((total, player) => total + value(player), 0);
  const gives = playersToOffer(view, value, stats);
  const asks = playersToAskFor(view, rosterOf(user.team));
  if (!gives.length || !asks.length) return null;

  // The user comes out at most userEdge ahead in value, the club at most clubEdge.
  const inBand = (toUser: number, toClub: number) =>
    toUser <= toClub * (1 + balance.userEdge) && toClub <= toUser * (1 + balance.clubEdge);

  let best: Deal | null = null;
  const consider = (give: Player[], receive: Player[]) => {
    if (!inBand(sum(give), sum(receive))) return;
    const club = judgeTrade(view, give, receive);
    if (!club.affordable || club.gain < balance.minimumClubGain) return;
    if (!enoughPlayers(club.after) || !tradeRespectsForeignLimit(view.team, club.after)) return;
    const userSide = judgeTrade(user, receive, give);
    if (!userSide.affordable || userSide.gain < balance.minimumUserGain) return;
    if (!enoughPlayers(userSide.after) || !tradeRespectsForeignLimit(user.team, userSide.after))
      return;
    if (!hasReasonForUser(user, userSide)) return;
    const score = club.gain + 0.25 * userSide.gain;
    const key = `${idsOf(give)}:${idsOf(receive)}`;
    if (!best || score > best.score + 1e-9 || (score > best.score - 1e-9 && key < best.key))
      best = { give, receive, club, user: userSide, score, key };
  };

  const nearMisses: Array<{ give: Player; receive: Player; side: 'user' | 'club' }> = [];
  for (const receive of asks) {
    for (const give of gives) {
      const toUser = value(give);
      const toClub = value(receive);
      if (inBand(toUser, toClub)) consider([give], [receive]);
      // A second player can only even out a pair that is at most twice as heavy one way.
      else if (toUser > toClub && toUser <= toClub * 2)
        nearMisses.push({ give, receive, side: 'user' });
      else if (toClub > toUser && toClub <= toUser * 2)
        nearMisses.push({ give, receive, side: 'club' });
    }
  }
  // Asks are in the club's order of interest, so the first near misses matter most.
  for (const miss of nearMisses.slice(0, 8)) {
    const toUser = value(miss.give);
    const toClub = value(miss.receive);
    if (miss.side === 'user') {
      // The user adds a second player: enough to bring the deal into the band, not so much
      // that the club comes out too far ahead.
      const least = toUser / (1 + balance.userEdge) - toClub;
      const most = toUser * (1 + balance.clubEdge) - toClub;
      const extras = asks
        .filter((player) => player.id !== miss.receive.id)
        .filter((player) => value(player) >= least && value(player) <= most)
        .sort(
          (first, second) =>
            Math.abs(value(first) - (least + most) / 2) -
              Math.abs(value(second) - (least + most) / 2) || first.id.localeCompare(second.id),
        )
        .slice(0, 3);
      for (const extra of extras) consider([miss.give], [miss.receive, extra]);
    } else {
      const least = toClub / (1 + balance.clubEdge) - toUser;
      const most = toClub * (1 + balance.userEdge) - toUser;
      const extras = gives
        .filter((player) => player.id !== miss.give.id)
        .filter((player) => value(player) >= least && value(player) <= most)
        .sort(
          (first, second) =>
            Math.abs(value(first) - (least + most) / 2) -
              Math.abs(value(second) - (least + most) / 2) || first.id.localeCompare(second.id),
        )
        .slice(0, 3);
      for (const extra of extras) consider([miss.give, extra], [miss.receive]);
    }
  }
  return best;
}

/** 先発投手 / 救援投手 / 捕手 ...: what the club is short of, as the offer card says it. */
function wantedRole(player: Player): string {
  if (!player.isP) return roleLabel(player);
  return player.role === '先発' ? '先発投手' : '救援投手';
}

/** The main reason the club wants the deal, from the largest part of its gain. */
function dealReason(view: TradeClubView, deal: Deal): string {
  const parts = [
    { kind: 'now', amount: view.weights.now * deal.club.strength },
    { kind: 'future', amount: view.weights.future * deal.club.outlook },
    { kind: 'pay', amount: (-view.weights.pay * deal.club.payroll) / 10000 },
  ].sort((first, second) => second.amount - first.amount);
  const main = [...deal.receive].sort(
    (first, second) => tradeValue(second) - tradeValue(first),
  )[0]!;
  switch (parts[0]!.kind) {
    case 'future':
      return '将来性のある選手を求めています';
    case 'pay':
      return '年俸総額を抑えたい考えです';
    default:
      return `${wantedRole(main)}を補強したい考えです`;
  }
}

/**
 * This winter's trade offers to the user's club: at most one from each club, at most
 * TRADE_BALANCE.maximumOffers in all, each the deal that club likes best by its own needs
 * and plan. Deterministic (no random draws): the same rosters always bring the same offers,
 * and the offseason asks once, so accepting one never brings a fresh batch.
 */
export function generateTradeOffers(
  teams: Teams,
  playerTeam: TeamKey,
  options: TradeOfferOptions = {},
): TradeOffer[] {
  const user = tradeClubView(teams[playerTeam], options.outcome, true);
  const deals = [...CENTRAL, ...PACIFIC]
    .filter((teamKey) => teamKey !== playerTeam)
    .map((teamKey) => {
      const view = tradeClubView(teams[teamKey], options.outcome);
      const deal = bestDealFor(view, user, options.seasonStats);
      return deal ? { teamKey, view, deal } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((first, second) => second.deal.score - first.deal.score);

  // Different players asked for first, so one acceptance leaves the other offers standing;
  // then the rest by the clubs' interest.
  const chosen: typeof deals = [];
  const asked = new Set<string>();
  for (const entry of deals) {
    if (chosen.length >= TRADE_BALANCE.maximumOffers) break;
    if (entry.deal.receive.some((player) => asked.has(player.id))) continue;
    chosen.push(entry);
    entry.deal.receive.forEach((player) => asked.add(player.id));
  }
  for (const entry of deals) {
    if (chosen.length >= TRADE_BALANCE.maximumOffers) break;
    if (!chosen.includes(entry)) chosen.push(entry);
  }

  return chosen
    .sort((first, second) => deals.indexOf(first) - deals.indexOf(second))
    .map(({ teamKey, view, deal }) => {
      const giveNames = deal.give.map((player) => player.name).join('・');
      const receiveNames = deal.receive.map((player) => player.name).join('・');
      return {
        id: `${teamKey}:${deal.key}`,
        fromTeam: teamKey,
        give: deal.give,
        receive: deal.receive,
        cash: 0,
        summary: `${TINFO[teamKey].press}が ${receiveNames} ↔ ${giveNames} を提示`,
        plan: view.plan.mode,
        reason: dealReason(view, deal),
      } satisfies TradeOffer;
    });
}

/** Neither club may end the trade over the foreign-player limit. */
function respectsForeignLimits(teams: Teams, playerTeam: TeamKey, offer: TradeOffer): boolean {
  const after = tradedRosters(teams, playerTeam, offer);
  return (
    tradeRespectsForeignLimit(teams[playerTeam], after.user) &&
    tradeRespectsForeignLimit(teams[offer.fromTeam], after.opponent)
  );
}

/** Whether a club taking on `added` payroll stays within what it may spend. */
function canTakeOn(team: Team, added: number): boolean {
  return (
    added <= 0 ||
    teamPayroll(team) + added <= effectiveBudget(team) * (1 + FINANCE_BALANCE.overspendAllowance)
  );
}

/**
 * The offers that still stand after the rosters changed (an accepted trade, a signing):
 * every player still where the offer expects him, both clubs within the foreign-player
 * limit and able to pay. Nothing new is offered.
 */
export function remainingTradeOffers(
  teams: Teams,
  playerTeam: TeamKey,
  offers: readonly TradeOffer[],
): TradeOffer[] {
  return offers.filter((offer) => {
    const user = teams[playerTeam];
    const club = teams[offer.fromTeam];
    const userById = new Map(rosterOf(user).map((player) => [player.id, player]));
    const clubById = new Map(rosterOf(club).map((player) => [player.id, player]));
    if (!offer.receive.every((player) => userById.has(player.id))) return false;
    if (!offer.give.every((player) => clubById.has(player.id))) return false;
    const toUser = offer.give.reduce(
      (total, player) => total + salaryOf(clubById.get(player.id) ?? player),
      0,
    );
    const toClub = offer.receive.reduce(
      (total, player) => total + salaryOf(userById.get(player.id) ?? player),
      0,
    );
    return (
      canTakeOn(user, toUser - toClub) &&
      canTakeOn(club, toClub - toUser) &&
      respectsForeignLimits(teams, playerTeam, offer)
    );
  });
}

function tradedRosters(
  teams: Teams,
  playerTeam: TeamKey,
  offer: TradeOffer,
): { user: Team; opponent: Team } {
  const user = teams[playerTeam];
  const opponent = teams[offer.fromTeam];
  const userById = new Map(rosterOf(user).map((player) => [player.id, player]));
  const opponentById = new Map(rosterOf(opponent).map((player) => [player.id, player]));
  const receiveIds = new Set(offer.receive.map((player) => player.id));
  const giveIds = new Set(offer.give.map((player) => player.id));

  const userPitchers = user.pitchers.filter((player) => !receiveIds.has(player.id));
  const userFielders = user.fielders.filter((player) => !receiveIds.has(player.id));
  const opponentPitchers = opponent.pitchers.filter((player) => !giveIds.has(player.id));
  const opponentFielders = opponent.fielders.filter((player) => !giveIds.has(player.id));

  for (const player of offer.give) {
    const current = opponentById.get(player.id) ?? player;
    const moved = { ...current, tk: playerTeam };
    if (moved.isP) userPitchers.push(moved);
    else userFielders.push(moved);
  }
  for (const player of offer.receive) {
    const current = userById.get(player.id) ?? player;
    const moved = { ...current, tk: offer.fromTeam };
    if (moved.isP) opponentPitchers.push(moved);
    else opponentFielders.push(moved);
  }
  return {
    user: { ...user, pitchers: userPitchers, fielders: userFielders },
    opponent: { ...opponent, pitchers: opponentPitchers, fielders: opponentFielders },
  };
}

export function applyTrade(
  teams: Teams,
  playerTeam: TeamKey,
  offer: TradeOffer,
  context?: NarrativeEventContext,
): Teams {
  const next = { ...teams };
  const user = next[playerTeam];
  const opponent = next[offer.fromTeam];

  // Guard against the same offer being applied twice (e.g. a duplicate click): if any
  // player is no longer on the roster the offer expects, the trade was already applied,
  // so return the input unchanged instead of duplicating players across rosters.
  const userRoster = [...user.fielders, ...user.pitchers];
  const opponentRoster = [...opponent.fielders, ...opponent.pitchers];
  const userHasAllReceive = offer.receive.every((player) =>
    userRoster.some((candidate) => candidate.id === player.id),
  );
  const opponentHasAllGive = offer.give.every((player) =>
    opponentRoster.some((candidate) => candidate.id === player.id),
  );
  if (!userHasAllReceive || !opponentHasAllGive) return teams;
  // The user's club pays cash only out of what it holds (the proposal checked; a reserve
  // spent since voids it). A club paying the user pays as far as its reserve goes.
  if (offer.cash < 0 && -offer.cash > (financeOf(user).reserve ?? 0)) return teams;
  const paid = offer.cash < 0 ? offer.cash : Math.min(offer.cash, financeOf(opponent).reserve ?? 0);
  // An offer generated before another move filled a foreign-player list is void.
  if (!respectsForeignLimits(teams, playerTeam, offer)) return teams;

  const after = tradedRosters(teams, playerTeam, offer);
  next[playerTeam] = withReserveChange(after.user, paid);
  next[offer.fromTeam] = withReserveChange(after.opponent, -paid);
  emitTrade(
    context,
    offer.id,
    [
      ...offer.give.map((player) => ({
        playerId: player.id,
        playerName: player.name,
        fromTeamKey: offer.fromTeam,
        toTeamKey: playerTeam,
      })),
      ...offer.receive.map((player) => ({
        playerId: player.id,
        playerName: player.name,
        fromTeamKey: playerTeam,
        toTeamKey: offer.fromTeam,
      })),
    ],
    Math.abs(offer.cash),
  );
  return next;
}

/** The same trade the other way: the players go back and the cash returns. */
function reversed(offer: TradeOffer): TradeOffer {
  return { ...offer, give: offer.receive, receive: offer.give, cash: -(offer.paid ?? 0) };
}

/**
 * 8b: why a trade made this winter can no longer be taken back, or null when it can. The
 * players must still be where the trade put them, the cash must still be there to return,
 * and neither club may end up over its budget or its foreign registrations.
 */
export function tradeUndoBlocker(
  teams: Teams,
  playerTeam: TeamKey,
  offer: TradeOffer,
): string | null {
  const user = teams[playerTeam];
  const club = teams[offer.fromTeam];
  const userById = new Map(rosterOf(user).map((player) => [player.id, player]));
  const clubById = new Map(rosterOf(club).map((player) => [player.id, player]));
  if (
    !offer.give.every((player) => userById.has(player.id)) ||
    !offer.receive.every((player) => clubById.has(player.id))
  )
    return '移籍した選手が、もう両球団にそろっていません。';
  const paid = offer.paid ?? 0;
  if (paid > 0 && (financeOf(user).reserve ?? 0) < paid)
    return '受け取った金銭が、もう手元に残っていません。';
  if (paid < 0 && (financeOf(club).reserve ?? 0) < -paid)
    return '支払った金銭を、相手球団がもう使っています。';
  const back = offer.receive.reduce(
    (total, player) => total + salaryOf(clubById.get(player.id) ?? player),
    0,
  );
  const away = offer.give.reduce(
    (total, player) => total + salaryOf(userById.get(player.id) ?? player),
    0,
  );
  if (!canTakeOn(user, back - away) || !canTakeOn(club, away - back))
    return '取り消すと、年俸総額が予算の上限を超えます。';
  if (!respectsForeignLimits(teams, playerTeam, reversed(offer)))
    return '取り消すと、外国人登録の上限を超えます。';
  return null;
}

/**
 * 8b: take back a trade made this winter (see tradeUndoBlocker): the players return as
 * they are now, and the cash that moved goes back. The rosters are handed back unchanged
 * when it can no longer be taken back.
 */
export function undoTrade(teams: Teams, playerTeam: TeamKey, offer: TradeOffer): Teams {
  if (tradeUndoBlocker(teams, playerTeam, offer)) return teams;
  const paid = offer.paid ?? 0;
  const after = tradedRosters(teams, playerTeam, reversed(offer));
  return {
    ...teams,
    [playerTeam]: withReserveChange(after.user, -paid),
    [offer.fromTeam]: withReserveChange(after.opponent, paid),
  };
}

/** The club with `amount` added to (or, negative, taken from) its reserve. */
function withReserveChange(team: Team, amount: number): Team {
  if (!amount) return team;
  const finance = financeOf(team);
  return {
    ...team,
    finance: { ...finance, reserve: Math.max(0, (finance.reserve ?? 0) + amount) },
  };
}

export const MINIMUM_DOMESTIC_PITCHERS = 18;
export const MINIMUM_DOMESTIC_FIELDERS = 22;

/**
 * 戦力外通告: the user's club releases non-multi-year domestic players to keep its roster
 * and payroll manageable across multi-year play, while preserving playable depth.
 */
export function releaseDomesticPlayers(
  teams: Teams,
  teamKey: TeamKey,
  playerIds: readonly string[],
  context?: NarrativeEventContext,
): { teams: Teams; released: Player[] } {
  if (!playerIds.length) return { teams, released: [] };
  const requested = new Set(playerIds);
  const team = teams[teamKey];
  let pitchersLeft = team.pitchers.length;
  let fieldersLeft = team.fielders.length;
  const released: Player[] = [];
  const releasedSet = new Set<string>();

  for (const player of [...team.pitchers, ...team.fielders]) {
    if (!requested.has(player.id) || isForeignPlayer(player)) continue;
    if ((player.contractYears ?? 0) > 1) continue;
    if (player.isP) {
      if (pitchersLeft <= MINIMUM_DOMESTIC_PITCHERS) continue;
      pitchersLeft -= 1;
    } else {
      if (fieldersLeft <= MINIMUM_DOMESTIC_FIELDERS) continue;
      fieldersLeft -= 1;
    }
    released.push(player);
    releasedSet.add(player.id);
  }
  if (!released.length) return { teams, released: [] };

  emitRosterExits(
    context,
    released.map((player): RosterExit => ({
      teamKey,
      playerId: player.id,
      name: player.name,
      age: player.age,
      isPitcher: player.isP,
      ovr: calcOVR(player, player.isP ? undefined : player.pos),
      reason: 'rosterCompetition',
      player,
    })),
  );
  return {
    teams: {
      ...teams,
      [teamKey]: {
        ...team,
        pitchers: team.pitchers.filter((player) => !releasedSet.has(player.id)),
        fielders: team.fielders.filter((player) => !releasedSet.has(player.id)),
      },
    },
    released,
  };
}

/**
 * 自由契約: the user's club lets a foreign player go to free a registration slot. He
 * leaves NPB the way a foreign player a club does not renew does (a 'foreignRelease'
 * exit, reported as a release), and his salary leaves the payroll. The rosters come back
 * unchanged when he is not a foreign player on that club.
 */
export function releaseForeignPlayer(
  teams: Teams,
  teamKey: TeamKey,
  playerId: string,
  context?: NarrativeEventContext,
): { teams: Teams; released: Player | null } {
  const team = teams[teamKey];
  const player = rosterOf(team).find((candidate) => candidate.id === playerId);
  if (!player || !isForeignPlayer(player)) return { teams, released: null };
  const exit: RosterExit = {
    teamKey,
    playerId: player.id,
    name: player.name,
    age: player.age,
    isPitcher: player.isP,
    ovr: calcOVR(player, player.isP ? undefined : player.pos),
    reason: 'foreignRelease',
    player,
  };
  emitRosterExits(context, [exit]);
  return {
    teams: {
      ...teams,
      [teamKey]: {
        ...team,
        pitchers: team.pitchers.filter((candidate) => candidate.id !== playerId),
        fielders: team.fielders.filter((candidate) => candidate.id !== playerId),
      },
    },
    released: player,
  };
}

/**
 * 8b: why a foreign player the user's club let go this winter (自由契約) cannot be called
 * back, or null when he can: nobody else has signed him, there is a registration free, and
 * his salary fits as a signing's would.
 */
export function foreignRecallBlocker(
  teams: Teams,
  teamKey: TeamKey,
  player: Player,
): string | null {
  if (Object.values(teams).some((team) => rosterOf(team).some((entry) => entry.id === player.id)))
    return 'すでに他球団と契約しています。';
  if (!canRegisterForeignPlayer(teams[teamKey])) return '外国人登録が上限です。';
  if (!canAffordSalary(teams[teamKey], salaryOf(player))) return '予算が足りません。';
  return null;
}

/** 8b: call back a foreign player let go this winter, on the contract he had. */
export function recallForeignPlayer(
  teams: Teams,
  teamKey: TeamKey,
  player: Player,
): { teams: Teams; recalled: Player | null } {
  if (!isForeignPlayer(player) || foreignRecallBlocker(teams, teamKey, player))
    return { teams, recalled: null };
  const team = teams[teamKey];
  const recalled: Player = { ...player, tk: teamKey };
  return {
    teams: {
      ...teams,
      [teamKey]: recalled.isP
        ? { ...team, pitchers: [...team.pitchers, recalled] }
        : { ...team, fielders: [...team.fielders, recalled] },
    },
    recalled,
  };
}

/** How long a foreign player the club keeps after all signs for. */
const RESIGNED_YEARS = 1;

/**
 * 8b 契約デスク: the user's club keeps a foreign player the staff let go when the winter
 * opened (the review's renewal: the season counted, his adaptation updated), on a
 * one-year deal at his salary, as a renewal would. Nothing changes when he is already on a
 * roster, is not a foreign player, or the club's foreign registrations are full.
 */
export function resignForeignPlayer(
  teams: Teams,
  teamKey: TeamKey,
  player: Player,
): { teams: Teams; signed: Player | null } {
  const onRoster = Object.values(teams).some((team) =>
    rosterOf(team).some((candidate) => candidate.id === player.id),
  );
  const team = teams[teamKey];
  if (onRoster || !isForeignPlayer(player) || !canRegisterForeignPlayer(team))
    return { teams, signed: null };
  const profile = player.foreignProfile;
  const signed: Player = {
    ...player,
    tk: teamKey,
    ...(profile
      ? {
          foreignProfile: { ...profile, contractYearsRemaining: RESIGNED_YEARS },
          note: `${profile.origin}・再契約 ${RESIGNED_YEARS}年`,
        }
      : {}),
  };
  return {
    teams: {
      ...teams,
      [teamKey]: signed.isP
        ? { ...team, pitchers: [...team.pitchers, signed] }
        : { ...team, fielders: [...team.fielders, signed] },
    },
    signed,
  };
}
