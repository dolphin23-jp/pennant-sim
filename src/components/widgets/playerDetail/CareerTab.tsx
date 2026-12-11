import {
  deriveCareerHighSummary,
  fieldingContextFromPlayer,
  firstCareerMarkLabel,
  mlbCareerStats,
  mlbYearlyRows,
  nichibeiCareerStats,
  paramLabel,
  playerMonthlyMvpRecords,
  playerReachedMilestoneBadges,
  SEASON_HONOR_LABEL,
  yearlyRows,
} from '../../../engine';
import type {
  AchievementEvent,
  ClubProspectScoutView,
  MonthlyMvpRecord,
  Player,
  PlayerStats,
  SeasonHonorRecord,
  SeasonTitleRecord,
  YearlyPlayerRecords,
} from '../../../engine';
import { describeFirstMarkMemorial } from '../../../presentation/prose';
import { TitleIcon } from '../../icons';
import { Card, EmptyState, SectionTitle } from '../../ui';
import { CareerDualChart } from '../CareerDualChart';
import { KeepsakeShelf } from '../Keepsake';
import { PeerComparisonCard } from '../PeerComparisonCard';
import { YearByYearTable } from '../YearByYearTable';
import { StatGrid } from './StatGrid';

/** 通算・年度別: the career chart, first marks, titles and honors, totals and each year. */
export function CareerTab({
  player,
  career,
  yearlyStats,
  awardHistory,
  honorHistory,
  achievementHistory,
  monthlyMvpHistory,
  scouting,
  onSelectPlayer,
}: {
  player: Player;
  /** The career totals. */
  career: PlayerStats | undefined;
  yearlyStats: YearlyPlayerRecords;
  awardHistory: readonly SeasonTitleRecord[];
  honorHistory: readonly SeasonHonorRecord[];
  /** For the player's feats (ノーヒットノーラン, サイクル安打...) among their honors. */
  achievementHistory: readonly AchievementEvent[];
  monthlyMvpHistory: readonly MonthlyMvpRecord[];
  scouting: ClubProspectScoutView | null;
  onSelectPlayer(player: Player): void;
}) {
  const history = yearlyRows(yearlyStats, player.id);
  const playerRecords = Object.values(yearlyStats)
    .flatMap((entries) => entries)
    .filter((rec) => rec && typeof rec === 'object' && rec.playerId === player.id);
  const careerHighSummary = deriveCareerHighSummary(playerRecords, player.isP);
  const titles = awardHistory
    .filter((record) => record.playerId === player.id)
    .sort((first, second) => second.year - first.year);
  const honors = honorHistory
    .filter((record) => record.playerId === player.id)
    .sort((first, second) => second.year - first.year);
  const feats = achievementHistory
    .filter((event) => event.kind === 'feat' && event.playerId === player.id)
    .sort((first, second) => second.date.localeCompare(first.date));
  const monthlyMvps = playerMonthlyMvpRecords(monthlyMvpHistory, player.id);
  // 7d: a player who played in MLB keeps those seasons; the player's milestones count both
  // (日米通算), as 名球会 does, while the NPB totals stay NPB's own.
  const mlbRows = mlbYearlyRows(player);
  const mlbCareer = mlbCareerStats(player);
  const nichibei = mlbCareer ? nichibeiCareerStats(career, player) : undefined;
  const minorSeasons = (player.mlbStats ?? []).filter((season) => season.level === 'minors');
  const milestoneBadges = nichibei
    ? playerReachedMilestoneBadges(nichibei).map((badge) =>
        badge.startsWith('通算') ? `日米${badge}` : `日米通算${badge}`,
      )
    : playerReachedMilestoneBadges(career);
  return (
    <div className="detail-grid">
      <CareerDualChart player={player} records={playerRecords} />
      {((player.firstCareerMarks?.length ?? 0) > 0 || careerHighSummary) && (
        <Card
          className="detail-card detail-card--wide"
          ariaLabel="プロ初記録メモリアル・キャリアハイ"
        >
          <SectionTitle>プロ初記録刻印 ＆ キャリアハイ</SectionTitle>
          {careerHighSummary && careerHighSummary.peakWarYear !== null && (
            <div className="career-high-box">
              <div className="career-high-box__headline">
                <span className="career-high-badge">★ キャリアハイ</span>
                <strong>
                  {careerHighSummary.peakWarYear}年（{careerHighSummary.peakWarAge}歳） WAR{' '}
                  {careerHighSummary.peakWar.toFixed(1)}
                </strong>
                {careerHighSummary.latestIsCareerHigh && (
                  <span className="career-high-badge career-high-badge--fresh">
                    直近自己ベスト更新！
                  </span>
                )}
              </div>
              {careerHighSummary.bestSingleSeasonMarks.length > 0 && (
                <div className="career-high-box__marks">
                  {careerHighSummary.bestSingleSeasonMarks.join(' ／ ')}
                </div>
              )}
            </div>
          )}
          {(player.firstCareerMarks?.length ?? 0) > 0 && (
            <KeepsakeShelf playerId={player.id} marks={player.firstCareerMarks ?? []} />
          )}
          {(player.firstCareerMarks?.length ?? 0) > 0 && (
            <div className="first-marks-list">
              {(player.firstCareerMarks ?? []).map((mark) => (
                <div key={`${mark.kind}:${mark.date}`} className="first-mark-plaque">
                  <span className="first-mark-plaque__tag">
                    記念球・{firstCareerMarkLabel(mark)}
                  </span>
                  <p>{describeFirstMarkMemorial(player.id, mark)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      {/* Its table lists the player's true OVR among their peers. */}
      {!scouting && <PeerComparisonCard player={player} onSelectPlayer={onSelectPlayer} />}
      <Card className="detail-card detail-card--wide" ariaLabel="獲得タイトル">
        <SectionTitle>タイトル・表彰・通算勲章</SectionTitle>
        {monthlyMvps.length > 0 && (
          <div aria-label="月間MVP受賞歴" className="player-honor-badges">
            <span className="special-badge special-badge--gold">
              🏅 月間MVP 通算{monthlyMvps.length}回
            </span>
            {monthlyMvps.slice(0, 6).map((m) => (
              <span className="special-badge" key={`mmvp-${m.year}-${m.period}-${m.kind}`}>
                {m.year} {m.period} 月間MVP
              </span>
            ))}
          </div>
        )}
        {milestoneBadges.length > 0 && (
          <div aria-label="通算節目記録" className="player-honor-badges">
            {milestoneBadges.map((b) => (
              <span className="special-badge special-badge--gold" key={b}>
                ★ {b}
              </span>
            ))}
          </div>
        )}
        {honors.length > 0 && (
          <div aria-label="表彰" className="player-honor-badges">
            {honors.map((record) => (
              <span
                className="special-badge special-badge--gold"
                key={`${record.year}:${record.honorId}:${record.position ?? ''}`}
              >
                {record.year} {SEASON_HONOR_LABEL[record.honorId]}
                {record.position ? `（${record.position}）` : ''}
              </span>
            ))}
          </div>
        )}
        {feats.length > 0 && (
          <div aria-label="快挙" className="player-feat-badges">
            {feats.map((event) => (
              <span className="special-badge special-badge--gold" key={event.id}>
                {event.year} {event.metricLabel}
              </span>
            ))}
          </div>
        )}
        {titles.length ? (
          <div className="player-title-badges">
            {titles.map((record) => (
              <span
                className="special-badge special-badge--gold"
                key={`${record.year}:${record.league}:${record.titleId}`}
              >
                <TitleIcon titleId={record.titleId} size={13} />
                {record.year} {record.titleLabel}（{record.displayValue}）
              </span>
            ))}
          </div>
        ) : honors.length === 0 && monthlyMvps.length === 0 && milestoneBadges.length === 0 ? (
          <EmptyState>獲得タイトルはまだありません。</EmptyState>
        ) : null}
      </Card>
      <Card className="detail-card detail-card--wide" ariaLabel="通算成績">
        <SectionTitle>{mlbCareer ? 'NPB通算成績' : '通算成績'}</SectionTitle>
        <StatGrid stats={career} context={fieldingContextFromPlayer(player)} />
      </Card>
      {(player.mlbStats?.length ?? 0) > 0 && (
        <Card className="detail-card detail-card--wide" ariaLabel="MLB成績">
          <SectionTitle>MLB成績</SectionTitle>
          {mlbRows.length ? (
            <YearByYearTable
              rows={mlbRows}
              isPitcher={player.isP}
              fallbackContext={fieldingContextFromPlayer(player)}
              totalLabel="MLB通算"
              ariaLabel="MLB年度別成績の表"
            />
          ) : (
            <EmptyState>メジャーの試合にはまだ出場していません。</EmptyState>
          )}
          {minorSeasons.length > 0 && (
            <p className="detail-note">
              マイナー（3A以下）で過ごしたシーズン：
              {minorSeasons.map((season) => `${season.year}年`).join('・')}
            </p>
          )}
          {player.mlbReturn && (
            <p className="detail-note">
              {player.mlbReturn.year}年オフにNPB復帰。メジャー経験による変化：
              {[
                ...player.mlbReturn.changes.map(
                  (change) =>
                    `${paramLabel(change.param)}${change.diff > 0 ? '+' : ''}${change.diff}`,
                ),
                ...(player.mlbReturn.newSpecial ? [`「${player.mlbReturn.newSpecial}」`] : []),
              ].join('・') || 'なし'}
            </p>
          )}
        </Card>
      )}
      {nichibei && (
        <Card className="detail-card detail-card--wide" ariaLabel="日米通算成績">
          <SectionTitle>日米通算成績</SectionTitle>
          <StatGrid stats={nichibei} context={fieldingContextFromPlayer(player)} />
        </Card>
      )}
      <Card className="detail-card detail-card--wide" ariaLabel="年度別成績">
        <SectionTitle>年度別成績</SectionTitle>
        {history.length ? (
          <YearByYearTable
            rows={history}
            isPitcher={player.isP}
            fallbackContext={fieldingContextFromPlayer(player)}
            peakYear={careerHighSummary?.peakWarYear ?? null}
          />
        ) : (
          <EmptyState>年度別成績はまだ保存されていません。</EmptyState>
        )}
      </Card>
    </div>
  );
}
