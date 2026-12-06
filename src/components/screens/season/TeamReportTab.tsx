import { useState, type CSSProperties } from 'react';

import { CENTRAL, TINFO } from '../../../data';
import {
  aggregateTeamStats,
  bestLineup,
  budgetCeiling,
  CLOSER_SLOT_COUNT,
  CLUB_PLAN_LABEL,
  clubPlanFor,
  deriveTeamForm,
  displayOVR,
  effectiveBudget,
  financeOf,
  formatManYen,
  gameAttendance,
  teamPopularity,
  isForeignPlayer,
  resolveCloserOrder,
  resolveStarterRotation,
  salaryOf,
  teamPayroll,
  teamStrategyFor,
  userFinanceRules,
  yearsUntilFreeAgency,
} from '../../../engine';
import type { NarrativeEvent } from '../../../narrative/types';
import { describeClubFinanceNarrative } from '../../../presentation/prose';
import { clubMoves } from '../../../state/autoAdvanceReport';
import type {
  Player,
  ScheduleGame,
  StandingRecord,
  Team,
  TeamKey,
  TeamPhilosophy,
} from '../../../engine';

const PHILOSOPHY_LABEL: Record<TeamPhilosophy, string> = {
  balanced: 'バランス型',
  power: '長打力重視',
  onBase: '出塁重視',
  speed: '機動力重視',
  defense: '守備重視',
  youth: '若手育成',
  veteran: 'ベテラン重用',
};

import { ClubCoachingStaffCard } from '../../widgets/ClubCoachingStaffCard';
import { ClubFacilitiesCard } from '../../widgets/ClubFacilitiesCard';
import { ExtensionCandidateList } from '../../widgets/ExtensionCandidateList';
import { LeagueStrengthComparison } from '../../widgets/LeagueStrengthComparison';
import { ManagerHistoryCard } from '../../widgets/ManagerReport';
import { nextGameDate } from '../../widgets/playerLines';
import { useGameState } from '../../../state/gameState';
import {
  Card,
  LampFigure,
  SectionTitle,
  SegmentedControl,
  StatChip,
  teamTextColor,
} from '../../ui';
import { Term } from '../../widgets/Term';
import { TeamFormationOverview } from '../../widgets/TeamFormationOverview';
import { TeamStrengthAnalysis } from '../../widgets/TeamStrengthAnalysis';
import { TeamSwitcher } from '../../widgets/TeamSwitcher';

function leagueLabel(teamKey: TeamKey): string {
  return (CENTRAL as readonly TeamKey[]).includes(teamKey) ? 'セ・リーグ' : 'パ・リーグ';
}

function PlayerChips({
  players,
  detail,
  onSelect,
}: {
  players: Player[];
  detail(player: Player): string;
  onSelect(player: Player): void;
}) {
  return (
    <div className="club-chips">
      {players.map((player) => (
        <button
          key={player.id}
          type="button"
          className="roster-player-button"
          onClick={() => onSelect(player)}
        >
          {player.name}
          <span className="club-chips__detail">{detail(player)}</span>
        </button>
      ))}
    </div>
  );
}

/** 8b: the club's FA and foreign signings of a winter (its own FA re-signed do not count). */
function winterSigningsOf(events: readonly NarrativeEvent[], teamKey: TeamKey): number {
  return clubMoves(events, teamKey)
    .filter((move) => move.label === 'FA加入' || move.label === '新外国人')
    .reduce((sum, move) => sum + move.names.length, 0);
}

/** Budget and payroll, the club's biggest contracts, and who may test free agency. */
function ClubFinances({
  team,
  standings,
  schedule,
  year,
  onSelect,
  isOwnTeam,
  ceiling,
  winterSignings,
}: {
  team: Team;
  standings: Record<TeamKey, StandingRecord>;
  schedule: ScheduleGame[];
  year: number;
  onSelect(player: Player): void;
  /** The user's club gets contract-extension offers on its FA watch list. */
  isOwnTeam: boolean;
  /** The club's budget ceiling (万円): the league's, or the user's at the difficulty. */
  ceiling: number;
  /** 8b: FA and foreign signings the club made in the latest winter. */
  winterSignings: number;
}) {
  const homeGames = schedule.filter((game) => game.played && game.homeKey === team.key);
  const attendance = homeGames.length
    ? Math.round(
        homeGames.reduce(
          (sum, game) => sum + gameAttendance(team, game.id, game.date, standings[team.key]?.rank),
          0,
        ) / homeGames.length,
      )
    : null;
  const finance = financeOf(team);
  const effBudget = effectiveBudget(team);
  const plan = clubPlanFor(team, { standings });
  const payroll = teamPayroll(team);
  const room = effBudget - payroll;
  const pop = teamPopularity(team);
  const financeNarrative = describeClubFinanceNarrative({
    team,
    payroll,
    effectiveBudgetAmount: effBudget,
    reserve: finance.reserve ?? 0,
    merchandiseRevenue: finance.merchandiseRevenue ?? 0,
    popularity: pop,
    attendance,
    year,
    winterSignings,
  });
  const roster = [...team.pitchers, ...team.fielders];
  const topSalaries = [...roster].sort((a, b) => salaryOf(b) - salaryOf(a)).slice(0, 5);
  // Rights are counted at the start of the winter, so a player one season short of them
  // holds them by the time he decides.
  const freeAgencyWatch = roster
    .filter(
      (player) =>
        !isForeignPlayer(player) &&
        (yearsUntilFreeAgency(player) ?? 99) <= 1 &&
        (player.contractYears ?? 0) <= 1 &&
        displayOVR(player, player.isP ? undefined : player.pos) >= 55,
    )
    .sort(
      (a, b) => displayOVR(b, b.isP ? undefined : b.pos) - displayOVR(a, a.isP ? undefined : a.pos),
    )
    .slice(0, 8);
  return (
    <Card ariaLabel={`${team.n}の球団経営`}>
      <SectionTitle>球団財務</SectionTitle>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <StatChip label="基本予算" value={formatManYen(finance.budget)} />
        <StatChip label="繰越留保" value={formatManYen(finance.reserve ?? 0)} />
        <StatChip label="年俸総額" value={formatManYen(payroll)} />
        <StatChip
          label={<Term id="budget">{room >= 0 ? '実質余力' : '超過'}</Term>}
          value={formatManYen(Math.abs(room))}
          tone={room >= 0 ? 'var(--color-success)' : 'var(--color-warning)'}
        />
        <StatChip label="前年収入" value={formatManYen(finance.revenue)} />
        {finance.merchandiseRevenue != null && (
          <StatChip label="グッズ・スポンサー" value={formatManYen(finance.merchandiseRevenue)} />
        )}
        {(finance.overspendLevy ?? 0) > 0 && (
          <StatChip
            label="予算超過の課徴金"
            value={`-${formatManYen(finance.overspendLevy ?? 0)}`}
            tone="var(--color-warning)"
          />
        )}
        {(finance.budgetAdvance ?? 0) > 0 && (
          <StatChip
            label="来季予算からの前借り"
            value={formatManYen(finance.budgetAdvance ?? 0)}
            tone="var(--color-warning)"
          />
        )}
        {(finance.advanceRepaid ?? 0) > 0 && (
          <StatChip
            label="前借りの返済"
            value={`-${formatManYen(finance.advanceRepaid ?? 0)}`}
            tone="var(--color-warning)"
          />
        )}
        <StatChip label="ファン人気" value={String(pop)} />
        {attendance !== null && (
          <StatChip label="観客動員（平均）" value={`${attendance.toLocaleString('ja-JP')}人`} />
        )}
        <StatChip
          label="チームカラー"
          value={PHILOSOPHY_LABEL[teamStrategyFor(team.key).philosophy]}
        />
        <StatChip label="今の成績なら" value={`${CLUB_PLAN_LABEL[plan.mode]}方針`} />
      </div>
      <p className="prose-finance-narrative">{financeNarrative}</p>
      <div className="club-label">高額年俸</div>
      <PlayerChips
        players={topSalaries}
        detail={(player) => formatManYen(salaryOf(player))}
        onSelect={onSelect}
      />
      <div className="club-label club-label--spaced">今オフFA権を行使できる見込みの主力</div>
      {freeAgencyWatch.length ? (
        isOwnTeam ? (
          <ExtensionCandidateList players={freeAgencyWatch} onSelect={onSelect} />
        ) : (
          <PlayerChips
            players={freeAgencyWatch}
            detail={(player) => `OVR ${displayOVR(player, player.isP ? undefined : player.pos)}`}
            onSelect={onSelect}
          />
        )
      ) : (
        <div className="club-empty">該当する選手はいません</div>
      )}
      <p className="club-note">
        予算は市場規模・成績・グッズ収入（半分はリーグで均等に分配）で決まります。予算の上限は
        {formatManYen(ceiling)}
        です（どの球団も同じ額で、自球団の上限だけ難易度で変わります）。前年の予算余剰の50%は繰越留保（最大基本予算の35%）として翌年の実質予算に加算されます。年俸総額が実質予算を超えたままシーズンを終えると、超過分の25%が課徴金として翌年の予算から引かれます。
      </p>
    </Card>
  );
}

export function TeamReportTab() {
  const game = useGameState();
  const [reportMode, setReportMode] = useState<'single' | 'allClubs'>('single');
  if (!game.teams || !game.playerTeam) return null;

  const teams = game.teams;
  const viewedKey = game.viewTeam ?? game.playerTeam;
  const viewedTeam = teams[viewedKey];
  const isOwnTeam = viewedKey === game.playerTeam;
  const record = game.standings[viewedKey];
  const form = deriveTeamForm(game.season.schedule, viewedKey);
  // Before the club's first game there is no rank, percentage or gap to show.
  const opened = record.w + record.l + record.d > 0;
  const pctText =
    !opened || record.pct === undefined ? '.---' : record.pct.toFixed(3).replace(/^0/, '');
  const streakTone = form.streak.includes('連勝')
    ? 'var(--color-success)'
    : form.streak.includes('連敗')
      ? 'var(--color-danger)'
      : undefined;

  const statsSource = isOwnTeam ? game.accumulated : game.leagueAccumulated;
  const teamStats = aggregateTeamStats(viewedTeam, statsSource);

  const lineup = isOwnTeam && game.lineup.length ? game.lineup : bestLineup(viewedTeam);
  const rotation = resolveStarterRotation(
    viewedTeam,
    isOwnTeam ? game.pitcherPlan.rotationOrder : [],
  );
  // The closer order covers the whole 一軍 bullpen; its first arms are the closers.
  const bullpenOrder = resolveCloserOrder(
    viewedTeam,
    isOwnTeam ? game.pitcherPlan.closerPriority : [],
  ).filter((pitcher) => pitcher.activeRoster !== false);
  const bullpenClosers = bullpenOrder.slice(0, CLOSER_SLOT_COUNT);
  const bullpenRelievers = bullpenOrder
    .slice(CLOSER_SLOT_COUNT)
    .sort((first, second) => displayOVR(second) - displayOVR(first));

  return (
    <div className="stack">
      <div className="team-report-mode-bar">
        <SegmentedControl<'single' | 'allClubs'>
          ariaLabel="球団情報の表示モード"
          value={reportMode}
          onChange={setReportMode}
          options={[
            { id: 'single', label: '球団別 詳細レポート' },
            { id: 'allClubs', label: '12球団 戦力一括比較' },
          ]}
        />
      </div>

      {reportMode === 'allClubs' ? (
        <LeagueStrengthComparison
          teams={teams}
          ownTeam={game.playerTeam}
          statsSource={game.leagueAccumulated}
          onSelectClub={(teamKey) => {
            game.setViewTeam(teamKey);
            setReportMode('single');
          }}
        />
      ) : (
        <>
          <TeamSwitcher
            title="球団情報"
            cardAriaLabel="表示する球団を選択"
            selectAriaLabel="編成・成績を表示する球団"
            value={viewedKey}
            teamKeys={Object.keys(teams) as TeamKey[]}
            onChange={game.setViewTeam}
          />

          {isOwnTeam && <ManagerHistoryCard record={game.manager} playerTeam={game.playerTeam} />}

          <Card ariaLabel={`${TINFO[viewedKey].n}の成績スナップショット`}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 6,
                flexWrap: 'wrap',
              }}
            >
              <SectionTitle>チーム概況</SectionTitle>
              <span
                className="team-overview__name"
                style={{ '--team-text': teamTextColor(TINFO[viewedKey].c) } as CSSProperties}
              >
                {TINFO[viewedKey].n}
              </span>
              <span className="team-overview__league">{leagueLabel(viewedKey)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <LampFigure
                label={TINFO[viewedKey].ab}
                value={!opened ? '開幕前' : record.rank ? `${record.rank}位` : '-'}
                elite={Boolean(opened && record.rank && record.rank <= 3)}
                ariaLabel={
                  opened
                    ? `${TINFO[viewedKey].n} 現在${record.rank ?? '-'}位`
                    : `${TINFO[viewedKey].n} 開幕前`
                }
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <StatChip label="勝敗分" value={`${record.w}-${record.l}-${record.d}`} />
                <StatChip label="勝率" value={pctText} />
                <StatChip label="差" value={opened ? (record.gb ?? '-') : '―'} />
                <StatChip
                  label="直近10"
                  value={`${form.last10.w}-${form.last10.l}-${form.last10.d}`}
                />
                <StatChip label="連続" value={form.streak} tone={streakTone} />
                <StatChip label="チーム打率" value={teamStats.avg.toFixed(3).replace(/^0/, '')} />
                <StatChip label="本塁打" value={String(teamStats.hr)} />
                <StatChip label="チーム防御率" value={teamStats.era.toFixed(2)} />
                <StatChip label="奪三振" value={String(teamStats.k)} />
              </div>
            </div>
          </Card>

          <TeamStrengthAnalysis
            teams={teams}
            teamKey={viewedKey}
            statsSource={statsSource}
            onSelectPlayer={game.selectPlayer}
          />

          <ClubFinances
            team={viewedTeam}
            standings={game.standings}
            schedule={game.season.schedule}
            year={game.season.year}
            onSelect={game.selectPlayer}
            isOwnTeam={isOwnTeam}
            ceiling={budgetCeiling(
              isOwnTeam ? userFinanceRules(game.manager.difficulty).budgetCeilingShare : undefined,
            )}
            winterSignings={winterSigningsOf(
              game.narrativeEvents[
                String(game.offseason ? game.season.year : game.season.year - 1)
              ] ?? [],
              viewedKey,
            )}
          />

          <ClubFacilitiesCard team={viewedTeam} teamKey={viewedKey} isOwnTeam={isOwnTeam} />

          <ClubCoachingStaffCard
            teamKey={viewedKey}
            isOwnTeam={isOwnTeam}
            onSelectPlayer={game.selectPlayer}
          />

          <TeamFormationOverview
            lineup={lineup}
            rotation={rotation}
            bullpenClosers={bullpenClosers}
            bullpenRelievers={bullpenRelievers}
            statsSource={statsSource}
            restDate={nextGameDate(game.season.schedule, viewedKey)}
            onSelectPlayer={game.selectPlayer}
          />
        </>
      )}
    </div>
  );
}
