import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { sound, type SoundCue } from '../../audio/sound';
import type { GamePlayLog, ManagerChoice, ManagerMoment, Player, TeamKey } from '../../engine';
import { isRunningPlay, type LiveFrame, type LiveGame, type LiveMoment } from './liveTimeline';
import { reliefAt } from './liveStage';
import { readLiveSpeed, storeLiveSpeed } from './livePreferences';
import { replayAtBat, type ReplayPitch } from './pitchReplay';
import type { PlayCue } from './broadcast/director';

export type Speed = 1 | 2 | 4;

/** Where the replay is: before the first pitch (-1), or a frame with some of its pitches
 * shown and, once `resolved`, the play itself. */
export interface Stage {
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

export interface LiveBannerInfo {
  text: string;
  sub: string;
  tone: 'hr' | 'walkoff' | 'clutch' | 'out' | 'final' | 'feat';
}

export function bannerFor(frame: LiveFrame): LiveBannerInfo | null {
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

export function flightMs(frame: LiveFrame): number {
  if (!frame.ball) return 0;
  if (frame.ball.gone) return 1500;
  if (frame.ball.kind === 'ground') return 650;
  if (frame.ball.kind === 'line') return 550;
  return 1150;
}

/** The last pitch stays on the zone this long before the view cuts to the field. */
const CONTACT_MS = 500;
/** How long the first pitch waits after a pitching change, for the bullpen car. */
export const RELIEF_HOLD_MS = 2600;

/** The replay's timing when the animated broadcast plays it (useLivePlayback's `broadcast`). */
export interface BroadcastPacing {
  firstPitchMs: number;
  pitchMs: number;
  /** How long a play runs and when its banner comes up, in seconds on screen at 1× (null
   * for a play with nothing on the field). */
  play(frame: LiveFrame): {
    seconds: number;
    banner: number | null;
    /** The slow-motion replay after the play: when it rolls and how long it runs. */
    replay?: { start: number; length: number } | null;
  } | null;
  playTailMs: number;
  plateHoldMs: number;
}

/** The fastest speed skips the slow-motion replays. */
export const replaysAt = (speed: number) => speed <= 2;

/** How long a resolved play stays up with the broadcast on: the play itself, its banner,
 * its replay (below the fastest speed). */
function broadcastHoldMs(
  frame: LiveFrame,
  pacing: BroadcastPacing,
  shownBefore: number,
  speed: number,
): number {
  const play = pacing.play(frame);
  const banner = bannerFor(frame);
  const notes = frame.notes.length ? 400 : 0;
  if (!play) return pacing.plateHoldMs + (banner ? 1300 : 0) + notes;
  const end = Math.max(
    play.seconds * 1000,
    banner ? (play.banner ?? play.seconds) * 1000 + 1700 : 0,
    play.replay && replaysAt(speed) ? (play.replay.start + play.replay.length) * 1000 : 0,
  );
  return Math.max(1200, end + pacing.playTailMs + notes - shownBefore);
}

/** How long a resolved play stays up before the next batter. */
function holdMs(frame: LiveFrame): number {
  let hold = 1300 + flightMs(frame) + (frame.ball ? CONTACT_MS : 0);
  if (bannerFor(frame)) hold += 1300;
  if (frame.notes.length) hold += 400;
  return hold;
}

/** The field view is for plays that move the ball or runners; everything else stays at
 * the plate. */
export const onField = (frame: LiveFrame) =>
  Boolean(frame.ball) || frame.result === 'SB' || frame.result === 'CS';

/** The crowd's answer to a play: a roar or a groan for runs and big moments (for the own
 * team or against it), a cheer for a hit, the home run's own roar. */
function crowdSound(frame: LiveFrame, ownTeam: TeamKey | null): SoundCue | null {
  if (frame.result === 'HR') return 'homeRunCrowd';
  const own = frame.battingTeam === ownTeam;
  if (frame.runs > 0 || frame.moments.some((moment) => moment !== 'final'))
    return own || !ownTeam ? 'roar' : 'groan';
  if (['1B', '2B', '3B', 'E', 'SB'].includes(frame.result)) return 'cheer';
  return null;
}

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

/**
 * The replay as it runs: one pitch at a time, each play held for its moment, the cut to the
 * field and back, the stops at the user's 勝負所 (采配モード), the end panel after the last
 * out, the sounds of each step, and Space to pause while the viewer has focus. The viewer
 * draws what this says and calls its actions.
 */
export function useLivePlayback({
  log,
  game,
  managed,
  players,
  ownTeam,
  reduceEffects,
  lineupsAtStart,
  onDecide,
  dialogRef,
  broadcast = null,
}: {
  log: GamePlayLog;
  game: LiveGame;
  managed: boolean;
  players: ReadonlyMap<string, Player> | undefined;
  ownTeam: TeamKey | null;
  reduceEffects: boolean;
  /** The lineups come up before the first pitch; the replay waits while they are open. */
  lineupsAtStart: boolean;
  onDecide?(index: number, choice: ManagerChoice): void;
  /** The viewer itself: it takes focus back when play resumes, and Space works on it. */
  dialogRef: RefObject<HTMLElement | null>;
  /** The animated broadcast's pacing, when it is on. */
  broadcast?: BroadcastPacing | null;
}) {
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
  const broadcastOn = broadcast !== null;
  const [stage, setStage] = useState<Stage>({ frame: -1, pitch: 0, resolved: false });
  const [playing, setPlaying] = useState(true);
  // The speed last chosen carries over to the next game.
  const [speed, setSpeedState] = useState<Speed>(readLiveSpeed);
  const setSpeed = useCallback((next: Speed) => {
    setSpeedState(next);
    storeLiveSpeed(next);
  }, []);
  const [lineupsOpen, setLineupsOpen] = useState(lineupsAtStart);
  const [endOpen, setEndOpen] = useState(false);
  const jumpedToEnd = useRef(false);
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

  const startFromLineups = useCallback(() => {
    sound.unlock();
    setLineupsOpen(false);
    setPlaying(true);
    dialogRef.current?.focus();
  }, [dialogRef]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === ' ' && event.target === dialogRef.current) {
        event.preventDefault();
        if (lineupsOpen) startFromLineups();
        else if (!awaiting) setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dialogRef, lineupsOpen, startFromLineups, awaiting]);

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
    // With the broadcast on, the crowd answers when the picture gets there (its 'reaction'
    // cue); the bat cracks now, at contact.
    const shown = broadcastOn && onField(frame);
    if (frame.ball) sound.play(frame.result === 'HR' && !shown ? 'homeRun' : 'bat');
    else pitchSound(pitches.at(-1));
    if (!shown) {
      const crowd = crowdSound(frame, ownTeam);
      if (crowd && crowd !== 'homeRunCrowd') sound.play(crowd);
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
  }, [frame, stage.frame, stage.pitch, stage.resolved, ownTeam, game, pitches, broadcastOn]);

  /** A sound of the play on the broadcast, when the picture reaches it. */
  const onBroadcastCue = useCallback(
    (cue: PlayCue, played: LiveFrame) => {
      if (cue !== 'reaction') {
        sound.play(cue);
        return;
      }
      const crowd = crowdSound(played, ownTeam);
      if (crowd) sound.play(crowd);
    },
    [ownTeam],
  );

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

  // How long the replay waits at this stage before moving on (ms at 1×).
  const stageDelay = useMemo(() => {
    if (stage.frame < 0) return 1400;
    if (!frame) return 0;
    if (!stage.resolved) {
      if (stage.pitch === 0) {
        const relief = !reduceEffects && reliefAt(game, stage.frame) ? RELIEF_HOLD_MS : 0;
        return Math.max(relief, broadcast ? broadcast.firstPitchMs : 900);
      }
      return broadcast ? broadcast.pitchMs : 720;
    }
    if (!broadcast) return holdMs(frame);
    // A steal runs from the start of its frame: what was shown before the tick counts.
    const shownBefore = isRunningPlay(frame.result) ? Math.max(broadcast.firstPitchMs, 900) : 0;
    return broadcastHoldMs(frame, broadcast, shownBefore, speed);
  }, [stage, frame, reduceEffects, game, broadcast, speed]);

  // The replay clock.
  useEffect(() => {
    if (!playing || finished || lineupsOpen || awaiting) return;
    let next: Stage;
    // A 勝負所 just ahead: the play stays up for its moment, then the game waits for the
    // user's call.
    const ahead = stage.resolved ? upcomingMoment(stage.frame + 1) : null;
    if (ahead && frame) {
      const timer = window.setTimeout(() => setAwaiting(ahead), stageDelay / speed);
      return () => window.clearTimeout(timer);
    }
    if (stage.frame < 0) {
      next = { frame: 0, pitch: 0, resolved: false };
    } else if (!frame) return;
    else if (!stage.resolved) {
      // One pitch at a time; the last one is the play itself.
      const beforeLast = Math.max(0, pitches.length - 1);
      next =
        stage.pitch < beforeLast
          ? { ...stage, pitch: stage.pitch + 1 }
          : { ...stage, pitch: pitches.length, resolved: true };
    } else {
      next = { frame: stage.frame + 1, pitch: 0, resolved: false };
    }
    const timer = window.setTimeout(() => setStage(next), stageDelay / speed);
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
    stageDelay,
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

  // A hidden tab stops drawing the broadcast (no animation frames), so the replay waits for
  // it: it pauses while the page is away and goes on when it is back.
  const pausedAway = useRef(false);
  useEffect(() => {
    if (!broadcastOn) return;
    const handleVisibility = () => {
      if (document.hidden) {
        if (playing) {
          pausedAway.current = true;
          setPlaying(false);
        }
      } else if (pausedAway.current) {
        pausedAway.current = false;
        setPlaying(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [broadcastOn, playing]);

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

  return {
    stage,
    frame,
    atBat,
    pitches,
    finished,
    fieldView,
    playing,
    togglePlaying: () => setPlaying((value) => !value),
    speed,
    setSpeed,
    lineupsOpen,
    toggleLineups: () => setLineupsOpen((open) => !open),
    startFromLineups,
    awaiting,
    decide,
    endOpen,
    replay,
    nextHalf,
    toEnd,
    stageDelay,
    onBroadcastCue,
  };
}
