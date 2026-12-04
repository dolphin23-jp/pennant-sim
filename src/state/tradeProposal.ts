import { TINFO } from '../data';
import {
  clamp,
  relativeDraftNeedScores,
  tradeRespectsForeignLimit,
  type AnalysisSlotId,
  type Player,
  type ScheduleGame,
  type SeasonOutcome,
  type Team,
  type TeamKey,
  type Teams,
} from '../engine';
import type { NarrativeEventLedger } from '../narrative/types';
import type { TradeOffer } from './offseason';
import { playerOverall } from './offseasonView';
import {
  judgeTrade,
  TRADE_BALANCE,
  tradeClubView,
  tradeValue,
  type ClubTradeJudgement,
} from './tradeValue';

export const MAX_USER_TRADES_PER_YEAR = 3;

/** Multi-player package discount on the 2nd player so two role players cannot buy one star. */
export const SECOND_PLAYER_PACKAGE_DISCOUNT = 0.65;

export interface TradeDeadlineStatus {
  open: boolean;
  currentDate: string;
  deadlineDate: string;
  seasonFinished: boolean;
}

export function tradeDeadlineStatus(
  schedule: readonly ScheduleGame[],
  year: number,
): TradeDeadlineStatus {
  const deadlineDate = `${year}-07-31`;
  const nextUnplayed = schedule.find((g) => !g.played);
  if (!nextUnplayed) {
    const lastDate = schedule.at(-1)?.date ?? `${year}-10-01`;
    return {
      open: false,
      currentDate: lastDate,
      deadlineDate,
      seasonFinished: true,
    };
  }
  return {
    open: nextUnplayed.date <= deadlineDate,
    currentDate: nextUnplayed.date,
    deadlineDate,
    seasonFinished: false,
  };
}

export function countUserTradesInYear(
  ledger: NarrativeEventLedger,
  year: number,
  playerTeam: TeamKey,
  extraAcceptedCount = 0,
): number {
  const events = ledger[String(year)] ?? [];
  const inLedger = events.filter(
    (event) =>
      event.type === 'transaction' &&
      event.transactionKind === 'trade' &&
      (event.fromTeamKey === playerTeam ||
        event.toTeamKey === playerTeam ||
        event.movements?.some((m) => m.fromTeamKey === playerTeam || m.toTeamKey === playerTeam)),
  ).length;
  return inLedger + extraAcceptedCount;
}

/**
 * Returns IDs of players on `partnerTeam` who are untouchable (franchise core, young rebuild
 * pillars, or heavily injured) and cannot be requested in user-initiated trade proposals.
 */
export function protectedPartnerPlayerIds(partnerTeam: Team, outcome?: SeasonOutcome): Set<string> {
  const view = tradeClubView(partnerTeam, outcome);
  const roster = [...partnerTeam.pitchers, ...partnerTeam.fielders];
  const byValue = [...roster].sort(
    (a, b) => tradeValue(b) - tradeValue(a) || a.id.localeCompare(b.id),
  );
  const ids = new Set<string>();

  if (view.plan.mode === 'rebuild') {
    // Rebuilding clubs protect their top 2 overall stars + top 5 young cornerstones (<= 26)
    for (const p of byValue.slice(0, 2)) ids.add(p.id);
    const young = byValue.filter((p) => p.age <= 26).slice(0, 5);
    for (const p of young) ids.add(p.id);
  } else {
    // Contending / balanced clubs protect their top 5 core pillars
    for (const p of byValue.slice(0, 5)) ids.add(p.id);
  }

  for (const p of roster) {
    if ((p.injuryDays ?? 0) >= 35) ids.add(p.id);
  }
  return ids;
}

function discountedPackageValue(players: readonly Player[]): number {
  const sorted = [...players].map((p) => tradeValue(p)).sort((a, b) => b - a);
  return sorted.reduce(
    (sum, val, idx) => sum + val * (idx === 0 ? 1 : SECOND_PLAYER_PACKAGE_DISCOUNT),
    0,
  );
}

function slotOf(player: Player): AnalysisSlotId {
  if (player.isP) return player.role ?? 'リリーフ';
  return (player._assignedPos ?? player.pos ?? '一塁手') as AnalysisSlotId;
}

export interface UserTradeEvaluation {
  accepted: boolean;
  verdict: 'accept' | 'close' | 'reject';
  headline: string;
  reasons: string[];
  partnerGain: number;
  userJudgement: ClubTradeJudgement;
  partnerJudgement: ClubTradeJudgement;
  offer: TradeOffer;
}

export function evaluateUserTradeProposal(input: {
  teams: Teams;
  playerTeam: TeamKey;
  partnerTeam: TeamKey;
  /** Players sent from user's club -> partner club (1 or 2). */
  userGive: readonly Player[];
  /** Players requested from partner club -> user's club (1 or 2). */
  partnerGive: readonly Player[];
  outcome?: SeasonOutcome;
  tradesUsedThisYear?: number;
}): UserTradeEvaluation | null {
  const {
    teams,
    playerTeam,
    partnerTeam,
    userGive,
    partnerGive,
    outcome,
    tradesUsedThisYear = 0,
  } = input;

  if (!userGive.length || !partnerGive.length) return null;
  if (userGive.length > 2 || partnerGive.length > 2) return null;

  const userClub = teams[playerTeam];
  const partnerClub = teams[partnerTeam];
  const userView = tradeClubView(userClub, outcome);
  const partnerView = tradeClubView(partnerClub, outcome);

  const partnerJudge = judgeTrade(partnerView, partnerGive, userGive);
  const userJudge = judgeTrade(userView, userGive, partnerGive);

  const protectedIds = protectedPartnerPlayerIds(partnerClub, outcome);
  const reasons: string[] = [];
  let hardBlocked = false;

  if (tradesUsedThisYear >= MAX_USER_TRADES_PER_YEAR) {
    hardBlocked = true;
    reasons.push(
      `今季・今オフの主導トレード成立上限（年${MAX_USER_TRADES_PER_YEAR}件）に達しています。`,
    );
  }

  if (partnerGive.some((p) => protectedIds.has(p.id))) {
    hardBlocked = true;
    reasons.push(`${TINFO[partnerTeam].press}の主力プロテクト選手が含まれているため放出不可です。`);
  }

  // Anti-fleece: in a 2-for-1 offer, the 2nd player cannot be low-OVR filler
  if (userGive.length > partnerGive.length) {
    const weakestUserOvr = Math.min(...userGive.map((p) => playerOverall(p)));
    if (weakestUserOvr < 54) {
      hardBlocked = true;
      reasons.push(
        `複数人パッケージで格上選手を狙う場合、放出選手全員がOVR 54以上の実戦級である必要があります。`,
      );
    }
  }

  const enoughRoster = (team: Team) =>
    team.pitchers.length >= TRADE_BALANCE.minimumPitchers &&
    team.fielders.length >= TRADE_BALANCE.minimumFielders;

  if (!enoughRoster(partnerJudge.after)) {
    hardBlocked = true;
    reasons.push(`${TINFO[partnerTeam].press}の投手・野手最低保有数を下回るため成立しません。`);
  }
  if (!enoughRoster(userJudge.after)) {
    hardBlocked = true;
    reasons.push(
      `自球団の投手（最低${TRADE_BALANCE.minimumPitchers}名）・野手（最低${TRADE_BALANCE.minimumFielders}名）を下回ります。`,
    );
  }
  if (!tradeRespectsForeignLimit(partnerClub, partnerJudge.after)) {
    hardBlocked = true;
    reasons.push(`${TINFO[partnerTeam].press}の外国人登録枠上限を超えるため成立しません。`);
  }
  if (!tradeRespectsForeignLimit(userClub, userJudge.after)) {
    hardBlocked = true;
    reasons.push(`自球団の外国人登録枠上限を超えます。`);
  }
  if (!partnerJudge.affordable) {
    hardBlocked = true;
    reasons.push(
      `${TINFO[partnerTeam].press}の予算上限を超過するため年俸負担を受け入れられません。`,
    );
  }
  if (!userJudge.affordable) {
    hardBlocked = true;
    reasons.push(`自球団の予算余力を超過します。`);
  }

  // Relative positional need alignment on the partner club
  const partnerNeeds = relativeDraftNeedScores(teams, partnerTeam);
  let needBonus = 0;
  for (const incoming of userGive) {
    const slotNeed = partnerNeeds[slotOf(incoming)] ?? 0;
    needBonus += clamp(slotNeed * 0.045, -0.2, 0.45);
  }
  for (const outgoing of partnerGive) {
    const slotNeed = partnerNeeds[slotOf(outgoing)] ?? 0;
    // Partner is reluctant to trade away a slot where it is already weaker than league average
    if (slotNeed > 3) needBonus -= clamp(slotNeed * 0.04, 0, 0.35);
  }

  const toPartnerVal = discountedPackageValue(userGive);
  const toUserVal = discountedPackageValue(partnerGive);
  const valueRatio = toUserVal > 0 ? toPartnerVal / toUserVal : 0;

  const effectivePartnerGain = partnerJudge.gain + needBonus;

  if (!hardBlocked) {
    if (needBonus >= 0.18) {
      reasons.push(`${TINFO[partnerTeam].press}の補強ポイントに合致しています。`);
    } else if (needBonus <= -0.15) {
      reasons.push(`${TINFO[partnerTeam].press}の手薄なポジションを放出させる提案になっています。`);
    }

    if (valueRatio < 0.94) {
      reasons.push(
        `選手価値の釣り合いが不足しています（パッケージ評価比 ${(valueRatio * 100).toFixed(0)}%）。`,
      );
    } else if (effectivePartnerGain < 0.08) {
      reasons.push(
        `${TINFO[partnerTeam].press}（${partnerView.plan.mode === 'rebuild' ? '再建方針：若手・年俸軽減重視' : partnerView.plan.mode === 'contend' ? '勝負方針：即戦力重視' : 'バランス方針'}）にとって戦力・将来性メリットが不足しています。`,
      );
    } else {
      reasons.push(`${TINFO[partnerTeam].press}側にも十分な編成メリットがあり、合意可能です。`);
    }
  }

  const accepted = !hardBlocked && valueRatio >= 0.94 && effectivePartnerGain >= 0.08;
  const verdict: UserTradeEvaluation['verdict'] = accepted
    ? 'accept'
    : !hardBlocked && valueRatio >= 0.8 && effectivePartnerGain >= -0.25
      ? 'close'
      : 'reject';

  const headline = accepted
    ? `◎ 交渉成立見込み（${TINFO[partnerTeam].press}GM：合意可能）`
    : verdict === 'close'
      ? `△ 条件あと一歩（もう1ランク上の選手または補強ポイント合致が必要）`
      : `× 交渉不成立`;

  const offer: TradeOffer = {
    id: `proposal:${playerTeam}:${partnerTeam}:${userGive.map((p) => p.id).join('+')}:${partnerGive.map((p) => p.id).join('+')}`,
    fromTeam: partnerTeam,
    give: [...partnerGive],
    receive: [...userGive],
    cash: 0,
    plan: partnerView.plan.mode,
    summary: `${TINFO[partnerTeam].n}へトレード提案：${userGive.map((p) => p.name).join('・')} ↔ ${partnerGive.map((p) => p.name).join('・')}`,
    reason: '自球団からのトレード申し込み',
  };

  return {
    accepted,
    verdict,
    headline,
    reasons,
    partnerGain: effectivePartnerGain,
    userJudgement: userJudge,
    partnerJudgement: partnerJudge,
    offer,
  };
}
