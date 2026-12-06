import {
  committedSalary,
  effectiveBudget,
  hasDomesticFreeAgency,
  isForeignPlayer,
  salaryOf,
  teamPayroll,
  yearsUntilFreeAgency,
} from '../engine';
import type { Player, Team, TeamKey } from '../engine';
import { contractStatus } from './offseasonView';

/**
 * 8b 契約デスク: the whole club's contracts on one screen as the winter's contract step
 * opens: what each player is paid next season (the 契約更改 to come counted in), whose
 * contract runs out, the FA rights, and the foreign players' contracts. The payroll and
 * the room are the same numbers every later step uses (teamPayroll, effectiveBudget).
 */

export type ContractDeskGroup = 'renewal' | 'contract' | 'foreign';

export interface ContractDeskRow {
  player: Player;
  group: ContractDeskGroup;
  /** This season's salary (万円). */
  thisSeason: number;
  /** Next season's: the contract's, or the 契約更改 the club expects (renewalEstimate). */
  nextSeason: number;
  /** 「今オフ更改」「残り2年」 */
  contract: string;
  /** FA rights or the foreign contract, when there is something to say. */
  note: string | null;
}

export interface ContractDesk {
  rows: ContractDeskRow[];
  /** The club's players who declared FA this winter and are on the market. */
  declared: Player[];
  /** Foreign players the staff did not renew, whom the club may keep after all. */
  foreignReleases: Player[];
  payroll: number;
  budget: number;
  /** The payroll once the retirements and 戦力外 chosen on the step take effect. */
  payrollAfterCuts: number;
}

const GROUP_ORDER: Record<ContractDeskGroup, number> = { renewal: 0, contract: 1, foreign: 2 };

function freeAgencyNote(player: Player): string | null {
  if (isForeignPlayer(player)) return null;
  if (hasDomesticFreeAgency(player)) return 'FA権あり（今オフは宣言せず残留）';
  return yearsUntilFreeAgency(player) === 1
    ? '来オフにFA権を取得する見込み（シーズン中に延長を提示できます）'
    : null;
}

function foreignNote(player: Player): string {
  const years = player.foreignProfile?.contractYearsRemaining ?? player.contractYears ?? 0;
  if (player.note?.includes('再契約')) return `再契約（${years}年）`;
  if (player.note?.includes('契約更新')) return `今オフ契約更新（${years}年）`;
  return years > 0 ? `契約残り${years}年` : '今オフ契約満了';
}

export function buildContractDesk(input: {
  team: Team;
  teamKey: TeamKey;
  faMarket: readonly Player[];
  foreignReleases?: readonly Player[];
  /** Players chosen to retire or be cut on the step (not yet confirmed). */
  leavingIds?: readonly string[];
}): ContractDesk {
  const { team, teamKey } = input;
  const roster = [...team.pitchers, ...team.fielders];
  const rows = roster
    .map((player): ContractDeskRow => {
      const foreign = isForeignPlayer(player);
      const expiring = !foreign && (player.contractYears ?? 0) <= 0;
      return {
        player,
        group: foreign ? 'foreign' : expiring ? 'renewal' : 'contract',
        thisSeason: salaryOf(player),
        nextSeason: committedSalary(player),
        contract: contractStatus(player),
        note: foreign ? foreignNote(player) : freeAgencyNote(player),
      };
    })
    .sort(
      (first, second) =>
        GROUP_ORDER[first.group] - GROUP_ORDER[second.group] ||
        second.nextSeason - first.nextSeason,
    );
  const onRoster = new Set(roster.map((player) => player.id));
  const leaving = new Set(input.leavingIds ?? []);
  const payroll = teamPayroll(team);
  const cuts = roster
    .filter((player) => leaving.has(player.id))
    .reduce((total, player) => total + committedSalary(player), 0);
  return {
    rows,
    declared: input.faMarket.filter((player) => player.faFrom === teamKey),
    foreignReleases: (input.foreignReleases ?? []).filter((player) => !onRoster.has(player.id)),
    payroll,
    budget: effectiveBudget(team),
    payrollAfterCuts: payroll - cuts,
  };
}
