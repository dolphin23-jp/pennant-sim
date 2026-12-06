import { TINFO } from '../data';
import { draftRoundOrder, hashSeed, SCOUT_VISIT_BALANCE, seededRandom } from '../engine';
import type {
  ClubProspectScoutView,
  DraftOrigin,
  DraftPick,
  FirstRoundWaveResult,
  Player,
  TeamKey,
} from '../engine';
import { playerOverall, positionGroupOf, type PositionGroup } from './offseasonView';

// ---------------------------------------------------------------------------------------
// Prospects

export type ProspectSort = 'overall' | 'potential' | 'age';
export type OriginFilter = 'all' | DraftOrigin;

/** The club's read of a prospect's 潜在 as every draft screen shows it: the estimate when
 * the band is narrow, else the band. */
export function scoutedPotentialText(
  view: Pick<ClubProspectScoutView, 'estimatedPotOvr' | 'potRange'>,
): string {
  const [lo, hi] = view.potRange;
  return hi - lo <= 2 ? `${view.estimatedPotOvr}` : `${lo}〜${hi}`;
}

/** OVR with every ability at its potential ceiling, on the trade and auto-draft valuation's
 * scale (playerOverall). Screens show displayPotentialOVR instead. */
export function potentialOverall(player: Player): number {
  const ceiling: Player['p'] = { ...player.p };
  const ratings = ceiling as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(player.pot ?? {})) {
    const current = ratings[key];
    if (typeof value === 'number' && (typeof current !== 'number' || value > current))
      ratings[key] = value;
  }
  return playerOverall({ ...player, p: ceiling });
}

/** 総合 and 潜在 high to low, 年齢 young to old; ties keep the pool's own order. */
export function sortProspects(players: readonly Player[], sort: ProspectSort): Player[] {
  const key = (player: Player) =>
    sort === 'overall'
      ? -playerOverall(player)
      : sort === 'potential'
        ? -potentialOverall(player)
        : player.age;
  return players
    .map((player, index) => ({ player, index, key: key(player) }))
    .sort((first, second) => first.key - second.key || first.index - second.index)
    .map((entry) => entry.player);
}

export function filterProspects(
  players: readonly Player[],
  position: PositionGroup,
  origin: OriginFilter,
): Player[] {
  return players.filter(
    (player) =>
      (position === 'all' || positionGroupOf(player) === position) &&
      (origin === 'all' || player.draftOrigin === origin),
  );
}

// ---------------------------------------------------------------------------------------
// First-round bidding

/** One first-round nomination: a prospect, the clubs that named him and the club that won
 * him (by lottery when there were several). */
export interface FirstRoundBid {
  /** 1 for the opening nominations, 2 and on for 外れ1位. */
  wave: number;
  prospectId: string;
  prospectName: string;
  bidders: TeamKey[];
  winner: TeamKey;
}

export function firstRoundBids(
  result: Pick<FirstRoundWaveResult, 'picks' | 'bids'>,
  wave: number,
): FirstRoundBid[] {
  return result.picks.map((pick) => ({
    wave,
    prospectId: pick.id,
    prospectName: pick.name,
    bidders: result.bids[pick.id] ?? [pick.teamKey],
    winner: pick.teamKey,
  }));
}

export interface LotteryOutcome {
  won: boolean;
  contested: boolean;
  wave: number;
  headline: string;
  detail: string;
  /** The wave's other contested lotteries: 「佐藤 健（3球団）→ ロッテ」. */
  others: string[];
  prospectId?: string;
  prospectName?: string;
  bidders?: TeamKey[];
  winner?: TeamKey;
  playerTeam?: TeamKey;
  /** 8b: the lottery box as it was drawn (the user's envelope decides the user's lot). */
  draw?: LotteryDraw;
}

/**
 * 8b 抽選箱: one envelope per club bidding, one of them the winning lot, sealed before
 * anyone draws. The user draws `chosen`; the other clubs take the rest in a fixed order.
 * The envelope the user chooses decides the user's lot (1 in the number of clubs, as an
 * equal draw is).
 */
export interface LotteryDraw {
  /** Which club drew each envelope. */
  envelopes: TeamKey[];
  winningEnvelope: number;
  chosen: number;
  winner: TeamKey;
}

export function drawLotteryEnvelope(
  bidders: readonly TeamKey[],
  playerTeam: TeamKey,
  chosen: number,
  key: string,
): LotteryDraw {
  const count = Math.max(1, bidders.length);
  const draw = seededRandom(hashSeed(`lottery-box:${key}`));
  const winningEnvelope = Math.floor(draw() * count);
  const others = bidders.filter((teamKey) => teamKey !== playerTeam);
  for (let index = others.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(draw() * (index + 1));
    [others[index], others[swap]] = [others[swap]!, others[index]!];
  }
  const own = Math.min(Math.max(0, Math.floor(chosen)), count - 1);
  const envelopes: TeamKey[] = [];
  for (let index = 0, next = 0; index < count; index += 1)
    envelopes.push(index === own ? playerTeam : (others[next++] ?? playerTeam));
  return { envelopes, winningEnvelope, chosen: own, winner: envelopes[winningEnvelope]! };
}

/** The envelope drawn for the user when the ceremony is skipped (演出を減らす): a fixed
 * one, so the result is the same however often the draft is opened. */
export function automaticEnvelope(bidders: readonly TeamKey[], key: string): number {
  return Math.floor(seededRandom(hashSeed(`lottery-pick:${key}`))() * Math.max(1, bidders.length));
}

/** The key a lottery box is sealed with: the draft year, the wave and the prospect. */
export const lotteryKey = (year: number, wave: number, prospectId: string): string =>
  `${year}:${wave}:${prospectId}`;

/**
 * The wave's result with `winner` holding the prospect's lot in place of the club the
 * engine drew: the club that lost it bids again in the next wave, in the winner's place.
 */
export function withLotteryWinner(
  result: FirstRoundWaveResult,
  prospectId: string,
  winner: TeamKey,
): FirstRoundWaveResult {
  const bidders = result.bids[prospectId] ?? [];
  const drawn = result.picks.find((pick) => pick.id === prospectId);
  if (!drawn || !bidders.includes(winner) || drawn.teamKey === winner) return result;
  return {
    ...result,
    picks: result.picks.map((pick) =>
      pick.id === prospectId ? { ...pick, teamKey: winner } : pick,
    ),
    unresolvedTeams: result.unresolvedTeams.map((teamKey) =>
      teamKey === winner ? drawn.teamKey : teamKey,
    ),
  };
}

/** What happened to the user's nomination in one wave. */
export function userLotteryOutcome(
  bids: readonly FirstRoundBid[],
  playerTeam: TeamKey,
  wave: number,
): LotteryOutcome | null {
  const waveBids = bids.filter((bid) => bid.wave === wave);
  const own = waveBids.find((bid) => bid.bidders.includes(playerTeam));
  if (!own) return null;
  const won = own.winner === playerTeam;
  const contested = own.bidders.length > 1;
  const label = wave === 1 ? '1位' : '外れ1位';
  const others = waveBids
    .filter((bid) => bid !== own && bid.bidders.length > 1)
    .map((bid) => `${bid.prospectName}（${bid.bidders.length}球団）→ ${TINFO[bid.winner].press}`);
  const meta = {
    prospectId: own.prospectId,
    prospectName: own.prospectName,
    bidders: [...own.bidders],
    winner: own.winner,
    playerTeam,
  };
  if (!contested)
    return {
      won,
      contested,
      wave,
      others,
      ...meta,
      headline: `${label}指名の${own.prospectName}は単独指名`,
      detail: `${TINFO[playerTeam].press}が交渉権を獲得しました。`,
    };
  return {
    won,
    contested,
    wave,
    others,
    ...meta,
    headline: `${label}指名の${own.prospectName}に${own.bidders.length}球団が競合！`,
    detail: won
      ? `抽選の結果、${TINFO[playerTeam].press}が交渉権を獲得しました。`
      : `抽選の結果、交渉権は${TINFO[own.winner].press}に。外れ1位を選んでください。`,
  };
}

// ---------------------------------------------------------------------------------------
// 8b スカウト派遣

/** Visits the user's scouts can still make this draft. */
export function scoutVisitsLeft(visits: Readonly<Record<string, number>>): number {
  const used = Object.values(visits).reduce((sum, count) => sum + count, 0);
  return Math.max(0, SCOUT_VISIT_BALANCE.perDraft - used);
}

/** Why the scouts cannot be sent to this prospect, or null when they can. */
export function scoutVisitBlocker(
  visits: Readonly<Record<string, number>>,
  prospectId: string,
): string | null {
  if ((visits[prospectId] ?? 0) >= SCOUT_VISIT_BALANCE.perProspect)
    return `同じ選手への派遣は${SCOUT_VISIT_BALANCE.perProspect}回までです。`;
  if (scoutVisitsLeft(visits) <= 0)
    return `派遣は1回のドラフトで${SCOUT_VISIT_BALANCE.perDraft}回までです（今年はすべて使いました）。`;
  return null;
}

/** The visits with one more to `prospectId` (unchanged when it cannot be made). */
export function withScoutVisit(
  visits: Readonly<Record<string, number>>,
  prospectId: string,
): Record<string, number> {
  if (scoutVisitBlocker(visits, prospectId)) return { ...visits };
  return { ...visits, [prospectId]: (visits[prospectId] ?? 0) + 1 };
}

// ---------------------------------------------------------------------------------------
// The board

export const DRAFT_ROUNDS = 6;

/** A drafted player as his new club's, so the player detail shows the club's color. */
export const signedProspect = (pick: DraftPick): Player => ({ ...pick, tk: pick.teamKey });

export interface BoardEntry {
  teamKey: TeamKey;
  /** Null while the club has not picked in this round yet. */
  pick: DraftPick | null;
  /** First round only: how the club got its player. */
  bid?: FirstRoundBid;
  /** First round only: the lottery the club lost and has to bid again after. */
  lost?: FirstRoundBid;
}

/** Every club's pick in a round, in the order they pick (the first round in the frozen
 * order, since its nominations are simultaneous). */
export function roundBoard(
  round: number,
  picks: readonly DraftPick[],
  order: readonly TeamKey[],
  bids: readonly FirstRoundBid[] = [],
): BoardEntry[] {
  const roundPicks = picks.filter((pick) => pick.round === round);
  return draftRoundOrder([...order], round).map((teamKey): BoardEntry => {
    const pick = roundPicks.find((candidate) => candidate.teamKey === teamKey) ?? null;
    if (round !== 1) return { teamKey, pick };
    if (pick) {
      const bid = bids.find((candidate) => candidate.prospectId === pick.id);
      return bid ? { teamKey, pick, bid } : { teamKey, pick };
    }
    const lost = bids.filter((candidate) => candidate.bidders.includes(teamKey)).at(-1);
    return lost ? { teamKey, pick, lost } : { teamKey, pick };
  });
}

/** The latest round with any pick in it (1 before the first nomination). */
export function latestRound(picks: readonly DraftPick[]): number {
  return picks.reduce((latest, pick) => Math.max(latest, pick.round), 1);
}
