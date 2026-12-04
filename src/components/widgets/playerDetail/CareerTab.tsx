import {
  deriveCareerHighSummary,
  fieldingContextFromPlayer,
  FIRST_CAREER_MARK_LABELS,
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
  const milestoneBadges = playerReachedMilestoneBadges(career);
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
            <div className="first-marks-list">
              {(player.firstCareerMarks ?? []).map((mark) => (
                <div key={`${mark.kind}:${mark.date}`} className="first-mark-plaque">
                  <span className="first-mark-plaque__tag">
                    記念球・{FIRST_CAREER_MARK_LABELS[mark.kind]}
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
        <SectionTitle>通算成績</SectionTitle>
        <StatGrid stats={career} context={fieldingContextFromPlayer(player)} />
      </Card>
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
