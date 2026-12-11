import { ExtraBanner } from '../../newspaper/ExtraBanner';
import { useMemo, useState, type CSSProperties } from 'react';

import { ballparkFor, CENTRAL, PACIFIC, TINFO } from '../../../data';
import {
  earnedRunAverage,
  probableStarter,
  prepareTeamPitchersForGame,
  recommendedLineup,
  repairLineup,
  strategicBestLineup,
} from '../../../engine';
import {
  buildPennantRaceNarration,
  buildTitleDeadHeatAlerts,
  describeLatestGameOneLiner,
  describeOpeningDayIntro,
} from '../../../presentation/prose';
import type { Player, ScheduleGame, Team, TeamKey } from '../../../engine';
import { useAdvanceProgress, useGameState, useSkipProgress } from '../../../state/gameState';
import { meetingRivalries } from '../../../state/meetingStory';
import { useSettings } from '../../../state/settings';
import { ballparkImageSrc } from '../../ballparkImages';
import { useConfirm } from '../../ConfirmDialog';
import { useSpoilerFreeSeason } from '../../live/useSpoilerFreeSeason';
import { Button, Card, SectionTitle, teamTextColor } from '../../ui';
import { AllStarCard } from '../../widgets/AllStarCard';
import { AutoAdvancePanel } from '../../widgets/AutoAdvancePanel';
import { Linescore } from '../../widgets/Linescore';
import { NoticeCenter } from '../../widgets/NoticeCenter';
import { ColorTag } from '../../widgets/PaperDeck';
import { FavoritesCard } from '../../widgets/FavoritesCard';
import { RaceCard } from '../../widgets/RaceCard';
import { RecordPaceBand } from '../../widgets/RecordPaceBand';
import { driftSeasonFor } from '../../widgets/driftSeason';
import { SeasonDrift } from '../../widgets/SeasonDrift';
import { OnboardingGuide, type GuideTarget } from '../../widgets/OnboardingGuide';
import { StoryDeskCard } from '../../widgets/StoryDeskCard';
import { LeagueTable } from '../../widgets/StandingsTable';
import { SeasonEndCard } from './SeasonEndCard';
import { TacticsSummary } from '../../widgets/TacticsCard';
import { TeamCrest } from '../../widgets/TeamCrest';
import { imminentShowdown, showdownSeenKey, type Showdown } from '../../widgets/showdown';
import { ShowdownBanner } from '../../widgets/ShowdownBanner';

const shortDate = (date: string) => {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
};

/** One side of the matchup: the club, its record, and who is expected to start. */
function MatchupSide({
  teamKey,
  starter,
  side,
}: {
  teamKey: TeamKey;
  starter: Player | null;
  side: 'home' | 'away';
}) {
  const game = useGameState();
  const { standings } = useSpoilerFreeSeason();
  const info = TINFO[teamKey];
  const record = standings[teamKey];
  const stats = starter ? game.leagueAccumulated[starter.id] : undefined;
  const pitching = stats?.type === 'pit' ? stats : null;
  const era = pitching ? earnedRunAverage(pitching) : null;
  return (
    <div
      className={`matchup-side matchup-side--${side}${teamKey === game.playerTeam ? ' matchup-side--own' : ''}`}
      style={{ '--matchup-color': info.c } as CSSProperties}
    >
      <div className="matchup-side__venue">{side === 'home' ? 'ホーム' : 'ビジター'}</div>
      <div className="matchup-side__emblem">
        <TeamCrest teamKey={teamKey} size={40} className="matchup-side__crest" />
        <div className="matchup-side__team" style={{ color: teamTextColor(info.c) }}>
          {info.ab}
        </div>
      </div>
      <div className="matchup-side__record">
        {record.w + record.l + record.d === 0
          ? '開幕前'
          : `${record.rank ?? '-'}位 ・ ${record.w}勝${record.l}敗${record.d ? `${record.d}分` : ''}`}
      </div>
      {starter && (
        <button
          type="button"
          className="matchup-side__starter"
          onClick={() => game.selectPlayer(starter)}
          aria-label={`予告先発 ${starter.name}の詳細を表示`}
        >
          <span className="matchup-side__starter-label">予告先発</span>
          <span className="matchup-side__starter-name">{starter.name}</span>
          <span className="matchup-side__starter-line">
            {pitching
              ? `${pitching.w}勝${pitching.l}敗 防${era === null ? '-.--' : era.toFixed(2)}`
              : '今季初登板'}
          </span>
        </button>
      )}
    </div>
  );
}

/** Tonight's game as the page's lead: who plays whom, where, and the probable starters. */
function MatchupHero({
  nextGame,
  showdown = null,
}: {
  nextGame: ScheduleGame | null;
  /** The 天王山 the game belongs to, if it does: the card says so. */
  showdown?: Showdown | null;
}) {
  const game = useGameState();
  const { reduceEffects } = useSettings();
  const { schedule: visibleSchedule } = useSpoilerFreeSeason();
  // Last October, the season series, the historic cards: counted from the games the user has
  // seen, so an unwatched result is not given away.
  const rivalries = useMemo(
    () =>
      nextGame
        ? meetingRivalries(
            {
              season: { year: game.season.year, schedule: visibleSchedule },
              championHistory: game.championHistory,
              yearlyStats: game.yearlyStats,
            },
            {
              homeKey: nextGame.homeKey,
              awayKey: nextGame.awayKey,
              date: nextGame.date,
              year: game.season.year,
              gameId: nextGame.id,
            },
          )
        : [],
    [nextGame, game.season.year, visibleSchedule, game.championHistory, game.yearlyStats],
  );
  const starters = useMemo(() => {
    if (!nextGame || !game.teams) return null;
    const plan =
      game.pitcherPlan.rotationOrder.length || game.pitcherPlan.closerPriority.length
        ? game.pitcherPlan
        : null;
    const pick = (teamKey: TeamKey) =>
      probableStarter(
        game.teams![teamKey],
        game.rotN[teamKey] || 0,
        teamKey === game.playerTeam ? plan : null,
        game.leagueAccumulated,
        nextGame.date,
      );
    return { home: pick(nextGame.homeKey), away: pick(nextGame.awayKey) };
  }, [nextGame, game.teams, game.pitcherPlan, game.rotN, game.leagueAccumulated, game.playerTeam]);
  // The 4番 the game will actually bat: the user's saved order, or the lineup the CPU plays.
  const cleanupHitters = useMemo(() => {
    if (!nextGame || !game.teams) return null;
    const fourth = (teamKey: TeamKey) => {
      // Rested up to the game's date, as the game does before it picks the lineups.
      const team = prepareTeamPitchersForGame(game.teams![teamKey], nextGame.date);
      return (
        (teamKey === game.playerTeam
          ? // The game rests a catcher on his sixth straight start, and a tired regular
            // (休養日), every way of advancing.
            repairLineup(team, game.lineup, { allowCatcherRest: true, restDay: true }).lineup
          : strategicBestLineup(team, undefined, { restDay: true }).lineup)[3] ?? null
      );
    };
    return { home: fourth(nextGame.homeKey), away: fourth(nextGame.awayKey) };
  }, [nextGame, game.teams, game.lineup, game.playerTeam]);

  if (!nextGame) {
    return (
      <Card ariaLabel="次の試合" className="matchup-hero matchup-hero--ended">
        <SectionTitle>次の試合</SectionTitle>
        <div className="matchup-hero__ended">自球団の全日程終了</div>
        <p className="matchup-hero__note">
          他球団の残り試合が終わると、レギュラーシーズンの最終順位が決まります。下のバーの「残り試合を消化」で進めます。
        </p>
      </Card>
    );
  }
  const park = ballparkFor(nextGame.homeKey);
  const preOpening = game.season.schedule.every((scheduled) => !scheduled.played);
  // A rained-out game is replayed under the rain; otherwise the card shows the home park.
  const heroVariant = nextGame.postponedFrom
    ? ' matchup-hero--rain'
    : nextGame.isInterleague
      ? ' matchup-hero--interleague'
      : preOpening
        ? ' matchup-hero--opening'
        : '';
  return (
    <Card
      ariaLabel="次の試合"
      className={`matchup-hero${heroVariant}`}
      style={{ '--matchup-park': `url("${ballparkImageSrc(nextGame.homeKey)}")` } as CSSProperties}
    >
      {/* Petals, leaves or snow for the time of year, between the park and the words. */}
      {!reduceEffects && !nextGame.postponedFrom && (
        <SeasonDrift season={driftSeasonFor(nextGame.date)} />
      )}
      <div className="matchup-hero__header">
        <div className="matchup-hero__title-group">
          <SectionTitle>次の試合</SectionTitle>
          {nextGame.isInterleague && (
            <span className="matchup-hero__scene-pill matchup-hero__scene-pill--interleague">
              セ・パ交流戦
            </span>
          )}
          {nextGame.postponedFrom && (
            <span className="matchup-hero__scene-pill matchup-hero__scene-pill--rain">
              雨天順延
            </span>
          )}
          {showdown?.games.some((game) => game.id === nextGame.id) && (
            <span className="matchup-hero__scene-pill showdown-pill">天王山</span>
          )}
          {preOpening && !nextGame.isInterleague && (
            <span className="matchup-hero__scene-pill matchup-hero__scene-pill--camp">
              春季キャンプ完了・開幕戦
            </span>
          )}
          {rivalries.map((rivalry) => (
            <span
              key={rivalry.kind}
              className={`matchup-hero__scene-pill matchup-hero__scene-pill--rivalry matchup-hero__scene-pill--${rivalry.kind}`}
            >
              {rivalry.title}
            </span>
          ))}
        </div>
        <span className="matchup-hero__date">
          {shortDate(nextGame.date)}
          {nextGame.isInterleague ? ' ・ 交流戦' : ''}
          {nextGame.doubleHeaderGame ? ` ・ ダブルヘッダー第${nextGame.doubleHeaderGame}試合` : ''}
        </span>
      </div>
      <div
        key={`${nextGame.date}-${nextGame.awayKey}-${nextGame.homeKey}-${nextGame.doubleHeaderGame ?? 0}`}
        className="matchup-hero__body"
      >
        <MatchupSide teamKey={nextGame.awayKey} starter={starters?.away ?? null} side="away" />
        <div className="matchup-hero__vs" aria-hidden="true">
          VS
        </div>
        <MatchupSide teamKey={nextGame.homeKey} starter={starters?.home ?? null} side="home" />
      </div>
      <div className="matchup-hero__park">
        {park.name}（{TINFO[nextGame.homeKey].ab}本拠地 ・ {park.surfaceLabel}）
        {nextGame.postponedFrom ? ` ・ 雨天順延（当初 ${shortDate(nextGame.postponedFrom)}）` : ''}
      </div>
      {rivalries.some((rivalry) => rivalry.fact) && (
        <ul className="matchup-hero__facts" aria-label="この対戦の記録">
          {rivalries
            .filter((rivalry) => rivalry.fact)
            .map((rivalry) => (
              <li key={rivalry.kind}>{rivalry.fact}</li>
            ))}
        </ul>
      )}
      {game.teams && (
        <p className="prose-matchup-preview">
          <ColorTag />{' '}
          {describeOpeningDayIntro({
            gameId: nextGame.id,
            year: game.season.year,
            awayKey: nextGame.awayKey,
            homeKey: nextGame.homeKey,
            awayStarter: starters?.away ?? null,
            homeStarter: starters?.home ?? null,
            awayCleanup: cleanupHitters?.away ?? null,
            homeCleanup: cleanupHitters?.home ?? null,
            isOpeningGame: preOpening,
          })}
        </p>
      )}
    </Card>
  );
}

/** The club's most recent played game, the one the latest-game card shows. */
function latestOwnGame(schedule: readonly ScheduleGame[], team: TeamKey | null) {
  if (!team) return undefined;
  return [...schedule]
    .filter(
      (scheduled) => scheduled.played && (scheduled.homeKey === team || scheduled.awayKey === team),
    )
    .sort((first, second) => second.date.localeCompare(first.date))[0];
}

/** The user's latest game, whether played one at a time or skipped, with a way into its
 * box score and play-by-play. */
function LatestGameCard() {
  const game = useGameState();
  const { schedule } = useSpoilerFreeSeason();
  const playerTeam = game.playerTeam;
  const latest = latestOwnGame(schedule, playerTeam);
  const box = latest ? (game.gameBoxScores[latest.id] ?? game.gameSummaries[latest.id]) : null;
  if (!latest || !box || !playerTeam) {
    return (
      <Card ariaLabel="直近の試合" className="dashboard-card">
        <SectionTitle>直近の試合</SectionTitle>
        <p className="dashboard-latest__empty">
          まだ試合をしていません。下のバーの「次の試合」で開幕戦へ。
        </p>
      </Card>
    );
  }
  const home = TINFO[box.homeKey];
  const away = TINFO[box.awayKey];
  const own = latest.homeKey === playerTeam ? latest.hs : latest.as;
  const other = latest.homeKey === playerTeam ? latest.as : latest.hs;
  const outcome = (own ?? 0) > (other ?? 0) ? 'win' : (own ?? 0) < (other ?? 0) ? 'loss' : 'tie';
  const hasPlayLog = Boolean(game.recentPlayLogs[latest.id]);
  return (
    <Card ariaLabel="直近の試合" className="dashboard-card">
      <div className="dashboard-latest__header">
        <SectionTitle>直近の試合</SectionTitle>
        <span className={`dashboard-latest__result dashboard-latest__result--${outcome}`}>
          {outcome === 'win' ? '勝利' : outcome === 'loss' ? '敗戦' : '引分'}
        </span>
      </div>
      <div className="dashboard-latest__date">
        {shortDate(box.date)}
        {box.headline ? ` ・ ${box.headline}` : ''}
      </div>
      <Linescore
        homeAbbreviation={home.ab}
        awayAbbreviation={away.ab}
        innings={box.innings}
        homeScore={box.homeScore}
        awayScore={box.awayScore}
        homeHits={box.homeHits}
        awayHits={box.awayHits}
        homeErrors={box.homeErrors}
        awayErrors={box.awayErrors}
      />
      <p className="prose-latest-oneliner">{describeLatestGameOneLiner(box, playerTeam)}</p>
      <div className="dashboard-latest__actions">
        <Button
          onClick={() => game.selectGame(latest.id)}
          color="var(--color-surface-muted)"
          ariaLabel="直近の試合の詳細を開く"
        >
          {hasPlayLog ? '試合詳細・プレイバイプレイ' : '試合詳細'}
        </Button>
      </div>
    </Card>
  );
}

/** Who plays where, in batting order; a lineup is the same when every place is. */
const lineupKey = (lineup: readonly Player[]) =>
  lineup
    .map((player) => `${player.id}:${player._isDH ? 'DH' : (player._assignedPos ?? '')}`)
    .join(',');

/**
 * Today's lineup, and the AI's in one tap: it replaces the saved lineup only after a
 * confirmation (skippable in the settings), says so when nothing would change, and can be
 * undone.
 */
function StartingLineupCard({ team, busy }: { team: Team; busy: boolean }) {
  const game = useGameState();
  const confirm = useConfirm();
  const { skipConfirmations } = useSettings();
  // The lineup before the AI's, offered back until the next game is played.
  const [previous, setPrevious] = useState<{ lineup: Player[]; played: number } | null>(null);
  const [note, setNote] = useState('');
  const played = useMemo(
    () => game.season.schedule.filter((scheduled) => scheduled.played).length,
    [game.season.schedule],
  );
  const undoable = previous && previous.played === played ? previous.lineup : null;

  const applyAi = async () => {
    const recommended = recommendedLineup(team);
    if (lineupKey(recommended) === lineupKey(game.lineup)) {
      setNote('現在のオーダーはAIの編成と同じです。');
      return;
    }
    if (
      !skipConfirmations &&
      !(await confirm({
        title: '保存済みのオーダーをAIの編成で置き換えますか？',
        message: '打順と守備位置をAIが選び直します。置き換えた後も「元に戻す」で戻せます。',
        confirmLabel: '置き換える',
        cancelLabel: 'やめる',
      }))
    )
      return;
    setPrevious({ lineup: game.lineup, played });
    game.setLineup(recommended);
    setNote('AIのオーダーに変更しました。');
  };

  const undo = () => {
    if (!undoable) return;
    game.setLineup(undoable);
    setPrevious(null);
    setNote('元のオーダーに戻しました。');
  };

  return (
    <Card ariaLabel="現在の先発オーダー">
      <SectionTitle>スタメン</SectionTitle>
      <div role="group" aria-label="先発オーダーの選手詳細ボタン" className="dashboard-lineup">
        {game.lineup.map((player, index) => (
          <button
            type="button"
            key={player.id}
            onClick={() => game.selectPlayer(player)}
            aria-label={`打順${index + 1}番 ${player.name}の詳細を表示`}
            className="dashboard-lineup__player"
          >
            <span className="dashboard-lineup__order">{index + 1}</span>
            <span className="dashboard-lineup__name">{player.name}</span>
            <span className="dashboard-lineup__pos">
              {player._isDH ? 'DH' : (player._assignedPos ?? player.pos)}
            </span>
          </button>
        ))}
      </div>
      <div className="dashboard-lineup__actions">
        <Button
          onClick={() => void applyAi()}
          color="var(--color-surface-muted)"
          disabled={busy}
          ariaLabel="AIで最適なオーダーを自動編成"
        >
          AIで最適オーダー
        </Button>
        {undoable && (
          <Button
            onClick={undo}
            color="var(--color-surface-muted)"
            disabled={busy}
            ariaLabel="AIで変える前のオーダーに戻す"
          >
            元に戻す
          </Button>
        )}
        <span className="dashboard-lineup__note" role="status" aria-live="polite">
          {note}
        </span>
      </div>
      <TacticsSummary tactics={game.tactics} />
    </Card>
  );
}

export function DashboardTab({
  onSelectTeam,
  onOpenYearReview,
  onOpenGameResults,
  onOpenNews,
  onOpenGuideTarget,
}: {
  onSelectTeam?(teamKey: TeamKey): void;
  onOpenYearReview?(): void;
  onOpenGameResults?(): void;
  onOpenNews?(): void;
  /** The first-season guide's steps open their screens. */
  onOpenGuideTarget?(target: GuideTarget): void;
}) {
  const game = useGameState();
  const spoilerFree = useSpoilerFreeSeason();
  const advanceProgress = useAdvanceProgress();
  const skipProgress = useSkipProgress();
  const busy = advanceProgress !== null || skipProgress !== null;
  const nextGame = useMemo(
    () =>
      game.season.schedule.find(
        (candidate) =>
          !candidate.played &&
          (candidate.homeKey === game.playerTeam || candidate.awayKey === game.playerTeam),
      ) ?? null,
    [game.season.schedule, game.playerTeam],
  );
  // 天王山: the user's league's top two meeting late in the season, announced over the
  // next game (showdown.ts has the thresholds).
  const showdown = useMemo(
    () =>
      game.playerTeam
        ? imminentShowdown(
            spoilerFree.schedule,
            spoilerFree.standings,
            CENTRAL.includes(game.playerTeam) ? CENTRAL : PACIFIC,
          )
        : null,
    [spoilerFree.schedule, spoilerFree.standings, game.playerTeam],
  );

  if (!game.teams || !game.playerTeam) return null;
  const playerTeam = game.teams[game.playerTeam];
  const central = CENTRAL.includes(game.playerTeam);
  const lastReviewedYear = game.championHistory.some(
    (record) => record.year === game.season.year - 1,
  )
    ? game.season.year - 1
    : null;

  const latestOwnGameId = latestOwnGame(spoilerFree.schedule, game.playerTeam)?.id ?? null;
  // Once every game is played, the season-end card takes the matchup's place.
  const seasonOver = game.isSeasonOver && !spoilerFree.hiddenGameId;
  const raceNarration = buildPennantRaceNarration({
    playerTeam: game.playerTeam,
    standings: spoilerFree.standings,
    schedule: spoilerFree.schedule,
    year: game.season.year,
    lastTitleYear: game.championHistory
      .filter((record) => record.champion === game.playerTeam && record.year < game.season.year)
      .reduce<number | null>(
        (latest, record) => Math.max(latest ?? record.year, record.year),
        null,
      ),
  });
  const titleDeadHeat = buildTitleDeadHeatAlerts({
    teams: game.teams,
    schedule: spoilerFree.schedule,
    stats: game.leagueAccumulated,
  });
  return (
    <div className="stack">
      <ExtraBanner />
      {seasonOver && <SeasonEndCard onSelectTeam={onSelectTeam} />}
      {!seasonOver && showdown && (
        <ShowdownBanner
          key={showdownSeenKey(game.worldId, showdown) ?? showdown.nextDate}
          showdown={showdown}
          ownTeam={game.playerTeam}
          worldId={game.worldId}
        />
      )}
      <div className={`dashboard-lead${seasonOver ? ' dashboard-lead--season-over' : ''}`}>
        {!seasonOver && <MatchupHero nextGame={nextGame} showdown={showdown} />}
        <LatestGameCard />
      </div>
      {onOpenGuideTarget && (
        <OnboardingGuide userHasPlayed={latestOwnGameId !== null} onOpen={onOpenGuideTarget} />
      )}

      <RaceCard
        schedule={spoilerFree.schedule}
        standings={spoilerFree.standings}
        team={game.playerTeam}
        manager={game.manager}
        narration={raceNarration}
        alerts={titleDeadHeat}
      />
      <StoryDeskCard onOpenNews={onOpenNews} />
      <RecordPaceBand />
      <AllStarCard />

      <div className="dashboard-grid">
        <LeagueTable
          title={central ? 'セ・リーグ' : 'パ・リーグ'}
          teams={central ? CENTRAL : PACIFIC}
          standings={spoilerFree.standings}
          schedule={spoilerFree.schedule}
          onSelectTeam={onSelectTeam}
          ownTeam={game.playerTeam}
        />
        <StartingLineupCard team={playerTeam} busy={busy} />
      </div>

      <FavoritesCard />

      <NoticeCenter
        notices={game.notices.filter(
          (notice) =>
            !notice.gameId ||
            (notice.gameId !== spoilerFree.hiddenGameId &&
              // The latest game has a card of its own above; its result notice would repeat it.
              !(notice.kind === 'game' && notice.gameId === latestOwnGameId)),
        )}
        teams={game.teams}
        playerTeam={game.playerTeam}
        onSelectPlayer={game.selectPlayer}
        onOpenPlayerStory={(player) => game.selectPlayer(player, 'narrative')}
        onSelectGame={game.selectGame}
        onOpenGameResults={onOpenGameResults}
        onDismiss={game.dismissNotice}
        onClear={game.clearNotices}
      />

      <div className="dashboard-auto">
        <AutoAdvancePanel onFinished={onOpenYearReview} />
        {onOpenYearReview && lastReviewedYear !== null && (
          <div className="dashboard-review">
            <button type="button" onClick={onOpenYearReview} className="dashboard-review__link">
              {lastReviewedYear}年の総括を見る →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
