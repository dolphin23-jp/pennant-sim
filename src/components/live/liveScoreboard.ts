import type { TeamKey } from '../../engine';
import {
  isRunningPlay,
  type Bases,
  type LiveFrame,
  type LiveGame,
  type LiveLineScore,
  type TeamTally,
} from './liveTimeline';

/**
 * What the live viewer's scoreboard shows at one point of the replay: before the first
 * pitch (frame -1), while a plate appearance is under way (`resolved` false: the state
 * before its play), or once its play is in. Everything comes from the recorded log up to
 * that point, so nothing later in the game leaks into it.
 */
export interface LiveBoard {
  /** Innings on the board: nine, and extra innings only once they are reached. */
  innings: number;
  line: LiveLineScore;
  runs: TeamTally;
  hits: TeamTally;
  errors: TeamTally;
  outs: number;
  bases: Bases;
}

const ZERO: TeamTally = { away: 0, home: 0 };

const emptyLine = (innings: number): LiveLineScore => ({
  away: Array.from({ length: innings }, () => null),
  home: Array.from({ length: innings }, () => null),
});

export function boardAt(game: LiveGame, frameIndex: number, resolved: boolean): LiveBoard {
  const frame = game.frames[frameIndex];
  if (!frame)
    return {
      innings: 9,
      line: emptyLine(9),
      runs: ZERO,
      hits: ZERO,
      errors: ZERO,
      outs: 0,
      bases: [false, false, false],
    };
  // A tenth column before the tenth inning would tell how the ninth ends.
  const innings = Math.max(9, frame.inning);
  const trim = (line: LiveLineScore): LiveLineScore => ({
    away: line.away.slice(0, innings),
    home: line.home.slice(0, innings),
  });
  if (resolved)
    return {
      innings,
      line: trim(frame.line),
      runs: { away: frame.away, home: frame.home },
      hits: frame.hits,
      errors: frame.errors,
      outs: frame.outs,
      bases: frame.bases,
    };
  const previous = game.frames[frameIndex - 1];
  const sameHalf = previous?.inning === frame.inning && previous.isBot === frame.isBot;
  let line = previous?.line ?? emptyLine(game.innings);
  if (!sameHalf) {
    // The first batter of a half-inning: light the lamp for the new half at 0.
    const side = frame.isBot ? 'home' : 'away';
    const lamps = [...line[side]];
    lamps[frame.inning - 1] = 0;
    line = { ...line, [side]: lamps };
  }
  return {
    innings,
    line: trim(line),
    runs: previous ? { away: previous.away, home: previous.home } : ZERO,
    hits: previous?.hits ?? ZERO,
    errors: previous?.errors ?? ZERO,
    outs: frame.outsBefore,
    bases: frame.basesBefore,
  };
}

/**
 * The pitcher's pitch count with `shown` pitches of this plate appearance thrown (all of
 * them once it is resolved), or null for an old log without pitch counts.
 */
export function pitchCountAt(frame: LiveFrame, shown: number, resolved: boolean): number | null {
  if (frame.pitcherPitchesBefore === null) return null;
  if (isRunningPlay(frame.result)) return frame.pitcherPitchesBefore;
  // Every plate appearance takes at least one pitch: none recorded means an old log.
  if (frame.pitches <= 0) return null;
  return frame.pitcherPitchesBefore + (resolved ? frame.pitches : Math.min(shown, frame.pitches));
}

const BASE_NAMES = ['一', '二', '三'] as const;

/** 「走者なし」「走者 一・三塁」「満塁」, for the diamond's label. */
export function basesLabel(bases: Bases): string {
  const occupied = BASE_NAMES.filter((_, index) => bases[index]);
  if (!occupied.length) return '走者なし';
  if (occupied.length === 3) return '満塁';
  return `走者 ${occupied.join('・')}塁`;
}

export interface NoHitWatch {
  /** The club in the field, whose pitchers have kept the other side hitless. */
  fielding: TeamKey;
  /** Nobody has reached base either. */
  perfect: boolean;
  /** The one pitcher who has faced them, or null when several have. */
  pitcher: string | null;
}

/** From this inning on, a game still hitless at that point gets a caption. */
export const NO_HIT_WATCH_INNING = 7;

/**
 * A no-hitter (or perfect game) still going while the hitless side bats, from the 7th
 * inning on. Only the plays up to this point count, so the caption never gives away how the
 * game ends; it is gone once the game is over.
 */
export function noHitWatch(
  game: LiveGame,
  frameIndex: number,
  resolved: boolean,
): NoHitWatch | null {
  const frame = game.frames[frameIndex];
  if (!frame || frame.inning < NO_HIT_WATCH_INNING) return null;
  if (resolved && frameIndex === game.frames.length - 1) return null;
  const side = frame.isBot ? 'home' : 'away';
  const sofar = resolved ? frame : game.frames[frameIndex - 1];
  if (!sofar) return null;
  if (sofar.hits[side] > 0 || sofar[side] > 0) return null;
  const pitchers = new Set(
    game.frames
      .slice(0, frameIndex + 1)
      .filter((candidate) => candidate.battingTeam === frame.battingTeam)
      .map((candidate) => candidate.pitcherId ?? candidate.pitcher),
  );
  return {
    fielding: frame.battingTeam === game.homeKey ? game.awayKey : game.homeKey,
    perfect: sofar.reached[side] === 0,
    pitcher: pitchers.size === 1 ? frame.pitcher : null,
  };
}

/** 「ノーヒットノーラン継続中」「継投で完全試合ペース」… */
export function noHitCaption(watch: NoHitWatch): string {
  const feat = watch.perfect ? '完全試合ペース' : 'ノーヒットノーラン継続中';
  return watch.pitcher ? `${watch.pitcher}、${feat}` : `継投で${feat}`;
}

/**
 * How close a hitless game is to the end, for the screen's mounting pressure: the 7th and
 * 8th, the 9th (or later), and two out in it (あと1人). Counted from the outs before the
 * play until it is resolved, so the last out is never announced early.
 */
export type NoHitStage = 'late' | 'ninth' | 'last';

export function noHitStage(
  game: LiveGame,
  frameIndex: number,
  resolved: boolean,
  watch: NoHitWatch | null,
): NoHitStage | null {
  const frame = game.frames[frameIndex];
  if (!watch || !frame) return null;
  if (frame.inning < 9) return 'late';
  return (resolved ? frame.outs : frame.outsBefore) >= 2 ? 'last' : 'ninth';
}

/** The no-hitter (or perfect game) a finished game ended on, for the last banner. */
export interface LiveFeat {
  perfect: boolean;
  /** More than one pitcher shared it (継投). */
  combined: boolean;
}

export function featAtEnd(game: LiveGame): LiveFeat | null {
  const last = game.frames[game.frames.length - 1];
  if (!last || last.inning < 9) return null;
  // The beaten side, whichever half the game ended in: a walk-off can end a no-hitter
  // that the home club's pitchers threw. A scoreless tie is not a no-hitter.
  const side = last.home < last.away ? 'home' : last.away < last.home ? 'away' : null;
  if (!side || last.hits[side] > 0 || last[side] > 0) return null;
  const batting = side === 'home' ? game.homeKey : game.awayKey;
  const pitchers = new Set(
    game.frames
      .filter((frame) => frame.battingTeam === batting)
      .map((frame) => frame.pitcherId ?? frame.pitcher),
  );
  return { perfect: last.reached[side] === 0, combined: pitchers.size > 1 };
}
