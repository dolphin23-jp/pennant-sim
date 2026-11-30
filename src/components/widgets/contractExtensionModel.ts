import { FINANCE_BALANCE } from '../../data';
import { CONTRACT_EXTENSION_BALANCE, formatManYen } from '../../engine';
import type {
  ExtensionBudget,
  ExtensionDemand,
  ExtensionFactor,
  ExtensionResponse,
  Player,
  Team,
} from '../../engine';
import { useGameState } from '../../state/gameState';

export interface ExtensionNegotiation {
  team: Team | null;
  year: number;
  winPct: number;
  /** Talks happen during the season (through the postseason), before the winter's FA
   * declarations; the offseason screen works on its own copy of the rosters. */
  open: boolean;
}

export function useExtensionNegotiation(): ExtensionNegotiation {
  const game = useGameState();
  const team = game.teams && game.playerTeam ? game.teams[game.playerTeam] : null;
  const record = game.playerTeam ? game.standings[game.playerTeam] : undefined;
  const decided = record ? record.w + record.l : 0;
  return {
    team,
    year: game.season.year,
    winPct: record && decided > 0 ? record.w / decided : 0.5,
    open: game.screen === 'season' || game.screen === 'postseason',
  };
}

/** The club's own player as it stands in the rosters now (after an offer was answered). */
export function latestOwnPlayer(team: Team | null, player: Player): Player {
  return (
    (team &&
      [...team.pitchers, ...team.fielders].find((candidate) => candidate.id === player.id)) ||
    player
  );
}

export function extensionFactorLabel(factor: ExtensionFactor, demand: ExtensionDemand): string {
  switch (factor.id) {
    case 'star':
      return 'リーグ屈指の実力で、他球団の評価も高い';
    case 'mlbAmbition':
      return 'MLB挑戦にも関心がある';
    case 'losingClub':
      return 'チームの負け越しに不満がある';
    case 'tightBudget':
      return '球団の資金力に不安を感じている';
    case 'yearsGap':
      return `${demand.preferredYears}年契約を望んでいる`;
    case 'veteran':
      return 'ベテランで、残留に前向き';
    case 'currentSalary':
      return `減額制限を超える減額には応じない（${formatManYen(demand.minimumSalary)}以上）`;
  }
}

/** A rough read of his number, in bands no wider than the 前向きに検討 margin, so an offer
 * at the top of the band he signals is at least considered. A number beyond the largest
 * offer (a floor from his current salary, or a length far from the one he wants) is said
 * plainly: no offer of this length will be accepted. */
export function demandMoodText(requiredPercent: number): string {
  const largest = CONTRACT_EXTENSION_BALANCE.maximumOfferPercent;
  if (requiredPercent > largest)
    return `提示できる上限（市場価値の${largest}%）でも、本人の希望に届きません。`;
  if (requiredPercent <= 95) return '市場価値並みの年俸なら応じる見込みです。';
  if (requiredPercent <= 103) return '市場価値を少し上回る年俸を望んでいるようです。';
  if (requiredPercent <= 111) return '市場価値を1割ほど上回る年俸を望んでいるようです。';
  if (requiredPercent <= 119) return '市場価値を大きく上回る年俸を望んでいるようです。';
  return 'よほどの好条件でなければ、首を縦に振らないでしょう。';
}

export const EXTENSION_RESPONSE_TITLE: Record<ExtensionResponse, string> = {
  accept: '合意',
  consider: '前向きに検討',
  refuse: 'この条件では難しい',
  overBudget: '予算オーバー',
  unavailable: '提示できません',
};

export function extensionResponseBody(
  response: ExtensionResponse,
  years: number,
  salary: number,
): string {
  switch (response) {
    case 'accept':
      return `来季から${years}年契約（年俸${formatManYen(salary)}）で合意しました。オフのFA宣言はしません。`;
    case 'consider':
      return '条件次第では応じる構えです。年俸か年数を見直して、もう一度提示できます。';
    case 'refuse':
      return '交渉は打ち切りになりました。今季はこれ以上提示できません。';
    case 'overBudget':
      return OVER_BUDGET_TEXT;
    case 'unavailable':
      return 'この選手には今は契約延長を提示できません。';
  }
}

/** Why an offer cannot be made: over the payroll a club may carry (its budget plus the
 * small overspend canAffordSalary allows). */
export const OVER_BUDGET_TEXT = `来季の年俸総額が、認められる上限（予算の${Math.round((1 + FINANCE_BALANCE.overspendAllowance) * 100)}%）を超えるため、この条件は提示できません。`;

/** "余力 1億2000万円" / "超過 3000万円". */
export function budgetRoomText(room: number): string {
  return room >= 0 ? `余力 ${formatManYen(room)}` : `超過 ${formatManYen(-room)}`;
}

/**
 * A club may overspend its budget a little to complete a signing (canAffordSalary), so an
 * offer that leaves the payroll over budget can still be made. Says which it is, so 「超過」
 * never reads as a refusal while the button still allows the offer.
 */
export function budgetAllowanceText(budget: ExtensionBudget): string | null {
  if (budget.roomAfter >= 0) return null;
  const percent = Math.round(FINANCE_BALANCE.overspendAllowance * 100);
  const allowance = formatManYen(Math.round(budget.budget * FINANCE_BALANCE.overspendAllowance));
  return budget.affordable
    ? `予算の${percent}%（${allowance}）以内の超過は認められるため、この条件で提示できます。`
    : `超過が予算の${percent}%（${allowance}）を上回るため、この条件は提示できません。`;
}

export function agreedExtensionText(player: Player): string | null {
  const extension = player.extension;
  return extension
    ? `来季から${extension.years}年契約（年俸${formatManYen(extension.salary)}）`
    : null;
}
