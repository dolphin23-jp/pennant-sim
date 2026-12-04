import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { ballparkFor, TINFO } from '../../data';
import {
  describeAtBatLeadIn,
  describeBallparkFlavor,
  describeLivePlay,
  describeNinthInningDrama,
  describeOpeningDayIntro,
  type GamePlayLog,
  type ManagerChoice,
  type ManagerMoment,
  type Player,
  type TeamKey,
} from '../../engine';
import { useGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import { useFocusTrap } from '../widgets/useFocusTrap';
import { ballparkImageSrc } from './ballparkImages';
import { LiveDecisionPanel } from './LiveDecisionPanel';
import { LiveEndPanel } from './LiveEndPanel';
import { matchupText } from './liveEndSummary';
import { readSkipLineups, storeSkipLineups } from './liveLineups';
import { LiveLineupCard } from './LiveLineupCard';
import { boardAt, noHitCaption, noHitWatch, pitchCountAt, type LiveBoard } from './liveScoreboard';
import { LiveScoreboard } from './LiveScoreboard';
import {
  BASE_POINTS,
  FIELDER_POINTS,
  HOME_PLATE,
  buildLiveGame,
  finalLine,
  isRunningPlay,
  type LiveFrame,
  type LiveMoment,
} from './liveTimeline';
import { useLiveNextGame } from './liveViewerContext';
import { momentSituation } from './managerMoment';
import { replayAtBat, type ReplayPitch } from './pitchReplay';
import { StrikeZoneView } from './StrikeZoneView';
import { useLiveGameRecord } from './useLiveGameRecord';

type Speed = 1 | 2 | 4;

/** Where the replay is: before the first pitch (-1), or a frame with some of its pitches
 * shown and, once `resolved`, the play itself. */
interface Stage {
  frame: number;
  pitch: number;
  resolved: boolean;
}

const MOMENT_TEXT: Record<Exclude<LiveMoment, 'final'>, string> = {
  tie: '同点！',
  goAhead: '勝ち越し！',
  leadChange: '逆転！',
  walkoff: 'サヨナラ！',
  grandSlam: '満塁ホームラン！',
};

interface LiveBannerInfo {
  text: string;
  sub: string;
  tone: 'hr' | 'walkoff' | 'clutch' | 'out' | 'final';
}

function bannerFor(frame: LiveFrame): LiveBannerInfo | null {
  if (frame.moments.includes('walkoff'))
    return { text: 'サヨナラ！', sub: 'SAYONARA', tone: 'walkoff' };
  if (frame.moments.includes('grandSlam'))
    return { text: MOMENT_TEXT.grandSlam, sub: 'GRAND SLAM', tone: 'hr' };
  if (frame.result === 'HR') return { text: 'ホームラン！', sub: 'HOME RUN', tone: 'hr' };
  if (frame.moments.includes('leadChange'))
    return { text: MOMENT_TEXT.leadChange, sub: 'TURNAROUND', tone: 'clutch' };
  if (frame.moments.includes('goAhead'))
    return { text: MOMENT_TEXT.goAhead, sub: 'GO AHEAD', tone: 'clutch' };
  if (frame.moments.includes('tie'))
    return { text: MOMENT_TEXT.tie, sub: 'TIE GAME', tone: 'clutch' };
  if (frame.moments.includes('final'))
    return { text: 'ゲームセット', sub: 'BALLGAME', tone: 'final' };
  if (frame.result === 'DP') return { text: 'ゲッツー', sub: 'DOUBLE PLAY', tone: 'out' };
  if (frame.result === 'K' && frame.outs >= 3)
    return { text: '三振！チェンジ', sub: 'STRIKEOUT', tone: 'out' };
  return null;
}

const HOME_RUN_TROT_PATH = `M ${HOME_PLATE.x} ${HOME_PLATE.y} L ${BASE_POINTS[0].x} ${BASE_POINTS[0].y} L ${BASE_POINTS[1].x} ${BASE_POINTS[1].y} L ${BASE_POINTS[2].x} ${BASE_POINTS[2].y} L ${HOME_PLATE.x} ${HOME_PLATE.y}`;

const FIREWORK_BURSTS = [
  { cx: 24, cy: -3, delay: '120ms', radius: 7.5 },
  { cx: 50, cy: -6, delay: '320ms', radius: 9.5 },
  { cx: 76, cy: -2.5, delay: '520ms', radius: 7.5 },
] as const;

function flightMs(frame: LiveFrame): number {
  if (!frame.ball) return 0;
  if (frame.ball.gone) return 1500;
  if (frame.ball.kind === 'ground') return 650;
  if (frame.ball.kind === 'line') return 550;
  return 1150;
}

/** The last pitch stays on the zone this long before the view cuts to the field. */
const CONTACT_MS = 500;

/** How long a resolved play stays up before the next batter. */
function holdMs(frame: LiveFrame): number {
  let hold = 1300 + flightMs(frame) + (frame.ball ? CONTACT_MS : 0);
  if (bannerFor(frame)) hold += 1300;
  if (frame.notes.length) hold += 400;
  return hold;
}

function ballPath(frame: LiveFrame): string {
  const ball = frame.ball!;
  const { x, y } = ball.to;
  const start = `M ${HOME_PLATE.x} ${HOME_PLATE.y - 1}`;
  if (ball.kind === 'ground') return `${start} L ${x} ${y}`;
  const lift = ball.kind === 'line' ? 6 : ball.kind === 'popup' ? 34 : 22;
  const controlX = (HOME_PLATE.x + x) / 2;
  const controlY = Math.min(HOME_PLATE.y, y) - lift;
  return `${start} Q ${controlX} ${controlY} ${x} ${y}`;
}

function halfLabel(frame: LiveFrame | undefined): string {
  if (!frame) return 'プレイボール前';
  return `${frame.inning}回${frame.isBot ? '裏' : '表'}`;
}

/** The field view is for plays that move the ball or runners; everything else stays at
 * the plate. */
const onField = (frame: LiveFrame) =>
  Boolean(frame.ball) || frame.result === 'SB' || frame.result === 'CS';

function pitchSound(pitch: ReplayPitch | undefined) {
  if (!pitch) return;
  if (pitch.call === 'swingingStrike') sound.play('whiff');
  else if (pitch.call === 'foul') sound.play('foul');
  else if (pitch.call !== 'inPlay') sound.play('mitt');
}

/** The frame each 勝負所 comes just before, by the moment's index. */
function momentFrames(log: GamePlayLog, frames: readonly LiveFrame[]): Map<number, number> {
  const firstOfHalf = new Map<string, number>();
  for (const frame of frames) {
    const key = `${frame.inning}:${frame.isBot}`;
    if (!firstOfHalf.has(key)) firstOfHalf.set(key, frame.index);
  }
  const placed = new Map<number, number>();
  for (const moment of log.managerMoments ?? []) {
    const first = firstOfHalf.get(`${moment.inning}:${moment.isBot}`);
    if (first === undefined) continue;
    const index = first + moment.playIndex;
    const frame = frames[index];
    if (frame && frame.inning === moment.inning && frame.isBot === moment.isBot)
      placed.set(moment.index, index);
  }
  return placed;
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
  const record = useLiveGameRecord(log, game, ownTeam);
  // 采配モード: the moments not yet reached stop the replay just before their play; once
  // answered (or passed by a jump) they are left as they are.
  const momentFrame = useMemo(
    () => (managed ? momentFrames(log, game.frames) : new Map<number, number>()),
    [managed, log, game.frames],
  );
  const [decidedThrough, setDecidedThrough] = useState(0);
  const [awaiting, setAwaiting] = useState<ManagerMoment | null>(null);
  const upcomingMoment = useCallback(
    (frameIndex: number): ManagerMoment | null => {
      for (const moment of log.managerMoments ?? [])
        if (moment.index >= decidedThrough && momentFrame.get(moment.index) === frameIndex)
          return moment;
      return null;
    },
    [log.managerMoments, decidedThrough, momentFrame],
  );
  /** Moments up to and including those at `frameIndex` are left to the AI. */
  const passMoments = useCallback(
    (frameIndex: number) => {
      setAwaiting(null);
      let through = decidedThrough;
      for (const [index, at] of momentFrame)
        if (at <= frameIndex) through = Math.max(through, index + 1);
      setDecidedThrough(through);
    },
    [decidedThrough, momentFrame],
  );
  const state = useGameState();
  const { selectGame } = state;
  const { reduceEffects, autoLiveWatch } = useSettings();
  const playNextGame = useLiveNextGame();
  const [stage, setStage] = useState<Stage>({ frame: -1, pitch: 0, resolved: false });
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const hasLineups = record.lineups.away.batters.length + record.lineups.home.batters.length > 0;
  const [skipLineups, setSkipLineups] = useState(readSkipLineups);
  // The lineups come up before the first pitch unless the user skips them; the replay
  // waits while they are open.
  const [lineupsOpen, setLineupsOpen] = useState(() => hasLineups && !skipLineups);
  const [endOpen, setEndOpen] = useState(false);
  const jumpedToEnd = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const chanceHalf = useRef<string | null>(null);
  const frame = stage.frame >= 0 ? game.frames[stage.frame] : undefined;
  const atBat = useMemo(() => {
    if (!frame) return null;
    const pitcher = frame.pitcherId ? players?.get(frame.pitcherId) : undefined;
    const batter = players?.get(frame.batterId);
    return replayAtBat(
      game.gameId,
      frame,
      pitcher
        ? {
            pitches: pitcher.p.pitches,
            vel: pitcher.p.vel,
            ctrl: pitcher.p.ctrl,
            throws: pitcher.hand?.th,
          }
        : null,
      batter ? { bats: batter.hand?.bat } : null,
    );
  }, [frame, game.gameId, players]);
  const pitches = useMemo(() => atBat?.pitches ?? [], [atBat]);
  const [fieldView, setFieldView] = useState(false);
  const finished = stage.frame === game.frames.length - 1 && stage.resolved;

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    sound.startCrowd();
    return () => {
      document.body.style.overflow = previousOverflow;
      sound.stopCrowd();
    };
  }, []);

  const startFromLineups = useCallback(() => {
    sound.unlock();
    setLineupsOpen(false);
    setPlaying(true);
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === ' ' && event.target === dialogRef.current) {
        event.preventDefault();
        if (lineupsOpen) startFromLineups();
        else if (!awaiting) setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, lineupsOpen, startFromLineups, awaiting]);

  // Sounds for each step of the replay.
  useEffect(() => {
    if (!frame) return;
    if (!stage.resolved) {
      if (stage.pitch === 0) {
        const half = `${frame.inning}:${frame.isBot}`;
        const scoring = frame.basesBefore[1] || frame.basesBefore[2];
        const before = game.frames[stage.frame - 1];
        const close = Math.abs((before?.home ?? 0) - (before?.away ?? 0)) <= 2;
        if (frame.battingTeam === ownTeam && scoring && close && chanceHalf.current !== half) {
          chanceHalf.current = half;
          sound.play('chance');
        }
      } else pitchSound(pitches[stage.pitch - 1]);
      return;
    }
    if (frame.ball) sound.play(frame.result === 'HR' ? 'homeRun' : 'bat');
    else pitchSound(pitches.at(-1));
    const own = frame.battingTeam === ownTeam;
    if (frame.result !== 'HR') {
      if (frame.runs > 0 || frame.moments.some((moment) => moment !== 'final'))
        sound.play(own || !ownTeam ? 'roar' : 'groan');
      else if (['1B', '2B', '3B', 'E', 'SB'].includes(frame.result)) sound.play('cheer');
    }
    if (frame.moments.includes('final')) {
      const ownWon =
        ownTeam &&
        ((ownTeam === game.homeKey && frame.home > frame.away) ||
          (ownTeam === game.awayKey && frame.away > frame.home));
      window.setTimeout(() => {
        sound.play('siren');
        if (ownTeam) sound.play(ownWon ? 'win' : 'lose');
      }, 900);
    }
  }, [frame, stage.frame, stage.pitch, stage.resolved, ownTeam, game, pitches]);

  // Cut to the field a moment after contact, and back to the plate for the next batter.
  // A steal has no pitches to show: it is on the field from the start.
  useEffect(() => {
    if (!frame || !onField(frame) || (!stage.resolved && !isRunningPlay(frame.result))) {
      setFieldView(false);
      return;
    }
    if (!frame.ball || reduceEffects) {
      setFieldView(true);
      return;
    }
    const timer = window.setTimeout(() => setFieldView(true), CONTACT_MS / speed);
    return () => window.clearTimeout(timer);
  }, [frame, stage.resolved, reduceEffects, speed]);

  // The replay clock.
  useEffect(() => {
    if (!playing || finished || lineupsOpen || awaiting) return;
    let delay: number;
    let next: Stage;
    // A 勝負所 just ahead: the play stays up for its moment, then the game waits for the
    // user's call.
    const ahead = stage.resolved ? upcomingMoment(stage.frame + 1) : null;
    if (ahead && frame) {
      const timer = window.setTimeout(() => setAwaiting(ahead), holdMs(frame) / speed);
      return () => window.clearTimeout(timer);
    }
    if (stage.frame < 0) {
      delay = 1400;
      next = { frame: 0, pitch: 0, resolved: false };
    } else if (!frame) return;
    else if (!stage.resolved) {
      // One pitch at a time; the last one is the play itself.
      const beforeLast = Math.max(0, pitches.length - 1);
      delay = stage.pitch === 0 ? 900 : 720;
      next =
        stage.pitch < beforeLast
          ? { ...stage, pitch: stage.pitch + 1 }
          : { ...stage, pitch: pitches.length, resolved: true };
    } else {
      delay = holdMs(frame);
      next = { frame: stage.frame + 1, pitch: 0, resolved: false };
    }
    const timer = window.setTimeout(() => setStage(next), delay / speed);
    return () => window.clearTimeout(timer);
  }, [
    stage,
    playing,
    speed,
    finished,
    lineupsOpen,
    awaiting,
    upcomingMoment,
    frame,
    pitches.length,
  ]);

  const decide = (choice: ManagerChoice) => {
    const moment = awaiting;
    if (!moment) return;
    sound.unlock();
    setAwaiting(null);
    setDecidedThrough(Math.max(decidedThrough, moment.index + 1));
    // The game is played again from the call: everything before it stays as it was, and
    // the replay goes straight on to the play the call changed.
    onDecide?.(moment.index, choice);
    const at = momentFrame.get(moment.index);
    if (at !== undefined) setStage({ frame: at, pitch: 0, resolved: false });
    setPlaying(true);
    dialogRef.current?.focus();
  };

  // After the last out the end panel comes up, once the final play has had its moment; at
  // once when the user jumped to the result.
  useEffect(() => {
    if (!finished || endOpen || !frame) return;
    const timer = window.setTimeout(
      () => setEndOpen(true),
      jumpedToEnd.current ? 0 : holdMs(frame) / speed,
    );
    return () => window.clearTimeout(timer);
  }, [finished, endOpen, frame, speed]);

  const jumpTo = useCallback((index: number) => {
    setStage({ frame: index, pitch: 0, resolved: false });
  }, []);

  const replay = () => {
    sound.unlock();
    jumpedToEnd.current = false;
    // Watched again, the game is as it was played: no more stops.
    setDecidedThrough(Number.POSITIVE_INFINITY);
    setAwaiting(null);
    setEndOpen(false);
    jumpTo(0);
    setPlaying(true);
  };

  const nextHalf = () => {
    const current = frame ?? game.frames[0];
    if (!current) return;
    setLineupsOpen(false);
    const index = game.frames.findIndex(
      (candidate) =>
        candidate.index > (frame?.index ?? -1) &&
        (candidate.inning !== current.inning || candidate.isBot !== current.isBot),
    );
    if (index >= 0) {
      // The 勝負所 jumped over are left to the AI.
      passMoments(index - 1);
      jumpTo(index);
    } else toEnd();
  };

  const toEnd = () => {
    jumpedToEnd.current = true;
    setDecidedThrough(Number.POSITIVE_INFINITY);
    setAwaiting(null);
    setLineupsOpen(false);
    setStage({ frame: game.frames.length - 1, pitch: 99, resolved: true });
    setPlaying(false);
  };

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
  const banner =
    shownFrame && stage.resolved && (fieldView || !onField(shownFrame))
      ? bannerFor(shownFrame)
      : null;
  const bigMoment =
    shownFrame &&
    stage.resolved &&
    (shownFrame.result === 'HR' || shownFrame.moments.includes('walkoff'));
  const ownWon =
    finished &&
    ownTeam &&
    ((ownTeam === game.homeKey && game.final.home > game.final.away) ||
      (ownTeam === game.awayKey && game.final.away > game.final.home));
  const confetti =
    !reduceEffects &&
    shownFrame &&
    stage.resolved &&
    (shownFrame.moments.includes('walkoff') || Boolean(ownWon));
  const battingKey = shownFrame?.battingTeam ?? game.awayKey;
  const fieldingKey = battingKey === game.homeKey ? game.awayKey : game.homeKey;
  const ending = finalLine(game);
  const noHit = noHitWatch(game, stage.frame, stage.resolved);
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
  const park = ballparkFor(game.homeKey);
  const parkBackdrop = ballparkImageSrc(park.archetype);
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
    const resolvedCall = describeLivePlay(
      {
        batter: shownFrame.batter,
        pitcher: shownFrame.pitcher,
        result: shownFrame.result,
        rbi: shownFrame.rbi,
        battedBall: shownFrame.ball?.kind,
        spray: shownFrame.spray,
        outsBefore: shownFrame.outsBefore,
        basesBefore: shownFrame.basesBefore,
        away: shownFrame.away,
        home: shownFrame.home,
      },
      {
        gameId: game.gameId,
        inning: shownFrame.inning,
        isBot: shownFrame.isBot,
        playIndex: shownFrame.index,
        homeKey: game.homeKey,
        batter: batterObj,
        pitcher: pitcherObj,
        isWalkoff: shownFrame.moments.includes('walkoff'),
        formerClubRevenge,
      },
    );
    return { ninthDrama, leadIn, resolvedCall };
  }, [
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
    <div className="live-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className={[
          'live',
          `live--park-${park.archetype}`,
          reduceEffects && 'live--calm',
          endOpen && 'live--ended',
        ]
          .filter(Boolean)
          .join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={`${TINFO[game.awayKey].ab}対${TINFO[game.homeKey].ab} ライブ観戦`}
        tabIndex={-1}
        style={
          {
            '--live-bat': TINFO[battingKey].c,
            '--live-field': TINFO[fieldingKey].c,
            '--park-grass': park.grassColor,
            '--park-dirt': park.dirtColor,
            '--park-dirt-stroke': park.dirtStroke,
            '--park-fence': park.fenceColor,
            '--park-fence-width': String(park.fenceWidth),
            '--park-backdrop': `url("${parkBackdrop}")`,
          } as CSSProperties
        }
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
            shownFrame && !finished
              ? pitchCountAt(shownFrame, shownCount, stage.resolved)
              : undefined
          }
        />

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
          key={bigMoment ? `shake-${stage.frame}` : 'stage'}
          className={bigMoment && !reduceEffects ? 'live__stage live__stage--shake' : 'live__stage'}
        >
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
              {shownFrame && stage.resolved && fieldView && shownFrame.ball && (
                <g key={`ball-${stage.frame}`}>
                  <path d={ballPath(shownFrame)} className="live__trail" pathLength={1} />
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
                        path={ballPath(shownFrame)}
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
          {banner && !lineupsOpen && (
            <div
              key={`banner-${stage.frame}`}
              className={`live__banner live__banner--${banner.tone}`}
              role="status"
            >
              <div className="live__banner-inner">
                <span className="live__banner-sub">{banner.sub}</span>
                <span className="live__banner-main">{banner.text}</span>
              </div>
            </div>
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
              onDecide={decide}
            />
          )}
          {lineupsOpen && (
            <LiveLineupCard
              lineups={record.lineups}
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

        <div className="live__telop" aria-live="polite">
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
                ? `${TINFO[game.awayKey].n} 対 ${TINFO[game.homeKey].n}、まもなくプレイボール`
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
              試合終了 {TINFO[game.awayKey].ab} {game.final.away} - {game.final.home}{' '}
              {TINFO[game.homeKey].ab}
            </div>
          )}
        </div>

        <nav className="live__controls" aria-label="再生操作">
          <button
            type="button"
            className="live__button live__button--primary"
            onClick={() => {
              sound.unlock();
              if (finished) replay();
              else if (lineupsOpen) startFromLineups();
              else if (awaiting) decide({ kind: 'auto' });
              else setPlaying((value) => !value);
            }}
          >
            {finished
              ? 'もう一度'
              : awaiting && !lineupsOpen
                ? 'おまかせ'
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
              onClick={() => setLineupsOpen((open) => !open)}
            >
              スタメン
            </button>
          )}
          <button type="button" className="live__button" onClick={onClose}>
            閉じる
          </button>
        </nav>
      </div>
    </div>
  );
}
