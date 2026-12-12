import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { ballparkFor } from '../../data';
import {
  managerRule,
  type GamePlayLog,
  type ManagerChoice,
  type Player,
  type TeamKey,
} from '../../engine';
import {
  describeAtBatLeadIn,
  describeBallparkFlavor,
  describeLivePlays,
  describeNinthInningDrama,
  describeOpeningDayIntro,
} from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import { ModalShell } from '../widgets/ModalShell';
import { atBatCard, versusText } from './atBatCard';
import { cutInArtSrc } from './cutInArt';
import { ballparkImageSrc } from '../ballparkImages';
import { LiveAtBatCard } from './LiveAtBatCard';
import { LiveDecisionPanel } from './LiveDecisionPanel';
import { LiveEndPanel } from './LiveEndPanel';
import { matchupText } from './liveEndSummary';
import { readSkipLineups, storeSkipLineups } from './liveLineups';
import { readManagerGuideSeen, storeManagerGuideSeen } from './livePreferences';
import { LiveLineupCard } from './LiveLineupCard';
import {
  boardAt,
  featAtEnd,
  noHitCaption,
  noHitStage,
  noHitWatch,
  pitchCountAt,
  type LiveBoard,
  type LiveFeat,
} from './liveScoreboard';
import { LiveScoreboard } from './LiveScoreboard';
import {
  cycleProgress,
  homeRunLift,
  parkLight,
  reliefAt,
  showerFalls,
  startsInDaylight,
} from './liveStage';
import {
  BaseHelmets,
  CycleWatch,
  HomeRunArc,
  LiveReliefCar,
  ParkSkyLayers,
  RunBurst,
} from './LiveStageEffects';
import {
  BASE_POINTS,
  FIELDER_POINTS,
  HOME_PLATE,
  buildLiveGame,
  finalLine,
  isRunningPlay,
  liveTeam,
  type LiveFrame,
} from './liveTimeline';
import { useLiveNextGame } from './liveViewerContext';
import { momentSituation } from './managerMoment';
import { StrikeZoneView } from './StrikeZoneView';
import { BroadcastStage } from './broadcast/BroadcastStage';
import { parkSetup } from './broadcast/parkSetup';
import { useBroadcast } from './broadcast/useBroadcast';
import { BROADCAST_TIMING } from './broadcast/director';
import { useLiveGameRecord } from './useLiveGameRecord';
import {
  RELIEF_HOLD_MS,
  bannerFor,
  flightMs,
  onField,
  useLivePlayback,
  type LiveBannerInfo,
} from './useLivePlayback';

const HOME_RUN_TROT_PATH = `M ${HOME_PLATE.x} ${HOME_PLATE.y} L ${BASE_POINTS[0].x} ${BASE_POINTS[0].y} L ${BASE_POINTS[1].x} ${BASE_POINTS[1].y} L ${BASE_POINTS[2].x} ${BASE_POINTS[2].y} L ${HOME_PLATE.x} ${HOME_PLATE.y}`;

const FIREWORK_BURSTS = [
  { cx: 24, cy: -3, delay: '120ms', radius: 7.5 },
  { cx: 50, cy: -6, delay: '320ms', radius: 9.5 },
  { cx: 76, cy: -2.5, delay: '520ms', radius: 7.5 },
] as const;

function ballPath(frame: LiveFrame, gameId: string): string {
  const ball = frame.ball!;
  const { x, y } = ball.to;
  const start = `M ${HOME_PLATE.x} ${HOME_PLATE.y - 1}`;
  if (ball.kind === 'ground') return `${start} L ${x} ${y}`;
  // A home run climbs higher than any other fly, each to its own height.
  const lift =
    frame.result === 'HR'
      ? homeRunLift(gameId, frame.index)
      : ball.kind === 'line'
        ? 6
        : ball.kind === 'popup'
          ? 34
          : 22;
  const controlX = (HOME_PLATE.x + x) / 2;
  const controlY = Math.min(HOME_PLATE.y, y) - lift;
  return `${start} Q ${controlX} ${controlY} ${x} ${y}`;
}

function halfLabel(frame: LiveFrame | undefined): string {
  if (!frame) return 'プレイボール前';
  return `${frame.inning}回${frame.isBot ? '裏' : '表'}`;
}

/** The last banner of a no-hitter or a perfect game, over the battery running to each other. */
function featBanner(feat: LiveFeat): LiveBannerInfo {
  if (feat.perfect)
    return {
      text: feat.combined ? '継投で完全試合！' : '完全試合達成！',
      sub: 'PERFECT GAME',
      tone: 'feat',
    };
  return {
    text: feat.combined ? '継投ノーヒットノーラン！' : 'ノーヒットノーラン達成！',
    sub: 'NO-HITTER',
    tone: 'feat',
  };
}

export function LiveGameViewer({
  log,
  ownTeam,
  players,
  managed = false,
  onDecide,
  onClose,
}: {
  log: GamePlayLog;
  ownTeam: TeamKey | null;
  /** Everyone who might have played, to replay pitches with the pitcher's own. */
  players?: ReadonlyMap<string, Player>;
  /** 采配モード: the replay stops before each of the user's 勝負所 for a call. */
  managed?: boolean;
  /** The user's call at a 勝負所: the game is played again from there with it. */
  onDecide?(index: number, choice: ManagerChoice): void;
  onClose(): void;
}) {
  const game = useMemo(() => buildLiveGame(log), [log]);
  const record = useLiveGameRecord(log, game, ownTeam, players);
  const state = useGameState();
  const { selectGame } = state;
  const { reduceEffects, autoLiveWatch, managerFrequency } = useSettings();
  // 采配モード's first game: say when it will stop for a call (once; it is not shown again).
  const [guide, setGuide] = useState(() => managed && !readManagerGuideSeen());
  useEffect(() => {
    if (guide) storeManagerGuideSeen();
  }, [guide]);
  const playNextGame = useLiveNextGame();
  const hasLineups = record.lineups.away.batters.length + record.lineups.home.batters.length > 0;
  const [skipLineups, setSkipLineups] = useState(readSkipLineups);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sound.startCrowd();
    return () => sound.stopCrowd();
  }, []);

  const park = ballparkFor(game.homeKey);
  // The animated broadcast (WebGL), unless effects are reduced or the browser cannot.
  const broadcast = useBroadcast({ game, log, box: record.box, players, park, reduceEffects });

  const {
    stage,
    frame,
    atBat,
    pitches,
    finished,
    fieldView,
    stageDelay,
    playing,
    togglePlaying,
    speed,
    setSpeed,
    lineupsOpen,
    toggleLineups,
    startFromLineups,
    awaiting,
    decide,
    endOpen,
    replay,
    nextHalf,
    toEnd,
    onBroadcastCue,
  } = useLivePlayback({
    log,
    game,
    managed,
    players,
    ownTeam,
    reduceEffects,
    // The lineups come up before the first pitch unless the user skips them.
    lineupsAtStart: hasLineups && !skipLineups,
    onDecide,
    dialogRef,
    broadcast: broadcast.pacing,
  });

  const shownFrame = frame;
  const board = boardAt(game, stage.frame, stage.resolved);
  // The last out shows the box score's hits and errors, as 試合詳細 does.
  const finalBoard = finished && record.finalTotals ? { ...board, ...record.finalTotals } : board;
  // Once the end panel is up the game is over: no runners, count or outs on the board.
  const shownBoard: LiveBoard = endOpen
    ? { ...finalBoard, outs: 0, bases: [false, false, false] }
    : finalBoard;
  const shownCount = stage.resolved ? pitches.length : Math.min(stage.pitch, pitches.length);
  const lastShown = pitches[shownCount - 1];
  // At a 勝負所 the next batter has not stepped in yet.
  const count =
    endOpen || awaiting
      ? { balls: 0, strikes: 0 }
      : {
          balls: Math.min(3, lastShown?.balls ?? 0),
          strikes: Math.min(2, lastShown?.strikes ?? 0),
        };
  const zoneActive = Boolean(shownFrame && atBat && !fieldView);

  // 打席カード: the at-bat in view (during a steal, the batter at the plate: the next play of
  // the half). Hidden before the first pitch, at a 勝負所 (the panel has its own) and once
  // the game is over.
  const card = useMemo(() => {
    if (!shownFrame || awaiting || endOpen) return null;
    let index = shownFrame.index;
    let resolved = stage.resolved;
    let shown = shownCount;
    if (isRunningPlay(shownFrame.result)) {
      const next = game.frames[index + 1];
      if (next && next.inning === shownFrame.inning && next.isBot === shownFrame.isBot) {
        index = next.index;
        resolved = false;
        shown = 0;
      } else {
        const previous = game.frames[index - 1];
        if (!previous || isRunningPlay(previous.result)) return null;
        index = previous.index;
        resolved = true;
        shown = previous.pitches;
      }
    }
    const atFrame = game.frames[index]!;
    return atBatCard({
      game,
      frameIndex: index,
      resolved,
      shownPitches: shown,
      players,
      season: record.season,
      matchup: atFrame.pitcherId ? record.matchup(atFrame.batterId, atFrame.pitcherId) : null,
      slots: record.slots,
      forms: record.forms,
      pitchCount: pitchCountAt(atFrame, shown, resolved),
    });
  }, [shownFrame, awaiting, endOpen, stage.resolved, shownCount, game, players, record]);

  // What a screen reader hears: who steps in (with today's line), then the play, once each;
  // never pitch by pitch.
  const announcement = !shownFrame
    ? ''
    : awaiting
      ? ''
      : stage.resolved
        ? shownFrame.desc
        : (card?.announcement ?? '');
  // With the broadcast on, a play's banner (and the shake and confetti with it) waits for
  // its moment in the play: the ball leaving the park, the last run home, the last out.
  const [bannerFrame, setBannerFrame] = useState(-1);
  const running = playing && !lineupsOpen && !awaiting && !endOpen;
  useEffect(() => {
    if (!broadcast.on || !shownFrame || !stage.resolved) return;
    const timing = broadcast.director.playTiming(shownFrame, broadcast.sideOf(shownFrame));
    const shownBefore = isRunningPlay(shownFrame.result) ? BROADCAST_TIMING.firstPitchMs : 0;
    const wait =
      timing?.banner != null ? Math.max(0, timing.banner * 1000 - shownBefore) / speed : 0;
    if (wait <= 0 || !running) {
      if (wait <= 0) setBannerFrame(stage.frame);
      return;
    }
    const timer = window.setTimeout(() => setBannerFrame(stage.frame), wait);
    return () => window.clearTimeout(timer);
  }, [broadcast, shownFrame, stage.resolved, stage.frame, speed, running]);
  const playShown = stage.resolved && (!broadcast.on || bannerFrame === stage.frame);
  const playBanner =
    shownFrame && playShown && (broadcast.on || fieldView || !onField(shownFrame))
      ? bannerFor(shownFrame)
      : null;
  const feat = useMemo(() => featAtEnd(game), [game]);
  // The game's last out of a no-hitter gets its own banner and picture.
  const banner = playBanner?.tone === 'final' && feat ? featBanner(feat) : playBanner;
  const bigMoment =
    shownFrame &&
    playShown &&
    (shownFrame.result === 'HR' || shownFrame.moments.includes('walkoff'));
  const ownWon =
    finished &&
    ownTeam &&
    ((ownTeam === game.homeKey && game.final.home > game.final.away) ||
      (ownTeam === game.awayKey && game.final.away > game.final.home));
  const confetti =
    !reduceEffects &&
    shownFrame &&
    playShown &&
    (shownFrame.moments.includes('walkoff') || Boolean(ownWon));
  const battingKey = shownFrame?.battingTeam ?? game.awayKey;
  const fieldingKey = battingKey === game.homeKey ? game.awayKey : game.homeKey;
  const ending = finalLine(game);
  const noHit = noHitWatch(game, stage.frame, stage.resolved);
  // The screen tightens around a hitless game from the 7th: darker edges, then a heartbeat.
  const noHitLevel = finished ? null : noHitStage(game, stage.frame, stage.resolved, noHit);
  const next =
    playNextGame && record.nextGame && ownTeam
      ? { matchup: matchupText(record.nextGame, ownTeam), watch: autoLiveWatch }
      : null;

  const tension = useMemo(() => {
    if (!shownFrame || stage.resolved || finished || endOpen || lineupsOpen) return null;
    const [b1, b2, b3] = shownFrame.basesBefore;
    const loaded = b1 && b2 && b3;
    const scoringPos = b2 || b3;
    const closeLate = shownFrame.inning >= 6 && Math.abs(board.runs.home - board.runs.away) <= 3;
    if (!loaded && !(scoringPos && closeLate)) return null;
    const ownBatting = !ownTeam || shownFrame.battingTeam === ownTeam;
    if (loaded) {
      return ownBatting
        ? { label: '満塁 CHANCE!', detail: '一打大量点の好機', kind: 'chance' as const }
        : { label: '満塁 PINCH', detail: '満塁の正念場', kind: 'pinch' as const };
    }
    return ownBatting
      ? { label: 'CHANCE!', detail: '得点圏に走者', kind: 'chance' as const }
      : { label: 'PINCH', detail: '得点圏のピンチ', kind: 'pinch' as const };
  }, [
    shownFrame,
    stage.resolved,
    finished,
    endOpen,
    lineupsOpen,
    board.runs.home,
    board.runs.away,
    ownTeam,
  ]);

  const showFireworks = Boolean(
    !reduceEffects &&
    shownFrame &&
    stage.resolved &&
    fieldView &&
    (shownFrame.result === 'HR' || shownFrame.moments.includes('walkoff')),
  );
  const parkBackdrop = ballparkImageSrc(game.homeKey);
  // The sky over an open park: a weekend game starts in daylight and is lit by the 9th; a
  // dome keeps its own light. Scenery only: the record keeps no start time or weather.
  const daylight = useMemo(
    () =>
      startsInDaylight(
        log.date,
        state.season.schedule.find((scheduled) => scheduled.id === log.gameId)?.doubleHeaderGame,
      ),
    [log.date, log.gameId, state.season.schedule],
  );
  const light = parkLight(park.archetype, daylight, shownFrame?.inning ?? 1);
  const broadcastSetup = useMemo(
    () =>
      parkSetup(
        park,
        liveTeam(game, game.homeKey).c,
        liveTeam(game, game.awayKey).c,
        light,
        game.gameId,
      ),
    [park, game, light],
  );
  const shower = showerFalls(park.archetype, log.date, game.gameId);
  // サイクル安打: the batter in view, counting the plays shown so far.
  const cycle = useMemo(() => {
    if (!card) return null;
    const shownFrames = game.frames.slice(0, stage.frame + (stage.resolved ? 1 : 0));
    const progress = cycleProgress(shownFrames, card.batter.id);
    return progress.stage ? { name: card.batter.name, progress } : null;
  }, [card, game.frames, stage.frame, stage.resolved]);
  // 投手交代: the bullpen car, when the replay moves on to a play with a new pitcher (not
  // after a jump, and not with effects reduced). The replay holds the first pitch for it.
  const [relief, setRelief] = useState<{ frame: number; name: string } | null>(null);
  const reliefFrom = useRef(stage.frame);
  useEffect(() => {
    const from = reliefFrom.current;
    reliefFrom.current = stage.frame;
    if (reduceEffects || stage.frame !== from + 1) return;
    const change = reliefAt(game, stage.frame);
    if (!change) return;
    setRelief({ frame: stage.frame, name: change.name });
    const timer = window.setTimeout(() => setRelief(null), RELIEF_HOLD_MS / speed);
    return () => window.clearTimeout(timer);
  }, [stage.frame, game, reduceEffects, speed]);
  const runBurst = Boolean(
    !reduceEffects && shownFrame && stage.resolved && fieldView && shownFrame.runs > 0,
  );
  const parkFlavor = useMemo(
    () => describeBallparkFlavor(game.homeKey, game.gameId),
    [game.homeKey, game.gameId],
  );
  const isOpeningGame = useMemo(() => {
    const firstDate = state.season.schedule[0]?.date;
    return Boolean(firstDate && log.date === firstDate);
  }, [state.season.schedule, log.date]);
  const openingIntro = useMemo(() => {
    const awayStarterId = record.lineups.away.starter?.playerId;
    const homeStarterId = record.lineups.home.starter?.playerId;
    const awayFourId = record.lineups.away.batters[3]?.playerId;
    const homeFourId = record.lineups.home.batters[3]?.playerId;
    return describeOpeningDayIntro({
      gameId: game.gameId,
      year: state.season.year,
      awayKey: game.awayKey,
      homeKey: game.homeKey,
      awayStarter: awayStarterId ? players?.get(awayStarterId) : null,
      homeStarter: homeStarterId ? players?.get(homeStarterId) : null,
      awayCleanup: awayFourId ? players?.get(awayFourId) : null,
      homeCleanup: homeFourId ? players?.get(homeFourId) : null,
      isOpeningGame,
    });
  }, [
    game.gameId,
    game.awayKey,
    game.homeKey,
    state.season.year,
    record.lineups,
    players,
    isOpeningGame,
  ]);

  // Every play's call in order, so a call does not repeat the lines just before it.
  const liveCalls = useMemo(
    () =>
      describeLivePlays(
        game.frames.map((frame) => {
          const batter = players?.get(frame.batterId) ?? null;
          const pitcher = frame.pitcherId ? (players?.get(frame.pitcherId) ?? null) : null;
          const fielding = frame.battingTeam === game.homeKey ? game.awayKey : game.homeKey;
          return {
            play: {
              batter: frame.batter,
              pitcher: frame.pitcher,
              result: frame.result,
              rbi: frame.rbi,
              desc: frame.desc,
              battedBall: frame.ball?.kind,
              spray: frame.spray,
              fieldingSlot: frame.fieldingSlot,
              outsBefore: frame.outsBefore,
              basesBefore: frame.basesBefore,
              away: frame.away,
              home: frame.home,
            },
            ctx: {
              gameId: game.gameId,
              inning: frame.inning,
              isBot: frame.isBot,
              playIndex: frame.index,
              homeKey: game.homeKey,
              batter,
              pitcher,
              isWalkoff: frame.moments.includes('walkoff'),
              formerClubRevenge: Boolean(
                (batter?.faFrom && batter.faFrom === fielding) ||
                state.yearlyStats[frame.batterId]?.some((rec) => rec.teamKey === fielding),
              ),
            },
          };
        }),
      ),
    [game, players, state.yearlyStats],
  );

  const liveProse = useMemo(() => {
    if (!shownFrame) return null;
    const batterObj = players?.get(shownFrame.batterId) ?? null;
    const pitcherObj = shownFrame.pitcherId ? (players?.get(shownFrame.pitcherId) ?? null) : null;
    const formerClubRevenge = Boolean(
      (batterObj?.faFrom && batterObj.faFrom === fieldingKey) ||
      state.yearlyStats[shownFrame.batterId]?.some((rec) => rec.teamKey === fieldingKey),
    );
    const ninthDrama = describeNinthInningDrama({
      gameId: game.gameId,
      inning: shownFrame.inning,
      isBot: shownFrame.isBot,
      outs: shownFrame.outsBefore,
      awayScore: board.runs.away,
      homeScore: board.runs.home,
      homeKey: game.homeKey,
      pitcherName: shownFrame.pitcher,
    });
    const leadIn = describeAtBatLeadIn({
      gameId: game.gameId,
      inning: shownFrame.inning,
      isBot: shownFrame.isBot,
      outs: shownFrame.outsBefore,
      bases: shownFrame.basesBefore,
      awayScore: board.runs.away,
      homeScore: board.runs.home,
      batter: batterObj,
      pitcher: pitcherObj,
      formerClubRevenge,
      atBatIndex: shownFrame.index,
    });
    const resolvedCall = liveCalls[shownFrame.index] ?? '';
    return { ninthDrama, leadIn, resolvedCall };
  }, [
    liveCalls,
    shownFrame,
    players,
    fieldingKey,
    state.yearlyStats,
    game.gameId,
    game.homeKey,
    board.runs.away,
    board.runs.home,
  ]);

  return (
    // Only 閉じる, Escape and the back button close it: a stray tap beside it does not.
    <ModalShell
      onClose={onClose}
      backdropClassName="live-backdrop"
      className={[
        'live',
        `live--park-${park.archetype}`,
        reduceEffects && 'live--calm',
        broadcast.on && 'live--broadcast',
        endOpen && 'live--ended',
        awaiting && !lineupsOpen && 'live--awaiting',
        lineupsOpen && 'live--lineups',
        noHitLevel && `live--nohit live--nohit-${noHitLevel}`,
      ]
        .filter(Boolean)
        .join(' ')}
      label={`${liveTeam(game, game.awayKey).ab}対${liveTeam(game, game.homeKey).ab} ライブ観戦`}
      style={
        {
          '--live-bat': liveTeam(game, battingKey).c,
          '--live-field': liveTeam(game, fieldingKey).c,
          '--park-grass': park.grassColor,
          '--park-dirt': park.dirtColor,
          '--park-dirt-stroke': park.dirtStroke,
          '--park-fence': park.fenceColor,
          '--park-fence-width': String(park.fenceWidth),
          '--park-backdrop': `url("${parkBackdrop}")`,
        } as CSSProperties
      }
      dialogRef={dialogRef}
      closeOnBackdrop={false}
    >
      <LiveScoreboard
        game={game}
        board={shownBoard}
        current={shownFrame && !finished ? shownFrame : null}
        battingKey={finished ? null : (shownFrame?.battingTeam ?? null)}
        homeX={finished && ending.homeX}
        count={count}
        status={!shownFrame ? '試合前' : finished ? '試合終了' : halfLabel(shownFrame)}
        pitchCount={
          shownFrame && !finished ? pitchCountAt(shownFrame, shownCount, stage.resolved) : undefined
        }
      />

      {noHitLevel && !reduceEffects && <div className="live__pressure" aria-hidden="true" />}

      {tension && (
        <div className={`live__tension live__tension--${tension.kind}`} aria-live="polite">
          <strong className="live__tension-badge">{tension.label}</strong>
          <span className="live__tension-detail">{tension.detail}</span>
        </div>
      )}

      {endOpen && (
        <LiveEndPanel
          game={game}
          end={record.end}
          ownTeam={ownTeam}
          podium={record.podium}
          animate={!reduceEffects}
          next={next}
          onNext={() => {
            sound.unlock();
            // Close first: the screens behind catch up with this game, then the bar plays
            // the next one the way it would have (and reopens the viewer for 観戦する).
            onClose();
            playNextGame?.(autoLiveWatch ? 'watch' : 'result');
          }}
          onDetail={
            record.hasDetail
              ? () => {
                  onClose();
                  selectGame(log.gameId);
                }
              : null
          }
          onReplay={replay}
          onClose={onClose}
        />
      )}

      <div
        // The shake restarts with a fresh element, except over the broadcast: remounting it
        // would restart its clock (and rebuild its WebGL scene) mid-play.
        key={bigMoment && !broadcast.on ? `shake-${stage.frame}` : 'stage'}
        className={bigMoment && !reduceEffects ? 'live__stage live__stage--shake' : 'live__stage'}
      >
        {broadcast.on ? (
          <>
            <BroadcastStage
              setup={broadcastSetup}
              director={broadcast.director}
              stage={stage}
              frame={shownFrame}
              atBat={atBat}
              delayMs={stageDelay}
              speed={speed}
              running={running}
              onUnavailable={broadcast.onUnavailable}
              onCue={onBroadcastCue}
            />
            <ParkSkyLayers light={null} shower={shower} />
            {shownFrame && atBat && (
              <div
                className={
                  zoneActive
                    ? 'live-broadcast__zone live-broadcast__zone--on'
                    : 'live-broadcast__zone'
                }
              >
                <StrikeZoneView
                  key={shownFrame.index}
                  atBat={atBat}
                  shown={shownCount}
                  batter={shownFrame.batter}
                  pitcher={shownFrame.pitcher}
                  animate
                />
              </div>
            )}
          </>
        ) : (
          <>
            <ParkSkyLayers light={light} shower={shower && !reduceEffects} />
            <div className={zoneActive ? 'live__view' : 'live__view live__view--on'}>
              <svg className="live__field" viewBox="0 -12 100 104" aria-hidden="true">
                <defs>
                  <pattern
                    id="live-mow"
                    width="9"
                    height="9"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(28)"
                  >
                    <rect width="4.5" height="9" fill="var(--field-mow-line)" />
                  </pattern>
                </defs>
                <rect x="0" y="-12" width="100" height="104" className="live__stands" />
                <g className="live__crowd">
                  {Array.from({ length: 70 }, (_, index) => (
                    <circle
                      key={index}
                      cx={(index * 37) % 100}
                      cy={-10 + ((index * 53) % 11)}
                      r={0.9}
                    />
                  ))}
                </g>
                {showFireworks && (
                  <g key={`fw-${stage.frame}`} className="live__fireworks">
                    {FIREWORK_BURSTS.map((burst, burstIdx) => (
                      <g
                        key={burstIdx}
                        transform={`translate(${burst.cx} ${burst.cy})`}
                        className="live__firework"
                        style={{ '--fw-delay': burst.delay } as CSSProperties}
                      >
                        {Array.from({ length: 12 }, (_, ray) => {
                          const angle = (ray * Math.PI * 2) / 12;
                          const x2 = Math.cos(angle) * burst.radius;
                          const y2 = Math.sin(angle) * burst.radius;
                          return (
                            <line
                              key={ray}
                              x1={0}
                              y1={0}
                              x2={x2}
                              y2={y2}
                              className={
                                ray % 2 === 0
                                  ? 'live__firework-ray live__firework-ray--gold'
                                  : 'live__firework-ray live__firework-ray--club'
                              }
                            />
                          );
                        })}
                      </g>
                    ))}
                  </g>
                )}
                <path d={park.fairPath} className="live__grass" />
                <path d={park.fairPath} fill="url(#live-mow)" />
                <path d={park.fencePath} className="live__fence" />
                <polygon points="50,88 74,65 50,49 26,65" className="live__dirt" />
                <circle cx="50" cy="71" r="4" className="live__dirt" />
                <line x1="50" y1="88" x2="0" y2="4" className="live__chalk" />
                <line x1="50" y1="88" x2="100" y2="4" className="live__chalk" />
                {Object.entries(FIELDER_POINTS).map(([slot, point]) => (
                  <circle key={slot} cx={point.x} cy={point.y} r="1.7" className="live__fielder" />
                ))}
                {BASE_POINTS.map((point, index) => (
                  <rect
                    key={index}
                    x={point.x - 1.8}
                    y={point.y - 1.8}
                    width="3.6"
                    height="3.6"
                    transform={`rotate(45 ${point.x} ${point.y})`}
                    className={board.bases[index] ? 'live__base live__base--on' : 'live__base'}
                  />
                ))}
                <circle cx={HOME_PLATE.x} cy={HOME_PLATE.y} r="1.9" className="live__batter" />
                <BaseHelmets bases={board.bases} points={BASE_POINTS} />
                {runBurst && shownFrame && (
                  <RunBurst key={`run-${stage.frame}`} at={HOME_PLATE} runs={shownFrame.runs} />
                )}
                {shownFrame && stage.resolved && fieldView && shownFrame.ball && (
                  <g key={`ball-${stage.frame}`}>
                    {shownFrame.result === 'HR' && !reduceEffects ? (
                      <HomeRunArc
                        path={ballPath(shownFrame, game.gameId)}
                        to={shownFrame.ball.to}
                        ms={Math.round(flightMs(shownFrame) / speed)}
                      />
                    ) : (
                      <path
                        d={ballPath(shownFrame, game.gameId)}
                        className="live__trail"
                        pathLength={1}
                      />
                    )}
                    {reduceEffects ? (
                      <circle
                        cx={shownFrame.ball.to.x}
                        cy={shownFrame.ball.to.y}
                        r="1.3"
                        className="live__ball"
                      />
                    ) : (
                      <circle r="1.3" className="live__ball">
                        <animateMotion
                          dur={`${flightMs(shownFrame) / speed}ms`}
                          fill="freeze"
                          path={ballPath(shownFrame, game.gameId)}
                        />
                      </circle>
                    )}
                    {shownFrame.result === 'HR' && !reduceEffects && (
                      <circle r="2.1" className="live__hr-runner">
                        <animateMotion
                          begin={`${Math.round((flightMs(shownFrame) * 0.55) / speed)}ms`}
                          dur={`${Math.round(1650 / speed)}ms`}
                          fill="freeze"
                          path={HOME_RUN_TROT_PATH}
                        />
                      </circle>
                    )}
                  </g>
                )}
              </svg>
            </div>
            {shownFrame && atBat && (
              <div className={zoneActive ? 'live__view live__view--on' : 'live__view'}>
                <StrikeZoneView
                  key={shownFrame.index}
                  atBat={atBat}
                  shown={shownCount}
                  batter={shownFrame.batter}
                  pitcher={shownFrame.pitcher}
                  animate={!reduceEffects}
                />
              </div>
            )}
          </>
        )}
        {banner && !lineupsOpen && (
          <div
            key={`banner-${stage.frame}`}
            className={`live__banner live__banner--${banner.tone} live__banner--art`}
            role="status"
            style={{ '--cut-in-image': `url(${cutInArtSrc(banner.tone)})` } as CSSProperties}
          >
            {/* Speed lines and a white flash under the words (art-direction.css). */}
            {(banner.tone === 'hr' || banner.tone === 'walkoff' || banner.tone === 'feat') && (
              <span className="live__banner-lines" aria-hidden="true" />
            )}
            <span className="live__banner-flash" aria-hidden="true" />
            <div className="live__banner-inner">
              <span className="live__banner-sub">{banner.sub}</span>
              <span className="live__banner-main">{banner.text}</span>
            </div>
          </div>
        )}
        {relief && relief.frame === stage.frame && !lineupsOpen && (
          <LiveReliefCar
            key={`relief-${relief.frame}`}
            name={relief.name}
            durationMs={Math.round(RELIEF_HOLD_MS / speed)}
          />
        )}
        {cycle && !lineupsOpen && !awaiting && (
          <CycleWatch name={cycle.name} progress={cycle.progress} />
        )}
        {confetti && (
          <div className="live__confetti" aria-hidden="true">
            {Array.from({ length: 36 }, (_, index) => (
              <i
                key={index}
                style={
                  {
                    '--x': `${(index * 29) % 100}%`,
                    '--delay': `${(index % 9) * 90}ms`,
                    '--hue': `${(index * 47) % 360}`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        )}
        {awaiting && !lineupsOpen && (
          <LiveDecisionPanel
            moment={awaiting}
            players={players}
            season={record.season}
            versus={versusText(record.matchup(awaiting.batterId, awaiting.pitcherId))}
            recentOutings={record.recentOutings}
            onDecide={decide}
          />
        )}
        {lineupsOpen && (
          <LiveLineupCard
            lineups={record.lineups}
            teamLabels={game.teamLabels}
            pregame={stage.frame < 0}
            skip={skipLineups}
            onSkipChange={(skip) => {
              setSkipLineups(skip);
              storeSkipLineups(skip);
            }}
            onStart={startFromLineups}
          />
        )}
      </div>

      {card && <LiveAtBatCard card={card} broadcast={broadcast.on} />}

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="live__telop">
        {guide && (
          <div className="live__guide" role="note">
            <span>
              <strong>采配モード</strong>：{managerRule(managerFrequency).fromInning}
              回以降の接戦（得点圏や継投の判断どころ）で試合が止まり、采配を求めます。頻度は設定で変えられます。
            </span>
            <button type="button" className="live__button" onClick={() => setGuide(false)}>
              わかった
            </button>
          </div>
        )}
        <div className="live__telop-meta">
          <span className="live__half">{halfLabel(shownFrame)}</span>
          <span className="live__park-tag">
            {park.name}・{park.surfaceLabel}
          </span>
          {awaiting ? (
            <span>
              打者 <strong>{awaiting.batterName}</strong> ・ 投手 {awaiting.pitcherName}
            </span>
          ) : (
            shownFrame && (
              <span>
                {isRunningPlay(shownFrame.result) ? '走者' : '打者'}{' '}
                <strong>{shownFrame.batter}</strong> ・ 投手 {shownFrame.pitcher}
              </span>
            )
          )}
        </div>
        {noHit && (
          <div className={noHit.perfect ? 'live__watch live__watch--perfect' : 'live__watch'}>
            {noHitCaption(noHit)}
            {noHitLevel === 'last' && <strong className="live__watch-last">あと1人</strong>}
          </div>
        )}
        {(awaiting ? [] : (shownFrame?.notes ?? [])).map((note) => (
          <div key={note} className="live__note">
            {note}
          </div>
        ))}
        <div className="live__desc">
          {awaiting
            ? `勝負所 ${momentSituation(awaiting)}。采配を選んでください`
            : !shownFrame
              ? `${liveTeam(game, game.awayKey).n} 対 ${liveTeam(game, game.homeKey).n}、まもなくプレイボール`
              : stage.resolved
                ? shownFrame.desc
                : isRunningPlay(shownFrame.result)
                  ? '走った！'
                  : `${shownFrame.batter}、打席に入る`}
        </div>
        <div className="prose-live-subline">
          {awaiting
            ? 'AIに任せるなら「おまかせ」。どの采配も、ここから先の展開だけが変わります。'
            : !shownFrame
              ? `${openingIntro} ${parkFlavor}`
              : stage.resolved
                ? liveProse?.resolvedCall
                : (liveProse?.ninthDrama ?? liveProse?.leadIn ?? parkFlavor)}
        </div>
        {finished && (
          <div className="live__final">
            試合終了 {liveTeam(game, game.awayKey).ab} {game.final.away} - {game.final.home}{' '}
            {liveTeam(game, game.homeKey).ab}
          </div>
        )}
      </div>

      <nav className="live__controls" aria-label="再生操作">
        <button
          type="button"
          className="live__button live__button--primary"
          // At a 勝負所 the call is made on the panel (おまかせ is there): this button, where the
          // finger or the Space key that kept the replay going was, waits until it is made.
          disabled={Boolean(awaiting) && !lineupsOpen}
          onClick={() => {
            sound.unlock();
            if (finished) replay();
            else if (lineupsOpen) startFromLineups();
            else if (!awaiting) togglePlaying();
          }}
        >
          {finished
            ? 'もう一度'
            : awaiting && !lineupsOpen
              ? '采配待ち'
              : lineupsOpen
                ? stage.frame < 0
                  ? 'プレイボール'
                  : '試合に戻る'
                : playing
                  ? '一時停止'
                  : '再生'}
        </button>
        <div className="live__speed" role="group" aria-label="再生速度">
          {([1, 2, 4] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={speed === value}
              className={speed === value ? 'live__button live__button--on' : 'live__button'}
              onClick={() => setSpeed(value)}
            >
              {value}×
            </button>
          ))}
        </div>
        <button type="button" className="live__button" onClick={nextHalf} disabled={finished}>
          次のイニング
        </button>
        <button type="button" className="live__button" onClick={toEnd} disabled={finished}>
          結果まで
        </button>
        {hasLineups && (
          <button
            type="button"
            aria-pressed={lineupsOpen}
            className={lineupsOpen ? 'live__button live__button--on' : 'live__button'}
            onClick={toggleLineups}
          >
            スタメン
          </button>
        )}
        <button type="button" className="live__button" onClick={onClose}>
          閉じる
        </button>
      </nav>
    </ModalShell>
  );
}
