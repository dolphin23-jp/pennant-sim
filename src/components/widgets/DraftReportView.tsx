import { useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { type Player, type TeamKey } from '../../engine';
import { buildDraftClassVerdictParagraph } from '../../presentation/prose';
import {
  buildDraftReport,
  defaultDraftReportYear,
  DRAFT_PICK_STATUS_LABEL,
  draftReportYears,
  type DraftGrade,
  type DraftReport,
  type DraftReportClub,
  type DraftReportPick,
  type DraftReportSource,
} from '../../state/draftReport';
import { useGameState } from '../../state/gameState';
import type { HistorySource } from '../../state/history';
import { Card, EmptyState, PageIntro, teamTextColor } from '../ui';

const GRADE_LABEL: Record<DraftGrade, string> = {
  S: '大当たり',
  A: '当たり',
  B: '平年並み',
  C: '物足りない',
  D: '外れ',
};

const clubAnchor = (year: number, teamKey: TeamKey) => `draft-report-${year}-${teamKey}`;

const wins = (value: number) => value.toFixed(1).replace(/^-/, '−');

function GradeBadge({ grade, provisional }: { grade: DraftGrade | null; provisional: boolean }) {
  if (!grade)
    return (
      <span className="draft-grade draft-grade--none" role="img" aria-label="評価なし">
        ―
      </span>
    );
  return (
    <span
      className={`draft-grade draft-grade--${grade.toLowerCase()}`}
      role="img"
      aria-label={`評価${grade}（${GRADE_LABEL[grade]}${provisional ? '・暫定' : ''}）`}
    >
      {grade}
    </span>
  );
}

/** Drafted players the player card can open: on a roster, retired or in MLB. */
function usePlayerLookup(source: HistorySource): (playerId: string) => Player | null {
  return useMemo(() => {
    const players = new Map<string, Player>();
    for (const player of [...source.retiredPlayers, ...source.overseasPlayers])
      players.set(player.id, player);
    for (const team of Object.values(source.teams ?? {}))
      for (const player of [...team.pitchers, ...team.fielders]) players.set(player.id, player);
    return (playerId: string) => players.get(playerId) ?? null;
  }, [source.teams, source.retiredPlayers, source.overseasPlayers]);
}

function PickName({ pick, lookup }: { pick: DraftReportPick; lookup(id: string): Player | null }) {
  const game = useGameState();
  const player = lookup(pick.playerId);
  if (!player) return <strong className="draft-report__name">{pick.playerName}</strong>;
  return (
    <button
      type="button"
      className="roster-player-button draft-report__name"
      onClick={() => game.selectPlayer(player)}
    >
      {pick.playerName}
    </button>
  );
}

function statusText(pick: DraftReportPick): { label: string; detail: string | null } {
  const label = DRAFT_PICK_STATUS_LABEL[pick.status];
  if (pick.status === 'active') {
    const moved = pick.currentTeamKey && pick.currentTeamKey !== pick.teamKey;
    return { label, detail: moved ? `→${TINFO[pick.currentTeamKey!].ab}` : null };
  }
  return { label, detail: pick.exitYear ? `${pick.exitYear}年` : null };
}

/** 殿堂 (or 殿堂候補), 下位指名から大成, then titles and honors (the first `honorLimit` of them). */
function PickTags({ pick, honorLimit }: { pick: DraftReportPick; honorLimit?: number }) {
  const tags = [
    ...(pick.hallOfFame ? [{ text: '殿堂', kind: 'hall' }] : []),
    ...(pick.hallOfFameCandidate ? [{ text: '殿堂候補', kind: 'hall-candidate' }] : []),
    ...(pick.lateRoundStar ? [{ text: '下位指名から大成', kind: 'star' }] : []),
    ...pick.honors.slice(0, honorLimit).map((text) => ({ text, kind: 'honor' })),
  ];
  if (!tags.length) return null;
  return (
    <span className="draft-report__tags">
      {tags.map((tag) => (
        <span key={tag.text} className={`draft-tag draft-tag--${tag.kind}`}>
          {tag.text}
        </span>
      ))}
    </span>
  );
}

function PickRow({ pick, lookup }: { pick: DraftReportPick; lookup(id: string): Player | null }) {
  const status = statusText(pick);
  const profile = [pick.origin, pick.role].filter(Boolean).join('・');
  return (
    <tr className={`draft-report__pick${pick.lateRoundStar ? ' draft-report__pick--star' : ''}`}>
      <td className="draft-report__round">{pick.round}位</td>
      <td className="draft-report__player">
        <PickName pick={pick} lookup={lookup} />
        <span className="draft-report__profile">
          {profile}
          {pick.poolRank !== null && pick.poolSize !== null && (
            <span className="draft-report__pool">
              {profile ? '・' : ''}事前評価{pick.poolRank}位
            </span>
          )}
        </span>
      </td>
      <td className="draft-report__status">
        <span className={`draft-status draft-status--${pick.status}`}>{status.label}</span>
        {status.detail && <span className="draft-report__status-detail">{status.detail}</span>}
      </td>
      <td className="draft-report__career">
        {pick.careerLine ?? <span className="draft-report__muted">一軍出場なし</span>}
      </td>
      <td className="draft-report__honors">
        <PickTags pick={pick} />
      </td>
      <td className="draft-report__value" aria-label={`貢献度 ${wins(pick.value)}`}>
        {wins(pick.value)}
      </td>
    </tr>
  );
}

function ClubBlock({
  club,
  report,
  own,
  lookup,
}: {
  club: DraftReportClub;
  report: DraftReport;
  own: boolean;
  lookup(id: string): Player | null;
}) {
  const info = TINFO[club.teamKey];
  return (
    <section
      id={clubAnchor(report.year, club.teamKey)}
      className={`draft-report__club${own ? ' draft-report__club--own' : ''}`}
      style={{ '--club-color': info.c } as CSSProperties}
      aria-label={`${info.n}の${report.year}年ドラフト`}
    >
      <header className="draft-report__club-head">
        <GradeBadge grade={club.grade} provisional={report.provisional} />
        <div className="draft-report__club-title">
          <span className="draft-report__club-name" style={{ color: teamTextColor(info.c) }}>
            {info.n}
          </span>
          {own && <span className="draft-report__own-tag">自球団</span>}
        </div>
        <div className="draft-report__club-meta">
          {club.grade && <span>{GRADE_LABEL[club.grade]}</span>}
          <span>
            貢献度 <strong>{wins(club.total)}</strong>
          </span>
          {report.graded && (
            <span>
              {report.clubs.length}球団中{club.rank}位
            </span>
          )}
        </div>
      </header>
      <p className="prose-draft-verdict">
        {buildDraftClassVerdictParagraph({
          year: report.year,
          completedSeasons: report.completedSeasons,
          provisional: report.provisional,
          clubName: info.ab,
          rank: club.rank,
          grade: club.grade,
          totalValue: club.total,
          picks: club.picks,
        })}
      </p>
      <table className="draft-report__table">
        <thead>
          <tr>
            <th scope="col">指名</th>
            <th scope="col">選手</th>
            <th scope="col">現在</th>
            <th scope="col">通算成績</th>
            <th scope="col">表彰・記録</th>
            <th scope="col" className="draft-report__value">
              貢献度
            </th>
          </tr>
        </thead>
        <tbody>
          {club.picks.map((pick) => (
            <PickRow key={pick.playerId} pick={pick} lookup={lookup} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function evaluationSpan(report: DraftReport): string {
  if (report.throughYear === null) return 'まだ一軍の成績はありません';
  const first = report.year + 1;
  const range =
    report.throughYear > first ? `${first}〜${report.throughYear}年` : `${report.throughYear}年`;
  return report.inProgress
    ? `${range}（${report.throughYear}年は途中）の成績で評価`
    : `${range}の成績で評価`;
}

function scrollToClub(year: number, teamKey: TeamKey) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  document
    .getElementById(clubAnchor(year, teamKey))
    ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

function ReportSummary({ report, ownTeam }: { report: DraftReport; ownTeam: TeamKey | null }) {
  return (
    <Card ariaLabel={`${report.year}年ドラフトの通信簿`} className="draft-report__summary">
      <div className="draft-report__summary-head">
        <span className="draft-report__summary-title">12球団の通信簿</span>
        {report.graded && report.provisional && (
          <span className="draft-report__provisional">暫定</span>
        )}
      </div>
      <div className="draft-report__grades">
        {report.clubs.map((club) => {
          const info = TINFO[club.teamKey];
          return (
            <button
              key={club.teamKey}
              type="button"
              className={`draft-report__grade-tile${club.teamKey === ownTeam ? ' draft-report__grade-tile--own' : ''}`}
              onClick={() => scrollToClub(report.year, club.teamKey)}
              aria-label={`${info.n} ${club.grade ? `評価${club.grade}` : '評価なし'} 貢献度${wins(club.total)}`}
            >
              <GradeBadge grade={club.grade} provisional={report.provisional} />
              <span className="draft-report__grade-team" style={{ color: teamTextColor(info.c) }}>
                {info.ab}
              </span>
              <span className="draft-report__grade-total">{wins(club.total)}</span>
            </button>
          );
        })}
      </div>
      {!report.graded && (
        <p className="draft-report__ungraded">
          まだ一軍で活躍した選手が少ないため、評価は付いていません。シーズンが進むと付きます。
        </p>
      )}
    </Card>
  );
}

function ClassLeaders({
  report,
  lookup,
  ownTeam,
}: {
  report: DraftReport;
  lookup(id: string): Player | null;
  ownTeam: TeamKey | null;
}) {
  if (!report.leaders.length) return null;
  return (
    <Card ariaLabel={`${report.year}年ドラフトの出世頭`} className="draft-report__leaders">
      <div className="draft-report__summary-title">この年の出世頭</div>
      <ol className="draft-report__leader-list">
        {report.leaders.map((pick) => {
          const info = TINFO[pick.teamKey];
          return (
            <li
              key={pick.playerId}
              className={`draft-report__leader${pick.teamKey === ownTeam ? ' draft-report__leader--own' : ''}`}
            >
              <span className="draft-report__leader-rank">{pick.classRank}</span>
              <span className="draft-report__leader-name">
                <PickName pick={pick} lookup={lookup} />
                <span
                  className="draft-report__leader-club"
                  style={{ color: teamTextColor(info.c) }}
                >
                  {info.ab}
                </span>
                <span className="draft-report__muted">{pick.round}位</span>
                <PickTags pick={pick} honorLimit={2} />
              </span>
              <span className="draft-report__leader-line">{pick.careerLine}</span>
              <span className="draft-report__value">{wins(pick.value)}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** 記録タブ「ドラフト答え合わせ」: one draft, every club's picks and how they turned out. */
export function DraftReportView({ source }: { source: HistorySource }) {
  const game = useGameState();
  const lookup = usePlayerLookup(source);
  const reportSource: DraftReportSource = useMemo(
    () => ({
      ...source,
      currentSeason: { year: game.season.year, stats: game.leagueAccumulated },
    }),
    [source, game.season.year, game.leagueAccumulated],
  );
  const years = useMemo(() => draftReportYears(source.narrativeEvents), [source.narrativeEvents]);
  const [chosenYear, setChosenYear] = useState<number | null>(null);
  const defaultYear = useMemo(
    () => defaultDraftReportYear(reportSource, years),
    [reportSource, years],
  );
  const year = chosenYear !== null && years.includes(chosenYear) ? chosenYear : defaultYear;
  const report = useMemo(
    () => (year === null ? null : buildDraftReport(reportSource, year)),
    [reportSource, year],
  );
  const ownTeam = game.playerTeam;

  return (
    <section aria-label="ドラフト答え合わせ" className="draft-report">
      <PageIntro
        title="ドラフト答え合わせ"
        lead="指名した選手のその後と通算成績から、各球団のドラフトを採点します。"
      />
      {!report || year === null ? (
        <EmptyState>
          まだドラフトの記録がありません。シーズン終了後のドラフト会議から記録されます。
        </EmptyState>
      ) : (
        <>
          <div className="draft-report__controls">
            <label className="draft-report__year">
              年度
              <select
                aria-label="振り返るドラフトの年度"
                value={year}
                onChange={(event) => setChosenYear(Number(event.target.value))}
              >
                {years.map((option) => (
                  <option key={option} value={option}>
                    {option}年ドラフト
                  </option>
                ))}
              </select>
            </label>
            <span className="draft-report__span">{evaluationSpan(report)}</span>
          </div>
          <p className="history-note">
            貢献度は年度別成績から出した目安で、控え選手との差を勝ち星に換算しています（移籍後の成績も含みます）。S〜Dは同じ年の他球団と比べた評価で、3シーズンたつまでは暫定です。「下位指名から大成」は、4位以下や指名時の評価が低かった選手のうち、同期の上位に入る活躍をした選手です。
          </p>
          <ReportSummary report={report} ownTeam={ownTeam} />
          <ClassLeaders report={report} lookup={lookup} ownTeam={ownTeam} />
          <div className="draft-report__clubs">
            {report.clubs.map((club) => (
              <ClubBlock
                key={club.teamKey}
                club={club}
                report={report}
                own={club.teamKey === ownTeam}
                lookup={lookup}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
