import { TINFO } from '../data';
import { draftRoundOrder } from '../engine';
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
